import { describe, it, expect } from "vitest";
import { resolveApiCalls } from "../../map/taintwire/apiCalls.js";
import { FlowGraph } from "../../map/taintwire/flowGraph.js";

const callsOf = (code: string) => resolveApiCalls(FlowGraph.build([{ filename: "app.js", code }]));
/** `METHOD url` of every request, sorted. */
const reqs = (code: string): string[] =>
    [...new Set(callsOf(code).flatMap((c) => c.urls.map((u) => `${c.method} ${u}`)))].sort();

describe("taintwire value resolution: wrappers", () => {
    it("keeps each caller's URL, method and body together", () => {
        const calls = callsOf(`
            function req(url, method, body) {
                return fetch("/api" + url, { method, body: JSON.stringify(body) });
            }
            req("/users", "GET");
            req("/users", "POST", { name: n });
            req("/teams/" + id, "DELETE");
        `);
        expect(calls.map((c) => `${c.method} ${c.urls.join()} ${c.body}`).sort()).toEqual([
            "DELETE /api/teams/[var id] ",
            "GET /api/users ",
            'POST /api/users {"name":"[var n]"}',
        ]);
    });

    it("doesn't stop at a fixed number of callers", () => {
        const n = 60;
        const code = `const g = (u) => fetch("/api" + u); ${Array.from({ length: n }, (_, i) => `g("/r${i}");`).join("")}`;
        expect(reqs(code)).toHaveLength(n);
    });

    it("follows wrappers of wrappers, with defaults and options spread", () => {
        expect(
            reqs(`
            const core = (path, opts = {}) => fetch(\`/v1\${path}\`, { credentials: "include", ...opts });
            const get = (p) => core(p);
            const post = (p, body) => core(p, { method: "POST", body: JSON.stringify(body) });
            get("/a"); post("/b", { x: 1 });
        `)
        ).toEqual(["GET /v1/a", "POST /v1/b"]);
    });

    it("resolves an object API whose methods share one request function", () => {
        expect(
            reqs(`
            const http = { request(m, u, b) { return fetch(u, { method: m, body: b }) },
                           get(u) { return this.request("GET", u) }, remove(u) { return this.request("DELETE", u) } };
            const users = { list: () => http.get("/users"), drop: (id) => http.remove("/users/" + id) };
        `)
        ).toEqual(["DELETE /users/[var id]", "GET /users"]);
    });

    it("resolves class clients: constructor arguments, fields, inheritance", () => {
        expect(
            reqs(`
            class Base { constructor(base) { this.base = base } send(m, p) { return fetch(this.base + p, { method: m }) } }
            class Users extends Base { constructor() { super("/api/users") } one(id) { return this.send("GET", "/" + id) } make() { return this.send("POST", "/new") } }
            class Teams extends Base { prefix = "/x"; all() { return this.send("GET", this.prefix) } }
            const u = new Users(); u.one(3); u.make(); new Teams("/api/teams").all();
        `)
        ).toEqual(expect.arrayContaining(["GET /api/teams/x", "GET /api/users/3", "POST /api/users/new"]));
    });

    it("follows arguments through Babel's asyncToGenerator wrappers", () => {
        expect(
            reqs(`
            function a2g(fn) { return function () { var t = this, a = arguments; return new Promise(function (r) { r(fn.apply(t, a)) }) } }
            function load(e, t) { return (load = a2g(function* (u, m) { return yield fetch("/api" + u, { method: m }) })).apply(this, arguments) }
            load("/one", "GET"); load("/two", "PUT");
        `)
        ).toEqual(["GET /api/one", "PUT /api/two"]);
    });

    it("follows async wrappers, awaited URLs and callbacks over arrays", () => {
        expect(
            reqs(`
            const base = async () => "/api/async";
            async function go() { const b = await base(); fetch(b + "/x"); }
            ["a", "b"].forEach((n) => fetch("/api/each/" + n));
            for (const k of ["c", "d"]) fetch("/api/of/" + k);
        `)
        ).toEqual(["GET /api/async/x", "GET /api/each/a", "GET /api/each/b", "GET /api/of/c", "GET /api/of/d"]);
    });
});

describe("taintwire value resolution: values", () => {
    it("reads endpoint tables, enums and property writes", () => {
        expect(
            reqs(`
            const E = { users: { list: "/users", one: (id) => \`/users/\${id}\` } };
            var K; !function (e) { e.Login = "/login"; e.Logout = "/logout" }(K || (K = {}));
            const cfg = {}; cfg.base = "/v2";
            fetch(cfg.base + E.users.list); fetch(E.users.one(uid)); fetch(K.Login);
        `)
        ).toEqual(expect.arrayContaining(["GET /v2/users", "GET /users/[var uid]", "GET /login"]));
    });

    it("builds URLs with new URL, URLSearchParams, join and replace", () => {
        expect(
            reqs(`
            const u = new URL("/search", "https://api.example.com"); u.searchParams.set("q", term); fetch(u);
            fetch("/list?" + new URLSearchParams({ page: p, size: 10 }));
            fetch(["/api", "v1", "items"].join("/"));
            fetch("/pets/{petId}/toys".replace("{petId}", id));
            fetch(\`/enc/\${encodeURIComponent("a b")}\`);
        `)
        ).toEqual([
            "GET /api/v1/items",
            "GET /enc/a%20b",
            "GET /list?page=[var p]&size=10",
            "GET /pets/[var id]/toys",
            "GET https://api.example.com/search?q=[var term]",
        ]);
    });

    it("keeps a literal path whose base isn't known, and drops the variant when the base is", () => {
        expect(reqs(`fetch(env.API + "/orders"); fetch((env.B || "https://b.example.com") + "/pay");`)).toEqual([
            "GET [MemberExpression -> env.API]/orders",
            "GET https://b.example.com/pay",
        ]);
    });

    it("names unknown parts without brackets, quotes or newlines of the source", () => {
        const [url] = callsOf("fetch(`/x/${a[b[1]].c}/${f(`\n${q}`)}/${n ? 1 : 2}`)")[0].urls;
        expect(url.replace(/\[[^\][{}\s"'?]*(?: -> )?[^\][{}\s"'?]*\]/g, "*")).toBe("/x/*/*/1");
    });

    it("reads FormData, URLSearchParams and Headers bodies with their media type", () => {
        const calls = callsOf(`
            const f = new FormData(); f.append("file", blob); f.append("kind", "avatar");
            fetch("/upload", { method: "POST", body: f });
            fetch("/token", { method: "POST", body: new URLSearchParams({ grant_type: "password" }) });
            const h = new Headers(); h.set("X-App", "1"); fetch("/h", { headers: h });
        `);
        const by = (u: string) => calls.find((c) => c.urls[0] === u)!;
        expect(by("/upload")).toMatchObject({
            body: '{"file":"[var blob]","kind":"avatar"}',
            bodyType: "multipart/form-data",
        });
        expect(by("/token")).toMatchObject({
            body: '{"grant_type":"password"}',
            bodyType: "application/x-www-form-urlencoded",
        });
        expect(by("/h").headers).toEqual({ "X-App": "1" });
    });
});

describe("taintwire request sinks", () => {
    it("reads new Request, window.fetch, sendBeacon and property-held XHRs", () => {
        expect(
            reqs(`
            fetch(new Request("/r", { method: "PUT" })); window.fetch("/w");
            navigator.sendBeacon("/beacon", d);
            class T { go() { this.x = new XMLHttpRequest(); this.x.open("PATCH", "/x"); this.x.send() } }
        `)
        ).toEqual(["GET /w", "PATCH /x", "POST /beacon", "PUT /r"]);
    });

    it("keeps axios params as query parameters", () => {
        const [c] = callsOf(`axios.get("/items", { params: { page: 1, q: term } });`);
        expect(c.query).toEqual({ page: 1, q: "[var term]" });
    });

    it("reads url-first and method-first client calls", () => {
        expect(
            reqs(
                `axios("/a", { method: "put" }); $.getJSON("/b"); client.request("DELETE", "/c/" + id); c.POST("/d", { body: x }).then(r);`
            )
        ).toEqual(["DELETE /c/[var id]", "GET /b", "POST /d", "PUT /a"]);
    });

    it("doesn't take maps, headers, routers and stores for HTTP clients", () => {
        expect(
            reqs(`
            const m = new Map(); m.set("/a", 1); m.get("/a").x;
            cache.has("/b") || cache.get("/b");
            res.headers.get("application/json");
            app.get("/route", (req, res) => res.send(1));
            const i = registry.get("/icons/x") || dflt;
        `)
        ).toEqual([]);
    });

    it("skips a file that doesn't parse and resolves the rest", () => {
        const g = FlowGraph.build([
            { filename: "bad.js", code: "function (" },
            { filename: "ok.js", code: 'fetch("/ok")' },
        ]);
        expect(resolveApiCalls(g).map((c) => c.urls)).toEqual([["/ok"]]);
    });
});
