import fs from "fs";
import os from "os";
import v8 from "v8";
import path from "path";
import * as taintwire from "@js-recon/taintwire";
import { printMsg, MSG } from "../../utility/printMsg.js";
import { listJsFiles } from "../../utility/listFiles.js";
import * as globals from "../../utility/globals.js";
import replacePlaceholders, { splitServer } from "../../utility/replaceUrlPlaceholders.js";
import { FlowGraph, FlowNode, enclosingFn, isFn, keyName, kid, kids, last } from "./flowGraph.js";
import { asText, isOpen, isUnknown, makeResolver, openPattern, textOf, Val } from "./valueResolver.js";
import { writeGraph } from "../../taintwire/index.js";

// Same per-file cap as the legacy fetch resolver: one unit's graph is never bigger than this much source.
const MAX_MAP_FILE_SIZE_BYTES = 8 * 1024 * 1024;

/** True (with a warning) when a unit of `size` bytes is too big to load into a graph. */
export const tooBigForGraph = (name: string, size: number): boolean => {
    if (size <= MAX_MAP_FILE_SIZE_BYTES) return false;
    printMsg(
        MSG.Warn,
        `[!] Skipping ${name} (${(size / 1024 / 1024).toFixed(1)} MB > ${MAX_MAP_FILE_SIZE_BYTES / 1024 / 1024} MB limit); taintwire results may be incomplete`
    );
    return true;
};

export interface ApiCall {
    kind: "fetch" | "XHR" | "client" | "config";
    /** The graph file (a file path relative to the scanned directory, or a module id). */
    file: string;
    line: number;
    /** The call's offset in the file. */
    offset: number;
    /** URLs worth reporting (see endpointUrl), unknown parts as `[var x]` placeholders. */
    urls: string[];
    method: string;
    headers: Record<string, string>;
    body: string;
    /** The body's media type, when the code shows it (FormData, URLSearchParams, JSON.stringify). */
    bodyType?: string;
    /** Query parameters given apart from the URL (axios `params`, jQuery GET `data`). */
    query?: Record<string, unknown>;
}

const VERB = /^(?:get|post|put|patch|delete|head|options)$/i;
const VERBS = ["get", "post", "put", "patch", "delete", "head", "options"];
const HOLE = /\[[^\][]*\]/g;
// `location.origin` and friends: the page's own origin, so the rest is a same-origin path.
const SAME_ORIGIN =
    /^\[MemberExpression -> (?:\w+\.)?location\.origin\]|^\[MemberExpression -> (?:\w+\.)?location\.protocol\]\/\/\[MemberExpression -> (?:\w+\.)?location\.host(?:name)?\](?::?\[MemberExpression -> (?:\w+\.)?location\.port\])?/;

/**
 * `raw` as an endpoint URL, or undefined when it isn't one. `lead` says how sure the call itself is a request: "known"
 * (a fetch, XHR or HTTP client) accepts relative paths, "likely" only what looks like a URL on its own.
 */
export const endpointUrl = (raw: string, sure: "known" | "client" | "likely", direct = false): string | undefined => {
    const url = raw
        .trim()
        .replace(SAME_ORIGIN, "")
        // `location.protocol + "//host/x"`, `scheme + "://" + host`, and an unknown prefix of a whole URL
        .replace(
            /^\[[^\][]*protocol\]:?(?=\/\/)|^\[[^\][]*\]:(?=\/\/)|^\[[^\][]*\](?=\/\/\[)|^(?:\[[^\][]*\])+(?=https?:\/\/)/,
            ""
        )
        // `//users/1` is a path joined with an empty base, not a host
        .replace(/^\/\/(?=[\w-]+(?:\/|$))(?!localhost\b)/, "/")
        // `https://${db}${path}.json`: hosts don't end like that
        .replace(/^((?:https?:)?\/\/\[[^\][]*\])(?=(?:\[[^\][]*\])+\.(?:json|js|xml|html?|php|txt)(?:[?#]|$))/i, "$1/")
        // `"https://" + a.hostname + a.pathname`
        .replace(/^((?:https?:)?\/\/\[[^\][]*\])(?=\[[^\][]*\.pathname\])/, "$1/")
        .replace(/^\.(?=\/)/, "");
    const literal = url.replace(HOLE, "");
    if (/[\t\n\r<>"`\\^|]/.test(literal)) return undefined;
    if (literal.includes(" ") && (sure === "likely" || !/^(?:https?:\/)?\/[\w-]/.test(url))) return undefined;
    if (/^[a-z][a-z\d+.-]*:/i.test(url) && !/^https?:\/\//i.test(url)) return undefined; // data:, blob:, javascript:, ws:
    const [, host = "", rest] = /^((?:https?:)?\/\/[^/?#]*|(?:\[[^\][]*\])+)?([^]*)$/i.exec(url)!;
    // `url + "&page=2"`: the unknown part already has the `?`
    const cut = rest.search(/[?#]|(?:^|(?<=\]))&(?=[\w.-]+=)|\[[^\][]*\.search\](?=&|$)/);
    // servers read `//` and `/./` as `/`
    const path = (cut < 0 ? rest : rest.slice(0, cut)).replace(/(?<!:)\/(?:\.?\/)+/g, "/");
    const words = path.replace(HOLE, "");
    // the text of an unknown `u.search` starts with its `?`
    const query =
        cut < 0
            ? ""
            : rest
                  .slice(cut)
                  .replace(/^\[[^\][]*\.search\]/, "")
                  .replace(/^&/, "?");
    const clean = host + path + query;
    if (/^(?:https?:)?\/\//i.test(host)) {
        if (!/\/\/[\w[-]/.test(host)) return undefined;
        // reserved for documentation (RFC 2606): a placeholder until the real URL is set
        if (path.length < 2 && /\/\/(?:www\.)?example\.(?:com|net|org)$/i.test(host)) return undefined;
        return /\w/.test(words) || /\w/.test(host.replace(HOLE, "").replace(/^https?:/i, "")) ? clean : undefined;
    }
    if (host) {
        // a base that isn't known: the rest has to name something
        const glued = !path.startsWith("/");
        const named = glued && sure !== "known" ? words.replace(/^[^/]*/, "") : words;
        return (glued ? /[A-Za-z]\w/ : /[A-Za-z]/).test(named) ? clean : undefined;
    }
    if (path === "/") return direct ? clean : undefined; // a lone "/" is usually some join helper's fallback
    if (path.startsWith("/")) return /\w/.test(words) ? clean : undefined;
    if (/^(?:\.\.\/)*[\w@.~%-]+\/?[^:]*$/.test(path) && /\//.test(path) && sure !== "likely")
        return clean.replace(/^(?:\.\.\/)+/, "/");
    return sure === "client" && /^[\w@.~%-]+$/.test(path) ? clean : undefined;
};

const flat = (v: unknown): string =>
    v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);

// `${scheme}://${host}` is a whole URL
const withBase = (base: string, url: string): string =>
    !base || /^(?:https?:|\[[^\][]*\]:|\uE000[^\uE001]*\uE001:)?\/\//i.test(url)
        ? url
        : `${base.replace(/\/$/, "")}/${url.replace(/^\//, "")}`;

const parseObject = (s: string): Record<string, unknown> | undefined => {
    if (!s.startsWith("{")) return undefined;
    try {
        return JSON.parse(s);
    } catch {
        return undefined;
    }
};

/** Every request a graph's code makes: fetch, XHR, HTTP clients and request-config calls, once per calling context. */
export const resolveApiCalls = (g: FlowGraph): ApiCall[] => {
    const r = makeResolver(g);
    const { ev, prop, texts, render } = r;
    const calls: ApiCall[] = [];
    // Calls already explained by a request found inside the function they run (`api.get(u)` -> its fetch).
    const explained = new Set<FlowNode>();
    const done = new Set<FlowNode>();

    /** What a `RequestInit` / axios config / jQuery settings object says about the request. */
    interface Opts {
        methods: string[];
        config: Val[];
    }
    const propOf = (vs: Val[], ...keys: string[]): Val[] => {
        for (const k of keys) {
            const got = vs.flatMap((v) => prop(v, k)).filter((v) => v.k !== "nil");
            if (got.length) return got;
        }
        return [];
    };
    const methodsOf = (config: Val[], dflt: string): string[] => {
        const vs =
            ["method", "type", "httpMethod"].map((k) => config.flatMap((v) => prop(v, k))).find((x) => x.length) ?? [];
        const ms = texts(vs.filter((v) => v.k !== "nil"));
        if (vs.some((v) => v.k === "nil")) ms.push(dflt);
        const known = ms.filter((m) => VERB.test(m));
        if (known.length) return [...new Set(known.map((m) => m.toUpperCase()))].slice(0, 4);
        return [ms.find(isUnknown) ?? dflt];
    };

    const bodyOf = (vs: Val[]): Pick<ApiCall, "body" | "bodyType"> => {
        const v = vs.find((x) => x.k !== "nil" && x.k !== "unk") ?? vs[0];
        if (!v || v.k === "nil") return { body: "" };
        const body = flat(render(vs));
        if (v.k === "json") return { body, bodyType: "application/json" };
        if (v.k === "inst" && v.glob === "FormData") return { body, bodyType: "multipart/form-data" };
        if (v.k === "inst" && v.glob === "URLSearchParams")
            return { body, bodyType: "application/x-www-form-urlencoded" };
        return { body };
    };
    const headersOf = (vs: Val[]): Record<string, string> => {
        const h = render(vs);
        return h && typeof h === "object" && !Array.isArray(h)
            ? Object.fromEntries(Object.entries(h).map(([k, x]) => [k, flat(x)]))
            : {};
    };
    const queryOf = (vs: Val[]): Record<string, unknown> | undefined => {
        const q = render(vs);
        return q && typeof q === "object" && !Array.isArray(q) && Object.keys(q).length
            ? (q as Record<string, unknown>)
            : undefined;
    };
    /** Several renderings of one request part (one per caller of the function its values come from) as one. */
    const merged = <T extends object>(xs: T[]): T => Object.assign({}, ...xs.slice().reverse());

    interface Request {
        /** The URL's values and, for `new Request(url, init)`, the init that comes with it. */
        url: Val[];
        base?: () => string[];
        opts: Opts;
        body?: () => Val[];
        headers?: () => Val[];
        query?: () => Val[];
    }
    /** Resolves the request `read` describes in every calling context of `n` and records it. */
    const emit = (
        n: FlowNode,
        kind: ApiCall["kind"],
        sure: "known" | "client" | "likely",
        read: () => Request | undefined,
        direct = false
    ): boolean => {
        if (done.has(n)) return true;
        let found = false;
        const seen = new Set<string>();
        const mine: { call: ApiCall; raw: Map<string, string>; open: boolean; via: FlowNode[] }[] = [];
        const add = (urls: string[], req: Request, via: FlowNode[]) => {
            const raw = new Map<string, string>(); // reported URL -> with its open holes
            for (const u of urls) {
                const url = endpointUrl(asText(u), sure, direct);
                if (url) raw.set(url, u);
            }
            const all = [...raw.keys()];
            // `(cfg.base || "https://api") + "/x"`: the variant with the default says more than `[cfg.base]/x`
            const tails = new Set(
                all.filter((u) => !u.startsWith("[")).map((u) => u.replace(/^(?:https?:)?\/\/[^/]*/i, ""))
            );
            // `"/api" + (cfg.path ?? "") + "/export"`: here the empty default says less than `/api[cfg.path]/export`
            const unfilled = new Set(
                all.flatMap((u) => {
                    const bare = u.replace(/(?<=[^/[\]])\[[^\][]*\](?=\/)/g, "");
                    return bare === u ? [] : [bare];
                })
            );
            // `path + (qs ? "?" : "") + qs`: `/pathq=1` and `/path&q=1` are the two conditions decided differently
            const joined = (u: string) => u.replace(/[?&]/g, "");
            const queried = new Set(all.filter((u) => u.includes("?")).map(joined));
            const kept = all.filter(
                (u) =>
                    !(u.startsWith("[") && tails.has(u.replace(/^(?:\[[^\][]*\])+/, ""))) &&
                    !unfilled.has(u) &&
                    (u.includes("?") || !u.includes("=") || !queried.has(joined(u)))
            );
            if (!kept.length) return;
            found = true;
            via.forEach((c) => explained.add(c));
            const parts = r.acrossCallers(() => ({
                headers: headersOf(req.headers?.() ?? propOf(req.opts.config, "headers")),
                b: bodyOf(req.body?.() ?? propOf(req.opts.config, "body", "data")),
                query: queryOf(req.query?.() ?? propOf(req.opts.config, "params", "query", "searchParams")),
            }));
            const bodies = parts.map((p) => p.b).filter((b) => b.body);
            let body = bodies[0]?.body ?? "";
            const objs = bodies.map((b) => parseObject(b.body)).filter((b): b is Record<string, unknown> => !!b);
            if (objs.length > 1) body = JSON.stringify(merged(objs));
            else if (objs.length === 1) body = bodies.find((b) => parseObject(b.body))!.body;
            const query = merged(parts.map((p) => p.query ?? {}));
            for (const method of new Set(req.opts.methods)) {
                const call: ApiCall = {
                    kind, file: n.file, line: n.line, offset: n.start, urls: kept, method: asText(method),
                    headers: merged(parts.map((p) => p.headers)), body,
                    ...(body && bodies[0].bodyType && { bodyType: bodies[0].bodyType }),
                    ...(Object.keys(query).length && { query }),
                }; // prettier-ignore
                const key = JSON.stringify([call.urls, call.method, call.body, call.headers, call.query]);
                if (!seen.has(key)) mine.push({ call, raw, open: isOpen(method), via });
                seen.add(key);
            }
        };
        const joint = r.jointTests(n).slice(-2);
        type Read = { urls: string[]; req: Request };
        r.perContext<Read[]>(
            () => {
                const got = once();
                if (!got || !joint.length || got.urls.length < 2 || got.req.opts.methods.length < 2)
                    return got && { value: [got], texts: got.texts };
                // `method = "POST"; if (id) { method = "PUT"; url += "/" + id }`: the POST is to the URL without the id
                const tries = joint.reduce<Map<FlowNode, boolean>[]>(
                    (ms, t) => ms.flatMap((m) => [true, false].map((x) => new Map(m).set(t, x))),
                    [new Map()]
                );
                const each = tries.flatMap((m) => r.assuming(m, once) ?? []);
                return { value: each.length ? each : [got], texts: got.texts };
            },
            (xs, via) => xs.forEach((x) => add(x.urls, x.req, via)),
            undefined,
            n
        );
        function once(): (Read & { texts: string[] }) | undefined {
            const req = read();
            if (!req) return undefined;
            let { opts } = req;
            const urls: string[] = [];
            for (const v of req.url) {
                if (v.k === "inst" && v.glob === "Request" && v.node) {
                    const [u, o] = kids(v.node, "arguments");
                    urls.push(...r.strings(u, v.env));
                    const own = o ? ev(o, v.env) : [];
                    if (own.length)
                        opts = {
                            config: [{ k: "merge", layers: [own, opts.config] }],
                            methods: methodsOf([...opts.config, ...own], "GET"),
                        };
                } else urls.push(...r.urlTexts(v));
            }
            const bases = r.quiet(() => req.base?.() ?? []);
            // the app's default base only goes in front of what is a request without it
            const all = urls.flatMap((u) =>
                (bases.length && (sure !== "likely" || endpointUrl(asText(u), sure)) ? bases : [""]).map((b) =>
                    withBase(b, u)
                )
            );
            // options that aren't known at all may set the method
            const config = opts.config.filter((v) => v.k === "unk").map(textOf);
            return { urls: all, req: { ...req, opts }, texts: [...all, ...opts.methods, ...config] };
        }
        // A caller that isn't known leaves `/api[var u]` next to the `/api/users` of one that is: it says nothing more.
        // But `/runs/${id}` of a method nobody calls is not a guess at the `/runs/batch` of another method.
        const closed = mine.flatMap(({ call, raw, via }) =>
            call.urls.filter((u) => !isOpen(raw.get(u)!)).map((u) => ({ u, via }))
        );
        for (const { call, raw, open, via } of mine) {
            const own = via.length > 0 && kids(via[via.length - 1], "arguments").some((a) => buildsPath(a));
            const samePath = (other: FlowNode[]) => via.slice(0, -1).every((c, i) => other[i] === c);
            if (open && mine.some((m) => !m.open && m.call.urls.some((u) => call.urls.includes(u)))) continue;
            call.urls = call.urls.filter((u) => {
                if (!isOpen(raw.get(u)!)) return true;
                const like = openPattern(raw.get(u)!);
                return own || !closed.some((c) => samePath(c.via) && like.test(c.u));
            });
            if (call.urls.length) calls.push(call);
        }
        if (found) done.add(n);
        return found;
    };
    const defaults = r
        .writesOf("baseURL")
        .filter((w) => w.obj.type === "MemberExpression" && keyName(w.obj) === "defaults");
    const defaultBase = defaults.length === 1 ? texts(ev(defaults[0].rhs)) : [];
    const baseOf = (recv: Val[]): string[] => {
        const own = recv.flatMap((v) =>
            v.k === "client" ? texts(propOf(v.config, "baseURL", "baseUrl", "prefixUrl")) : []
        );
        const absolute = own.filter((b) => /^(?:https?:)?\/\//i.test(b)); // `env.API || "https://api"`
        const set = absolute.length ? absolute : own.filter(Boolean);
        return set.length ? set : own.length ? own : defaultBase;
    };
    // ---- fetch -----------------------------------------------------------------------------------------------------
    const isFetch = (v: Val) => v.k === "unk" && (v.glob === "fetch" || v.glob === "$fetch");
    const fetchLike = (c: FlowNode, optsAt = 1, sure: "known" | "likely" = "known") => {
        const args = kids(c, "arguments");
        if (!args[0]) return;
        emit(
            c,
            "fetch",
            sure,
            () => {
                const config = args[optsAt] ? ev(args[optsAt]) : [];
                return {
                    url: ev(args[0]),
                    // plain fetch() has no such option: only one that is really there counts
                    base: () => {
                        const own = texts(propOf(config, "baseURL").filter((v) => v.k !== "unk" || v.call));
                        const client = own.length ? [] : ev(kid(c, "callee")).filter((v) => v.k === "client");
                        return client.length ? baseOf(client) : own;
                    },
                    opts: { config, methods: methodsOf(config, "GET") },
                };
            },
            args[0].type === "StringLiteral"
        );
    };
    const fetchCalls = new Set<FlowNode>();
    const allCalls = g.ofType("CallExpression");
    for (const id of g.ofType("Identifier")) {
        if (id.name !== "fetch" && id.name !== "$fetch") continue;
        // the host global, `window.fetch`, or `{fetch: f}` handed in by a framework (SvelteKit's load({fetch}))
        let from: FlowNode | undefined;
        if (id.key === "property" && id.parent!.type === "MemberExpression" && !id.parent!.computed) {
            // Nuxt: `globalThis.$fetch = ofetch.create({baseURL})`
            if (ev(id.parent!).some((v) => isFetch(v) || (id.name === "$fetch" && v.k === "client"))) from = id.parent;
        } else if (id.key === "key" && id.parent?.type === "ObjectProperty") {
            if (id.parent.parent?.type === "ObjectPattern") {
                const v = kid(id.parent, "value");
                from = v?.type === "AssignmentPattern" ? kid(v, "left") : v;
            }
        } else if (!id.decl && ev(id).some(isFetch)) from = id;
        if (!from) continue;
        const todo = [from];
        const seen = new Set(todo);
        const push = (x: FlowNode | undefined) => x && !seen.has(x) && seen.size < 3000 && (seen.add(x), todo.push(x));
        while (todo.length) {
            const x = todo.pop()!;
            r.reached(x).forEach(push);
            const p = x.parent;
            if (x.key === "callee" && p?.type === "CallExpression") fetchCalls.add(p);
            else if (
                x.key === "object" &&
                p?.type === "MemberExpression" &&
                p.key === "callee" &&
                keyName(p) === "bind"
            )
                push(p.parent);
            else if (x.key === "arguments" && p?.type === "CallExpression")
                for (const f of p.callees) {
                    const param = kids(f, "params")[x.idx];
                    push(param?.type === "AssignmentPattern" ? kid(param, "left") : param);
                }
        }
    }
    for (const c of allCalls) {
        const f = kid(c, "callee");
        if (
            f?.type === "MemberExpression" &&
            !fetchCalls.has(c) &&
            /fetch$/i.test(keyName(f) ?? "") &&
            ev(f).some(isFetch)
        )
            fetchCalls.add(c);
    }
    for (const c of fetchCalls) fetchLike(c);
    // `this.fetch(url)` (Sapper's preload), `client.fetch(url)`: a method that isn't resolved
    // The app's own `fetch` methods come last: most calls of them are explained by the request inside.
    const ownFetch = (c: FlowNode) => ev(kid(c, "callee")).some((v) => v.k === "fn");
    const unresolved = r.callsNamed("fetch").filter((c) => !fetchCalls.has(c) && !c.callees.length);
    const own = new Set(unresolved.filter(ownFetch));
    for (const c of [...unresolved.filter((c) => !own.has(c)), ...own])
        if (!explained.has(c))
            fetchLike(c, 1, kid(kid(c, "callee"), "object")?.type === "ThisExpression" ? "known" : "likely");

    // Nuxt's compiled `useFetch(url, opts)` / `useLazyFetch`: the compiler appends a `"$<hash>"` key argument, and the
    // composable itself is an anonymous import by then.
    for (const c of allCalls) {
        const args = kids(c, "arguments");
        const tail = last(args);
        if (args.length > 1 && tail!.type === "StringLiteral" && /^\$[\w-]{8,12}$/.test(tail!.value ?? ""))
            fetchLike(c, args.length > 2 ? 1 : -1);
    }

    // ---- XMLHttpRequest, sendBeacon --------------------------------------------------------------------------------
    /** Calls `<same receiver>.key(...)`: same variable, or same property of the same object expression in the same function. */
    const siblings = (c: FlowNode, key: string): FlowNode[] => {
        const o = kid(kid(c, "callee"), "object")!;
        const same = (x: FlowNode): boolean =>
            o.type === "Identifier"
                ? !!o.decl && x.decl === o.decl
                : x.type === o.type &&
                  g.code(x) === g.code(o) &&
                  x.file === o.file &&
                  (o.type !== "ThisExpression" || enclosingFn(x) === enclosingFn(c));
        return r.callsNamed(key).filter((d) => same(kid(kid(d, "callee"), "object")!));
    };
    for (const c of r.callsNamed("open")) {
        const [m, u] = kids(c, "arguments");
        if (!u) continue;
        const recv = ev(kid(kid(c, "callee"), "object"));
        if (
            !recv.some((v) => v.k === "inst" && v.glob === "XMLHttpRequest") &&
            !texts(ev(m)).some((x) => /^(?:GET|POST|PUT|PATCH|DELETE|HEAD)$/i.test(x))
        )
            continue;
        // shortcut: a receiver used for two requests shares its headers and body between them
        const headers = () =>
            siblings(c, "setRequestHeader").map((h): [string, Val[]] => {
                const [k, v] = kids(h, "arguments");
                return [asText(texts(ev(k))[0] ?? ""), ev(v)];
            });
        emit(
            c,
            "XHR",
            "known",
            () => ({
                url: ev(u),
                opts: { config: [], methods: methodsOf([{ k: "rec", props: new Map([["method", ev(m)]]) }], "GET") },
                headers: () => [{ k: "rec", props: new Map(headers()) }],
                body: () => siblings(c, "send").flatMap((s) => ev(kids(s, "arguments")[0])),
            }),
            u.type === "StringLiteral"
        );
    }
    for (const c of r.callsNamed("sendBeacon")) {
        const [u, d] = kids(c, "arguments");
        if (u)
            emit(
                c,
                "fetch",
                "known",
                () => ({ url: ev(u), opts: { config: [], methods: ["POST"] }, body: () => ev(d) }),
                u.type === "StringLiteral"
            );
    }

    // ---- HTTP clients ----------------------------------------------------------------------------------------------
    // `axios.defaults.baseURL = x`, when the app sets only one
    /** A Map, cache, Headers, URLSearchParams...: something with `.has()`/`.set()`, or a host object that isn't a client. */
    const isCollection = (obj: FlowNode, recv: Val[]): boolean => {
        if (recv.some((v) => v.k === "inst" && v.glob && !/axios|http/i.test(v.glob))) return true;
        // `const c = await caches.open("v1"); c.put("/", res)` stores a response
        if (
            recv.some(
                (v) =>
                    v.k === "unk" && v.call && /^(?:(?:window|self|globalThis)\.)?caches\.open\b/.test(g.code(v.call))
            )
        )
            return true;
        // `this.tags = new Map()` in the constructor, `queue.tags.get(k)` in a function that is given the instance
        const sets = r.writesOf(keyName(obj) ?? "").filter((w) => w.n.file === obj.file);
        const isMap = (x: FlowNode) => /^(?:Weak)?(?:Map|Set)$/.test(kid(x, "callee")?.name ?? "");
        if (obj.type === "MemberExpression" && sets.length && sets.every((w) => isMap(w.rhs))) return true;
        const root = (x: FlowNode): FlowNode => (x.type === "MemberExpression" ? root(kid(x, "object")!) : x);
        const at = root(obj);
        const same = (x: FlowNode) =>
            x.type === obj.type &&
            x.file === obj.file &&
            root(x).decl === at.decl &&
            (obj.type === "Identifier" ? x.name === obj.name : g.code(x) === g.code(obj));
        return ["has", "set", "clear", "keys", "entries", "getAll", "append", "removeAll", "peek"].some((k) =>
            r.callsNamed(k).some((d) => same(kid(kid(d, "callee"), "object")!))
        );
    };
    /** How the result is used: a request's is awaited or chained, a lookup's is read, compared or tested right away. */
    const usage = (c: FlowNode, hops = 0): "async" | "sync" | "open" => {
        const p = c.parent;
        if (!p) return "open";
        // superagent: `req = agent.post(url).query(q); req.set(k, v); req.send(body).end((err, res) => ...)`
        const next = p.type === "MemberExpression" && c.key === "object" && p.key === "callee" ? p.parent! : undefined;
        if (next && keyName(p) === "end" && kids(next, "arguments").some(isFn)) return "async";
        if (
            next &&
            hops < 8 &&
            /^(?:query|set|send|type|accept|auth|attach|field|timeout|retry|withCredentials)$/.test(keyName(p) ?? "")
        )
            return [...r.reached(next)].some((x) => usage(x, hops + 1) === "async") ? "async" : "sync";
        if (p.type === "AwaitExpression" || p.type === "YieldExpression") return "async";
        if (p.type === "MemberExpression" && c.key === "object")
            return /^(?:then|catch|finally|pipe|subscribe|toPromise|unwrap|json|text|blob|done|fail|always|success|error)$/.test(
                keyName(p) ?? ""
            )
                ? "async"
                : "sync";
        if (
            (p.type === "UnaryExpression" && p.operator !== "void") || // `void client.post(u)` drops the promise
            p.type === "BinaryExpression" ||
            p.type === "TemplateLiteral" ||
            p.type === "SpreadElement" ||
            p.key === "test" ||
            c.key === "test" ||
            c.key === "callee"
        )
            return "sync";
        if (p.type === "LogicalExpression") return c.key === "left" ? "sync" : "open";
        return "open";
    };
    const isClientVal = (v: Val) =>
        v.k === "client" || (v.k === "unk" && /^(?:axios|jQuery|\$|ky|superagent)$/.test(v.glob ?? ""));
    // `t.get("/users")` and `t.post("/users", b)` on one variable: `t` is an HTTP client, for `t.get("status/all")` too
    const verbsOn = new Map<FlowNode, Set<string>>();
    for (const verb of VERBS)
        for (const c of r.callsNamed(verb)) {
            const on = kid(kid(c, "callee"), "object")?.decl;
            const u = kids(c, "arguments")[0];
            if (!on || !u || !/^(?:StringLiteral|TemplateLiteral)$/.test(u.type) || !/^["'`]\/\w/.test(g.code(u)))
                continue;
            if (usage(c) !== "sync") verbsOn.set(on, (verbsOn.get(on) ?? new Set()).add(verb));
        }
    const isClientVar = (obj: FlowNode): boolean => {
        const verbs = obj.type === "Identifier" && obj.decl ? verbsOn.get(obj.decl) : undefined;
        return !!verbs && verbs.size > 1 && ["post", "put", "patch"].some((v) => verbs.has(v));
    };
    for (const verb of [...VERBS, ...VERBS.map((v) => v.toUpperCase())])
        for (const c of r.callsNamed(verb)) {
            const args = kids(c, "arguments");
            const obj = kid(kid(c, "callee"), "object")!;
            if (!args[0] || explained.has(c) || isFn(args[0]) || /^(?:StringLiteral|TemplateLiteral)$/.test(obj.type))
                continue;
            // cheap: nothing URL-like can come from these
            if (/^(?:NumericLiteral|BooleanLiteral|ThisExpression|NullLiteral)$/.test(args[0].type)) continue;
            const recv = ev(obj);
            const client = recv.some(isClientVal) || (isClientVar(obj) && !isCollection(obj, recv));
            // `this` is only a client inside a class
            if (obj.type === "ThisExpression" && !recv.some((v) => v.k === "inst" && v.cls)) continue;
            // the app's own method, with no request found inside it
            const own =
                !!c.callees.length || recv.some((v) => v.k !== "unk" && prop(v, verb).some((x) => x.k === "fn"));
            if (!client && isCollection(obj, recv)) continue;
            const use = usage(c);
            if (!client && use === "sync") continue;
            const hasBody = /^(?:post|put|patch)$/i.test(verb);
            // (req, res) => ... is a route handler
            const handler = args.slice(1).find(isFn);
            if (handler && !client && kids(handler, "params").length > 1) continue;
            const upper = verb !== verb.toLowerCase(); // openapi-fetch: client.POST("/x", {params: {query}, body})
            const at = upper ? 1 : hasBody ? 2 : 1;
            const sure = client ? "client" : use === "async" && !own ? "known" : "likely";
            const method = verb.toUpperCase();
            const read = (): Request | undefined => {
                const a = ev(args[0]);
                // generated SDKs: client.get({url: "/pets/{id}", ...options})
                const inUrl = propOf(a, "url");
                if (inUrl.length)
                    return { url: inUrl, base: () => baseOf(ev(obj)), opts: { config: a, methods: [method] } };
                if (a.every((v) => v.k !== "str" && v.k !== "rec" && v.k !== "unk" && v.k !== "inst")) return undefined;
                const config = args[at] && !isFn(args[at]) ? ev(args[at]) : [];
                return {
                    url: a.filter((v) => v.k === "str" || v.k === "rec" || v.k === "unk"),
                    base: () => baseOf(ev(obj)),
                    opts: { config, methods: [method] },
                    body: () =>
                        hasBody && !upper
                            ? args[1] && !isFn(args[1])
                                ? ev(args[1])
                                : []
                            : propOf(config, "data", "body", "json"),
                    ...(upper && { query: () => propOf(propOf(config, "params"), "query") }),
                };
            };
            emit(c, "client", sure, read, args[0].type === "StringLiteral" && (client || use === "async"));
        }

    // ---- request configs -------------------------------------------------------------------------------------------
    // `f({url, method, ...})`: axios, axios.request, $.ajax, wrapper classes. An object with a `url` is a request config if
    // it also has headers/data/body or an HTTP verb: framework runtimes pass navigation state as `{url, params, route}`.
    const isConfig = (o: FlowNode): boolean => {
        const ps = kids(o, "properties");
        const at = (k: string) => ps.find((p) => p.type === "ObjectProperty" && keyName(p) === k);
        if (!at("url") || ["ok", "status", "statusText"].some(at)) return false; // a response
        if (["headers", "data", "body"].some(at)) return true;
        // `{url, type}` is a request in jQuery's options only; SvelteKit describes a navigation that way
        const ajax = ["success", "error", "complete", "dataType", "contentType"].some(at);
        return ["method", "type"].some(
            (k) =>
                at(k) &&
                texts(ev(kid(at(k), "value"))).some(
                    (t) => VERB.test(t) || ((k === "method" || ajax) && t.startsWith("\uE000"))
                )
        );
    };
    for (const o of g.ofType("ObjectExpression")) {
        if (!kids(o, "properties").some((p) => keyName(p) === "url")) continue;
        const strong = isConfig(o);
        const isAssign = (c?: FlowNode) => r.calleeName(c) === "assign" && c?.type === "CallExpression";
        const uses = [...r.reached(o)];
        for (const x of uses) {
            // `Object.assign({url, method}, more)` is the config with more in it
            if (x.key === "arguments" && isAssign(x.parent)) {
                if (x.idx === 0) uses.push(...[...r.reached(x.parent!)].filter((y) => !uses.includes(y)));
                continue;
            }
            const c =
                x.key === "arguments" &&
                (x.idx === 0 || (x.idx === 1 && strong)) &&
                /^(?:Call|New)Expression$/.test(x.parent?.type ?? "")
                    ? x.parent!
                    : undefined;
            if (!c || done.has(c) || explained.has(c)) continue;
            const name = r.calleeName(c) ?? "";
            const on = kid(kid(c, "callee"), "object");
            if (on?.type === "Identifier" && !on.decl && /^(?:JSON|Object|console|Reflect|Promise)$/.test(on.name!))
                continue;
            if (VERBS.includes(name.toLowerCase()) && kid(c, "callee")?.type === "MemberExpression") continue; // above
            if (!strong && !/^(?:request|ajax)$/.test(name)) continue;
            emit(c, "config", "known", () => {
                const config = ev(x);
                return {
                    url: propOf(config, "url"),
                    base: () =>
                        [
                            ...texts(propOf(config, "baseURL", "baseUrl")),
                            ...baseOf(ev(kid(c, "callee")).concat(ev(kid(kid(c, "callee"), "object")))),
                        ].slice(0, 2),
                    opts: { config, methods: methodsOf(config, "GET") },
                    ...(name === "ajax" &&
                        methodsOf(config, "GET")[0] === "GET" && {
                            body: () => [],
                            query: () => propOf(config, "data"),
                        }),
                };
            });
        }
    }

    // ---- url-first calls of a client: axios("/x", {...}), $.ajax("/x", {...}), $.getJSON("/x"), request("GET", "/x") ------
    for (const c of allCalls) {
        const args = kids(c, "arguments");
        if (!args.length || done.has(c) || explained.has(c) || c.callees.length) continue;
        const name = r.calleeName(c) ?? "";
        const f = kid(c, "callee")!;
        if (f.type === "MemberExpression" && name === "getJSON") {
            emit(c, "client", "client", () => ({
                url: ev(args[0]),
                opts: { config: [], methods: ["GET"] },
                query: () => (args[1] && !isFn(args[1]) ? ev(args[1]) : []),
            }));
            continue;
        }
        if (
            f.type === "MemberExpression" &&
            name === "request" &&
            args[1] &&
            args[0].type === "StringLiteral" &&
            VERB.test(args[0].value ?? "")
        ) {
            emit(c, "client", "known", () => {
                const config = args[2] ? ev(args[2]) : [];
                return {
                    url: ev(args[1]),
                    base: () => baseOf(ev(kid(f, "object"))),
                    opts: { config, methods: [args[0].value!.toUpperCase()] },
                };
            });
            continue;
        }
        // an unresolved callee given a URL and options with an HTTP verb
        if (
            args.length < 2 ||
            !/^(?:StringLiteral|TemplateLiteral|BinaryExpression|CallExpression|Identifier)$/.test(args[0].type)
        )
            continue;
        const opts = args[1].type === "ObjectExpression" ? args[1] : undefined;
        const verb = opts && kids(opts, "properties").find((p) => keyName(p) === "method");
        if (!verb || !texts(ev(kid(verb, "value"))).some((t) => VERB.test(t))) continue;
        emit(c, "client", "likely", () => {
            const config = ev(args[1]);
            return { url: ev(args[0]), base: () => baseOf(ev(f)), opts: { config, methods: methodsOf(config, "GET") } };
        });
    }
    if (r.partial())
        printMsg(
            MSG.Warn,
            `[!] ${r.partial()} request(s) have more callers than were followed; their results may be incomplete`
        );
    return calls.sort((a, b) => (a.file === b.file ? a.offset - b.offset : a.file < b.file ? -1 : 1));
};

/** Whether an argument puts a value into a path: `/runs/${id}`, {url: "/runs/" + id}. */
const buildsPath = (n: FlowNode, depth = 0): boolean =>
    (n.type === "TemplateLiteral" && kids(n, "expressions").length > 0) ||
    (n.type === "BinaryExpression" && n.operator === "+") ||
    (n.type === "ObjectExpression" &&
        depth < 2 &&
        kids(n, "properties").some((p) => {
            const v = kid(p, "value");
            return !!v && buildsPath(v, depth + 1);
        }));

/** Something to load into a graph: a file, or a bundler module. */
export interface GraphUnit {
    /** The graph filename; it must be unique and is what `ApiCall.file` reports. */
    name: string;
    size: number;
    code: () => string;
}

/** The two bodies of one endpoint as one, or undefined for different GraphQL operations: known values win, then `a`'s. */
const mergeBodies = (a: string, b: string): string | undefined => {
    if (a === b || !b) return a;
    if (!a) return b;
    const [x, y] = [parseObject(a), parseObject(b)];
    if (!x || !y) return x || (!y && !a.startsWith("[")) ? a : b;
    if (["query", "operationName", "mutation"].some((k) => x[k] && y[k] && x[k] !== y[k])) return undefined;
    const known = (v: unknown) => typeof v !== "string" || !v.startsWith("[");
    const merged = { ...y, ...x };
    for (const k of Object.keys(y)) if (k in x && !known(x[k])) merged[k] = y[k];
    return JSON.stringify(merged);
};

/**
 * Prints each call and registers its URLs with the OpenAPI collector: one item per method and URL, with what its call
 * sites send combined, unless their bodies differ (GraphQL operations). Returns how many items were registered.
 */
export const emitApiCalls = (
    calls: ApiCall[],
    locate: (call: ApiCall) => { chunkId: string; functionFile: string; label: string }
): number => {
    const items = new Map<string, globals.OpenapiOutputItem[]>();
    for (const call of calls) {
        const { chunkId, functionFile, label } = locate(call);
        printMsg(MSG.Info, `[+] Found ${call.kind} call in ${label}`);
        for (const url of call.urls) printMsg(MSG.Run, `    URL: ${url}`);
        if (call.method !== "GET" || Object.keys(call.headers).length > 0 || call.body) {
            printMsg(MSG.Run, `    Method: ${call.method}`);
        }
        if (Object.keys(call.headers).length > 0) printMsg(MSG.Run, `    Headers: ${JSON.stringify(call.headers)}`);
        if (call.body) printMsg(MSG.Run, `    Body: ${call.body}`);

        for (const url of new Set(call.urls)) {
            // `/users/{a}` and `/users/{b}` are one path to OpenAPI
            const { server, path } = splitServer(replacePlaceholders(url));
            const [name, search = ""] = path.split("?", 2);
            const key = `${call.method} ${name.replace(/\{[^{}]*\}/g, "{}")}`;
            if (!items.has(key)) items.set(key, []);
            const same = items.get(key)!.find((i) => mergeBodies(i.body, call.body) !== undefined);
            if (same) {
                same.body = mergeBodies(same.body, call.body)!;
                same.bodyType ??= call.bodyType;
                same.headers = { ...call.headers, ...same.headers };
                const query = { ...call.query, ...Object.fromEntries(new URLSearchParams(search)) };
                if (Object.keys(query).length) same.query = { ...query, ...same.query };
                if (!same.servers!.includes(server)) same.servers!.push(server);
                continue;
            }
            items.get(key)!.push({
                url,
                method: call.method,
                path: url,
                servers: [server],
                headers: call.headers,
                body: call.body,
                ...(call.bodyType && { bodyType: call.bodyType }),
                ...(call.query && { query: call.query }),
                chunkId,
                functionFile,
                functionFileLine: call.line,
            });
        }
    }
    const all = [...items.values()].flat();
    all.forEach((i) => globals.addOpenapiOutput(i));
    return all.length;
};

/**
 * Loads every unit into ONE linked taintwire graph with a single addFiles() call, so values flow across
 * chunks (bundler module registries, ES imports, classic-script globals), and calls `use` on it. The graph
 * is on disk in a temp dir: a whole app in memory is too big. Units over MAX_MAP_FILE_SIZE_BYTES are left out.
 */
export const withLinkedUnits = async (
    units: GraphUnit[],
    use: (graph: taintwire.PookieGraph) => Promise<void>
): Promise<void> => {
    const files = units
        .filter((u) => !tooBigForGraph(u.name, u.size))
        .map((u) => ({ filename: u.name, code: u.code() }));
    if (files.length === 0) return;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsr-map-tw-"));
    try {
        const pgPath = path.join(tmp, "map.pg");
        await writeGraph(pgPath, files, {});
        const graph = await taintwire.PookieGraph.open(pgPath, { parser: "babel" });
        try {
            await use(graph);
        } finally {
            await graph.close();
        }
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
};

// Heap a graph takes per byte of code at its peak, measured on bundles of 20-43 MB.
const HEAP_PER_BYTE = 230;

/** `sized` in as few groups as keep each under `max` bytes, in order; a bigger file is a group of its own. */
export const inParts = <T extends { size: number }>(sized: T[], max: number): T[][] => {
    const parts: T[][] = [];
    let room = 0;
    for (const u of sized) {
        if (!parts.length || u.size > room) {
            parts.push([]);
            room = max;
        }
        parts[parts.length - 1].push(u);
        room -= u.size;
    }
    return parts;
};

/**
 * Links the files `names`, relative to `directory`, into one in-memory graph (see withLinkedUnits for why one), or into
 * several, one at a time, when one wouldn't fit in the heap.
 * shortcut: files are split in listing order, so a wrapper and its callers can end up apart; split along the bundler's
 * module links when apps this big need the same recall.
 */
export function* linkedGraphs(directory: string, names: string[]): Generator<FlowGraph> {
    const sized = names
        .map((filename) => ({ filename, file: path.join(directory, filename) }))
        .map((u) => ({ ...u, size: fs.statSync(u.file).size }))
        .filter((u) => !tooBigForGraph(u.filename, u.size));
    const parts = inParts(sized, v8.getHeapStatistics().heap_size_limit / HEAP_PER_BYTE);
    if (parts.length > 1)
        printMsg(
            MSG.Warn,
            `[!] Too much code for one graph in this heap: analyzing it in ${parts.length} parts. Requests made through a function in another part may be incomplete; more memory (NODE_OPTIONS=--max-old-space-size=<MB>) avoids it`
        );
    for (const part of parts)
        yield FlowGraph.build(part.map((u) => ({ filename: u.filename, code: fs.readFileSync(u.file, "utf-8") })));
}

/**
 * taintwire counterpart of the legacy directory-scan resolvers (vue_resolveFetch, vue_resolveXhr,
 * vue_resolveHttpClient), used for React, Vue/Nuxt, Svelte/Astro and Angular: loads every JS file
 * under `directory` into one linked taintwire graph, finds the calls and registers each
 * URL variant with the OpenAPI output collector.
 */
const taintwire_resolveApiCalls = async (directory: string, frameworkName: string): Promise<void> => {
    printMsg(MSG.Header, `[i] Resolving ${frameworkName} API calls with taintwire`);

    let files: string[];
    try {
        files = listJsFiles(directory);
    } catch {
        printMsg(MSG.Err, `[!] Could not read directory: ${directory}`);
        return;
    }

    const calls: ApiCall[] = [];
    for (const graph of linkedGraphs(directory, files)) calls.push(...resolveApiCalls(graph));

    const emitted = emitApiCalls(calls, (call) => {
        const functionFile = path.join(directory, call.file);
        return { chunkId: `${call.file}:${call.line}`, functionFile, label: `"${functionFile}":${call.line}` };
    });
    printMsg(
        MSG.Run,
        `[✓] taintwire found ${calls.length} ${frameworkName} API call(s), ${emitted} URL(s) registered across ${files.length} file(s)`
    );
};

export default taintwire_resolveApiCalls;
