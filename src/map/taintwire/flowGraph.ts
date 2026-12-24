import { parse } from "@babel/parser";
import { flattenFiles, PARSER_OPTIONS } from "@js-recon/taintwire";
import { printMsg, MSG } from "../../utility/printMsg.js";

/** A node of taintwire's graph with its edges as references. `?.` calls and members have the plain type name. */
export interface FlowNode {
    id: number;
    type: string;
    file: string;
    start: number;
    end: number;
    line: number;
    name: string | null;
    value: string | null;
    operator: string | null;
    /** `o[k]` / `{[k]: v}`. */
    computed: boolean;
    /** Methods: `get`, `set`, `constructor`, `method`. */
    kind?: string;
    isStatic: boolean;
    /** SON: the parent, the Babel field this node is in, its index there (-1 when the field is not a list), the children. */
    parent?: FlowNode;
    key: string;
    idx: number;
    kids: FlowNode[];
    /** FLOWS_TO, both ways. */
    from: FlowNode[];
    to: FlowNode[];
    /** REFERS_TO: the declaration a use of a name resolves to. Unset for host globals. */
    decl?: FlowNode;
    /** CALLS, both ways: the functions a call may run, the calls that may run a function. */
    callees: FlowNode[];
    callers: FlowNode[];
}

const WITH_PROPS = new Set([
    "MemberExpression",
    "OptionalMemberExpression",
    "ObjectProperty",
    "ObjectMethod",
    "ClassMethod",
    "ClassProperty",
]);
const PLAIN: Record<string, string> = {
    OptionalMemberExpression: "MemberExpression",
    OptionalCallExpression: "CallExpression",
};

// Most nodes have no edges of most kinds: one shared empty list for those.
const NONE: FlowNode[] = [];
const link = (n: FlowNode, list: "kids" | "from" | "to" | "callees" | "callers", x: FlowNode) => {
    if (n[list] === NONE) n[list] = [x];
    else n[list].push(x);
};

/**
 * taintwire's linked graph of a set of files, held in memory. Same nodes and edges as a PookieGraph (both come from
 * flattenFiles()), without the LadybugDB load: value resolution is all point lookups, which took 35 ms each through
 * Cypher, and loading the database took most of the time and memory of a `map` run.
 */
export class FlowGraph {
    private readonly sources = new Map<string, string>();
    private readonly types = new Map<string, FlowNode[]>();

    /** Links `files` into one graph. A file that doesn't parse is left out with a warning. */
    static build(files: { filename: string; code: string }[]): FlowGraph {
        const g = new FlowGraph();
        const read = (code: string) => parse(code, PARSER_OPTIONS as object);
        const units: [unknown, string][] = [];
        const bad: string[] = [];
        for (const { filename, code } of files) {
            try {
                units.push([read(code), filename]);
                g.sources.set(filename, code);
            } catch (e) {
                bad.push(`${filename}: ${(e as Error).message}`);
            }
        }
        if (bad.length)
            printMsg(
                MSG.Warn,
                `[!] Skipped ${bad.length} file(s) that don't parse, e.g. ${bad.slice(0, 3).join("; ")}`
            );
        // keepProps: taintwire versions without it fill every row's props, which only costs memory
        const { nodes, rels, evals } = flattenFiles(units as never, { parse: read, keepProps: WITH_PROPS } as never);
        units.length = 0; // the ASTs
        for (const e of evals) g.sources.set(e.filename, e.code);

        let ids = 0;
        const byId = new Map<string, FlowNode>();
        for (const [type, rows] of nodes) {
            const t = PLAIN[type] ?? type;
            if (!g.types.has(t)) g.types.set(t, []);
            const list = g.types.get(t)!;
            for (const r of rows) {
                const p = WITH_PROPS.has(type) ? JSON.parse(r.props as string) : {};
                const n: FlowNode = {
                    id: ++ids,
                    type: t,
                    file: r.file as string,
                    start: Number(r.startOffset),
                    end: Number(r.endOffset),
                    line: Number(r.line),
                    name: r.name as string | null,
                    value: r.value as string | null,
                    operator: r.operator as string | null,
                    computed: p.computed === true,
                    kind: p.kind,
                    isStatic: p.static === true,
                    key: "",
                    idx: -1,
                    kids: NONE,
                    from: NONE,
                    to: NONE,
                    callees: NONE,
                    callers: NONE,
                };
                byId.set(r.id as string, n);
                list.push(n);
            }
            nodes.delete(type); // the rows are the bulk of the memory
        }
        const each = (
            rel: "SON" | "FLOWS_TO" | "REFERS_TO" | "CALLS",
            use: (a: FlowNode, b: FlowNode, e: any) => void
        ) => {
            for (const [pair, edges] of rels[rel]) {
                for (const e of edges) {
                    const a = byId.get(e.from);
                    const b = byId.get(e.to);
                    if (a && b) use(a, b, e);
                }
                rels[rel].delete(pair);
            }
        };
        each("SON", (a, b, e) => {
            b.parent = a;
            b.key = e.key;
            b.idx = e.idx;
            link(a, "kids", b);
        });
        each("FLOWS_TO", (a, b) => {
            link(a, "to", b);
            link(b, "from", a);
        });
        each("REFERS_TO", (a, b) => (a.decl = b));
        each("CALLS", (a, b) => {
            link(a, "callees", b);
            link(b, "callers", a);
        });
        // SON edges arrive grouped by node type
        for (const n of byId.values()) if (n.kids.length > 1) n.kids.sort((x, y) => x.start - y.start || x.idx - y.idx);
        return g;
    }

    ofType(...types: string[]): FlowNode[] {
        return types.flatMap((t) => this.types.get(t) ?? []);
    }

    code(n: FlowNode): string {
        return (this.sources.get(n.file) ?? "").slice(n.start, n.end);
    }
}

/** The child of `n` in the Babel field `key`. */
export const kid = (n: FlowNode | undefined, key: string): FlowNode | undefined => n?.kids.find((k) => k.key === key);
/** The children of `n` in the list field `key`, in order. */
export const kids = (n: FlowNode | undefined, key: string): FlowNode[] => n?.kids.filter((k) => k.key === key) ?? [];
export const last = <T>(xs: T[]): T | undefined => xs[xs.length - 1];
export const isFn = (n: FlowNode | undefined): boolean =>
    !!n &&
    (/Function/.test(n.type) ||
        n.type === "ObjectMethod" ||
        n.type === "ClassMethod" ||
        n.type === "ClassPrivateMethod");
/** The closest function around `n` (not `n` itself). */
export const enclosingFn = (n: FlowNode): FlowNode | undefined => {
    let p = n.parent;
    while (p && !isFn(p)) p = p.parent;
    return p;
};
/** `n` is in the source of `outer`. */
export const within = (n: FlowNode, outer: FlowNode): boolean =>
    n.file === outer.file && n.start >= outer.start && n.end <= outer.end;
/** The static name of a member read or an object/class key: `o.k`, `o["k"]`, `o[0]`, `{k: v}`, `#k`. */
export const keyName = (n: FlowNode): string | undefined => {
    const k = kid(n, n.type === "MemberExpression" ? "property" : "key");
    if (!k) return undefined;
    if (k.type === "PrivateName") return `#${kid(k, "id")?.name}`;
    if (k.type === "StringLiteral" || k.type === "NumericLiteral") return k.value ?? undefined;
    return !n.computed && k.type === "Identifier" ? (k.name ?? undefined) : undefined;
};
