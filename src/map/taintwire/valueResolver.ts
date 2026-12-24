import { FlowGraph, FlowNode, enclosingFn, isFn, keyName, kid, kids, last, within } from "./flowGraph.js";

/**
 * Demand-driven abstract evaluation over a FlowGraph: what an expression may evaluate to, given who called the function
 * it's in. Values are structured (objects, arrays, functions, class instances), so property reads, spreads, methods and
 * `this` resolve to what was stored; a string keeps the parts that aren't known as holes.
 */

// A hole is a named unknown inside a string, delimited by private-use characters so that literal `[` `]` `{` `}` in a
// URL stay literal. asText() turns it into the `[var x]` form the rest of `map` uses.
const OPEN = "\uE000";
const WHO = "\uE002"; // + index in `owners` of the function whose caller has the value
const CLOSE = "\uE001";
const HOLES = /\uE000([^\uE001\uE002]*)(?:\uE002\d+)?\uE001/g;
const owners: FlowNode[] = [];
const ownerIds = new Map<FlowNode, number>();
const hole = (label: string, who?: FlowNode): string => {
    if (!who) return OPEN + label + CLOSE;
    if (!ownerIds.has(who)) ownerIds.set(who, owners.push(who) - 1);
    return OPEN + label + WHO + ownerIds.get(who) + CLOSE;
};
/** `s` with its holes written as `[var x]` / `[MemberExpression -> a.b]` / `[call:f()]`. */
export const asText = (s: string): string => s.replace(HOLES, "[$1]");
/** `s` is, or starts with, something unknown. */
export const isUnknown = (s: string): boolean => s.startsWith(OPEN);

/** `s` has a part that a caller which isn't known would tell. */
export const isOpen = (s: string): boolean => s.includes(WHO);
/** What `s` may be once its open parts are known. */
export const openPattern = (s: string): RegExp =>
    new RegExp(
        `^${s
            .split(/(\uE000[^\uE001]*\uE001)/)
            .map((p) => (isOpen(p) ? "[^]*" : asText(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
            .join("")}$`
    );

/** One activation of a function: its arguments, its `this`, and the activation it closes over. */
interface Env {
    id: number;
    fn: FlowNode;
    arg: (i: number) => Val[] | undefined;
    self?: () => Val[];
    up?: Env;
}

export type Val =
    | { k: "str"; s: string }
    | { k: "num"; n: number }
    | { k: "bool"; b: boolean }
    | { k: "nil" }
    /**
     * Unknown. `glob` is the path of a host global (`fetch`, `location.origin`); `call` the call that produced it; `who`
     * the function whose callers would tell.
     */
    | { k: "unk"; label: string; glob?: string; call?: FlowNode; env?: Env; who?: FlowNode }
    /** An object literal, array literal, function or class at `node`. */
    | { k: "obj" | "arr" | "fn" | "cls"; node: FlowNode; env?: Env }
    /** `new X()`: `cls` is a class or ES5 constructor of the app, `glob` a host class; `node` the `new` expression. */
    | { k: "inst"; cls?: FlowNode; glob?: string; node?: FlowNode; env?: Env; who?: FlowNode }
    /** Values made by a builtin or a library model rather than by one literal. */
    | { k: "list"; items: Val[][] }
    | { k: "rec"; props: Map<string, Val[]>; node?: FlowNode; env?: Env }
    /** Spread / Object.assign: later layers win. */
    | { k: "merge"; layers: Val[][]; omit?: Set<string> }
    /** JSON.stringify(of). */
    | { k: "json"; of: Val[] }
    /** An HTTP client instance: `axios.create(config)` and lookalikes. */
    | { k: "client"; config: Val[] };

const NIL: Val = { k: "nil" };
const NOTHING: Val = { k: "nil" }; // from a function whose returns are all ruled out by what it was given
const str = (s: string): Val => ({ k: "str", s });

// Values kept per expression and context. A wrapper's callers are separate contexts, not variants of one.
const MAX_VALUES = 48;
const MAX_STACK = 120;
const STEPS_PER_VALUE = 10_000;
// Work per request: past the first limit contexts aren't split further, past the second the rest are left out.
const STEPS_PER_REQUEST = 600_000;
const MAX_CONTEXTS = 3000;
// Calls a context follows back from the request, and how many while that takes little work.
const MAX_CALLERS = 5;
const MAX_CALLERS_CHEAP = 8;

// Array methods whose callback gets the receiver's elements.
const ELEMENT_CB = /^(?:forEach|map|filter|flatMap|find|findIndex|findLast|findLastIndex|some|every)$/;
// String methods that keep what they're called on, when the result can't be computed.
const PASS_THROUGH =
    /^(?:slice|substring|substr|trim|trimStart|trimEnd|toLowerCase|toUpperCase|toString|valueOf|normalize|replace|replaceAll|toLocaleLowerCase|toLocaleUpperCase|toLocaleString|bind|filter|sort|reverse|flat|values|toJSON|freeze|flush|then|catch|finally|unref)$/;
const SIGNAL = /^(?:shallow|custom|to|use)?(?:ref|signal|computed|state|observable)$/i;
const ENCODERS = new Set(["encodeURIComponent", "encodeURI", "decodeURIComponent", "decodeURI", "unescape", "String"]);
const GLOBAL_OBJECTS = new Set(["window", "self", "globalThis", "top", "parent", "global"]);
const CLIENT_KEYS = ["baseURL", "baseUrl", "prefixUrl", "timeout", "headers", "withCredentials", "paramsSerializer"];
const CLIENT_CLASS_KEYS = ["baseURL", "prefixUrl"];

const uniqBy = (vs: Val[]): Val[] => {
    if (vs.length < 2) return vs;
    const seen = new Set<unknown>();
    const out: Val[] = [];
    for (const v of vs) {
        const key =
            v.k === "str" ? `s${v.s}` : v.k === "num" ? `n${v.n}` : v.k === "bool" ? `b${v.b}` : v.k === "nil" ? "nil"
            : v.k === "unk" ? `u${v.label}${v.who?.id ?? ""}` : "node" in v && v.node ? `${v.node.id}|${"env" in v ? (v.env?.id ?? 0) : 0}` : v; // prettier-ignore
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(v);
        if (out.length === MAX_VALUES) break;
    }
    return out;
};

/** A short dotted name for an expression, for placeholders: no brackets, quotes, operators or whitespace. */
export const labelOf = (n: FlowNode | undefined, depth = 0): string => {
    if (!n || depth > 6) return "value";
    switch (n.type) {
        case "Identifier":
            return n.name ?? "value";
        case "ThisExpression":
            return "this";
        case "MemberExpression": {
            const p = kid(n, "property");
            const key = keyName(n) ?? (n.computed && p?.type === "Identifier" ? p.name : "item");
            return `${labelOf(kid(n, "object"), depth + 1)}.${String(key).replace(/[^\w$#-]+/g, "_")}`;
        }
        case "CallExpression":
        case "NewExpression":
            return `${labelOf(kid(n, "callee"), depth + 1)}()`;
        case "SequenceExpression":
            return labelOf(last(kids(n, "expressions")), depth + 1);
        case "AwaitExpression":
        case "UnaryExpression":
            return labelOf(kid(n, "argument"), depth + 1);
        case "AssignmentExpression":
        case "LogicalExpression":
            return labelOf(kid(n, "left"), depth + 1);
        case "ConditionalExpression":
            return labelOf(kid(n, "consequent"), depth + 1);
        default:
            return "value";
    }
};
/** `n` isn't known; `of` is what that comes from, if that is what isn't known. */
const unknown = (n: FlowNode, env?: Env, of: Val[] = []): Val => {
    const l = labelOf(n);
    const who = of.map((v) => (v.k === "unk" || v.k === "inst" ? v.who : undefined)).find((x) => x);
    const from = who ? { who } : {};
    if (n.type === "MemberExpression") return { k: "unk", label: `MemberExpression -> ${l}`, ...from };
    if (n.type === "CallExpression") return { k: "unk", label: `call:${l}`, call: n, env };
    if (n.type === "NewExpression") return { k: "unk", label: `call:new ${l}`, call: n, env };
    return { k: "unk", label: `var ${l.replace(/[^\w$.]/g, "")}`, ...from };
};

/** The text of a value in a string context. */
export const textOf = (v: Val): string => {
    switch (v.k) {
        case "str":
            return v.s;
        case "num":
            return String(v.n);
        case "bool":
            return String(v.b);
        case "nil":
            return "";
        case "unk":
            return hole(v.label, v.who);
        case "rec": {
            const href = v.props.get("href")?.[0];
            return href ? textOf(href) : hole("var value");
        }
        case "list":
            return v.items.map((i) => (i[0] ? textOf(i[0]) : "")).join(",");
        case "inst":
            return hole(`call:new ${v.glob ?? "value"}()`);
        case "obj":
        case "arr":
        case "fn":
        case "cls":
            return hole(`var ${v.k === "obj" ? "object" : v.k === "arr" ? "array" : "value"}`);
        default:
            return hole("var value");
    }
};

/** What `typeof` gives, where the kind of value is certain. */
const typeName = (v: Val): string | undefined =>
    v.k === "nil" ? "undefined"
    : v.k === "num" ? "number"
    : v.k === "bool" ? "boolean"
    : v.k === "str" ? (v.s.startsWith(OPEN) ? undefined : "string")
    : v.k === "fn" || v.k === "cls" ? "function"
    : /^(?:obj|arr|rec|list|merge)$/.test(v.k) ? "object"
    : undefined; // prettier-ignore

const cross = (parts: string[][]): Val[] => {
    let acc = [""];
    for (const p of parts) {
        const next: string[] = [];
        for (const a of acc) for (const b of p) if (next.length < MAX_VALUES) next.push(a + b);
        acc = [...new Set(next)];
    }
    return acc.map(str);
};
/** One operand of a concatenation: what it may be, and its expression when it isn't literal text. */
type Part = { vs: string[]; n?: FlowNode };
/** `x?.id` compiled: `x == null ? void 0 : x.id`. */
const optional = (n: FlowNode): boolean =>
    n.type === "ConditionalExpression" &&
    kid(n, "consequent")?.operator === "void" &&
    kid(n, "alternate")?.type === "MemberExpression";
/**
 * cross() for concatenated operands, where a variable that may be "" can't be a whole path segment: `/users/${id}/posts`
 * with `useState("")` isn't requested as `/users//posts`, but once `id` is set. `after` is the text that follows.
 */
const joined = (parts: Part[], after: () => string[] = () => []): Val[] =>
    cross(
        parts.map(({ vs: all, n }, i) => {
            // `(x.endsWith("/") ? x : x + "/") + "a"` with an unknown `x`: there is one slash either way
            const vs = all.filter((x) => !(x.endsWith("\uE001") && i < parts.length - 1 && all.includes(`${x}/`)));
            // `/list/${page}/${size}` in `(page = 1, size = 50) => ...`: examples of a path parameter
            const p = n?.type === "Identifier" ? n.decl : undefined;
            if (
                p?.parent?.type === "AssignmentPattern" &&
                p.parent.key === "params" &&
                vs.every((x) => /^\d+$/.test(x)) &&
                parts[i - 1]?.vs.every((x) => x.endsWith("/"))
            )
                return [hole(`var ${labelOf(n!)}`)];
            if (!n || !vs.includes("")) return vs;
            const next = parts[i + 1]?.vs ?? after();
            // `${name}.json`
            if (i === 0 ? !next.some((x) => /^\.\w/.test(x)) : !parts[i - 1].vs.some((x) => x.endsWith("/"))) return vs;
            const inside = next.some((x) => /^[/.\-_]/.test(x));
            // at the end, `cond ? "/" + id : ""` is a choice, but a variable is an id that isn't set yet
            if (
                !inside &&
                (next.some((x) => x && !/^[?#]/.test(x)) ||
                    (!/^(?:Identifier|MemberExpression)$/.test(n.type) && !optional(n)))
            )
                return vs;
            const set = vs.filter((x) => x !== "");
            return set.length ? set : [hole(`var ${labelOf(optional(n) ? kid(n, "alternate")! : n)}`)];
        })
    );
const texts = (vs: Val[]): string[] => [...new Set(vs.map(textOf))];

export interface CallSite {
    call: FlowNode;
    /** Argument nodes in the callee's parameter order. */
    args: FlowNode[];
    /** The call forwards the arguments of the function it's in (`f.apply(this, arguments)`). */
    self?: FlowNode;
    /** The call is of parameter `idx` of `fn`, which holds `value` when the callers of `fn` pass it. */
    given?: { fn: FlowNode; idx: number; value: FlowNode };
}

export const makeResolver = (g: FlowGraph) => {
    // ---- indexes -------------------------------------------------------------------------------------------------
    const memberCalls = new Map<string, FlowNode[]>(); // key -> calls `<x>.key(...)`
    const varWrites = new Map<FlowNode, FlowNode[]>(); // declaration -> assignments to the variable
    const memberWrites = new Map<string, { obj: FlowNode; rhs: FlowNode; n: FlowNode }[]>(); // key -> `<x>.key = rhs`
    const add = <K, T>(m: Map<K, T[]>, k: K, v: T) => (m.has(k) ? m.get(k)!.push(v) : m.set(k, [v]));
    const pulledCalls = new Map<string, FlowNode[]>(); // key -> calls `f(...)` of `const { key: f } = <x>`
    for (const c of g.ofType("CallExpression")) {
        const f = kid(c, "callee");
        const local = f?.type === "Identifier" ? f.decl : undefined;
        const slot = local?.parent?.type === "AssignmentPattern" ? local.parent : local;
        if (slot?.parent?.type === "ObjectProperty" && slot.parent.parent?.type === "ObjectPattern")
            add(pulledCalls, keyName(slot.parent) ?? "", c);
        const key = f?.type === "MemberExpression" ? keyName(f) : undefined;
        if (key !== undefined) add(memberCalls, key, c);
    }
    for (const a of g.ofType("AssignmentExpression")) {
        const l = kid(a, "left");
        if (l?.decl) add(varWrites, l.decl, a);
        const key = a.operator === "=" && l?.type === "MemberExpression" ? keyName(l) : undefined;
        if (key !== undefined) add(memberWrites, key, { obj: kid(l, "object")!, rhs: kid(a, "right")!, n: a });
    }
    // `for (const k in src) { const v = src[k]; out[k] = v; }`: `out` gets what `src` has
    const copiedInto = new Map<FlowNode, { loop: FlowNode; src: FlowNode }[]>();
    for (const a of g.ofType("AssignmentExpression")) {
        const to = a.operator === "=" ? kid(a, "left") : undefined;
        const k = to?.type === "MemberExpression" && to.computed ? kid(to, "property")?.decl : undefined;
        const out = k && kid(to, "object")?.decl;
        if (!out) continue;
        let loop: FlowNode | undefined = a;
        while (loop && !isFn(loop) && loop.type !== "ForInStatement") loop = loop.parent;
        if (loop?.type !== "ForInStatement") continue;
        const l = kid(loop, "left");
        const src = kid(loop, "right");
        const item = (x: FlowNode | undefined): boolean =>
            x?.type === "MemberExpression" &&
            !!x.computed &&
            kid(x, "property")?.decl === k &&
            kid(x, "object")?.decl === src!.decl;
        const v = kid(a, "right");
        if (
            src?.decl &&
            (l?.type === "VariableDeclaration" ? kid(kids(l, "declarations")[0], "id") : l?.decl) === k &&
            (item(v) || (v?.type === "Identifier" && item(kid(v.decl?.parent, "init"))))
        )
            add(copiedInto, out, { loop, src });
    }
    // Functions stored under a property name, to tell whether `x.name()` can only be one of them.
    const definedAs = new Map<string, FlowNode[]>();
    const propValueFn = (p: FlowNode) => (isFn(p) ? p : isFn(kid(p, "value")) ? kid(p, "value") : undefined);
    for (const p of g.ofType("ObjectProperty", "ObjectMethod", "ClassMethod", "ClassProperty")) {
        const f = propValueFn(p);
        const key = f && keyName(p);
        if (key) add(definedAs, key, f!);
    }

    // ---- evaluation state ----------------------------------------------------------------------------------------
    let envs = 0;
    let binds = new Map<FlowNode, Env>(); // callers chosen for the functions around the sink being resolved
    let open = new Set<FlowNode>(); // functions whose parameters were read without a known caller
    let need = new Set<FlowNode>(); // those that decide between known values
    let steps = 0;
    let total = 0;
    let partial = 0; // requests with more callers than were followed
    let stack = 0;
    // What the running evaluation depends on besides the code: the oldest activation it read (0: a caller that isn't
    // known), and the outermost evaluation it was cut short by (0: by a limit). A result that needs neither is the same
    // in every context and is kept.
    let oldest = Infinity;
    let cutAt = Infinity;
    const reads = (e: Env | undefined) => {
        for (let x = e; x; x = x.up) oldest = Math.min(oldest, x.id);
    };
    const cut = (depth = 0) => (cutAt = Math.min(cutAt, depth));
    let pure = new Map<FlowNode, Val[]>();
    let ctxMemo = new Map<FlowNode, Map<number, { vs: Val[]; oldest: number; cut: boolean }>>();
    const active = new Map<FlowNode, Map<number, number>>(); // node -> activation -> stack depth

    const env = (fn: FlowNode, arg: Env["arg"], up?: Env, self?: () => Val[]): Env => ({
        id: ++envs,
        fn,
        arg,
        self,
        up,
    });
    const frameOf = (fn: FlowNode, e?: Env): Env | undefined => {
        let x = e;
        while (x && x.fn !== fn) x = x.up;
        x ??= binds.get(fn);
        oldest = Math.min(oldest, x?.id ?? 0);
        return x;
    };

    const ev = (n: FlowNode | undefined, e?: Env): Val[] => {
        if (!n) return [];
        const known = pure.get(n);
        if (known) return known;
        const eid = e?.id ?? 0;
        const m = ctxMemo.get(n)?.get(eid);
        if (m) {
            oldest = Math.min(oldest, m.oldest);
            if (m.cut) cut();
            return m.vs;
        }
        const running = active.get(n)?.get(eid);
        if (running !== undefined) {
            cut(running);
            return [];
        }
        if (stack === 0) steps = 0;
        total++;
        if (++steps > STEPS_PER_VALUE || stack > MAX_STACK) {
            cut();
            return [unknown(n, e)];
        }
        if (!active.has(n)) active.set(n, new Map());
        const depth = ++stack;
        active.get(n)!.set(eid, depth);
        const [outerOldest, outerCut, before] = [oldest, cutAt, envs];
        oldest = cutAt = Infinity;
        try {
            const vs = uniqBy(evaluate(n, e));
            if (oldest > before) oldest = Infinity; // only activations of calls it made itself
            if (cutAt >= depth) cutAt = Infinity; // only by its own recursion
            if (oldest === Infinity && cutAt === Infinity) pure.set(n, vs);
            else {
                if (!ctxMemo.has(n)) ctxMemo.set(n, new Map());
                ctxMemo.get(n)!.set(eid, { vs, oldest, cut: cutAt < Infinity });
            }
            return vs;
        } catch (err) {
            // builtins and property chains nest more than `stack` counts
            if (!(err instanceof RangeError) || depth > 1) throw err;
            cut();
            return [unknown(n)];
        } finally {
            oldest = Math.min(oldest, outerOldest);
            cutAt = Math.min(cutAt, outerCut);
            stack--;
            active.get(n)!.delete(eid);
        }
    };
    const evAll = (ns: FlowNode[], e?: Env): Val[] => uniqBy(ns.flatMap((n) => ev(n, e)));

    // ---- functions, classes, `this` --------------------------------------------------------------------------------
    const returnsMemo = new Map<FlowNode, FlowNode[]>();
    /** The expressions `fn` returns: a concise arrow body, or every `return x` of its own. */
    const returnsOf = (fn: FlowNode): FlowNode[] => {
        if (returnsMemo.has(fn)) return returnsMemo.get(fn)!;
        const body = kid(fn, "body");
        const out: FlowNode[] = [];
        if (body && body.type !== "BlockStatement") out.push(body);
        else {
            const todo = body ? [body] : [];
            while (todo.length) {
                const x = todo.pop()!;
                if (x.type === "ReturnStatement") {
                    const a = kid(x, "argument");
                    if (a) out.push(a);
                }
                for (const c of x.kids) if (!isFn(c) && !/^Class/.test(c.type)) todo.push(c);
            }
        }
        returnsMemo.set(fn, out);
        return out;
    };

    const thisWrites = new Map<FlowNode, Map<string, FlowNode[]>>(); // class -> key -> values assigned to `this.key`
    const ownerMemo = new Map<FlowNode, FlowNode | undefined>();
    /** The class (or ES5 constructor function) whose instances are `this` in `fn`, or the object literal `fn` is a method of. */
    /** Where the function goes: past `(f = ..., function () {})`. */
    const seat = (fn: FlowNode): FlowNode => {
        const p = fn.parent;
        return p?.type === "SequenceExpression" && last(kids(p, "expressions")) === fn ? seat(p) : fn;
    };
    const ownerOf = (fn: FlowNode): FlowNode | undefined => {
        if (ownerMemo.has(fn)) return ownerMemo.get(fn);
        ownerMemo.set(fn, undefined); // ev() below can come back here
        const p = seat(fn).parent;
        let owner: FlowNode | undefined;
        if (fn.type === "ClassMethod" || fn.type === "ClassPrivateMethod") owner = p?.parent;
        else if (fn.type === "ObjectMethod") owner = p;
        else if (p?.type === "ObjectProperty" && seat(fn).key === "value") {
            // Babel's createClass(C, [{key: "m", value: function () {}}])
            const o = p.parent!;
            const named = keyName(p) === "value" && kids(o, "properties").find((q) => keyName(q) === "key");
            const list = named && o.parent?.type === "ArrayExpression" ? o.parent : undefined;
            const make = list?.parent?.type === "CallExpression" ? list.parent : undefined;
            owner = make ? ev(kids(make, "arguments")[0]).flatMap((v) => (v.k === "fn" ? [v.node] : []))[0] : o;
        } else if (p?.type === "AssignmentExpression" && seat(fn).key === "right") {
            // C.prototype.m = function () {}
            const l = kid(p, "left")!;
            const o = kid(l, "object");
            if (o?.type === "MemberExpression" && keyName(o) === "prototype")
                owner = ev(kid(o, "object")).flatMap((v) => (v.k === "fn" || v.k === "cls" ? [v.node] : []))[0];
        }
        // `f = wrap(function () { this... })` run as `f.apply(this, arguments)` in a method
        if (!owner && fn.type === "FunctionExpression" && fn.key === "arguments") {
            const by = callersOf(fn).find(
                (s) =>
                    /^(?:apply|call)$/.test(keyName(kid(s.call, "callee")) ?? "") &&
                    kids(s.call, "arguments")[0]?.type === "ThisExpression"
            );
            const outer = by && thisScope(by.call);
            owner = outer && ownerOf(outer);
            if (!by) siteMemo.delete(fn); // looked up before its owner was known
        }
        // an ES5 constructor: `new F()` exists or it assigns to this
        if (!owner && (fn.type === "FunctionDeclaration" || fn.type === "FunctionExpression")) owner = fn;
        ownerMemo.set(fn, owner);
        return owner;
    };
    /**
     * Whether `fn` runs with the `this` of the code around it: `(function () {}).bind(this)`, and the generator helpers'
     * `__awaiter(this, ..., function* () {})`, `__generator(this, function () {})`, `wrap(function () {}, outer, this)`.
     */
    const keepsThis = (fn: FlowNode): boolean => {
        const p = fn.parent;
        const call = fn.key === "object" && keyName(p) === "bind" && p?.key === "callee" ? p.parent : p;
        return (
            call?.type === "CallExpression" &&
            (fn.key === "arguments" || fn.key === "object") &&
            kids(call, "arguments").some((a) => a.type === "ThisExpression")
        );
    };
    /** The non-arrow function (or class field) `n`'s `this` belongs to. */
    const thisScope = (n: FlowNode): FlowNode | undefined => {
        let p = n.parent;
        while (p && !((isFn(p) && p.type !== "ArrowFunctionExpression" && !keepsThis(p)) || p.type === "ClassProperty"))
            p = p.parent;
        return p;
    };
    /** The function whose `arguments` the expression is, also through `var args = arguments`. */
    const argumentsOf = (n: FlowNode | undefined): FlowNode | undefined => {
        const x = n?.type === "Identifier" && n.decl?.from.length === 1 ? n.decl.from[0] : n;
        return x?.type === "Identifier" && x.name === "arguments" && !x.decl ? thisScope(x) : undefined;
    };
    const thisOf = (n: FlowNode, e?: Env): Val[] => {
        const f = thisScope(n);
        if (!f) return [{ k: "unk", label: "var this" }];
        if (f.type === "ClassProperty")
            return [f.isStatic ? { k: "cls", node: f.parent!.parent! } : { k: "inst", cls: f.parent!.parent!, env: e }];
        const frame = frameOf(f, e);
        reads(e);
        const own = frame?.self?.() ?? [];
        if (own.length) return own;
        const o = ownerOf(f);
        if (!o) return [{ k: "unk", label: "var this" }];
        if (o.type === "ObjectExpression") return [{ k: "obj", node: o, env: e }];
        if (/^Class/.test(o.type) && f.isStatic) return [{ k: "cls", node: o }];
        // which subclass it is depends on who calls the method
        if (!subclasses().has(o)) return [{ k: "inst", cls: o, env: e }];
        open.add(f);
        return [{ k: "inst", cls: o, env: e, who: f }];
    };
    let thisIndexed = false;
    const indexThis = () => {
        if (thisIndexed) return;
        thisIndexed = true;
        for (const [key, ws] of memberWrites)
            for (const w of ws) {
                if (w.obj.type !== "ThisExpression") continue;
                const f = thisScope(w.n);
                const o = f?.type === "ClassProperty" ? f.parent?.parent : f && ownerOf(f);
                if (!o) continue;
                if (!thisWrites.has(o)) thisWrites.set(o, new Map());
                add(thisWrites.get(o)!, key, w.rhs);
            }
    };
    const ctorOf = (cls: FlowNode): FlowNode | undefined =>
        isFn(cls)
            ? cls
            : kids(kid(cls, "body"), "body").find((m) => m.type === "ClassMethod" && m.kind === "constructor");

    let globals: Map<string, FlowNode[]> | undefined;
    /**
     * What every Vue component has as `this.$x`: `Vue.prototype.$x = v`, `app.config.globalProperties.$x = v`, and
     * `inject("x", v)` in a Nuxt plugin `(context, inject) => {}`.
     */
    const injected = () => {
        if (!globals) {
            globals = new Map();
            for (const [key, ws] of memberWrites)
                if (key.startsWith("$"))
                    for (const w of ws)
                        if (/^(?:prototype|globalProperties)$/.test(keyName(w.obj) ?? "")) add(globals, key, w.rhs);
            for (const c of g.ofType("CallExpression")) {
                const [name, v] = kids(c, "arguments");
                const f = kid(c, "callee")?.decl;
                if (
                    v &&
                    name.type === "StringLiteral" &&
                    f?.key === "params" &&
                    f.idx === 1 &&
                    f.parent &&
                    isFn(f.parent)
                )
                    add(globals, `$${name.value}`, v);
            }
        }
        return globals;
    };

    let subs: Map<FlowNode, FlowNode[]> | undefined;
    /** class -> the classes that extend it. */
    const subclasses = () => {
        if (!subs) {
            subs = new Map();
            for (const c of g.ofType("ClassDeclaration", "ClassExpression"))
                for (const s of ev(kid(c, "superClass"))) if (s.k === "cls" && s.node !== c) add(subs, s.node, c);
        }
        return subs;
    };

    /** Runs `fn` with arguments `arg`: what it returns. */
    const apply = (f: { node: FlowNode; env?: Env }, arg: Env["arg"], e?: Env, self?: () => Val[]): Val[] => {
        // recursion, also through other functions: its second round adds nothing the first didn't
        const running = applying.get(f.node) ?? [];
        if (running.length > 1) {
            cut(running[0]);
            return [];
        }
        applying.set(f.node, [...running, stack]);
        let up = f.env;
        if (!up) {
            up = e;
            while (up && !within(f.node, up.fn)) up = up.up;
        }
        try {
            const inner = env(f.node, arg, up, self);
            const rs = returnsOf(f.node);
            // `if (o.body !== undefined) return JSON.stringify(o.body)`: nothing without a body
            const ran = rs.filter((r) => runs(r, inner) !== false);
            if (rs.length && !ran.length) return [NOTHING];
            const vs = uniqBy(ran.flatMap((r) => ev(r, inner)));
            // `const old = cache.get(x); if (old) return old; ... cache.set(x, made); return made;`
            const made = vs.length > 1 ? vs.filter((v) => !(v.k === "unk" && v.call && cached(v.call, inner))) : vs;
            return made.some((v) => v.k !== "unk" && v.k !== "nil") ? made : vs;
        } finally {
            applying.set(f.node, running);
        }
    };
    /** Whether `call` looks something up in a Map or WeakMap: `cache.get(x)`. */
    const cached = (call: FlowNode, e?: Env): boolean => {
        const f = kid(call, "callee");
        return (
            f?.type === "MemberExpression" &&
            keyName(f) === "get" &&
            ev(kid(f, "object"), e).some((v) => v.k === "inst" && /^(?:Weak)?Map$/.test(v.glob ?? ""))
        );
    };
    const applying = new Map<FlowNode, number[]>(); // function -> stack depths of its running activations
    const argsOf = (call: FlowNode, e?: Env): Env["arg"] => {
        const as = kids(call, "arguments");
        const spread = as.findIndex((a) => a.type === "SpreadElement");
        return (i) => {
            if (spread >= 0 && i >= spread) {
                const l = ev(kid(as[spread], "argument"), e);
                const el = l.length === 1 ? prop(l[0], String(i - spread)) : [];
                return el.length ? el : [unknown(as[spread])];
            }
            return as[i] ? ev(as[i], e) : undefined;
        };
    };

    // ---- conditions ------------------------------------------------------------------------------------------------
    const constant = (x: FlowNode | undefined): Val | undefined =>
        x &&
        (/^(?:String|Numeric|Boolean|Null)Literal$/.test(x.type) ||
            (x.type === "UnaryExpression" && x.operator === "void"))
            ? ev(x)[0]
            : x?.type === "Identifier" && x.name === "undefined" && !x.decl
              ? NIL
              : undefined;
    /** The parameter `n` reads (`arguments[1]` too), what the caller passed for it, [NIL] when nothing. */
    const passed = (n: FlowNode | undefined, e?: Env, depth = 0): Val[] | undefined => {
        if (!n || depth > 6) return undefined;
        // conditions on properties written under conditions multiply: this counts as work too
        total++;
        if (++steps > STEPS_PER_VALUE) return undefined;
        const walk = (vs: Val[] | undefined, steps: string[]): Val[] | undefined => {
            for (const s of steps) {
                const next = vs?.map((v) => propOrNil(v, s));
                if (!next || next.some((x) => !x)) return undefined;
                vs = next.flatMap((x) => x!);
            }
            return vs;
        };
        // `f(a, opts = {})` called as f(a)
        const orDefault = (vs: Val[] | undefined, dflt: FlowNode | undefined): Val[] | undefined => {
            if (!vs || !dflt || !vs.some((v) => v.k === "nil")) return vs;
            const d = /Literal$/.test(dflt.type) ? ev(dflt, e) : passed(dflt, e, depth + 1);
            return d && [...vs.filter((v) => v.k !== "nil"), ...d];
        };
        const from = (fn: FlowNode, i: number): Val[] | undefined => {
            const frame = frameOf(fn, e);
            if (!frame) {
                const each = callbackArg(fn, i, e);
                if (each.length) return each;
                open.add(fn);
                need.add(fn);
                return undefined;
            }
            const vs = frame.arg(i) ?? [NIL];
            // the caller hands its own parameter on: its callers decide
            for (const v of vs) if (v.k === "unk" && v.who && binds.size) need.add(v.who);
            return vs;
        };
        if (n.type === "AssignmentExpression" && n.operator === "=") return passed(kid(n, "right"), e, depth + 1);
        if (n.type === "MemberExpression") {
            const obj = kid(n, "object")!;
            const key = keyName(n);
            if (key === undefined) return undefined;
            const own = obj.type === "Identifier" && obj.decl?.from[0]?.type === "ObjectExpression";
            if (own && memberWrites.get(key)?.some((w) => w.obj.decl === obj.decl)) return undefined;
            const args = argumentsOf(obj);
            if (args) return /^\d+$/.test(key) ? from(args, Number(key)) : undefined;
            const next = passed(obj, e, depth + 1)?.map((v) => propOrNil(v, key));
            return next && !next.some((x) => !x) ? next.flatMap((x) => x!) : undefined;
        }
        // `const o = {...opts}; if (o.json) ...`: only what `o` starts with
        if (n.type === "ObjectExpression") return [{ k: "obj", node: n, env: e }];
        if (n.type === "ConditionalExpression") {
            const t = holds(kid(n, "test"), e);
            return t === undefined ? undefined : passed(kid(n, t ? "consequent" : "alternate"), e, depth + 1);
        }
        if (n.type === "LogicalExpression" && n.operator !== "??") {
            const l = passed(kid(n, "left"), e, depth + 1);
            const t = l && agree(l.map(truthy));
            return t === undefined
                ? undefined
                : t === (n.operator === "||")
                  ? l
                  : passed(kid(n, "right"), e, depth + 1);
        }
        const fixed = constant(n);
        if (fixed) return [fixed];
        if (n.type === "UnaryExpression" && n.operator === "typeof") {
            const ts = passed(kid(n, "argument"), e, depth + 1)?.map(typeName);
            return ts && !ts.includes(undefined) ? ts.map((t) => str(t!)) : undefined;
        }
        if (n.type !== "Identifier" || !n.decl) return undefined;
        const now = boundTo(n.decl, e);
        if (now) return builtUp(n, e) ?? now.vs;
        const slot = slotOf(n.decl);
        const dflt = defaultOf(n.decl)[0];
        const fn = slot?.root.parent;
        if (slot && fn && isFn(fn) && slot.root.key === "params") {
            const whole = slot.root.type === "AssignmentPattern" ? kid(slot.root, "right") : undefined;
            // reassigned or rest: more than what was passed
            const own = varWrites.has(n.decl) ? ownDefault(n.decl) : undefined;
            if (slot.rest || (varWrites.has(n.decl) && (!own || slot.steps.length))) return undefined;
            let vs = orDefault(from(fn, slot.root.idx), whole);
            if (own && !within(n, own.parent!)) {
                if (!vs || vs.some((v) => truthy(v) === undefined)) return undefined;
                const kept = vs.filter(truthy);
                const other = kept.length < vs.length ? passed(own, e, depth + 1) : [];
                vs = other && [...kept, ...other];
            }
            const got = slot.steps.length ? orDefault(walk(vs, slot.steps), dflt) : vs;
            return got && slot.omit ? without(got, slot.omit) : got;
        }
        // const { req = {} } = opts
        const at = slot?.root.parent;
        if (slot && (slot.steps.length || slot.omit) && at?.type === "VariableDeclarator") {
            if (slot.rest || varWrites.has(n.decl)) return undefined;
            const got = orDefault(walk(passed(kid(at, "init"), e, depth + 1), slot.steps), dflt);
            return got && slot.omit ? without(got, slot.omit) : got;
        }
        return n.decl.from.length === 1 ? passed(n.decl.from[0], e, depth + 1) : undefined;
    };
    /** `x` of `opts = opts || x`, when that is the only assignment to the parameter `d`. */
    const ownDefault = (d: FlowNode): FlowNode | undefined => {
        const [w, more] = varWrites.get(d) ?? [];
        const r = w && kid(w, "right");
        return !more && w?.operator === "=" && r?.type === "LogicalExpression" && r.operator === "||" &&
            kid(r, "left")?.decl === d ? kid(r, "right") : undefined; // prettier-ignore
    };
    /** `v.key`, [NIL] when `v` surely has no such property, undefined when that isn't known. */
    const propOrNil = (v: Val, key: string): Val[] | undefined => {
        if (v.k === "nil") return [NIL];
        if (v.k === "str" && key === "length" && !v.s.includes(OPEN)) return [{ k: "num", n: v.s.length }];
        const got = prop(v, key);
        if (got.length) return got;
        const lacks = (x: Val): boolean =>
            x.k === "rec" || x.k === "nil" || (x.k === "merge" && x.layers.flat().every(lacks)) ||
            (x.k === "obj" && (v === x || !prop(x, key).length)); // prettier-ignore
        return lacks(v) ? [NIL] : undefined;
    };
    const truthy = (v: Val): boolean | undefined =>
        v.k === "nil" ? false
        : v.k === "bool" ? v.b
        : v.k === "num" ? v.n !== 0
        : v.k === "str" ? (v.s === "" ? false : isUnknown(v.s) ? undefined : true)
        : v.k === "unk" ? undefined
        : true; // prettier-ignore
    const agree = (bs: (boolean | undefined)[]): boolean | undefined =>
        bs.length && bs.every((b) => b === bs[0]) ? bs[0] : undefined;
    const pathNow = new Map<FlowNode, string>(); // `new URL()` -> its path while the writes to it are applied
    let assumed = new Map<FlowNode, boolean>(); // tests whose outcome is being tried
    let following = new Map<FlowNode, { vs: Val[]; loop: FlowNode; e?: Env }>(); // variables of a loop that is being followed
    const boundTo = (d: FlowNode | null | undefined, e?: Env) => {
        const b = d ? following.get(d) : undefined;
        return b && b.e?.id === e?.id ? b : undefined;
    };
    /** What `f` gives when these tests turn out so. Nothing found under an assumption is kept. */
    const assuming = <T>(tests: Map<FlowNode, boolean>, f: () => T, vars = following): T => {
        const before = [assumed, pure, ctxMemo, following] as const;
        [assumed, pure, ctxMemo, following] = [tests, new Map(), new Map(), vars];
        try {
            return f();
        } finally {
            [assumed, pure, ctxMemo, following] = before;
        }
    };
    const guardsMemo = new Map<FlowNode, Map<FlowNode, Set<FlowNode>>>(); // function -> test -> variables set under it
    /**
     * The tests before `n` that set more than one variable together: `if (id) { method = "PUT"; url += "/" + id }`.
     * What those variables hold at `n` belongs together.
     */
    const jointTests = (n: FlowNode): FlowNode[] => {
        const fn = enclosingFn(n);
        if (!fn) return [];
        if (!guardsMemo.size)
            for (const [d, ws] of varWrites)
                for (const w of ws)
                    for (let x = w; x.parent && !isFn(x.parent); x = x.parent) {
                        const test = guardOf(x);
                        const f = test && enclosingFn(w);
                        if (!f) continue;
                        if (!guardsMemo.has(f)) guardsMemo.set(f, new Map());
                        const tests = guardsMemo.get(f)!;
                        tests.set(test, (tests.get(test) ?? new Set()).add(d));
                    }
        return [...(guardsMemo.get(fn) ?? [])].flatMap(([t, ds]) =>
            ds.size > 1 && t.end <= n.start && !within(n, t.parent!) ? [t] : []
        );
    };
    let asks = 0; // predicates being followed
    const deciding = new Map<FlowNode, number>(); // tests being decided
    /** Whether a test holds, when what the caller passed decides it: `body ? "POST" : "GET"`, `if (opts.body) ...`. */
    const holds = (t: FlowNode | undefined, e?: Env): boolean | undefined => {
        // a test can depend on itself: `if (this.x) this.x = f(this.x)`
        if (t && assumed.has(t)) return assumed.get(t);
        const busy = (t && deciding.get(t)) ?? 0;
        if (!t || busy > 1) return undefined;
        deciding.set(t, busy + 1);
        try {
            return decide(t, e);
        } finally {
            deciding.set(t, busy);
        }
    };
    /** `s.startsWith("x")`, `s.endsWith("x")` and `s.includes("x")` of a text whose part in question is known. */
    const holdsText = (c: FlowNode, e?: Env): boolean | undefined => {
        const f = kid(c, "callee");
        const how = f?.type === "MemberExpression" ? keyName(f) : undefined;
        const [arg, more] = kids(c, "arguments");
        if (!/^(?:startsWith|endsWith|includes)$/.test(how ?? "") || arg?.type !== "StringLiteral" || more)
            return undefined;
        const x = arg.value!;
        const vs = passed(kid(f, "object"), e);
        if (!vs?.length || vs.some((v) => v.k !== "str")) return undefined;
        return agree(
            vs.map((v) => {
                const parts = textOf(v).replace(HOLES, OPEN).split(OPEN);
                const [head, tail] = [parts[0], parts[parts.length - 1]];
                if (parts.length > 1 && how === "includes") return parts.some((p) => p.includes(x)) || undefined;
                if (how === "includes") return head.includes(x);
                const part = how === "startsWith" ? head : tail;
                // `/d/${id}` can't start with "http"
                if (parts.length > 1 && part.length < x.length)
                    return (how === "startsWith" ? x.startsWith(part) : x.endsWith(part)) ? undefined : false;
                return how === "startsWith" ? part.startsWith(x) : part.endsWith(x);
            })
        );
    };
    /** `x` of a test `x.endsWith("/")` or `ends(x)`, where `ends` is a function that only returns such a test. */
    const textTested = (t: FlowNode | undefined, e?: Env, depth = 0): FlowNode | undefined => {
        if (t?.type === "UnaryExpression") return textTested(kid(t, "argument"), e, depth);
        const f = t?.type === "CallExpression" ? kid(t, "callee") : undefined;
        if (!f || depth > 2) return undefined;
        const x = kid(f, "object");
        if (x) return x.decl && /^(?:startsWith|endsWith|includes)$/.test(keyName(f) ?? "") ? x : undefined;
        const [fn, more] = ev(f, e);
        const rs = fn?.k === "fn" && !more ? returnsOf(fn.node) : [];
        const d = rs.length === 1 ? textTested(rs[0], undefined, depth + 1)?.decl : undefined;
        const root = d ? slotOf(d)?.root : undefined;
        const arg = root?.key === "params" ? kids(t, "arguments")[root.idx] : undefined;
        return arg?.type === "Identifier" && arg.decl ? arg : undefined;
    };
    /** What the arms of `a ? b : c` that can run give. */
    const arms = (n: FlowNode, t: boolean | undefined, e?: Env): Val[] => [
        ...(t === false ? [] : ev(kid(n, "consequent"), e)),
        ...(t === true ? [] : ev(kid(n, "alternate"), e)),
    ];
    /** `x.endsWith("/") ? x : x + "/"` of several texts: each takes the arm of its own ending. */
    const byText = (n: FlowNode, e?: Env): Val[] | undefined => {
        const x = textTested(kid(n, "test"), e);
        if (!x || varWrites.has(x.decl!)) return undefined;
        const vs = ev(x, e);
        if (vs.length < 2 || vs.length > 8 || !vs.some((v) => v.k === "str")) return undefined;
        const one = (v: Val) =>
            assuming(
                assumed,
                () => arms(n, holds(kid(n, "test"), e), e),
                new Map(following).set(x.decl!, { vs: [v], loop: n, e })
            );
        return uniqBy(vs.flatMap(one));
    };
    const decide = (t: FlowNode, e?: Env): boolean | undefined => {
        const [l, r] = [kid(t, "left"), kid(t, "right")];
        if (t.type === "UnaryExpression" && t.operator === "!") {
            const x = holds(kid(t, "argument"), e);
            return x === undefined ? x : !x;
        }
        if (t.type === "LogicalExpression" && (t.operator === "&&" || t.operator === "||")) {
            const stop = t.operator === "||";
            const a = holds(l, e);
            if (a === stop) return stop;
            const b = holds(r, e);
            return b === stop ? stop : a === undefined ? a : b;
        }
        if (t.type === "ConditionalExpression") {
            const x = holds(kid(t, "test"), e);
            return x === undefined ? x : holds(kid(t, x ? "consequent" : "alternate"), e);
        }
        // `isEmpty(id) || (url += "/" + id)`: a one-expression predicate of the app's
        if (t.type === "CallExpression") {
            const known = holdsText(t, e);
            if (known !== undefined) return known;
            const fs = asks < 3 ? ev(kid(t, "callee"), e).filter((v) => v.k === "fn") : [];
            const f = fs.length === 1 && fs[0].k === "fn" ? fs[0] : undefined;
            const rs = f ? returnsOf(f.node) : [];
            if (!f || rs.length !== 1) return undefined;
            asks++;
            try {
                return holds(rs[0], env(f.node, argsOf(t, e), f.env));
            } finally {
                asks--;
            }
        }
        if (t.type !== "BinaryExpression") return agree((passed(t, e) ?? [{ k: "unk", label: "" } as Val]).map(truthy));
        // arguments.length > 1
        if (
            l?.type === "MemberExpression" &&
            t.operator === ">" &&
            keyName(l) === "length" &&
            r?.type === "NumericLiteral"
        ) {
            const fn = argumentsOf(kid(l, "object"));
            const frame = fn && frameOf(fn, e);
            if (fn && !frame) need.add(fn);
            return frame ? frame.arg(Number(r.value)) !== undefined : undefined;
        }
        if (!/^[!=]==?$/.test(t.operator ?? "")) return undefined;
        const [value, to] = constant(l) ? [r, constant(l)] : [l, constant(r)];
        const vs = to && passed(value, e);
        if (!vs) return undefined;
        const same = agree(
            vs.map((v) =>
                v.k === "unk" || (v.k === "str" && v.s.includes(OPEN) && !(to.k === "nil" && v.s.replace(HOLES, ""))) // `/${id}` is a string
                    ? undefined
                    : v.k === to.k && (v.k === "nil" || textOf(v) === textOf(to))
            )
        );
        return same === undefined ? same : t.operator!.startsWith("=") ? same : !same;
    };
    const exits = (n: FlowNode | undefined): boolean =>
        /^(?:Return|Throw)Statement$/.test(n?.type ?? "") ||
        (n?.type === "BlockStatement" && exits(last(kids(n, "body"))));
    /** The test that decides whether `x` runs, when `x` is a branch or the right side of `&&` or `||`. */
    const guardOf = (x: FlowNode): FlowNode | undefined => {
        const p = x.parent!;
        return p.type === "LogicalExpression" && x.key === "right" ? kid(p, "left")
            : (p.type === "IfStatement" || p.type === "ConditionalExpression") && x.key !== "test" ? kid(p, "test")
            : undefined; // prettier-ignore
    };
    /** Whether the code around `n`, up to its function, lets it run when `given` runs; undefined when that isn't known. */
    const runs = (n: FlowNode, e?: Env, given?: FlowNode): boolean | undefined => {
        let sure: boolean | undefined = true;
        for (let x = n; x.parent && !isFn(x.parent); x = x.parent) {
            const p = x.parent;
            // the other branch than the one `given` is in
            if (
                given &&
                /^(?:If|Conditional)/.test(p.type) &&
                x.key !== "test" &&
                within(given, p) &&
                !within(given, x)
            )
                if (!within(given, kid(p, "test")!)) return false;
            // `if (id) return a(); return b();`
            if (p.type === "BlockStatement" && x.key === "body" && !given)
                for (const s of kids(p, "body").slice(0, x.idx))
                    if (s.type === "IfStatement" && exits(kid(s, "consequent")) && holds(kid(s, "test"), e))
                        return false;
            const test = guardOf(x);
            if (!test || (given && within(given, x))) continue;
            const t = holds(test, e);
            if (t === undefined) sure = undefined;
            else if (t === (x.key === "alternate" || (p.type === "LogicalExpression" && p.operator === "||")))
                return false;
        }
        return sure;
    };

    /** Whether `n` is in a loop or a switch case: it runs any number of times. Not the generator runtime's `for (;;) switch`. */
    const repeats = (n: FlowNode, top?: FlowNode): boolean => {
        for (let x = n; x.parent && x.parent !== top && !isFn(x.parent); x = x.parent) {
            const p = x.parent;
            if (
                /^(?:For(?:In|Of)|While|DoWhile)Statement$/.test(p.type) ||
                (p.type === "ForStatement" && kid(p, "test"))
            )
                return true;
            if (p.type === "SwitchStatement" && kid(p, "discriminant")?.type !== "AssignmentExpression") return true;
        }
        return false;
    };
    const stepsMemo = new Map<FlowNode, boolean>();
    const inSteps = (d: FlowNode, ws: FlowNode[]): boolean => {
        if (!stepsMemo.has(d)) {
            const reads = (x: FlowNode): boolean =>
                (x.type === "Identifier" && x.decl === d) || (!isFn(x) && x.kids.some(reads));
            stepsMemo.set(d, ws.some((w) => w.operator === "+=" || (w.operator === "=" && reads(kid(w, "right")!)))); // prettier-ignore
        }
        return stepsMemo.get(d)!;
    };
    const underTest = (ws: FlowNode[]): boolean =>
        assumed.size > 0 && ws.some((w) => [...assumed.keys()].some((t) => within(w, t.parent!)));
    /**
     * What a variable built up in steps (`u += x`, `u = f(u)`) or set under a test that is being tried holds where `n`
     * reads it: the writes before `n`, last first, up to one that surely ran. `u = "/a"; if (id) u += "/" + id; u += ".json"` is `/a.json` or `/a/<id>.json`, never `/a`.
     */
    const builtUp = (n: FlowNode, e?: Env, d = n.decl, end = n.start): Val[] | undefined => {
        const inLoop = boundTo(d, e);
        const ws = (d && varWrites.get(d)) ?? [];
        const param = d?.key === "params"; // `path = "/v2/" + path` is no longer what was passed
        if (
            !d ||
            !ws.length ||
            !(param || (d.parent?.type === "VariableDeclarator" && (inSteps(d, ws) || underTest(ws))))
        )
            return undefined;
        const fn = enclosingFn(n);
        if (ws.some((w) => enclosingFn(w) !== fn)) return undefined;
        const out: Val[] = [];
        // `if (v) u += "a"; else u += "b";`: one of them ran. Where the outermost such `if` around `w` starts.
        const branches = (w: FlowNode, top?: FlowNode): FlowNode | undefined => {
            let at: FlowNode | undefined = w;
            for (let x = w; x !== top && x.parent && !isFn(x.parent); x = x.parent) {
                const p = x.parent;
                if (p.type === "LogicalExpression" && x.key === "right") return undefined;
                if (!/^(?:If|Conditional)/.test(p.type) || x.key === "test") continue;
                const other = kid(p, x.key === "alternate" ? "consequent" : "alternate");
                if (!other || !ws.some((y) => within(y, other) && branches(y, other))) return undefined;
                at = p;
            }
            return at;
        };
        let floor = 0;
        const replaced: FlowNode[] = []; // `if (a) { t = f(t); t = g(t); }`: when the block ran, its last write counts
        // by where they end: `s = (s = f(s)) || g()` finishes with the outer one
        const before = ws.filter((x) => x.end <= end && (!inLoop || within(x, inLoop.loop)));
        for (const w of before.sort((a, b) => b.end - a.end || a.start - b.start)) {
            if (w.end <= floor) return uniqBy(out);
            if (replaced.some((b) => within(w, b))) continue;
            const ran = runs(w, e, n);
            if (ran === false) continue;
            const again = repeats(w, inLoop?.loop);
            const all = again && !inLoop ? folded(w, n, d, e) : undefined;
            if (all) return uniqBy([...out, ...all]);
            if (ran === undefined && !again) {
                floor = Math.max(floor, branches(w)?.start ?? 0);
                let block = w;
                while (block.parent && !isFn(block.parent) && !guardOf(block)) block = block.parent;
                replaced.push(block);
            }
            out.push(...ev(w, e));
            if (ran && !again) return uniqBy(out);
        }
        if (floor) return uniqBy(out);
        out.push(...(inLoop?.vs ?? (param ? evalDecl(d, e, true) : ev(kid(d.parent, "init"), e))));
        return out.length ? uniqBy(out) : undefined;
    };
    /** `for (const x of xs) u = join(u, x)` over a known list: `u` after the loop around its write `w`, item by item. */
    const folded = (w: FlowNode, n: FlowNode, d: FlowNode, e?: Env): Val[] | undefined => {
        let loop: FlowNode | undefined;
        for (let x = w.parent; x && !isFn(x) && !within(n, x); x = x.parent)
            if (/^(?:For|While|DoWhile)/.test(x.type)) loop = x;
        const body = loop?.type === "ForOfStatement" ? kid(loop, "body") : undefined;
        const left = kid(loop, "left");
        const item = left?.type === "VariableDeclaration" ? kid(kids(left, "declarations")[0], "id") : undefined;
        if (!loop || !body || item?.type !== "Identifier") return undefined;
        const xs = ev(kid(loop, "right"), e);
        const items = xs.length === 1 && xs[0].k === "list" ? xs[0].items : undefined;
        if (!items || items.length > 8) return undefined; // shortcut: rest parameters and what's made from them, extend to array literals when seen
        let now = builtUp(loop, e, d);
        for (const vs of items) {
            if (!now) break;
            const vars = new Map(following).set(d, { vs: now, loop, e }).set(item, { vs, loop, e });
            now = assuming(assumed, () => builtUp(loop, e, d, body.end), vars);
        }
        return now;
    };

    // ---- properties ------------------------------------------------------------------------------------------------
    /** The constructors that `new X(...)` runs. */
    const madeWith = (n: FlowNode): FlowNode[] =>
        ev(kid(n, "callee")).flatMap((v) => (v.k === "cls" || v.k === "fn" ? (ctorOf(v.node) ?? []) : []));
    const aliasMemo = new Map<FlowNode, Set<FlowNode>>();
    /** Expressions that may be the object, function or class created at `made`: where it flows, calls included. */
    const aliases = (made: FlowNode): Set<FlowNode> => {
        if (aliasMemo.has(made)) return aliasMemo.get(made)!;
        const seen = new Set([made]);
        const id = /Declaration$/.test(made.type) ? kid(made, "id") : undefined;
        if (id) seen.add(id);
        for (const x of seen) {
            if (seen.size > 2000) break;
            for (const y of reached(x)) seen.add(y);
            if (x.key === "arguments" && /^(?:Call|New)Expression$/.test(x.parent?.type ?? ""))
                for (const f of x.parent!.type === "CallExpression" ? x.parent!.callees : madeWith(x.parent!)) {
                    const p = kids(f, "params")[x.idx];
                    if (p?.type === "Identifier") seen.add(p);
                }
        }
        aliasMemo.set(made, seen);
        return seen;
    };
    const instanceMemo = new Map<FlowNode, Set<FlowNode>>();
    /** Expressions that may be an instance of `cls`, or its prototype. */
    const instances = (cls: FlowNode): Set<FlowNode> => {
        if (!instanceMemo.has(cls)) {
            instanceMemo.set(cls, new Set());
            const protos = [...aliases(cls)].flatMap((x) =>
                x.key === "object" && x.parent?.type === "MemberExpression" && keyName(x.parent) === "prototype"
                    ? [x.parent]
                    : []
            );
            instanceMemo.set(cls, new Set([...newsOf(cls), ...protos].flatMap((n) => [...aliases(n)])));
        }
        return instanceMemo.get(cls)!;
    };
    /** Values assigned to `<v>.key` anywhere outside a class. */
    const written = (v: Val, key: string): Val[] => {
        const ws = (memberWrites.get(key) ?? []).filter((w) => w.obj.type !== "ThisExpression");
        if (!ws.length) return [];
        const same = v.k === "inst" ? v.cls && instances(v.cls) : "node" in v && v.node && aliases(v.node);
        if (!same) return [];
        const e = "env" in v ? v.env : undefined;
        const at = ws.filter((w) => same.has(w.obj)).map((w) => ({ w, runs: runs(w.n, e) }));
        const vs = at.filter((x) => x.runs !== false).flatMap((x) => ev(x.w.rhs, e));
        // `if (body) opts.method = "POST"`: it may also be unset
        return vs.length && at.every((x) => !x.runs) ? [...vs, NIL] : vs;
    };
    const member = (m: FlowNode, key: string, e?: Env): Val[] | undefined => {
        if (keyName(m) !== key) return undefined;
        if (isFn(m))
            return m.kind === "get" ? apply({ node: m, env: e }, () => undefined, e) : [{ k: "fn", node: m, env: e }];
        return ev(kid(m, "value"), e);
    };
    /** What `v.key` may be; empty when `v` is known not to have it. */
    const prop = (v: Val, key: string, depth = 0, seen: Map<unknown, Val[]> = new Map()): Val[] => {
        if (depth > 12) return [];
        if (v.k === "merge" && v.omit?.has(key)) return [NIL];
        if (stack === 0 && depth === 0) steps = 0;
        const nests =
            v.k === "merge" || (v.k === "obj" && kids(v.node, "properties").some((p) => p.type === "SpreadElement"));
        if (!nests) return propOf(v, key, depth, seen);
        // these nest (a reducer's state holds its earlier states): each is looked into once, and counts as work
        const id = v.k === "obj" ? `${v.node.id}|${v.env?.id ?? 0}` : v;
        const known = seen.get(id);
        if (known) return known;
        if (++steps > STEPS_PER_VALUE) {
            cut();
            return [{ k: "unk", label: `MemberExpression -> ${key}` }];
        }
        seen.set(id, []);
        const got = propOf(v, key, depth, seen);
        seen.set(id, got);
        return got;
    };
    const propOf = (v: Val, key: string, depth: number, seen: Map<unknown, Val[]>): Val[] => {
        switch (v.k) {
            case "obj": {
                const ps = kids(v.node, "properties");
                let vague: Val | undefined;
                for (let i = ps.length - 1; i >= 0; i--) {
                    if (ps[i].type === "SpreadElement") {
                        const src = kid(ps[i], "argument")!;
                        const vs = ev(src, v.env);
                        const got = vs.flatMap((x) => (x.k === "unk" ? [] : prop(x, key, depth + 1, seen)));
                        if (got.length)
                            return uniqBy(
                                vs.some((x) => x.k === "unk")
                                    ? [...got, ...propRest(ps, i, key, v.env, depth, seen)]
                                    : got
                            );
                        if (vs.some((x) => x.k === "unk"))
                            vague ??= {
                                k: "unk",
                                label: `MemberExpression -> ${labelOf(src)}.${key}`,
                                who: vs.flatMap((x) => (x.k === "unk" && x.who ? [x.who] : []))[0],
                            };
                        continue;
                    }
                    const got = member(ps[i], key, v.env);
                    if (got) return uniqBy([...got, ...written(v, key)]);
                }
                const w = written(v, key);
                return w.length ? w : vague ? [vague] : [];
            }
            case "merge": {
                let vague: Val[] = [];
                for (let i = v.layers.length - 1; i >= 0; i--) {
                    const got = uniqBy(v.layers[i].flatMap((x) => prop(x, key, depth + 1, seen)));
                    const sure = got.filter((x) => x.k !== "unk" && x.k !== "nil");
                    if (sure.length) return sure;
                    // `{path: "/a", ...opts}`: a caller's options can have it
                    for (const x of v.layers[i]) if (x.k === "unk" && x.who) need.add(x.who);
                    if (!vague.length) vague = got;
                }
                return vague;
            }
            case "rec": {
                const own = v.props.get(key) ?? [];
                // while the writes to a URL are applied one by one, it has what the last of them gave
                return v.node && !pathNow.has(v.node) ? uniqBy([...own, ...written(v, key)]) : own;
            }
            case "arr": {
                if (!/^\d+$/.test(key)) return [];
                const el = kids(v.node, "elements").find((x) => x.idx === Number(key));
                return el && el.type !== "SpreadElement" ? ev(el, v.env) : [];
            }
            case "list":
                return /^\d+$/.test(key) ? (v.items[Number(key)] ?? []) : [];
            case "cls": {
                if (key === "prototype") return [{ k: "inst", cls: v.node }];
                for (const m of kids(kid(v.node, "body"), "body")) {
                    const got = m.isStatic ? member(m, key, v.env) : undefined;
                    if (got) return got;
                }
                return written(v, key);
            }
            case "fn": {
                if (key === "prototype") return [{ k: "inst", cls: v.node }];
                const own = written(v, key);
                const m = own.length ? undefined : compiledMethod(v.node, key, 2);
                return m ? [{ k: "fn", node: m }] : own;
            }
            case "inst": {
                const got = v.cls ? field(v, key, depth) : [];
                if (key !== "value" || got.some((x) => x.k !== "nil" && x.k !== "unk")) return got;
                // `new ComputedRefImpl(() => x).value`: what the getter it was made with gives
                const by = v.node && kids(v.node, "arguments")[0];
                const fns = by ? ev(by, v.env).filter((x) => x.k === "fn") : [];
                const vs = fns.flatMap((f) => (f.k === "fn" ? apply(f, () => undefined, v.env) : []));
                return vs.length ? vs : got;
            }
            case "client":
                return key === "defaults" ? v.config : [];
            case "unk": {
                if (v.glob !== undefined) {
                    const path = GLOBAL_OBJECTS.has(v.glob) ? key : `${v.glob}.${key}`;
                    const set = GLOBAL_OBJECTS.has(v.glob)
                        ? (memberWrites.get(key) ?? []).filter(
                              (w) => w.obj.type === "Identifier" && !w.obj.decl && GLOBAL_OBJECTS.has(w.obj.name ?? "")
                          )
                        : [];
                    if (set.length && !/^(?:fetch|location|XMLHttpRequest)$/.test(key))
                        return uniqBy(set.flatMap((w) => ev(w.rhs)));
                    return [{ k: "unk", label: `MemberExpression -> ${v.glob}.${key}`, glob: path }];
                }
                // `.value` of a signal/ref made by a call that isn't resolved: `ref(x).value`, `computed(() => x).value`,
                // but not of something looked up by name: `form.querySelector("#email").value`
                const by = v.call && kid(v.call, "callee");
                if (key === "value" && v.call && (by?.type !== "MemberExpression" || SIGNAL.test(keyName(by) ?? ""))) {
                    const a = kids(v.call, "arguments")[0];
                    if (a) {
                        const vs = isFn(a) ? returnsOf(a).flatMap((r) => ev(r, v.env)) : ev(a, v.env);
                        const sure = vs.filter((x) => x.k !== "unk" && x.k !== "nil");
                        if (sure.length) return sure;
                    }
                }
                return [];
            }
            default:
                return [];
        }
    };
    /** `key` in the properties before index `end` of an object literal, for a spread that may not define it. */
    const propRest = (
        ps: FlowNode[],
        end: number,
        key: string,
        e: Env | undefined,
        depth: number,
        seen: Map<unknown, Val[]>
    ): Val[] => {
        for (let i = end - 1; i >= 0; i--) {
            const got =
                ps[i].type === "SpreadElement"
                    ? ev(kid(ps[i], "argument"), e).flatMap((x) => (x.k === "unk" ? [] : prop(x, key, depth + 1, seen)))
                    : (member(ps[i], key, e) ?? []);
            if (got.length) return got;
        }
        return [];
    };
    /** The method `key` in Babel's `createClass(C, [{key, value: function () {}}], [statics])`: argument 1 or 2. */
    const compiledMethod = (cls: FlowNode, key: string, list: 1 | 2): FlowNode | undefined => {
        if (!compiled) {
            compiled = new Map();
            for (const f of definedAs.get("value") ?? []) {
                const o = f.parent?.type === "ObjectProperty" ? f.parent.parent! : undefined;
                if (o?.parent?.type !== "ArrayExpression" || o.parent.key !== "arguments") continue;
                const named = kids(o, "properties").find((q) => keyName(q) === "key");
                const owner = named && ownerOf(f);
                if (!owner) continue;
                if (!compiled.has(owner)) compiled.set(owner, new Map());
                for (const k of texts(ev(kid(named, "value")))) compiled.get(owner)!.set(`${o.parent.idx} ${k}`, f);
            }
        }
        return compiled.get(cls)?.get(`${list} ${key}`);
    };
    let compiled: Map<FlowNode, Map<string, FlowNode>> | undefined; // class -> "<list> <key>" -> method
    /** `this.key` of an instance: fields, methods, accessors, `this.key = v` anywhere in the class, then the superclass. */
    const field = (v: Val & { k: "inst" }, key: string, depth: number): Val[] => {
        const cls = v.cls!;
        const ctor = ctorOf(cls);
        // The constructor's activation, when the `new` that made this instance is known.
        const made = v.node && ctor ? env(ctor, argsOf(v.node, v.env), undefined, () => [v]) : v.env;
        const out: Val[] = [];
        if (!isFn(cls))
            for (const m of kids(kid(cls, "body"), "body")) {
                if (m.isStatic || keyName(m) !== key) continue;
                if (isFn(m))
                    return m.kind === "get"
                        ? apply(
                              { node: m },
                              () => undefined,
                              made,
                              () => [v]
                          )
                        : m.kind === "set"
                          ? []
                          : [{ k: "fn", node: m }];
                out.push(...ev(kid(m, "value"), made));
            }
        indexThis();
        for (const rhs of thisWrites.get(cls)?.get(key) ?? []) out.push(...ev(rhs, made));
        const sure = out.filter((x) => x.k !== "nil");
        if (sure.length) return uniqBy(sure);
        if (isFn(cls)) {
            // C.prototype.key = f, C.prototype = {key: f}, createClass(C, [{key, value}])
            const proto = written({ k: "inst", cls }, key);
            if (proto.length) return proto;
            const m = compiledMethod(cls, key, 1);
            if (m) return [{ k: "fn", node: m }];
        } else {
            const w = written(v, key);
            if (w.length) return w;
        }
        // superclass, with the arguments of this constructor's super(...) call
        const sup = kid(cls, "superClass");
        if (sup)
            for (const s of ev(sup))
                if ((s.k === "cls" || s.k === "fn") && s.node !== cls) {
                    const call = ctor && superCall(ctor);
                    const sctor = ctorOf(s.node);
                    // without a constructor of its own, a class passes the arguments of `new` on; its node stands in for it
                    const passed: Env["arg"] = (i) => {
                        const frame = made?.fn === cls ? made : frameOf(cls);
                        if (!frame) open.add(cls);
                        return frame ? frame.arg(i) : [{ k: "unk", label: "var value", who: cls }];
                    };
                    const args = call ? argsOf(call, made) : v.node ? argsOf(v.node, v.env) : ctor ? undefined : passed;
                    const up = env(sctor ?? s.node, args ?? (() => undefined), undefined, () => [v]);
                    const got = field({ k: "inst", cls: s.node, env: up }, key, depth + 1);
                    if (got.length) return got;
                }
        return out;
    };
    const superCall = (ctor: FlowNode): FlowNode | undefined => {
        const todo = [ctor];
        while (todo.length) {
            const x = todo.pop()!;
            if (x.type === "CallExpression" && kid(x, "callee")?.type === "Super") return x;
            todo.push(...x.kids);
        }
        return undefined;
    };
    /** `list = [...list, x]`, `state = {...state, k: v}`: a literal spread into itself is looked into once. */
    const again = (v: { node: FlowNode; env?: Env }, seen: Set<string>): boolean => {
        const id = `${v.node.id}|${v.env?.id ?? 0}`;
        return seen.size === seen.add(id).size;
    };
    /** What is pushed onto the array `v` made: `const l = []; l.push(a); if (b) l.push(c);`. */
    const pushed = (v: { node: FlowNode; env?: Env }): FlowNode[] =>
        [...reached(v.node)]
            .flatMap((x) => {
                const m = x.key === "object" && x.parent?.type === "MemberExpression" ? x.parent : undefined;
                const c = m?.key === "callee" && /^(?:push|unshift)$/.test(keyName(m) ?? "") ? m.parent : undefined;
                return c && c.file === v.node.file ? [c] : [];
            })
            .slice(0, MAX_VALUES)
            .filter((c) => runs(c, v.env) !== false)
            .flatMap((c) => kids(c, "arguments"));
    /** The elements of an array value. */
    const elements = (v: Val, seen: Set<string> = new Set()): Val[] => {
        if (v.k === "arr" && again(v, seen)) return [];
        if (v.k === "arr")
            return uniqBy(
                [...kids(v.node, "elements"), ...pushed(v)].flatMap((x) =>
                    x.type === "SpreadElement"
                        ? ev(kid(x, "argument"), v.env).flatMap((y) => elements(y, seen))
                        : ev(x, v.env)
                )
            );
        return v.k === "list" ? uniqBy(v.items.flat()) : [];
    };
    /** The own keys of an object value, in order; undefined when they aren't all known. */
    const entries = (v: Val, seen: Set<string> = new Set()): [string, Val[]][] => {
        if (v.k === "obj" && again(v, seen)) return [];
        if (v.k === "obj")
            return kids(v.node, "properties").flatMap((p): [string, Val[]][] => {
                if (p.type === "SpreadElement") return ev(kid(p, "argument"), v.env).flatMap((x) => entries(x, seen));
                const key = keyName(p);
                return key === undefined ? [] : [[key, member(p, key, v.env) ?? []]];
            });
        if (v.k === "rec") return [...v.props];
        if (v.k === "merge") {
            const m = new Map<string, Val[]>();
            for (const l of v.layers)
                for (const x of l.slice(0, 1)) for (const [k, y] of entries(x, seen)) if (!v.omit?.has(k)) m.set(k, y);
            return [...m];
        }
        return [];
    };

    // ---- names -----------------------------------------------------------------------------------------------------
    /** `omit`: the names taken out before the rest in `const {a, b, ...d} = x`. */
    type Slot = { root: FlowNode; steps: string[]; rest: boolean; omit?: Set<string> };
    /** Climbs from a declared name to the pattern's root (a declarator, assignment, parameter or for-of) and the path to it. */
    const slotOf = (d: FlowNode): Slot | undefined => {
        const steps: string[] = [];
        let n = d;
        let rest = false;
        let omit: Set<string> | undefined;
        for (let i = 0; i < 24; i++) {
            const p = n.parent;
            if (!p) return undefined;
            if (p.type === "ArrayPattern") {
                if (!rest) steps.unshift(String(n.idx));
            } else if (p.type === "ObjectProperty" && n.key === "value") {
                const k = keyName(p);
                if (k === undefined) return undefined;
                steps.unshift(k);
            } else if (p.type === "RestElement") {
                if (p.parent?.type === "ObjectPattern")
                    omit = new Set(kids(p.parent, "properties").flatMap((x) => keyName(x) ?? []));
                else rest = true;
            } else if (
                p.type !== "ObjectPattern" &&
                !(p.type === "AssignmentPattern" && n.key === "left") &&
                p.type !== "TSParameterProperty"
            )
                return { root: n, steps, rest, omit };
            n = p;
        }
        return undefined;
    };
    const project = (from: Val[], { steps, omit }: Slot): Val[] => {
        const vs = steps.reduce<Val[]>((acc, s) => uniqBy(acc.flatMap((v) => prop(v, s))), from);
        return omit ? without(vs, omit) : vs;
    };
    const without = (vs: Val[], omit: Set<string>): Val[] =>
        vs.map((v) => (v.k === "nil" || v.k === "unk" ? v : { k: "merge", layers: [[v]], omit }));

    /** The arguments a callback gets from the call it's passed to, where that's known without a caller. */
    const callbackArg = (fn: FlowNode, i: number, e?: Env): Val[] => {
        const c = fn.parent;
        const f = c?.type === "CallExpression" && fn.key === "arguments" && fn.idx === 0 ? kid(c, "callee") : undefined;
        const key = f?.type === "MemberExpression" ? keyName(f) : undefined;
        if (!key || i !== (key.startsWith("reduce") ? 1 : 0)) return [];
        const recv = () => ev(kid(f, "object"), e);
        if (ELEMENT_CB.test(key) || key === "reduce" || key === "reduceRight")
            return uniqBy(recv().flatMap((x) => elements(x)));
        if (key === "then") return recv().filter((v) => v.k !== "unk");
        return [];
    };
    /** `(...xs)`: the arguments from the `i`th on. */
    const restOf = (frame: Env, i: number): Val[] | undefined => {
        const items: Val[][] = [];
        for (let a = frame.arg(i); a && items.length < 16; a = frame.arg(i + items.length)) items.push(a);
        return items.length ? [{ k: "list", items }] : undefined;
    };
    const evalDecl = (d: FlowNode, e?: Env, first = false): Val[] => {
        const p = d.parent;
        if (p && d.key === "id") {
            if (isFn(p)) return [{ k: "fn", node: p, env: e }];
            if (/^Class/.test(p.type)) return [{ k: "cls", node: p, env: e }];
        }
        const slot = slotOf(d);
        const root = slot?.root;
        const at = root?.parent;
        const out: Val[] = [];
        if (slot && root && at && isFn(at) && root.key === "params") {
            const frame = frameOf(at, e);
            const got = slot.rest && !slot.steps.length ? frame && restOf(frame, root.idx) : frame?.arg(root.idx);
            if (frame) {
                if (got) {
                    const vs = project(got, slot);
                    const sure = vs.filter((v) => v.k !== "nil");
                    if (sure.length) return sure;
                    // the caller's value is there but its property isn't known
                    if (got.some((v) => v.k === "unk") && !defaultOf(d).length) return [unknown(d, e, got)];
                }
            } else {
                const cb = project(callbackArg(at, root.idx, e), slot);
                if (cb.length) return cb;
                open.add(at);
                out.push({ ...(unknown(d) as Val & { k: "unk" }), who: at });
            }
            const dflt = defaultOf(d).flatMap((x) => ev(x, e));
            // other writes to the parameter
            for (const s of first ? [] : d.from)
                if (s.type === "AssignmentExpression" || s.type === "UpdateExpression") out.push(...ev(s, e));
            const all = [...dflt, ...out];
            return all.length ? all : frame && (got ?? []).every((v) => v.k === "nil") ? [NIL] : [unknown(d, e, got)];
        }
        if (slot && (slot.steps.length || slot.omit) && at) {
            const init =
                at.type === "VariableDeclarator" ? kid(at, "init")
                : at.type === "AssignmentExpression" ? kid(at, "right")
                : undefined; // prettier-ignore
            if (init) out.push(...project(ev(init, e), slot).filter((v) => v.k !== "nil"));
            if (!out.length) out.push(...defaultOf(d).flatMap((x) => ev(x, e)));
        }
        // for (const x of xs)
        const loop = at?.type === "VariableDeclarator" ? at.parent?.parent : at;
        if (slot && loop?.type === "ForOfStatement" && !(at?.type === "VariableDeclarator" && kid(at, "init")))
            out.push(
                ...project(
                    ev(kid(loop, "right"), e).flatMap((x) => elements(x)),
                    slot
                )
            );
        // What was taken from the initializer has the arguments of the call in it (`[url, opts] = this.prepare(p, o)`), the
        // graph's edges from inside that function don't: only later assignments add to it.
        const later = (x: FlowNode) => x.type === "AssignmentExpression" || x.type === "UpdateExpression";
        const assigned = evAll(out.length ? d.from.filter(later) : d.from, e);
        // `let u;` / `u = null` first, a value later
        const sure = assigned.filter((v) => v.k !== "nil");
        out.push(...(sure.length ? sure : assigned));
        return out.length ? out : [unknown(d)];
    };
    const defaultOf = (d: FlowNode): FlowNode[] => {
        const p = d.parent;
        const r = p?.type === "AssignmentPattern" && d.key === "left" ? kid(p, "right") : undefined;
        return r ? [r] : [];
    };

    // ---- React ------------------------------------------------------------------------------------------------------
    const calleeName = (call: FlowNode): string | undefined => {
        let c = kid(call, "callee");
        while (c?.type === "SequenceExpression") c = last(kids(c, "expressions"));
        return c?.type === "Identifier"
            ? (c.name ?? undefined)
            : c?.type === "MemberExpression"
              ? keyName(c)
              : undefined;
    };
    /** Nodes `n`'s value reaches by plain flow, `n` included. */
    const reached = (n: FlowNode, max = 400): Set<FlowNode> => {
        const seen = new Set([n]);
        for (const x of seen) {
            if (seen.size > max) break;
            // through a value-preserving expression only: not `"a" + x`, not a template, not `x` read off an object
            for (const t of x.to)
                if (!/^(?:BinaryExpression|TemplateLiteral|UnaryExpression|CallExpression)$/.test(t.type)) seen.add(t);
        }
        return seen;
    };
    const callsOf = (n: FlowNode): FlowNode[] =>
        [...reached(n)].flatMap((x) => (x.key === "callee" && x.parent?.type === "CallExpression" ? [x.parent] : []));
    /** Values passed to the setter of a useState call: `[s, set] = useState()` or `d = slicedToArray(useState(), 2), set = d[1]`. */
    const setterWrites = (call: FlowNode): Val[] => {
        const src = call.parent?.type === "CallExpression" && call.key === "arguments" ? call.parent : call;
        const setters: FlowNode[] = [];
        const pat = kid(src.parent, "id");
        if (src.parent?.type === "VariableDeclarator" && pat?.type === "ArrayPattern") {
            const s = kids(pat, "elements").find((x) => x.idx === 1);
            if (s) setters.push(s);
        }
        for (const x of reached(src))
            if (x.key === "object" && x.parent?.type === "MemberExpression" && keyName(x.parent) === "1")
                setters.push(x.parent);
        return setters.flatMap(callsOf).flatMap((c) => {
            const a = kids(c, "arguments")[0];
            return a && isFn(a) ? returnsOf(a).flatMap((r) => ev(r)) : ev(a);
        });
    };
    const contextValues = (arg: FlowNode, e?: Env): Val[] => {
        const makers = new Set<FlowNode>();
        const todo = [arg];
        const seen = new Set(todo);
        while (todo.length && seen.size < 200) {
            const x = todo.pop()!;
            if (x.type === "CallExpression" && calleeName(x) === "createContext") makers.add(x);
            else
                for (const y of x.from) {
                    if (!seen.has(y)) todo.push(y);
                    seen.add(y);
                }
        }
        const out: Val[] = [];
        for (const m of makers) {
            const before = out.length;
            for (const x of reached(m)) {
                const el =
                    x.parent?.type === "MemberExpression" && x.key === "object" && keyName(x.parent) === "Provider"
                        ? x.parent
                        : x;
                if (el.parent?.type !== "CallExpression" || el.key !== "arguments" || el.idx !== 0) continue;
                const props = kids(el.parent, "arguments")[1];
                if (props) out.push(...ev(props, e).flatMap((p) => prop(p, "value")));
            }
            if (out.length === before) out.push(...ev(kids(m, "arguments")[0], e));
        }
        return out;
    };
    const hook = (call: FlowNode, e?: Env): Val[] | undefined => {
        const name = calleeName(call);
        if (!name?.startsWith("use")) return undefined;
        const args = kids(call, "arguments");
        const run = (a: FlowNode | undefined): Val[] =>
            a && isFn(a) ? returnsOf(a).flatMap((r) => ev(r, e)) : ev(a, e);
        switch (name) {
            case "useState": {
                return [
                    {
                        k: "list",
                        items: [
                            args[0]
                                ? uniqBy(
                                      [...run(args[0]), ...setterWrites(call)].filter(
                                          (v, _, all) => v.k !== "nil" || all.length === 1
                                      )
                                  )
                                : setterWrites(call),
                            [],
                        ],
                    },
                ];
            }
            case "useReducer":
                return [{ k: "list", items: [ev(args[1], e), []] }];
            case "useRef":
                return [{ k: "rec", props: new Map([["current", ev(args[0], e)]]), node: call }];
            case "useMemo":
                return run(args[0]);
            case "useCallback":
            case "useDeferredValue":
                return ev(args[0], e);
            case "useContext": {
                const vs = args[0] ? contextValues(args[0], e) : [];
                return vs.length ? vs : undefined;
            }
        }
        return undefined;
    };

    // ---- calls -----------------------------------------------------------------------------------------------------
    const joinUrl = (path: string, base: string): string => {
        if (/^(?:(?:[a-z][\w+.-]*:)?\/\/|\uE000[^\uE001\uE002]*\.origin(?:\uE002\d+)?\uE001)/i.test(path) || !base)
            return path;
        const origin = splitUrl(base)[0];
        if (path.startsWith("/")) return origin + path;
        if (origin && path.startsWith(origin)) return path; // resolved against this base before
        // may be absolute itself, more likely so with the page as its base
        if (path.startsWith(OPEN) && /^\uE000[^\uE001]*(?:location|document|import\.meta)/.test(base)) return path;
        const dir = base
            .slice(origin.length)
            .replace(/[?#][^]*$/, "")
            .replace(/[^/]*$/, "");
        return `${origin}${dir.startsWith("/") || !origin ? dir : "/"}${path}`;
    };
    /** `key=value&…` for `new URLSearchParams(x)` / an axios `params` object. */
    const queryOf = (vs: Val[]): string => {
        for (const v of vs) {
            if (v.k === "str") return v.s.replace(/^\?/, "");
            const es =
                v.k === "arr" || v.k === "list"
                    ? elements(v).map((p): [string, Val[]] => [texts(prop(p, "0"))[0] ?? "", prop(p, "1")])
                    : entries(v);
            const s = es
                .filter(([k]) => k)
                .map(([k, x]) => `${k}=${x[0] ? textOf(x[0]) : hole(`var ${k}`)}`)
                .join("&");
            if (s) return s;
        }
        return "";
    };
    /** `f.append(k, v)` / `.set(k, v)` / `.append` chains on the object `n` creates (FormData, URLSearchParams, Headers). */
    const appended = (n: FlowNode, e?: Env): [string, Val[]][] => {
        const out: [string, Val[]][] = [];
        for (const x of [...reached(n)].sort((a, b) => a.start - b.start)) {
            const m = x.key === "object" && x.parent?.type === "MemberExpression" ? x.parent : undefined;
            const c = m?.key === "callee" && m.parent?.type === "CallExpression" ? m.parent : undefined;
            if (!c || !/^(?:append|set)$/.test(keyName(m!) ?? "")) continue;
            const [k, v] = kids(c, "arguments");
            for (const name of texts(ev(k, e)).slice(0, 4)) out.push([name, ev(v, e)]);
        }
        return out;
    };
    /** The path before the query. An unknown `u.search` or `u.hash` has no `?` or `#` to see, but is never path. */
    const pathOf = (rest: string): string =>
        rest.replace(/(?:[?#]|\uE000[^\uE001\uE002]*\.(?:search|hash)(?:\uE002\d+)?\uE001)[^]*$/, "");
    /** The origin of a URL and what follows. An unknown base before a path stands where the origin would. */
    const splitUrl = (href: string): [string, string] => {
        const [, whole, label, owner = ""] = /^(\uE000([^\uE001\uE002]*)(\uE002\d+)?\uE001)$/.exec(href) ?? [];
        if (whole) return [whole, `\uE000${label}.pathname${owner}\uE001`]; // all of it is unknown
        const [, origin = "", rest = ""] =
            /^((?:[a-z][\w+.-]*:|\uE000[^\uE001\uE002]*protocol(?:\uE002\d+)?\uE001:?)?\/\/[^/?#]*|\uE000[^\uE001]*\uE001(?=[/\uE000]))?([\s\S]*)$/i.exec(
                href
            ) ?? [];
        return [origin, rest];
    };
    const urlRecord = (href: string, node: FlowNode, env?: Env): Val => {
        reads(env);
        const [origin, rest] = splitUrl(href);
        return {
            k: "rec",
            node,
            env,
            props: new Map<string, Val[]>([
                ["href", [str(href)]],
                ["origin", [str(origin)]],
                ["protocol", [str(/^[a-z][\w+.-]*:/i.exec(origin)?.[0] ?? hole("var protocol"))]],
                ["pathname", [str(pathNow.get(node) ?? pathOf(rest))]],
                ["search", [str(/\?[^#]*/.exec(rest)?.[0] ?? "")]],
                ["hash", [str(/#[^]*/.exec(rest)?.[0] ?? "")]],
            ]),
        };
    };
    const withAppended = (url: Val & { k: "rec" }): string => {
        const e = url.env; // where it was made: the parameters are appended there
        let href = textOf(url);
        const uses = [...reached(url.node!)].sort((a, b) => a.start - b.start);
        // u.pathname = "/x", u.search = "a=1"
        const isPath = (x: FlowNode | undefined) =>
            keyName(x ?? url.node!) === "pathname" && uses.includes(kid(x, "object")!);
        // `if (u.pathname === "" || u.pathname === "/") u.pathname = "/x"; else u.pathname += "/x"`
        const pathIs = (t: FlowNode | undefined, path: string): boolean | undefined => {
            const [l, r] = [kid(t, "left"), kid(t, "right")];
            if (t?.type === "LogicalExpression") {
                const [a, b] = [pathIs(l, path), pathIs(r, path)];
                return a === undefined || b === undefined ? undefined : t.operator === "||" ? a || b : a && b;
            }
            // an unknown path is taken to be more than "/", without a slash at its end
            const f = t?.type === "CallExpression" ? kid(t, "callee") : undefined;
            if (f?.type === "MemberExpression" && keyName(f) === "endsWith" && isPath(kid(f, "object"))) {
                const end = literalString(ev(kids(t, "arguments")[0]));
                return end === undefined ? undefined : path.endsWith(end);
            }
            const to = isPath(l) ? constant(r) : isPath(r) ? constant(l) : undefined;
            if (to?.k !== "str" || !/^[!=]==?$/.test(t!.operator ?? "")) return undefined;
            if (!path.replace(HOLES, "") && to.s.length > 1) return undefined;
            return (to.s === path) === t!.operator!.startsWith("=");
        };
        for (const part of ["protocol", "pathname", "search"] as const) {
            const done: [FlowNode, string][] = []; // a write and the URL before it
            for (const x of uses) {
                const w = x.key === "object" && keyName(x.parent!) === part ? x.parent! : undefined;
                const a = w?.key === "left" && /^\+?=$/.test(w.parent?.operator ?? "") ? w.parent! : undefined;
                if (!a || !url.node) continue;
                // `c ? (u.pathname = "/a") : (u.pathname += "/b")`: only one of them runs, taken to be the last
                const other = done.find(([b]) => runs(a, e, b) === false && runs(b, e, a) === false);
                const already = href;
                if (other) href = other[1];
                const old = pathOf(splitUrl(href)[1]);
                const tests = new Map(assumed);
                for (let y = a; y.parent && !isFn(y.parent); y = y.parent) {
                    const [t, known] = [guardOf(y), pathIs(guardOf(y), old)];
                    if (t && known !== undefined) tests.set(t, known);
                }
                const outer = pathNow.get(url.node);
                pathNow.set(url.node, old);
                const tos = assuming(tests, () => (runs(a, e) !== false ? texts(ev(a.operator === "=" ? kid(a, "right") : a, e)) : [])); // prettier-ignore
                if (outer === undefined) pathNow.delete(url.node);
                else pathNow.set(url.node, outer);
                // `u = new URL(r); u.pathname = r.pathname + ".json"`: of all that `r` can be, the one this URL is
                const to = tos.find((t) => old.length > 1 && t.includes(old.replace(/\/$/, ""))) ?? tos[0];
                if (to === undefined) {
                    href = already;
                    continue;
                }
                done.push([a, href]);
                if (part === "protocol") {
                    if (/^https?:?$/.test(to)) href = href.replace(/^[a-z][\w+.-]*:/i, to.replace(/:?$/, ":"));
                    continue;
                }
                const [, base, path, query] =
                    /^((?:[a-z][\w+.-]*:)?\/\/[^/?#]*|\uE000[^\uE001]*\uE001)?([^?#]*)(\?[^#]*)?/i.exec(href)!;
                href =
                    part === "pathname"
                        ? `${base ?? ""}${to.startsWith("/") || to.startsWith(OPEN) ? "" : "/"}${to}${query ?? ""}`
                        : `${base ?? ""}${path}${to && !to.startsWith("?") ? "?" : ""}${to}`;
            }
        }
        // u.searchParams.set(k, v)
        const qs: string[] = [];
        for (const x of uses) {
            const sp =
                x.key === "object" && x.parent?.type === "MemberExpression" && keyName(x.parent) === "searchParams"
                    ? x.parent
                    : undefined;
            const m = sp?.key === "object" ? sp.parent : undefined;
            const c = m?.key === "callee" && m.parent?.type === "CallExpression" ? m.parent : undefined;
            if (c && /^(?:append|set)$/.test(keyName(m!) ?? "") && runs(c, e) !== false) {
                const [k, v] = kids(c, "arguments");
                const names = texts(ev(k, e)).filter((x) => !x.startsWith(OPEN)); // `for (const [k, v] of ...)`
                for (const name of names.slice(0, 4)) qs.push(`${name}=${texts(ev(v, e))[0] ?? ""}`);
            }
            if (m?.key === "left" || sp?.key === "left") continue;
        }
        return qs.length ? href + (href.includes("?") ? "&" : "?") + [...new Set(qs)].join("&") : href;
    };
    const evalNew = (n: FlowNode, e?: Env): Val[] => {
        // Vue's reactive(x): a proxy of `x` has what `x` has
        const callee = kid(n, "callee");
        if (callee?.type === "Identifier" && callee.name === "Proxy" && !callee.decl)
            return ev(kids(n, "arguments")[0], e);
        const args = kids(n, "arguments");
        const out: Val[] = [];
        for (const c of ev(kid(n, "callee"), e)) {
            if (c.k === "cls" || c.k === "fn") {
                const cfg = args[0] ? ev(args[0], e) : [];
                if (cfg.some((v) => v.k !== "unk" && CLIENT_CLASS_KEYS.some((k) => prop(v, k).length)))
                    out.push({ k: "client", config: cfg });
                else out.push({ k: "inst", cls: c.node, node: n, env: e });
            } else if (c.k === "unk" && c.glob) {
                const name = c.glob;
                if (name === "URL") {
                    const bases = args[1] ? texts(ev(args[1], e)) : [""];
                    for (const p of texts(ev(args[0], e)))
                        for (const b of bases) out.push(urlRecord(joinUrl(p, b), n, e));
                } else out.push({ k: "inst", glob: name, node: n, env: e });
            } else out.push(unknown(n, e));
        }
        return out;
    };
    const literalString = (vs: Val[]): string | undefined =>
        vs.length === 1 && vs[0].k === "str" && !vs[0].s.includes(OPEN) ? vs[0].s : undefined;

    /** The ending that a test around `x.slice(0, -1)` asks of `x`: `x.endsWith("/") ? …`, `x[x.length - 1] === "/" && …`. */
    const endingOf = (n: FlowNode): string | undefined => {
        const text = kid(kid(n, "callee"), "object");
        // the same variable, or the same field (`this.url`)
        const same = (x: FlowNode | undefined): boolean =>
            !!x && !!text && (text.decl ? x.decl === text.decl : x.type === text.type && g.code(x) === g.code(text));
        for (let x = n; x.parent && !isFn(x.parent); x = x.parent) {
            const t = x.key === "alternate" || x.parent.operator === "||" ? undefined : guardOf(x);
            const f = t?.type === "CallExpression" ? kid(t, "callee") : undefined;
            if (f && same(kid(f, "object")) && keyName(f) === "endsWith")
                return literalString(ev(kids(t, "arguments")[0]));
            const [l, r] = t && /^===?$/.test(t.operator ?? "") ? [kid(t, "left"), kid(t, "right")] : [];
            const [ch, at] = l?.type === "StringLiteral" ? [l, r] : [r, l];
            if (
                ch?.type === "StringLiteral" &&
                at?.type === "MemberExpression" &&
                at.computed &&
                same(kid(at, "object"))
            )
                return ch.value ?? undefined;
        }
        return undefined;
    };
    /** Methods of strings and arrays, and Object/JSON/Array statics. Undefined when `key` isn't modelled for `recv`. */
    const builtin = (n: FlowNode, recv: Val, key: string, args: FlowNode[], e?: Env): Val[] | undefined => {
        const a = (i: number) => ev(args[i], e);
        if (recv.k === "unk" && recv.glob !== undefined) {
            switch (`${recv.glob}.${key}`) {
                case "Object.assign":
                    return [{ k: "merge", layers: args.map((x) => (x.type === "SpreadElement" ? [] : ev(x, e))) }];
                case "Object.defineProperty": {
                    const name = literalString(a(1));
                    const get = a(2).flatMap((d) => prop(d, "get"));
                    const value = a(2)
                        .flatMap((d) => prop(d, "value"))
                        .concat(get.flatMap((f) => (f.k === "fn" ? apply(f, () => undefined, e) : [])));
                    const own: Val[] =
                        name && value.length ? [{ k: "rec", node: undefined, props: new Map([[name, value]]) }] : [];
                    return [...a(0), ...own];
                }
                case "Object.freeze":
                case "Object.seal":
                case "Promise.resolve":
                case "Array.from":
                case "structuredClone":
                    return a(0);
                case "Object.keys":
                    return a(0).map((v) => ({ k: "list", items: entries(v).map(([k]) => [str(k)]) }));
                case "Object.values":
                    return a(0).map((v) => ({ k: "list", items: entries(v).map(([, x]) => x) }));
                case "Object.entries":
                    return a(0).map((v) => ({
                        k: "list",
                        items: entries(v).map(([k, x]) => [{ k: "list", items: [[str(k)], x] } as Val]),
                    }));
                case "Object.fromEntries":
                    return a(0).map((v) => ({
                        k: "rec",
                        props: new Map(elements(v).map((p) => [texts(prop(p, "0"))[0] ?? "", prop(p, "1")])),
                    }));
                case "JSON.stringify":
                    return [{ k: "json", of: a(0) }];
                case "JSON.parse":
                    return a(0).flatMap((v) => (v.k === "json" ? v.of : [unknown(n, e)]));
            }
        }
        if (recv.k === "arr" || recv.k === "list") {
            const items = (): Val[][] =>
                recv.k === "list"
                    ? recv.items
                    : kids(recv.node, "elements").map((x) =>
                          x.type === "SpreadElement"
                              ? ev(kid(x, "argument"), recv.env).flatMap((x) => elements(x))
                              : ev(x, recv.env)
                      );
            if (key === "join") {
                const sep = args[0] ? (literalString(a(0)) ?? ",") : ",";
                const parts = items().map((i) => (i.length ? texts(i) : [""]));
                return cross(parts.flatMap((p, i) => (i ? [[sep], p] : [p])));
            }
            if (key === "filter") {
                // `.filter(Boolean)` drops empty parts; other predicates keep everything they might keep
                const f = a(0);
                const truthy = f.some((x) => x.k === "unk" && x.glob === "Boolean");
                return [
                    {
                        k: "list",
                        items: truthy
                            ? items().filter((i) => i.some((x) => textOf(x) !== "" && x.k !== "nil"))
                            : items(),
                    },
                ];
            }
            if (key === "map" || key === "flatMap") {
                const fs = a(0).filter((f) => f.k === "fn") as { node: FlowNode; env?: Env }[];
                if (fs.length)
                    return [
                        {
                            k: "list",
                            items: items()
                                .slice(0, 64)
                                .map((i, at) =>
                                    fs.flatMap((f) =>
                                        apply(f, (j) => (j === 0 ? i : j === 1 ? [{ k: "num", n: at }] : undefined), e)
                                    )
                                ),
                        },
                    ];
            }
            if (key === "reduce" && args[1]) {
                const fs = a(0).filter((f) => f.k === "fn") as { node: FlowNode; env?: Env }[];
                const all = items();
                if (fs.length !== 1 || all.length > 8) return undefined;
                const got = all.reduce<Val[]>(
                    (acc, x) => apply(fs[0], (j) => (j === 0 ? acc : j === 1 ? x : undefined), e),
                    a(1)
                );
                return got.some((v) => v.k !== "unk" && v.k !== "nil") ? got : undefined;
            }
            if (key === "concat")
                return [
                    {
                        k: "list",
                        items: [
                            ...items(),
                            ...args.flatMap((x) =>
                                ev(x, e).flatMap((v) =>
                                    v.k === "arr" || v.k === "list" ? elements(v).map((y) => [y]) : [[v]]
                                )
                            ),
                        ],
                    },
                ];
            if (key === "find" || key === "at" || key === "pop" || key === "shift") return elements(recv);
            if (/^(?:slice|sort|reverse|flat|values|toSorted|toReversed)$/.test(key)) return [recv];
            return undefined;
        }
        if (recv.k === "inst" && recv.glob === "URLSearchParams" && key === "toString") return [searchString(recv, e)];
        if (recv.k === "rec" && recv.props.has("href") && /^(?:toString|toJSON)$/.test(key))
            return [str(withAppended(recv))];
        if (recv.k === "str" || recv.k === "num") {
            const s = textOf(recv);
            const known = !s.includes(OPEN);
            switch (key) {
                case "concat":
                    return joined([{ vs: [s] }, ...args.map((x) => part(x, e))], () => {
                        // `a.concat(b).concat(c)`
                        const m = n.parent;
                        const outer = m?.key === "callee" && m.type === "MemberExpression" ? m.parent : undefined;
                        const arg = outer && keyName(m!) === "concat" ? kids(outer, "arguments")[0] : undefined;
                        return arg ? strings(arg, e) : [];
                    });
                case "replace":
                case "replaceAll": {
                    const to = args[1] && !isFn(args[1]) ? texts(a(1)) : [];
                    const init = args[0]?.decl && !varWrites.has(args[0].decl) && kid(args[0].decl.parent, "init");
                    const re = [args[0], init || undefined].find((x) => x?.type === "RegExpLiteral");
                    const from = re ? regex(re) : args[0] ? literalString(a(0)) : undefined;
                    // format("/push/%s", name)
                    if (from instanceof RegExp && isFn(args[1]))
                        return [str(s.replace(from, (m) => (/^(?:%[a-z]|\{\d*\})$/.test(m) ? hole("var arg") : m)))];
                    if (from === undefined || !to.length || from === "") return [recv];
                    // `"/carts/{id}".replace("{id}", id)`: an id that starts out as "" isn't known yet
                    const slot = typeof from === "string" ? /^(?:\{(\w+)\}|:(\w+))$/.exec(from) : null;
                    if (slot) to.forEach((t, i) => t || (to[i] = hole(`var ${slot[1] ?? slot[2]}`)));
                    return to.map((t) =>
                        str(
                            key === "replaceAll" && typeof from === "string"
                                ? s.split(from).join(t)
                                : s.replace(from, t.replace(/\$(?![\d&])/g, "$$$$"))
                        )
                    );
                }
                case "split": {
                    const sep = args[0] && literalString(a(0));
                    if (sep === undefined || (!known && (!sep || !s.replace(HOLES, "")))) return [recv];
                    // `/users/${id}?x=1`.split("?"): what isn't known is taken not to have the separator
                    const items = [""];
                    for (const p of s.split(/(\uE000[^\uE001]*\uE001)/)) {
                        const [first, ...rest] = p.startsWith(OPEN) ? [p] : p.split(sep);
                        items[items.length - 1] += first;
                        items.push(...rest);
                    }
                    return [{ k: "list", items: (sep ? items : s.split(sep)).map((x) => [str(x)]) }];
                }
                case "toLowerCase":
                case "toUpperCase":
                case "trim":
                case "trimStart":
                case "trimEnd":
                    return known ? [str(s[key]())] : [recv];
                case "indexOf":
                case "lastIndexOf": {
                    const of = literalString(a(0));
                    return known && of !== undefined && args.length === 1 ? [{ k: "num", n: s[key](of) }] : undefined;
                }
                case "slice":
                case "substring":
                case "substr": {
                    const ns = args.map((_, i) => a(i)[0]);
                    // `(id + ".md").slice(0, -3)`: of the text at each end only what is known can be cut
                    const [from, to] = ns.map((x) => (x?.k === "num" ? x.n : NaN));
                    // `x.endsWith("/") ? x.slice(0, -1) : x` doesn't cut a text that ends otherwise
                    const ending = from === 0 && to < 0 ? endingOf(n) : undefined;
                    if (ending?.length === -to && !s.slice(to).includes("\uE001") && !s.endsWith(ending)) return [recv];
                    if (!known && key === "slice" && from >= 0 && from <= s.indexOf(OPEN) && (!args[1] || to < 0)) {
                        const keep = s.lastIndexOf("\uE001") + 1;
                        return [str(s.slice(from, args[1] ? Math.max(keep, s.length + to) : undefined))];
                    }
                    if (!known || !ns.every((x) => x?.k === "num")) return [recv];
                    return [
                        str(
                            (s[key] as (a: number, b?: number) => string)(
                                ...(ns.map((x) => (x as { n: number }).n) as [number, number?])
                            )
                        ),
                    ];
                }
            }
            return PASS_THROUGH.test(key) || key === "at" ? [recv] : undefined;
        }
        return undefined;
    };
    const regex = (n: FlowNode): RegExp | undefined => {
        const m = /^\/([\s\S]*)\/([a-z]*)$/.exec(g.code(n));
        try {
            return m ? new RegExp(m[1], m[2].replace(/[ys]/g, "")) : undefined;
        } catch {
            return undefined;
        }
    };
    const searchString = (v: Val & { k: "inst" }, e?: Env): Val => {
        const a = v.node && kids(v.node, "arguments")[0];
        const init = a ? queryOf(ev(a, v.env)) : "";
        const more = v.node ? appended(v.node, e).map(([k, x]) => `${k}=${x[0] ? textOf(x[0]) : ""}`) : [];
        const s = [...new Set([...(init ? [init] : []), ...more])].join("&");
        return s ? str(s) : { k: "unk", label: "var params" };
    };
    /** Library helpers that copy objects: objectSpread({}, a, b), extends({}, a), assign(a, b), objectSpreadProps(a, b). */
    const isCopy = (args: Val[][]): boolean =>
        args.length > 1 &&
        args.every((vs) => vs.length > 0 && vs.every((v) => /^(?:obj|merge|rec|unk|nil)$/.test(v.k))) &&
        args.some((vs) => vs.some((v) => v.k === "obj" || v.k === "merge" || v.k === "rec"));

    const evalCall = (n: FlowNode, e?: Env): Val[] => {
        const args = kids(n, "arguments");
        const callee = kid(n, "callee")!;
        const key = callee.type === "MemberExpression" ? keyName(callee) : undefined;
        const hooked = hook(n, e);
        if (hooked) return hooked;
        // axios.create({baseURL}), ky.extend({prefixUrl}), ofetch.create({baseURL}): before following it into the library
        if (key === "create" || key === "extend") {
            let cfg = args[0] ? ev(args[0], e) : [];
            // `init(options) { this.http = axios.create(options) }`: what init() is called with
            const by = key === "create" ? cfg.find((v) => v.k === "unk" && v.who) : undefined;
            if (by?.k === "unk") cfg = [...cfg, ...asCalled(args[0], by.who!)];
            if (cfg.some((v) => CLIENT_KEYS.some((k) => prop(v, k).length))) {
                const base = ev(kid(callee, "object"), e).flatMap((v) => (v.k === "client" ? v.config : []));
                return [{ k: "client", config: base.length ? [{ k: "merge", layers: [base, cfg] }] : cfg }];
            }
        }
        // Babel's slicedToArray(x, n): x
        if (args.length === 2 && args[1].type === "NumericLiteral") {
            const x = ev(args[0], e);
            if (x.length && x.every((v) => v.k === "arr" || v.k === "list")) return x;
        }
        const targets: { f: { node: FlowNode; env?: Env }; self?: () => Val[] }[] = n.callees.map((node) => ({
            f: { node },
        }));
        const out: Val[] = [];
        if (!targets.length && callee.type === "MemberExpression" && key !== undefined) {
            const recvs = ev(kid(callee, "object"), e);
            // `ns.key` of a linked module: the member itself has the value
            const direct = callee.from.length ? ev(callee, e) : [];
            for (const v of direct) if (v.k === "fn") targets.push({ f: v });
            for (const r of targets.length ? [] : recvs) {
                const b = builtin(n, r, key, args, e);
                if (b) {
                    out.push(...b);
                    continue;
                }
                if (r.k === "fn" && /^(?:bind|call|apply)$/.test(key)) {
                    if (key === "bind") out.push(r);
                    else if (key === "call")
                        out.push(
                            ...apply(
                                r,
                                (i) => (args[i + 1] ? ev(args[i + 1], e) : undefined),
                                e,
                                args[0] && (() => ev(args[0], e))
                            )
                        );
                    else {
                        const list = args[1] ? ev(args[1], e) : [];
                        const fwd =
                            args[1]?.type === "Identifier" && args[1].name === "arguments" ? enclosingFn(n) : undefined;
                        const outer = fwd && frameOf(fwd, e);
                        if (fwd && !outer) open.add(fwd);
                        out.push(
                            ...apply(
                                r,
                                (i) =>
                                    outer
                                        ? outer.arg(i)
                                        : fwd
                                          ? [{ k: "unk", label: "var arg", who: fwd }]
                                          : list.flatMap((l) => prop(l, String(i))),
                                e,
                                args[0] && (() => ev(args[0], e))
                            )
                        );
                    }
                    continue;
                }
                const fs = prop(r, key).filter((v) => v.k === "fn") as { node: FlowNode; env?: Env }[];
                if (fs.length) for (const f of fs) targets.push({ f, self: () => [r] });
                else if (r.k === "unk" && PASS_THROUGH.test(key) && r.glob === undefined) out.push(r);
            }
        } else if (!targets.length) {
            const name = callee.type === "Identifier" && !callee.decl ? callee.name : undefined;
            if (name && ENCODERS.has(name) && args[0]) {
                const enc =
                    name === "encodeURIComponent"
                        ? encodeURIComponent
                        : name === "encodeURI"
                          ? encodeURI
                          : (s: string) => s;
                return ev(args[0], e).map((v) => {
                    if (v.k === "unk") return v;
                    const s = textOf(v);
                    return str(s.includes(OPEN) ? s : enc(s));
                });
            }
            for (const v of ev(callee, e)) {
                if (v.k === "fn") targets.push({ f: v });
                else if (v.k === "client") out.push(v);
            }
        }
        for (const { f, self } of targets.slice(0, 8)) {
            const arg = argsOf(n, e);
            const vals = args.length > 1 ? args.map((_, i) => arg(i) ?? []) : [];
            if (isCopy(vals)) {
                // a copy helper returns its first argument; anything else doesn't
                const first = kids(f.node, "params")[0];
                const rs = returnsOf(f.node);
                const same =
                    rs.length &&
                    rs.every((r) => r.type === "Identifier" && (r.decl === first || r.name === first?.name));
                const asg =
                    rs.length === 0 || rs.some((r) => /\.apply\(this,\s*arguments\)$/.test(g.code(r).slice(-40)));
                if (same || asg) {
                    out.push({ k: "merge", layers: vals });
                    continue;
                }
            }
            out.push(...apply(f, arg, e, self));
        }
        const sure = out.filter((v) => v.k !== "nil");
        if (sure.length) return sure;
        return out.length && out.every((v) => v === NOTHING) ? [NIL] : [unknown(n, e)];
    };

    // ---- expressions -----------------------------------------------------------------------------------------------
    const evaluate = (n: FlowNode, e?: Env): Val[] => {
        switch (n.type) {
            case "StringLiteral":
            case "TemplateElement":
            case "DirectiveLiteral":
                return [str(n.value ?? "")];
            case "NumericLiteral":
                return [{ k: "num", n: Number(n.value) }];
            case "BooleanLiteral":
                return [{ k: "bool", b: n.value === "true" }];
            case "NullLiteral":
                return [NIL];
            case "TemplateLiteral": {
                const qs = kids(n, "quasis");
                const xs = kids(n, "expressions");
                return joined(
                    qs.flatMap((q, i): Part[] => {
                        const text = { vs: [q.value ?? ""] };
                        return xs[i] ? [text, part(xs[i], e)] : [text];
                    })
                );
            }
            case "BinaryExpression": {
                if (n.operator !== "+") return [unknown(n)];
                const l = ev(kid(n, "left"), e);
                const r = ev(kid(n, "right"), e);
                if (l.length && r.length && [...l, ...r].every((v) => v.k === "num"))
                    return l.flatMap((a) =>
                        r.map((b): Val => ({ k: "num", n: (a as { n: number }).n + (b as { n: number }).n }))
                    );
                const operands = (x: FlowNode): FlowNode[] =>
                    x.type === "BinaryExpression" && x.operator === "+"
                        ? [...operands(kid(x, "left")!), ...operands(kid(x, "right")!)]
                        : [x];
                return joined(operands(n).map((x) => part(x, e)));
            }
            case "ObjectExpression":
                reads(e); // closes over the activation it's made in
                return [{ k: "obj", node: n, env: e }];
            case "ArrayExpression":
                reads(e);
                return [{ k: "arr", node: n, env: e }];
            case "ClassExpression":
                reads(e);
                return [{ k: "cls", node: n, env: e }];
            case "NewExpression":
                reads(e);
                return evalNew(n, e);
            case "ThisExpression":
                return thisOf(n, e);
            case "Super": {
                let c = n.parent;
                while (c && !/^Class(?:Decl|Expr)/.test(c.type)) c = c.parent;
                return ev(kid(c, "superClass"), e).flatMap((v): Val[] =>
                    v.k === "cls" || v.k === "fn" ? [{ k: "inst", cls: v.node }] : []
                );
            }
            case "ConditionalExpression": {
                const t = holds(kid(n, "test"), e);
                return (t === undefined ? byText(n, e) : undefined) ?? arms(n, t, e);
            }
            case "LogicalExpression": {
                // `opts.name || "x"` of options that are known not to have a name
                const absent = n.operator === "&&" ? undefined : passed(kid(n, "left"), e);
                if (absent?.length && absent.every((v) => v.k === "nil")) return ev(kid(n, "right"), e);
                const l = ev(kid(n, "left"), e);
                if (n.operator === "&&") return holds(kid(n, "left"), e) === false ? [NIL] : ev(kid(n, "right"), e);
                const maybe = (v: Val) =>
                    v.k === "str" ? v.s !== "" : v.k === "num" ? v.n !== 0 : v.k === "bool" ? v.b : v.k !== "nil";
                const kept = l.filter(maybe);
                // a left side that is certainly there hides the default
                return kept.length &&
                    !absent?.some((v) => v.k === "nil") &&
                    kept.length === l.length &&
                    kept.every((v) => v.k !== "unk" && !(v.k === "str" && v.s.startsWith(OPEN)))
                    ? kept
                    : [...kept, ...ev(kid(n, "right"), e)];
            }
            case "SequenceExpression":
                return ev(last(kids(n, "expressions")), e);
            case "AwaitExpression":
            case "YieldExpression":
                return ev(kid(n, "argument"), e);
            case "UnaryExpression":
                if (n.operator === "-" && kid(n, "argument")?.type === "NumericLiteral")
                    return [{ k: "num", n: -Number(kid(n, "argument")!.value) }];
                return n.operator === "void" ? [NIL] : [unknown(n)];
            case "AssignmentExpression": {
                const right = kid(n, "right")!;
                if (n.operator === "=" || n.operator === "||=" || n.operator === "??=") return ev(right, e);
                if (n.operator !== "+=") return [unknown(n)];
                const left = kid(n, "left")!;
                const l =
                    left.type === "Identifier" && !left.from.length && !builtUp(left, e)
                        ? evAll(
                              n.from.filter((x) => x !== right && x !== left),
                              e
                          ).concat(left.decl ? ev(left.decl, e) : [])
                        : ev(left, e);
                return cross([l.length ? texts(l) : [""], strings(right, e)]);
            }
            case "ParenthesizedExpression":
            case "TSAsExpression":
            case "TSNonNullExpression":
            case "TSSatisfiesExpression":
            case "TSTypeAssertion":
                return ev(kid(n, "expression"), e);
            case "MemberExpression": {
                // an export of a linked module
                if (n.from.length) {
                    const vs = evAll(n.from, e).filter((v) => v.k !== "nil");
                    if (vs.length) return vs;
                }
                const obj = kid(n, "object")!;
                const key = keyName(n);
                if (obj.type === "Identifier" && obj.name === "arguments" && !obj.decl && /^\d+$/.test(key ?? "")) {
                    const fn = thisScope(n);
                    const frame = fn && frameOf(fn, e);
                    if (frame) return frame.arg(Number(key)) ?? [NIL];
                    if (fn) open.add(fn);
                    return [{ k: "unk", label: `var arg${key}`, who: fn }];
                }
                const os = ev(obj, e);
                const picks = key === undefined && n.computed ? ev(kid(n, "property"), e) : [];
                const ks = key !== undefined ? [key] : texts(picks).filter((k) => !k.includes(OPEN));
                if (!ks.length) {
                    const all = n.computed
                        ? os.flatMap((o) =>
                              o.k === "obj" || o.k === "rec" ? entries(o).flatMap(([, v]) => v) : elements(o)
                          )
                        : [];
                    if (!all.length || all.length > 24) return [unknown(n, e, [...picks, ...os])];
                    for (const v of picks) if (v.k === "unk" && v.who) need.add(v.who);
                    return all;
                }
                const out: Val[] = [];
                for (const o of os)
                    for (const k of ks) {
                        if (o.k === "rec" && o.props.has("href") && k === "href") out.push(str(withAppended(o)));
                        else out.push(...prop(o, k));
                    }
                const sure = out.filter((v) => v.k !== "nil");
                const global = sure.length || key === undefined ? [] : (injected().get(key) ?? []);
                if (global.length) return evAll(global, e);
                // the receiver may also be something unknown that has the key
                if (!sure.length) return [unknown(n, e, os)];
                for (const o of os) if (o.k === "inst" && o.who) need.add(o.who);
                return sure;
            }
            case "CallExpression":
                return evalCall(n, e);
            case "Identifier": {
                if (n.decl) {
                    const vs =
                        builtUp(n, e) ?? boundTo(n.decl, e)?.vs ?? (n.from.length ? evAll(n.from, e) : ev(n.decl, e));
                    const more = (copiedInto.get(n.decl) ?? []).filter((c) => c.loop.end <= n.start);
                    return more.length ? [{ k: "merge", layers: [vs, evAll(more.map((c) => c.src), e)] }] : vs; // prettier-ignore
                }
                if (n.from.length || slotOf(n)?.root.parent) {
                    const isDecl =
                        n.key === "id" ||
                        n.key === "params" ||
                        /Pattern$|^RestElement$|Specifier$/.test(n.parent?.type ?? "") ||
                        (n.parent?.type === "ObjectProperty" &&
                            n.key === "value" &&
                            n.parent.parent?.type === "ObjectPattern") ||
                        n.key === "param" ||
                        n.key === "local";
                    if (isDecl) return evalDecl(n, e);
                    if (n.from.length) return evAll(n.from, e);
                }
                if (n.name === "undefined") return [NIL];
                return [{ k: "unk", label: `var ${n.name}`, glob: n.name ?? "" }];
            }
            default:
                if (isFn(n)) {
                    reads(e);
                    return [{ k: "fn", node: n, env: e }];
                }
                if (/^Class/.test(n.type)) return [{ k: "cls", node: n, env: e }];
                return n.from.length ? evAll(n.from, e) : [unknown(n)];
        }
    };
    /** The strings an expression may be in a concatenation; URL and URLSearchParams objects are written out. */
    const strings = (n: FlowNode, e?: Env): string[] => {
        const vs = ev(n, e);
        const out = vs.map((v) =>
            v.k === "inst" && v.glob === "URLSearchParams"
                ? textOf(searchString(v, e))
                : v.k === "rec" && v.props.has("href")
                  ? withAppended(v)
                  : textOf(v)
        );
        return out.length ? [...new Set(out)] : [""];
    };

    const part = (n: FlowNode, e?: Env): Part => {
        if (n.type === "StringLiteral") return { vs: strings(n, e) };
        const vs = strings(n, e);
        // `/notes/${note.id}` over sample data: the ids are examples, not endpoints
        const ids = vs.length > 1 && vs.every((x) => /^\d+$/.test(x)) && /^(?:Member|Identifier)/.test(n.type);
        return { vs: ids ? [textOf(unknown(n, e))] : vs, n };
    };

    // ---- callers ---------------------------------------------------------------------------------------------------
    const siteMemo = new Map<FlowNode, CallSite[]>();
    const callArgs = (c: FlowNode, from = 0) => kids(c, "arguments").slice(from);
    /**
     * The calls that may run `fn`: taintwire's CALLS edges, calls of whatever `fn` flows to (also through a wrapper such as
     * useCallback(fn), asyncToGenerator(fn) or debounce(fn)), and `x.name()` for a function stored as `name`.
     */
    const callersOf = (fn: FlowNode): CallSite[] => {
        getterCalls();
        if (siteMemo.has(fn)) return siteMemo.get(fn)!;
        siteMemo.set(fn, []);
        const out = new Map<FlowNode, CallSite>();
        const site = (call: FlowNode, args: FlowNode[], more: Partial<CallSite> = {}) => {
            if (!out.has(call) && call !== fn) out.set(call, { call, args, ...more });
        };
        for (const c of fn.callers) site(c, callArgs(c));
        // a constructor
        const cls = /^Class(?:Decl|Expr)/.test(fn.type)
            ? fn
            : fn.type === "ClassMethod" && fn.kind === "constructor"
              ? fn.parent?.parent
              : ownerOf(fn) === fn
                ? fn
                : undefined;
        const madeBy = (c: FlowNode, hops = 0): void => {
            for (const n of newsOf(c)) site(n, callArgs(n));
            for (const s of hops < 5 ? (subclasses().get(c) ?? []) : []) {
                const ctor = ctorOf(s);
                const call = ctor && superCall(ctor);
                if (call) site(call, callArgs(call));
                else if (!ctor) madeBy(s, hops + 1);
            }
        };
        if (cls) madeBy(cls);

        // where the function value itself goes
        const visit = (n: FlowNode, hops: number) => {
            for (const x of reached(n)) {
                const p = x.parent;
                if (!p) continue;
                // returned: `const f = (() => { const g = wrap(...); return (...a) => g.apply(this, a); })()`
                const maker =
                    x.type === "ReturnStatement" ? enclosingFn(x) : isFn(p) && x.key === "body" ? p : undefined;
                if (maker && hops < 4) for (const c of callersOf(maker)) visit(c.call, hops + 1);
                if (x.key === "callee" && p.type === "CallExpression") site(p, callArgs(p));
                else if (
                    x.key === "object" &&
                    p.type === "MemberExpression" &&
                    p.key === "callee" &&
                    p.parent?.type === "CallExpression"
                ) {
                    const c = p.parent;
                    const how = keyName(p);
                    if (how === "call") site(c, callArgs(c, 1));
                    else if (how === "apply") {
                        const l = kids(c, "arguments")[1];
                        if (l?.type === "Identifier" && l.name === "arguments") site(c, [], { self: enclosingFn(c) });
                        else if (l?.type === "ArrayExpression") site(c, kids(l, "elements"));
                    } else if (how === "bind" && hops < 4) visit(c, hops + 1);
                } else if (x.key === "arguments" && p.type === "CallExpression" && hops < 4) {
                    const how = calleeName(p) ?? "";
                    const recv = kid(p, "callee");
                    if (
                        recv?.type === "MemberExpression" &&
                        (ELEMENT_CB.test(how) ||
                            /^(?:then|catch|finally|addEventListener|on|once|push|reduce)$/.test(how))
                    )
                        continue;
                    if (
                        /^(?:setTimeout|setInterval|requestAnimationFrame|queueMicrotask|useEffect|useLayoutEffect)$/.test(
                            how
                        )
                    )
                        continue;
                    if (x.idx === 0) visit(p, hops + 1);
                    // useSWR(key, fetcher): the library calls the fetcher with the key
                    else if (x.idx === 1 && !p.callees.length) {
                        const k = kids(p, "arguments")[0];
                        if (
                            k &&
                            !isFn(k) &&
                            kids(fn, "params").length > 0 &&
                            texts(ev(k)).some((s) => /^(?:https?:\/\/|\/|\uE000[^\uE001]*\uE001\/)\w/.test(s))
                        )
                            site(p, [k]);
                    }
                }
            }
        };
        // a declared function flows from its name: `function run() {...} return run;`
        const self = (fn.type === "FunctionDeclaration" && kid(fn, "id")) || fn;
        visit(self, 0);

        // stored as a property: `x.name(...)`
        const at = seat(fn);
        const holder =
            fn.type === "ObjectMethod" || fn.type === "ClassMethod"
                ? fn
                : at.parent && at.key === "value" && /Property$/.test(at.parent.type)
                  ? at.parent
                  : wrapped(fn);
        const assigned =
            at.parent?.type === "AssignmentExpression" && at.key === "right" ? kid(at.parent, "left") : undefined;
        let name =
            holder && fn.kind !== "constructor"
                ? keyName(holder)
                : assigned?.type === "MemberExpression"
                  ? keyName(assigned)
                  : undefined;
        if (name === "value" && holder?.parent) {
            const named = kids(holder.parent, "properties").find((q) => keyName(q) === "key");
            if (named) name = literalString(ev(kid(named, "value"))) ?? name;
        }
        const calls = name !== undefined ? (memberCalls.get(name) ?? []) : [];
        if (name !== undefined && calls.length && calls.length <= 600) {
            const owner = ownerOf(fn);
            const alone = (definedAs.get(name)?.length ?? 0) <= 1 && name.length > 2 && !COMMON_METHOD.test(name);
            for (const c of calls) {
                if (out.has(c) || c.callees.length) continue;
                const m = kid(c, "callee")!;
                const rs = ev(kid(m, "object"));
                const hit = rs.some(
                    (r) =>
                        prop(r, name!).some((v) => v.k === "fn" && v.node === fn) ||
                        (r.k === "inst" && !!r.cls && r.cls === owner)
                );
                if (hit || (alone && rs.every((r) => r.k === "unk" && r.glob === undefined))) site(c, callArgs(c));
            }
        }
        const pulled = name ? (pulledCalls.get(name) ?? []) : [];
        for (const c of pulled.length <= 600 ? pulled : [])
            if (!out.has(c) && ev(kid(c, "callee")).some((v) => v.k === "fn" && v.node === fn)) site(c, callArgs(c));
        for (const c of getterCalls().get(fn) ?? []) site(c, callArgs(c));
        // handed to a function that calls it: `send(fetcher, url)`
        const handed = (n: FlowNode, hops: number): void => {
            for (const x of reached(n)) {
                if (x.key !== "arguments" || x.parent?.type !== "CallExpression") continue;
                for (const f of x.parent.callees) {
                    const p = kids(f, "params")[x.idx];
                    const param = p?.type === "AssignmentPattern" ? kid(p, "left") : p;
                    if (param?.type !== "Identifier") continue;
                    for (const u of reached(param))
                        if (u.key === "callee" && u.parent?.type === "CallExpression")
                            site(u.parent, callArgs(u.parent), { given: { fn: f, idx: x.idx, value: fn } });
                    if (hops < 3) handed(param, hops + 1);
                }
            }
        };
        if (!out.size) handed(self, 0);
        const list = [...out.values()];
        siteMemo.set(fn, list);
        return list;
    };
    let viaGetter: Map<FlowNode, FlowNode[]> | undefined;
    /** Calls `x.name()` where `name` is a getter that hands out another property: `defineProperty(f, "name", {get: () => o.run})`. */
    const getterCalls = (): Map<FlowNode, FlowNode[]> => {
        if (viaGetter) return viaGetter;
        viaGetter = new Map();
        const names = new Set<string>();
        for (const c of memberCalls.get("defineProperty") ?? []) {
            const [, key, desc] = kids(c, "arguments");
            if (key?.type !== "StringLiteral" || desc?.type !== "ObjectExpression") continue;
            const get = kids(desc, "properties").find((p) => keyName(p) === "get");
            const f = get?.type === "ObjectMethod" ? get : get && kid(get, "value");
            if (f && isFn(f) && returnsOf(f).some((x) => x.type === "MemberExpression")) names.add(key.value!);
        }
        for (const name of names) {
            const calls = memberCalls.get(name) ?? [];
            for (const c of calls.length <= 600 ? calls : [])
                for (const v of c.callees.length ? [] : ev(kid(c, "callee")))
                    if (v.k === "fn") add(viaGetter, v.node, c);
        }
        siteMemo.clear(); // callers looked up while this was being filled
        return viaGetter;
    };
    /** `{name: wrap(fn)}`: the property a wrapped function ends up in. */
    const wrapped = (fn: FlowNode): FlowNode | undefined => {
        let n: FlowNode | undefined = fn;
        for (let i = 0; i < 3 && n?.key === "arguments" && n.idx === 0 && n.parent?.type === "CallExpression"; i++)
            n = n.parent;
        return n !== fn && n?.key === "value" && n.parent && /Property$/.test(n.parent.type) ? n.parent : undefined;
    };
    let news: Map<FlowNode, FlowNode[]> | undefined;
    const newsOf = (cls: FlowNode): FlowNode[] => {
        if (!news) {
            news = new Map();
            for (const n of g.ofType("NewExpression"))
                for (const v of ev(kid(n, "callee")))
                    if (v.k === "cls" || v.k === "fn") {
                        if (!news.has(v.node)) news.set(v.node, []);
                        news.get(v.node)!.push(n);
                    }
        }
        return news.get(cls) ?? [];
    };

    /** `this` in the function a call site runs, when the site shows it. */
    const receiverOf = (call: FlowNode): Val[] => {
        const f = kid(call, "callee");
        if (call.type === "NewExpression") return evalNew(call).filter((v) => v.k === "inst");
        if (f?.type !== "MemberExpression" || keyName(f) === "bind") return [];
        const on = /^(?:call|apply)$/.test(keyName(f) ?? "") ? kids(call, "arguments")[0] : kid(f, "object");
        return ev(on).filter((v) => v.k === "obj" || v.k === "cls" || (v.k === "inst" && !!v.cls));
    };

    const isCtor = (fn: FlowNode) => fn.kind === "constructor" || /^Class(?:Decl|Expr)/.test(fn.type);
    const classAround = (n: FlowNode | undefined): FlowNode | undefined => {
        for (let x = n; x; x = x.parent) if (/^Class(?:Decl|Expr)/.test(x.type)) return x;
        return undefined;
    };
    const descends = (c: FlowNode, from: FlowNode, hops = 0): boolean =>
        c === from || (hops < 8 && (subclasses().get(from) ?? []).some((s) => descends(c, s, hops + 1)));
    /**
     * Whether the constructor call `c` can have made the object that the methods calling each other in `via` run on:
     * `super()` in one subclass doesn't make an instance of its sibling.
     */
    const sameLine = (c: FlowNode, via: FlowNode[], ctor: FlowNode): boolean => {
        const of = classAround(ctor);
        const made =
            c.type === "NewExpression"
                ? ev(kid(c, "callee")).flatMap((v) => (v.k === "cls" ? [v.node] : []))
                : [classAround(c)].flatMap((x) => x ?? []);
        if (made.length !== 1) return true;
        return via.every((v) => {
            const on = kid(kid(v, "callee"), "object")?.type;
            const cls = on === "ThisExpression" || on === "Super" ? classAround(v) : undefined;
            // `this` in a class unrelated to the constructor's is another object
            if (!cls || !of || !(descends(of, cls) || descends(cls, of))) return true;
            return descends(made[0], cls) || descends(cls, made[0]);
        });
    };

    /** The functions around `n` made inside `outer`, innermost first: who calls them tells which activation of `outer`. */
    const between = (n: FlowNode | undefined, outer: FlowNode): FlowNode[] => {
        const out: FlowNode[] = [];
        for (let f = n && enclosingFn(n); f; f = enclosingFn(f)) {
            if (f === outer) return out;
            // a callback given to a call (`retry(async () => fetch(...))`) runs for the activation that gives it
            if (f.key !== "arguments") out.push(f);
        }
        return [];
    };

    /**
     * Resolves something once per calling context. `use` evaluates what it needs with ev(); when that read a parameter
     * of a function with known callers, it runs again for each of them, with that caller's arguments. So `req(u, m)`
     * called as `req("/a", "GET")` and `req("/b", "POST")` gives (/a, GET) and (/b, POST), never (/a, POST).
     * `use` returns false to stop expanding a context. `via` lists the calls that chose the context.
     */
    const perContext = <T>(
        use: () => { value: T; texts: string[] } | undefined,
        take: (r: T, via: FlowNode[]) => void,
        depth?: number,
        site?: FlowNode
    ): void => {
        type Given = NonNullable<CallSite["given"]>;
        type Ctx = { binds: Map<FlowNode, Env>; via: FlowNode[]; given?: Given[] };
        const passes = (s: CallSite, { idx, value }: Given): boolean => {
            const fns = s.args[idx] ? ev(s.args[idx]).filter((v) => v.k === "fn") : [];
            return !fns.length || fns.some((v) => "node" in v && v.node === value);
        };
        const todo: Ctx[] = [{ binds: new Map(), via: [] }];
        const start = total;
        let tried = 0;
        const idle: { value: T; ctx: Ctx }[] = []; // contexts in which `if (id) return fetch(...)` isn't reached
        const reachedBy = new Set<FlowNode | undefined>(); // calls (and the site) that ran in some context
        const cheap = () => tried < MAX_CONTEXTS / 15 && total - start < STEPS_PER_REQUEST / 15;
        const enough = () => tried >= MAX_CONTEXTS || total - start >= STEPS_PER_REQUEST;
        while (todo.length && total - start < 2 * STEPS_PER_REQUEST) {
            const ctx = todo.shift()!;
            binds = ctx.binds;
            need = new Set();
            ctxMemo = new Map();
            const r = use();
            if (!r) continue;
            // only a function whose caller would change the result: its values are in it, or picked between others
            const from = r.texts.flatMap((t) => [...t.matchAll(/\uE002(\d+)/g)].map((m) => owners[Number(m[1])]));
            let next: { fn: FlowNode; sites: CallSite[] } | undefined;
            if (ctx.via.length < (depth ?? (cheap() ? MAX_CALLERS_CHEAP : MAX_CALLERS)) && !enough())
                // constructors last: which one ran depends on the methods the other callers lead to
                for (const fn of [
                    ...new Set(
                        [...from, ...need].flatMap((f) => [...between(ctx.via[ctx.via.length - 1] ?? site, f), f])
                    ),
                ].sort((a, b) => Number(isCtor(a)) - Number(isCtor(b)))) {
                    if (ctx.binds.has(fn)) continue;
                    binds = new Map();
                    ctxMemo = new Map();
                    const sites = callersOf(fn).filter(
                        (s) =>
                            !ctx.via.includes(s.call) &&
                            (!isCtor(fn) || sameLine(s.call, ctx.via, fn)) &&
                            (ctx.given ?? []).every((x) => x.fn !== fn || passes(s, x))
                    );
                    if (sites.length) {
                        next = { fn, sites };
                        break;
                    }
                }
            if (!next) {
                binds = ctx.binds;
                ctxMemo = new Map();
                if (ctx.via.length && quiet(() => [site, ...ctx.via].some((c) => c && runs(c) === false)))
                    idle.push({ value: r.value, ctx });
                else {
                    take(r.value, ctx.via);
                    for (const c of [site, ...ctx.via]) reachedBy.add(c);
                }
                continue;
            }
            for (const s of next.sites)
                for (const up of closuresAt(next.fn, s)) {
                    if (++tried > MAX_CONTEXTS) break;
                    const b = new Map(ctx.binds).set(next.fn, bound(next.fn, s));
                    for (let x = up; x; x = x.up) if (!b.has(x.fn)) b.set(x.fn, x);
                    const given = s.given ? [...(ctx.given ?? []), s.given] : ctx.given;
                    todo.push({ binds: b, via: [...ctx.via, s.call], given });
                }
        }
        // a call that none of the callers found gets to is still a request the app has
        for (const { value, ctx } of idle) {
            binds = ctx.binds;
            ctxMemo = new Map();
            if ([site, ...ctx.via].some((c) => !reachedBy.has(c) && quiet(() => c && runs(c) === false)))
                take(value, ctx.via);
        }
        if (enough()) partial++;
        binds = new Map();
        ctxMemo = new Map();
    };
    /**
     * The activations `fn` was made in, as called at `s`: with `const users = useApi("/users"), teams = useApi("/teams")`,
     * `users.get(id)` runs the `get` of the first only. [undefined] when the site doesn't tell.
     */
    const closuresAt = (fn: FlowNode, s: CallSite): (Env | undefined)[] => {
        const f = enclosingFn(fn) && s.call.type === "CallExpression" ? kid(s.call, "callee") : undefined;
        if (!f) return [undefined];
        [binds, ctxMemo] = [new Map(), new Map()];
        const ups = new Map<string, Env>();
        for (const v of ev(f)) {
            if (v.k !== "fn" || v.node !== fn || !v.env) continue;
            const key = [0, 1, 2, 3].map((i) => texts(v.env!.arg(i) ?? []).join("|")).join(",");
            if (ups.size < 24) ups.set(`${v.env.fn.id} ${key}`, v.env);
        }
        return ups.size ? [...ups.values()] : [undefined];
    };
    /** The activation of `fn` that `s` makes. */
    const bound = (fn: FlowNode, s: CallSite): Env => {
        const arg = (i: number): Val[] | undefined => {
            if (s.self) {
                const outer = binds.get(s.self);
                if (outer) return outer.arg(i);
                open.add(s.self);
                oldest = 0;
                return [{ k: "unk", label: "var arg", who: s.self }];
            }
            const a = s.args[i];
            return a && (a.type === "SpreadElement" ? [unknown(a)] : ev(a));
        };
        return env(fn, arg, undefined, () => receiverOf(s.call));
    };
    /** What `n`, in `fn`, is for each caller of `fn` (a few), whatever the current context. */
    const asCalled = (n: FlowNode, fn: FlowNode): Val[] => {
        const saved = [binds, ctxMemo] as const;
        const out = quiet(() =>
            callersOf(fn)
                .slice(0, 12)
                .flatMap((s) => {
                    [binds, ctxMemo] = [new Map(), new Map()];
                    binds = new Map([[fn, bound(fn, s)]]);
                    return ev(n);
                })
        );
        [binds, ctxMemo] = saved;
        return out;
    };
    /** `read` without its parameters deciding the context. */
    const quiet = <T>(read: () => T): T => {
        const saved = need;
        need = new Set();
        try {
            return read();
        } finally {
            need = saved;
        }
    };

    /**
     * `read` in the current context, and when it read a parameter of a function with known callers, once more for each
     * of them (a few): for request parts that aren't worth a context of their own.
     */
    const acrossCallers = <T>(read: () => T): T[] => {
        open = new Set();
        ctxMemo = new Map();
        const first = read();
        const at = binds;
        for (const fn of [...open]) {
            binds = new Map();
            ctxMemo = new Map();
            const sites = callersOf(fn).slice(0, 12);
            binds = at;
            ctxMemo = new Map();
            if (!sites.length) continue;
            const out = sites.map((s) => {
                binds = new Map(at).set(fn, bound(fn, s));
                ctxMemo = new Map();
                return read();
            });
            binds = at;
            ctxMemo = new Map();
            return out;
        }
        return [first];
    };
    /** What a value given as a URL requests. */
    const urlTexts = (v: Val): string[] =>
        v.k === "str"
            ? [v.s]
            : v.k === "rec" && v.props.has("href")
              ? [withAppended(v)]
              : v.k === "unk"
                ? [textOf(v)]
                : [];

    /** A JSON-ish rendering of a value: object literals as objects, literals with their type, anything unknown as its placeholder. */
    const render = (vs: Val[], depth = 0, e?: Env): unknown => {
        const v = vs.find((x) => x.k !== "nil" && x.k !== "unk") ?? vs[0];
        if (!v || v.k === "nil") return null;
        if (depth > 6) return asText(textOf(v));
        switch (v.k) {
            case "num":
                return v.n;
            case "bool":
                return v.b;
            case "json":
                return render(v.of, depth, e);
            case "obj":
            case "rec":
            case "merge":
                if (v.k === "rec" && v.props.has("href")) return asText(textOf(v));
                return Object.fromEntries(
                    entries(v)
                        .slice(0, 200)
                        .map(([k, x]) => [k, render(x, depth + 1, e)])
                );
            case "arr":
            case "list": {
                const items = elements(v);
                return items.slice(0, 20).map((x) => render([x], depth + 1, e));
            }
            case "inst":
                if (v.node && /^(?:FormData|URLSearchParams|Headers)$/.test(v.glob ?? ""))
                    return formFields(v, depth, e);
                return asText(textOf(v));
            default:
                return asText(textOf(v));
        }
    };
    const formFields = (v: Val & { k: "inst" }, depth: number, e?: Env): Record<string, unknown> => {
        const a = v.node && kids(v.node, "arguments")[0];
        const init =
            a && v.glob !== "FormData"
                ? ev(a, v.env).flatMap((x) => (x.k === "obj" || x.k === "merge" || x.k === "rec" ? entries(x) : []))
                : [];
        return Object.fromEntries(
            [...init, ...(v.node ? appended(v.node, e) : [])].map(([k, x]) => [asText(k), render(x, depth + 1, e)])
        );
    };

    return {
        ev,
        prop,
        texts,
        strings,
        urlTexts,
        render,
        perContext,
        jointTests,
        assuming,
        partial: () => partial,
        quiet,
        acrossCallers,
        reached,
        calleeName,
        /** Calls `<x>.key(...)`. */
        callsNamed: (key: string) => memberCalls.get(key) ?? [],
        /** Assignments `<x>.key = rhs`. */
        writesOf: (key: string) => memberWrites.get(key) ?? [],
    };
};

// Names many unrelated objects have, where a unique definition in the app says nothing about an unknown receiver.
const COMMON_METHOD =
    /^(?:get|set|has|delete|add|clear|call|apply|bind|then|catch|finally|next|return|throw|map|filter|forEach|reduce|find|some|every|push|pop|shift|slice|splice|concat|join|split|replace|test|exec|match|toString|valueOf|keys|values|entries|on|off|once|emit|open|close|send|abort|start|stop|run|init|create|update|remove|render|load|parse|format|append|read|write|log|warn|error|info|debug|use|request|fetch|post|put|patch|head|options)$/;
