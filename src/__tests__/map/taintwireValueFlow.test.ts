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

    it("keeps a glued file name on an unknown base, and drops URLs that name nothing", () => {
        expect(
            reqs(
                `fetch(cfg.base + "Worker.json"); fetch("/" + x); fetch(\`http://\${h}:\${Number(p)}\`); fetch(\`\${o}?a=1\`);`
            )
        ).toEqual(["GET [MemberExpression -> cfg.base]Worker.json"]);
    });
});

describe("taintwire value resolution: what the caller passes", () => {
    it("doesn't take an unset variable for an empty path segment", () => {
        expect(
            reqs(`
            function C() { const [id, set] = useState(""), [f] = useState(""); pick(set);
                fetch(\`/docs/\${id}/v1/\${f}.yaml\`); fetch("/users/" + id + "/posts"); fetch("/items/".concat(id));
                const file = f.endsWith(".yml") ? f : f + ".yml"; fetch("/specs/" + file); }
            fetch("/list" + (q ? "/" + q : "")); fetch(\`/opt/\${q ? "a" : ""}\`);
        `)
        ).toEqual([
            "GET /docs/[var id]/v1/[var f].yaml",
            "GET /items/[var id]",
            "GET /list",
            "GET /list/[var q]",
            "GET /opt/",
            "GET /opt/a",
            "GET /specs/[var f].yml",
            "GET /users/[var id]/posts",
        ]);
    });

    it("applies a conditional method only to the callers that meet it", () => {
        expect(
            reqs(`
            function call(path, opts) { const o = { headers: {} }; if (null != opts && opts.body) { o.method = "POST"; o.body = JSON.stringify(opts.body) } return fetch("/api/auth" + path, o); }
            call("/csrf"); call("/session", {}); call("/_log", { body: { a: 1 } });
        `)
        ).toEqual(["GET /api/auth/csrf", "GET /api/auth/session", "POST /api/auth/_log"]);
    });

    it("picks a conditional's branch, and ES5 defaults, by the caller's arguments", () => {
        expect(
            reqs(`
            const send = (u, body) => fetch(u, { method: body ? "POST" : "GET", body });
            send("/a"); send("/b", { x: 1 });
            function g(u) { var o = arguments.length > 1 && void 0 !== arguments[1] ? arguments[1] : {}; return fetch(u, o); }
            g("/c"); g("/d", { method: "PUT" });
        `)
        ).toEqual(["GET /a", "GET /c", "POST /b", "PUT /d"]);
    });

    it("gives both methods when the condition isn't known", () => {
        expect(reqs(`const o = {}; if (flag) o.method = "DELETE"; fetch("/x", o);`)).toEqual(["DELETE /x", "GET /x"]);
    });

    it("ignores an empty fallback base when the client has another", () => {
        expect(
            reqs(
                `const c = axios.create({ baseURL: env.API ?? (dev ? "" : "https://a.example.com/v1") }); c.get("/orders");`
            )
        ).toEqual(["GET https://a.example.com/v1/orders"]);
    });

    it("joins doubled slashes without taking the first segment for a host", () => {
        expect(reqs(`const b = "" ; const f = (p) => fetch(\`\${b}/\${p}\`); f("/orders/" + id);`)).toEqual([
            "GET /orders/[var id]",
        ]);
    });

    it("keeps the instances of a hook that returns request functions apart", () => {
        expect(
            reqs(`
            function useApi(base) { const run = (m, p = "") => fetch("/api" + base + p, { method: m });
                return { get: (p) => run("GET", p), del: (p) => run("DELETE", p) }; }
            function A() { const users = useApi("/users"), { del } = useApi("/teams"); users.get("/" + id); del("/" + tid); }
        `)
        ).toEqual(["DELETE /api/teams/[var tid]", "GET /api/users/[var id]"]);
    });
});

describe("taintwire client receivers", () => {
    it("tells a client from a map held under the same property name of something else", () => {
        expect(
            reqs(`
            const get = (t, e) => (e && (o.params = e), l.a.get("https://api.example.com" + t, o));
            get("/shops"); cache.a.set("k", 1); cache.a.get("/not/a/request");
        `)
        ).toEqual(["GET https://api.example.com/shops"]);
    });

    it("doesn't make requests of other calls by adding the default base", () => {
        expect(
            reqs(
                `axios.defaults.baseURL = "/v1"; q.delete("b"); mods.get(path); axios.get("/a"); this.fetch("/slugs/" + s + ".json");`
            )
        ).toEqual(["GET /slugs/[var s].json", "GET /v1/a"]);
    });

    it("accepts a space inside a rooted path of a known client", () => {
        expect(reqs(`async function f() { await api.post("/articles/ " + id + "/hide"); }`)).toEqual([
            "POST /articles/ [var id]/hide",
        ]);
    });
});

describe("taintwire client classes", () => {
    it("keeps the method and body of each call of a client class with their URL", () => {
        const calls = callsOf(`
            class Base {
                constructor(c) { this.root = c.url; this.onRequest = c.onRequest; }
                prepare(p, o) {
                    const n = { ...o, headers: mix(this.h, o?.headers) };
                    if (n.json) { n.body = JSON.stringify(n.json); delete n.json; }
                    const u = new URL(\`\${this.root}\${p}\`);
                    if (n.params) for (const [k, v] of Object.entries(n.params)) u.searchParams.append(k, v);
                    return [u, n];
                }
                async fetch(p, o) {
                    const [u, r] = this.prepare(p, o); let i = r;
                    this.onRequest && (i = await this.onRequest(u, r));
                    return this.queue.fetch(u, i);
                }
                async *stream(o) {
                    yield* retry(async () => {
                        const [u, r] = this.prepare(o.path, { method: o.method || "GET", json: o.json });
                        return this.queue.fetch(u, r);
                    });
                }
            }
            class Jobs extends Base {
                count(q) { return this.fetch("/jobs/count", { method: "POST", json: { q } }); }
                list() { return this.fetch("/jobs"); }
                remove(id) { return this.fetch(\`/jobs/\${id}\`, { method: "DELETE" }); }
                watch(id) { return this.stream({ path: \`/jobs/\${id}/events\`, method: "PUT", json: { id } }); }
            }
        `);
        expect(
            calls.map((c) => `${c.method} ${c.urls.map((u) => u.replace(/^\[.*?\]/, ""))} ${c.body}`).sort()
        ).toEqual([
            "DELETE /jobs/[var id] ",
            "GET /jobs ",
            'POST /jobs/count {"q":"[var q]"}',
            'PUT /jobs/[var id]/events {"id":"[var id]"}',
        ]);
    });

    it("follows a class and async methods compiled to ES5, put on every Vue component", () => {
        const gen = (args: string, body: string) =>
            `wrap(regeneratorRuntime.mark(function t(${args}) { return regeneratorRuntime.wrap(function (t) {
                for (;;) switch (t.prev = t.next) { case 0: ${body} } }, t, this); }))`;
        expect(
            reqs(`
            var is = function () { function t() {} return make(t, null, [{ key: "empty", value: function (t) { return !t } }]), t }();
            var Api = function () {
                function t() { this.o = {} } var l;
                return make(t, [
                    { key: "init", value: function (t) { this.http = axios.create(t) } },
                    { key: "client", value: function (t) { return t && t.http ? t.http : this.http } },
                    { key: "run", value: function (t) { return t() } },
                    { key: "path", value: function (t, e) { var o = "".concat(t); return is.empty(e) || (o += "/".concat(e)), o } },
                    { key: "post", value: (l = ${gen(
                        "a, b, d, o",
                        `var l = this.client(o), v = this.path(a, b); return t.next = 2, this.run(${gen("", "return l.post(v, d);")});`
                    )}, function (t, e, n, o) { return l.apply(this, arguments) }) },
                ]), t }();
            var api = new Api();
            var plugin = function (ctx, inject) { api.init({ baseURL: ctx.env.API }); inject("api", api) };
            var page = { methods: { send() { this.$api.post("tickets", "create", this.m); this.$api.post("notes") } } };
        `)
        ).toEqual([
            "POST [MemberExpression -> ctx.env.API]/notes",
            "POST [MemberExpression -> ctx.env.API]/tickets/create",
        ]);
    });

    it("finds requests of a config extended with Object.assign and handed on", () => {
        expect(
            reqs(`
            const send = async (c, o) => { const { url, method, data } = o;
                const r = Object.assign({ headers: {}, url: url.startsWith(c.at()) ? url : c.at() + url, method }, data && { data });
                return c.options.client(c, r); };
            const a = (c) => send(c, { url: "/me/emails", method: "GET" });
            const b = (c, { id }) => send(c, { url: \`/me/emails/\${id}\`, method: "DELETE" });
        `).map((x) => x.replace(/\[call:[^\]]*\]/, ""))
        ).toEqual(expect.arrayContaining(["DELETE /me/emails/[var id]", "GET /me/emails"]));
    });
});

describe("taintwire strings built with +=", () => {
    it("reads them in order, with the parts the caller's arguments add", () => {
        expect(
            reqs(`
            function url(a, b, q) { var o = "/x/" + a; if (b != null) o += "/" + b; if (q) o += "?q=" + q; return o }
            axios.get(url("one")); axios.get(url("two", "sub"));
            function page(id) { let u = "/items"; if (ok(id)) u += "/" + id; u += "/tail"; return fetch(u) }
            page(k);
            let v = "/early"; fetch(v); v += "/late"; fetch(v);
        `)
        ).toEqual([
            "GET /early",
            "GET /early/late",
            "GET /items/[var k]/tail",
            "GET /items/tail",
            "GET /x/one",
            "GET /x/two/sub",
        ]);
    });
});

describe("taintwire request hosts and ids", () => {
    it("reads a host built from parts, with or without the page's protocol", () => {
        expect(
            reqs(`
            const host = () => "in.".concat(location.hostname.split(".")[1], ".com");
            const send = (m, u) => { const x = new XMLHttpRequest(); x.open(m, "".concat(location.protocol).concat(u)); };
            fetch("//" + host() + "/log/" + e.name);
            send("POST", "https://a.example.com/t"); send("GET", "//b.example.com/u");
        `).map((x) => x.replace(/\[[^\]]*\]/g, "{}"))
        ).toEqual(["GET //b.example.com/u", "GET //in.{}.com/log/{}", "POST https://a.example.com/t"]);
    });

    it("takes the ids of sample data for a parameter", () => {
        expect(
            reqs(`const notes = [{ id: 1 }, { id: 2 }]; const ORG = 7;
                notes.map((n) => fetch(\`/notes/\${n.id}/pin\`)); fetch(\`/orgs/\${ORG}\`);`)
        ).toEqual(["GET /notes/[MemberExpression -> n.id]/pin", "GET /orgs/7"]);
    });

    it("takes them for a parameter through a handler too", () => {
        expect(
            reqs(`const notes = [{ id: 1 }, { id: 2 }]; const pin = async (n) => { await fetch(\`/notes/\${n}/pin\`); };
                notes.map((x) => h("li", { onClick: () => pin(x.id) }));`)
        ).toEqual(["GET /notes/[var n]/pin"]);
    });

    it("follows a request function handed to a helper, each with its own calls", () => {
        expect(
            reqs(`const call = (send, method, path) => send("/v1" + path, { method });
                const api = (u, o) => fetch("https://api.example.com" + u, o);
                const files = (u, o) => fetch("https://files.example.com" + u, o);
                call(api, "DELETE", "/users/1"); call(files, "PUT", "/upload");`)
        ).toEqual(["DELETE https://api.example.com/v1/users/1", "PUT https://files.example.com/v1/upload"]);
    });

    it("reads .value of refs, not of elements found by name", () => {
        expect(
            reqs(`fetch("/a/" + ref("x").value); fetch("/b/" + vue.ref("y").value);
                fetch("/c/" + form.querySelector("#email").value);`)
        ).toEqual(["GET /a/x", "GET /b/y", "GET /c/[MemberExpression -> form.querySelector().value]"]);
    });

    it("doesn't take a query added to an unknown URL, or a placeholder URL, for an endpoint", () => {
        expect(
            reqs(`fetch(cfg.url + "&lastEventId=" + id); fetch(new URL("https://example.com"));
                fetch("/feed/" + name + "&since=" + t); fetch("/a&b=1/c");`)
        ).toEqual(["GET /a&b=1/c", "GET /feed/[var name]?since=[var t]"]);
    });

    it("applies a parameter's default when the caller passes nothing", () => {
        const code = (head: string) => `async function call(path, cfg, ${head}
                const init = {}; if (req?.body) { init.body = JSON.stringify(req.body); init.method = "POST"; }
                return fetch(cfg.base + path, init);
            }
            const cfg = { base: "/api" };
            call("/csrf", cfg); call("/session", cfg, { body: { a: 1 }, req: { body: { a: 1 } } });`;
        const want = ["GET /api/csrf", "POST /api/session"];
        expect(reqs(code("req = {}) {"))).toEqual(want);
        expect(reqs(code("{ req } = {}) {"))).toEqual(want);
        expect(
            reqs(
                code(
                    ") { const { ctx, req = ctx?.req } = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : {};"
                )
            )
        ).toEqual(want);
    });

    it("follows a generated client, whose hook lists are rebuilt from themselves", () => {
        const t = Date.now();
        const got = callsOf(`
            class Hooks { _fns; constructor() { this._fns = []; } use(f) { this._fns = [...this._fns, f]; }
                eject(f) { const i = this._fns.indexOf(f); this._fns = [...this._fns.slice(0, i), ...this._fns.slice(i + 1)]; }
                swap(a, b) { this._fns = [...this._fns.filter((f) => f !== a), b, ...this._fns.filter((f) => f === b)]; } }
            const conf = { BASE: "/api", hooks: new Hooks() };
            const bodyOf = (o) => { if (o.body !== undefined) return o.media ? JSON.stringify(o.body) : o.body; };
            const send = async (c, o, url, body) => { let q = { body, method: o.method }; for (const f of c.hooks._fns) q = await f(q); return fetch(url, q); };
            const request = (c, o) => send(c, o, c.BASE + o.url, bodyOf(o));
            conf.hooks.use((q) => { q.n = 1; return q; });
            request(conf, { method: "GET", url: "/items" });
            request(conf, { method: "POST", url: "/items", body: { name: "a" }, media: "application/json" });`);
        expect(got.map((c) => `${c.method} ${c.urls} ${c.body}`).sort()).toEqual([
            "GET /api/items ",
            'POST /api/items {"name":"a"}',
        ]);
        expect(Date.now() - t).toBeLessThan(8000);
    });

    it("follows a function returned by the function that wraps it", () => {
        expect(
            reqs(`
            var api = (function () {
                var t = wrap(function* t(e) { var m = e.method, n = void 0 === m ? "GET" : m, u = e.url, f = void 0 === u ? null : u; return yield fetch("/api/" + f, { method: n }); });
                return function (e) { return t.apply(this, arguments); };
            })();
            api({ url: "shots/" + id }); api({ url: "sites", method: "PUT" });
            const make = (base) => (path) => fetch(base + path); const a = make("/a"), b = make("/b"); a("/one"); b("/two");`)
        ).toEqual(["GET /a/one", "GET /api/shots/[var id]", "GET /b/two", "PUT /api/sites"]);
    });

    it("reads numbers passed for a path parameter as examples of it", () => {
        expect(
            reqs(
                "const list = async (page = 1, size = 50) => fetch(`/list/${page}/${size}`); list(); const V = 2; fetch(`/v${V}/x`);"
            )
        ).toEqual(["GET /list/[var page]/[var size]", "GET /v2/x"]);
    });

    it("tells superagent requests from lookups, and responses from requests", () => {
        expect(
            reqs(`
            function up(s, done) {
                var url = conf(s) ? conf(s).base + "/api/upload" : "https://w.example.org/api/upload", p = agent().post(url).query(s.key);
                s.id && p.set("x-id", s.id);
                p.send(s).end(function (e, r) { done(e, r, url); });
            }
            up(x, cb); lookup().get("/nope").query("x");
            const res = { url: "/response", ok: r.ok, status: r.status, body: b }; done(res);`).filter(
                (x) => !x.startsWith("POST [call")
            )
        ).toEqual(["POST https://w.example.org/api/upload"]);
    });

    it("follows a path built up in a parameter, and one of several branches", () => {
        expect(
            reqs(`
            function link(e, t) { e = "/v2/models/" + e; t = t || {}; skip(t.g) || (e += "/grades/" + t.g); e += "/link"; return fetch(e); } link("m1", z);
            function file(v, w) { var u = "/a/"; if (v) u += "one.json"; else if (w) { u += "two.json"; } else u += "three.json"; return fetch(u); } file(n, m);`)
        ).toEqual([
            "GET /a/one.json",
            "GET /a/three.json",
            "GET /a/two.json",
            "GET /v2/models/m1/grades/[MemberExpression -> z.g]/link",
            "GET /v2/models/m1/link",
        ]);
    });

    it("lets a caller's options replace the defaults they're merged into", () => {
        expect(
            reqs(`
            function Engine(t) { this.opts = Object.assign({ path: "/engine.io" }, t); fetch("https://h.example.net" + this.opts.path + "/q"); }
            function Manager(t) { (t = t || {}).path = t.path || "/socket.io"; new Engine(t); } new Manager();`)
        ).toEqual(["GET https://h.example.net/socket.io/q"]);
    });

    it("puts hosts, bases and relative paths where they belong", () => {
        expect(
            reqs(`
            fetch("https://" + r.host + r.path + ".json"); fetch("../../rel/x.json"); fetch(new URL("rel/a", "https://a.example.net").toString());
            fetch(new URL(\`\${c.index}/_search\`, "https://b.example.net").href);
            const u = new URL("/cart/" + id, "https://c.example.net"); fetch(u.pathname + u.search + u.hash);`)
        ).toEqual([
            "GET /cart/[var id]",
            "GET /rel/x.json",
            "GET https://[MemberExpression -> r.host]/[MemberExpression -> r.path].json",
            "GET https://a.example.net/rel/a",
            "GET https://b.example.net/[MemberExpression -> c.index]/_search",
        ]);
        // a storage wrapper isn't a client because of what it's made with
        expect(
            reqs(`
            const k = (function (w) { try { const e = window[w]; return new Store(e); } catch (x) {} })("localStorage");
            function Store(d) { this.d = d; } Store.prototype.get = function (e) { return JSON.parse(this.d.getItem(e)); }; Store.prototype.set = function (e, v) { this.d.setItem(e, v); };
            k.set("failed", true); const bad = () => true === k.get("failed"), h = k.get("host:" + z) || q;`)
        ).toEqual([]);
    });

    it("follows arrays filled with push, and defaults of options that aren't given", () => {
        expect(
            reqs(`
            function file(t, e) { var n = (e && e.addOn) || "", o = (e && e.base) || t.license + n; return "/css/" + o + "." + ((e && e.suffix) || t.method); }
            function load(t) {
                var l = []; l.push({ id: "main", url: file(t) });
                t.shim && t.shim.enabled && l.push({ id: "shim", addOn: "-shims" }); t.face && t.face.enabled && l.push({ id: "face", addOn: "-face" });
                l.map(function (o) { return fetch(o.url || file(t, { addOn: o.addOn })); });
            }
            load({ license: "free", method: "css", shim: { enabled: true }, face: { enabled: false } });`)
        ).toEqual(["GET /css/free-shims.css", "GET /css/free.css"]);
    });

    it("follows the rest of a destructured object", () => {
        expect(
            reqs(`
            function send(url, opts) { const { silent, ...rest } = { ...opts }; return fetch(url, { signal, ...rest }); }
            send("/a", { silent: true, method: "PUT" }); send("/b", {});
            function only({ url, ...init }) { return fetch(url, init); }
            only({ url: "/c", method: "DELETE" });`)
        ).toEqual(["DELETE /c", "GET /b", "PUT /a"]);
    });

    it("follows a declared function that a factory returns, also through a getter", () => {
        expect(
            reqs(`
            function make(base = {}) { function run(u, o) { const c = typeof base == "function" ? base(o) : base; return fetch(u, { ...c, ...o }); } return run; }
            const go = make(); go("/a", { method: "PUT" }); go("/b", {});
            function compiled(d) { return Object.defineProperty(function () { throw 1; }, "__make", { enumerable: false, get: () => d.make }); }
            const kit = compiled({ make(e = {}) { function run(u, o) { return fetch(u, { ...e, ...o }); } return run; } }), use = kit.__make();
            use("/c", { method: "POST" }); use("/d", {});`)
        ).toEqual(["GET /b", "GET /d", "POST /c", "PUT /a"]);
    });

    it("finds how the object behind a request object was constructed", () => {
        expect(
            reqs(`
            class Base { on() {} }
            class Req extends Base { constructor(uri, o) { super(); this.method = o.method || "GET"; this.uri = uri; this.create(); } create() { const x = new XMLHttpRequest(); x.open(this.method, this.uri, true); x.send(); } }
            class Transport extends Base { constructor(o) { super(); this.opts = o; } uri() { return "https://" + this.opts.host + this.opts.path; } }
            class Polling extends Transport { request(e = {}) { return Object.assign(e, this.opts), new Req(this.uri(), e); } poll() { this.request().on("data", f); } write(d) { this.request({ method: "POST", data: d }).on("ok", g); } }
            const kinds = { polling: Polling };
            class Engine extends Base {
                constructor(host, t = {}) { super(); this.host = host; this.opts = Object.assign({ path: "/engine" }, t); this.open(); }
                make(kind) { return new kinds[kind](Object.assign({}, this.opts, { host: this.host })); }
                open() { this.make("polling").poll(); } probe(kind) { const t = this.make(kind); t.write("probe"); }
            }
            class Manager extends Base { constructor(u, t) { super(); (t = t || {}).path = t.path || "/socket"; this.opts = t; this.uri = u; this.open(); } open() { this.engine = new Engine(this.uri, this.opts); } }
            new Manager("h.example", {});`)
        ).toEqual(["GET https://h.example/socket", "POST https://h.example/socket"]);
    });

    it("keeps an unknown part inside a path rather than its empty default", () => {
        expect(
            reqs(
                `function setup(e) { fetch(\`/api\${e.entity ?? ""}/export\`); fetch(\`/search\${e.query ?? ""}\`); fetch((e.base || "") + "/users"); }`
            )
        ).toEqual(["GET /api[MemberExpression -> e.entity]/export", "GET /search", "GET /users"]);
    });

    it("keeps the path of a method nobody calls next to a literal one of another method", () => {
        expect(
            reqs(`
            class Api { constructor(o) { this.base = o.url; } send(u, o) { return fetch(this.base + u, o); } run(id) { return this.send(\`/runs/\${id}\`); } batch() { return this.send("/runs/batch"); } }
            new Api({ url: "https://h.example" }).batch();`)
        ).toEqual(["GET https://h.example/runs/[var id]", "GET https://h.example/runs/batch"]);
    });

    it("decides startsWith, endsWith and includes from the known part of a text", () => {
        expect(
            reqs(`
            function send(u) { return fetch(u.startsWith("http") ? u : "/api" + (u.startsWith("/") ? u : "/" + u)); }
            send("https://h.example/a"); send("/b"); send("c"); send(\`/d/\${id}\`);
            function file(p) { return fetch(p.endsWith(".json") ? p : p + (p.includes("?") ? "&" : "?") + "f=json"); } file("/e.json"); file("/f?a=1"); file("/g");`)
        ).toEqual([
            "GET /api/b",
            "GET /api/c",
            "GET /api/d/[var id]",
            "GET /e.json",
            "GET /f?a=1&f=json",
            "GET /g?f=json",
            "GET https://h.example/a",
        ]);
    });

    it("doesn't take a navigation described as {url, type} for a request", () => {
        expect(
            reqs(`
            function go(u, t) { return begin({ url: u, type: t, delta: 1 }); } go("/admin/x", "enter"); go("/admin/y", kind);
            function ask(u, t) { return lib({ url: u, type: t, success: done }); } ask("/api/x", "POST");`)
        ).toEqual(["POST /api/x"]);
    });

    it("keeps the ? of a query that is added under conditions", () => {
        expect(
            reqs(`
            function flags(r, t, o) { let c = "", s = "/evalx/" + r; t && (c = "h=" + t); o && (c = c + (c ? "&" : "") + "why=1"); return fetch(s + (c ? "?" : "") + c); }
            flags(env, hash, opt.why);`)
                .join("\n")
                .split(/[\n|]/)
                .filter((u) => u.includes("=") && !u.includes("?"))
        ).toEqual([]);
    });

    it("takes the host after an unknown scheme for a host, not a path segment", () => {
        expect(
            reqs(`
            const host = \`\${cfg.proto()}//\${cfg.host}\`; fetch(\`\${host}/embed/\${id}\`);
            axios.create({ baseURL: cfg.base }).get(\`\${d.scheme}://\${d.host}/api/\${d.id}\`);`)
        ).toEqual([
            "GET //[MemberExpression -> cfg.host]/embed/[var id]",
            "GET //[MemberExpression -> d.host]/api/[MemberExpression -> d.id]",
        ]);
    });

    it("applies writes to the pathname and search of a URL", () => {
        expect(
            reqs(`
            function load(url) { const d = new URL(url); d.pathname = d.pathname.replace(/\\/$/, "") + "/data.json"; d.searchParams.append("x", "1"); return fetch(d.href); }
            load(new URL("/a/", "https://h.example")); load(new URL("/b", location.href));
            const e = new URL("https://h.example"); e.pathname = \`/v1/\${id}\`; e.search = "a=1"; fetch(e.toString());`)
        ).toEqual([
            "GET [MemberExpression -> location.href]/b/data.json?x=1",
            "GET https://h.example/a/data.json?x=1",
            "GET https://h.example/v1/[var id]?a=1",
        ]);
    });

    it("keeps the origin and the query of an unknown URL out of its path", () => {
        expect(
            reqs(`
            function load(r) { const n = new URL(r); n.pathname = r.pathname.replace(/\\/$/, "") + "/data.json"; return fetch(n.href); }
            load(new URL(location.href)); load(new URL(p.origin + fix(p.pathname) + p.search + p.hash));
            load(new URL(new URL(p.origin + "/a").href, document.baseURI));`)
        ).toEqual([
            "GET [MemberExpression -> location.href][MemberExpression -> location.href.pathname]/data.json",
            "GET [MemberExpression -> p.origin]/a/data.json",
            "GET [MemberExpression -> p.origin][call:fix()]/data.json",
        ]);
    });

    it("takes protocol, host and port of the page as its own origin", () => {
        expect(
            reqs(`
            const abs = (e) => { var t = location.protocol + "//" + location.hostname + (location.port ? ":" + location.port : ""); if (!e) return t; var n = e; return n.match(/^https?:\\/\\//) || (n = "" + t + n), n; };
            fetch(new URL(abs("/lookup")).toString()); fetch(new URL(abs("/other")).pathname);`)
        ).toEqual(["GET /lookup", "GET /other"]);
    });

    it("lets the outer of two nested writes to a variable count", () => {
        expect(
            reqs(`
            const host = () => "h." + x.y + ".com"; function url(e) { var n = e.host, s = void 0 === n ? "" : n; (s = (s = "function" == typeof s ? s() : s) || host()); return "https://" + s + "/events"; }
            fetch(url({}));`)
        ).toContain("GET https://h.[MemberExpression -> x.y].com/events");
    });

    it("applies one of two writes to a URL that exclude each other", () => {
        expect(
            reqs(`
            const hub = (b) => { const o = new URL(b); return o.pathname.endsWith("/") ? (o.pathname += "negotiate") : (o.pathname += "/negotiate"), o.toString(); }; fetch(hub(c.url), { method: "POST" });
            const send = (e) => { let t = new URL(e); return "" === t.pathname || "/" === t.pathname ? (t.pathname = "/api/send") : (t.pathname = t.pathname + "/api/send"), t.href; }; fetch(send(c.end)); fetch(send("https://h.example/"));
            const voices = (b, own) => { const u = new URL(b), e = "/voices/list"; if (own) { u.pathname = "/ws/v1"; } else u.pathname = e; return u.toString(); }; fetch(voices("https://v.example/", c.own));`)
        ).toEqual([
            "GET [MemberExpression -> c.end][MemberExpression -> c.end.pathname]/api/send",
            "GET https://h.example/api/send",
            "GET https://v.example/voices/list",
            "POST [MemberExpression -> c.url][MemberExpression -> c.url.pathname]/negotiate",
        ]);
    });

    it("follows a loop that joins URL parts from rest parameters", () => {
        expect(
            reqs(`
            const LEAD = /^\\.?\\//; const some = (u) => u && u !== "/"; const slash = (u = "", r) => (r ? /\\/$|\\/\\?/.test(u) : u.endsWith("/")); const end = (u = "", r) => { if (!r) return slash(u) ? u : u + "/"; return u; };
            function join(e, ...t) { let n = e || ""; for (let e of t.filter((e) => some(e))) if (n) { let t = e.replace(LEAD, ""); n = end(n) + t; } else n = e; return n; }
            fetch(join("/api", "/users/", "me")); fetch(join("", "/_i18n", "en", "messages.json")); fetch(join(join("/v1/", "a"), "b/c")); fetch(join(cfg.host, "list"));`)
        ).toEqual(["GET /_i18n/en/messages.json", "GET /api/users/me", "GET /list", "GET /v1/a/b/c"]);
    });

    it("cuts an ending off only the text that has it", () => {
        expect(
            reqs(`
            const get = (a) => { const r = a.endsWith("/") ? a.slice(0, -1) : a; return fetch(r); }; get("/live/"); get("/stats"); get(k.x + "/v1/all");
            function q(e) { return "&" === e[e.length - 1] && (e = e.slice(0, -1)), e; } fetch(q("/q/list")); fetch("/abcd".slice(0, -1));`)
        ).toEqual(["GET /abc", "GET /live", "GET /q/list", "GET /stats", "GET [MemberExpression -> k.x]/v1/all"]);
        const field = reqs(
            `class Api { constructor(u) { this.url = u; this.url.endsWith("/") && (this.url = this.url.slice(0, -1)); } runs() { return fetch(this.url + "/runs"); } } new Api("https://h.example/api/v1").runs();`
        );
        expect(field.filter((r) => r.includes("h.example"))).toEqual(["GET https://h.example/api/v1/runs"]);
    });

    it("joins each of several hosts by its own ending", () => {
        expect(
            reqs(`
            const hosts = { dev: "http://dev.example", prod: "https://h.example/" };
            function ends(e = "") { return e.endsWith("/"); }
            function cut(e = "") { return (ends(e) ? e.slice(0, -1) : e) || "/"; }
            function add(e = "") { return e.endsWith("/") ? e : e + "/"; }
            function join(e, ...r) { let o = e || ""; for (const t of r) if (o) { o = add(o) + t.replace(/^\\//, ""); } else o = t; return o; }
            const a = (env) => fetch(join(cut(hosts[env]), "/x")); a(z.env);`)
        ).toEqual(["GET http://dev.example/x", "GET https://h.example/x"]);
    });

    it("applies successive writes to one URL in order", () => {
        expect(
            reqs(`
            const http = (e) => { let t = new URL(e); return ((t.protocol = t.protocol.replace(/^ws/i, "http")), (t.pathname = t.pathname.replace(/\\/+$/, "").replace(/\\/websocket$/i, "")), "" === t.pathname || "/" === t.pathname ? (t.pathname = "/api/send") : (t.pathname = t.pathname + "/api/send"), t.href); };
            class C { constructor(u) { this.end = u + "/websocket"; this.http = http(this.end); } send(b) { return fetch(this.http, { method: "POST", body: b }); } }
            new C("wss://db.example.net/live/v1").send(x); const v = new URL("https://h.example/v2/"); v.pathname += "items"; fetch(v);`)
        ).toEqual(["GET https://h.example/v2/items", "POST https://db.example.net/live/v1/api/send"]);
    });

    it("doesn't take maps held in a field or the browser's Cache for HTTP clients", () => {
        expect(
            reqs(`
            class Tags { constructor() { this.tagMap = new Map(); } } function add(n, k, v) { n.tagMap.set(k, v); } function stop(e, x) { var t = e.tagMap.get("/" + x.path + "/$default"); e.provider.stop(t); }
            async function warm(r) { const c = await caches.open("start"); await c.put("/", r); }
            function user(e, id) { return e.http.get("/users/" + id); }
            const i = { default: w.i }, j = { default: w.j }; i.default.set("k", 1); j.default.get("/me").then(show);
            add(w.a, "x", 1); stop(w.a, w.q); warm(w.r); user(w.z, 2).then(show);`)
        ).toEqual(["GET /me", "GET /users/2"]);
    });

    it("takes a variable that gets and posts rooted paths for an HTTP client, and a discarded call for a request", () => {
        expect(
            reqs(`
            function api(t) { return { async a() { return t.get("/dirs/"); }, async b(r) { return t.post("/dirs/", { r }); }, async c(id) { return t.get(\`sync/\${id}/diff/\`); } }; }
            function cache(m) { return { a() { return m.get("/k"); }, b(v) { return m.put("/k", v); }, c() { return m.has("/k"); }, d() { return m.get("a/b"); } }; }
            w.x = api(w.axios); w.y = cache(w.lru);
            btn.onclick = () => void w.z.post("https://h.example/ping"); void w.m.get("k/v");`)
        ).toEqual(["GET /dirs/", "GET sync/[var id]/diff/", "POST /dirs/", "POST https://h.example/ping"]);
    });

    it("pairs the method and the URL set under one test", () => {
        expect(
            reqs(`
            const save = async (s) => { let m = "POST", u = "/api/shops"; s.id && ((m = "PUT"), (u = \`/api/shops/\${s.id}\`)); await $fetch(u, { method: m, body: s }); }; save(x);
            function set(on) { var method = "POST", del = ""; if (!on) { method = "DELETE"; del = "/" + v.id; } jQuery.ajax({ url: "/srv/tags" + del, method: method, data: { on } }); } set(v.on);`)
        ).toEqual([
            "DELETE /srv/tags/[MemberExpression -> v.id]",
            "POST /api/shops",
            "POST /srv/tags",
            "PUT /api/shops/[MemberExpression -> x.id]",
        ]);
    });

    it("keeps only the last step of a variable changed in steps", () => {
        expect(
            reqs(`
            function file(e) { let t = e.replace(/\\.html$/, ""); if (((t = decodeURIComponent(t)), inBrowser)) { t = (t.slice(1) || "index") + ".md"; let r = MAP[t]; if (r || ((t = t.slice(0, -3) + "_index.md"), (r = MAP[t])), !r) return null; t = \`/assets/\${t}\`; } return t; }
            fetch(file(p.path));`)
        ).toEqual([
            "GET /assets/[call:e.replace()].md",
            "GET /assets/[call:e.replace()]_index.md",
            "GET /assets/index.md",
            "GET /assets/index_index.md",
        ]);
    });

    it("merges options with a defaults helper: rest parameters, reduce and copy loops", () => {
        expect(
            reqs(`
            function one(e, t) { const i = Object.assign({}, t); for (const s in e) { const o = e[s]; o != null && (i[s] = o); } return i; }
            const defaults = (...t) => t.reduce((n, r) => one(n, r), {});
            const call = (u, o) => $fetch(u, defaults(o, { baseURL: "/base", headers: {} })); const login = (b) => call("auth/login", { method: "post", body: b }); login(x.y);`)
        ).toEqual(["POST /base/auth/login"]);
    });

    it("doesn't lose a path parameter that starts out empty, or put a query or a host in the path", () => {
        expect(
            reqs(`
            const cart = ref(""); function add(r) { let s = "/api/carts/{cartId}/items"; s = s.replace("{cartId}", encodeURIComponent("" + r)); return fetch(s, { method: "POST" }); } add(cart.value);
            fetch("https://" + a.hostname + a.pathname + "/list" + a.search + "&rich=1"); const b = tags[0].href; fetch(new URL(new URL(z.url + "/data.json", b).href, b));`)
        ).toEqual([
            "GET [MemberExpression -> tags.0.href]/[MemberExpression -> z.url]/data.json",
            "GET https://[MemberExpression -> a.hostname]/[MemberExpression -> a.pathname]/list?rich=1",
            "POST /api/carts/[var cartId]/items",
        ]);
    });

    it("follows a client stored as the global $fetch, with its base", () => {
        expect(
            reqs(`
            function make(g) { let run = async function (u, o) { return (await g.fetch(u, o))._data; }; return (run.create = (d) => make({ ...g, defaults: d })), run; }
            var client = make({ fetch: globalThis.fetch }); globalThis.$fetch || (globalThis.$fetch = client.create({ baseURL: "/base" }));
            var send = globalThis.$fetch; function use(u, r) { return start(() => { let f = r.$fetch || send; return f(u, r); }); }
            use("/a", {}); use("/b", { method: "PUT" });`)
        ).toEqual(["GET /base/a", "PUT /base/b"]);
    });

    it("takes a proxied object for what it proxies, whatever a cache holds", () => {
        expect(
            reqs(`
            var known = new WeakMap(); function reactive(e) { if (!isObject(e)) return e; let a = known.get(e); if (a) return a; let s = new Proxy(e, handlers); return known.set(e, s), s; }
            function go(u, r) { let opts = reactive({ ...r, cache: 1 }); return fetch(u, { signal, ...opts }); } go("/a", { method: "PUT" }); go("/b", {});`)
        ).toEqual(["GET /b", "PUT /a"]);
    });

    it("reads .value of a computed ref through its getter", () => {
        expect(
            reqs(`
            class Computed { constructor(f) { this.fn = f; this._value = void 0; } get value() { return refresh(this), this._value; } }
            function refresh(c) { c._value = c.fn(c._value); }
            function computed(f) { return new Computed(f); }
            function use(url) { const u = computed(() => (typeof url == "function" ? url() : url)); return start(() => fetch(u.value)); }
            use("/a"); use(() => "/b/" + id.value);`)
        ).toEqual(["GET /a", "GET /b/[MemberExpression -> id.value]"]);
    });

    it("keeps a request that the only known caller skips", () => {
        expect(
            reqs(`
            async function load(u) { return (await fetch(u)).json(); }
            async function init({ set = "native", locale: d = "en" }) { load(\`/sets/\${set}.json\`); "en" == d ? use(B) : await load(\`/i18n/\${d}.json\`); }
            init({});`)
        ).toEqual(["GET /i18n/en.json", "GET /sets/native.json"]);
    });

    it("copes with a property written under a condition on that property", () => {
        expect(
            reqs(`
            class Io { constructor() { this.at = null; } }
            function send(q, b) { if (q.at) throw Error("active"); q.at = "/api"; return fetch(q.at + b); }
            send(new Io(), "/list");`)
        ).toEqual(["GET /api/list"]);
    });

    it("leaves out the callers that never reach a request, unless none does", () => {
        expect(
            reqs(`
            function get(e, m) { if (m) return fetch("/post/" + e, { method: "POST" }); return fetch("/any/" + e); }
            get("a"); get("b", {});
            function off(e, m) { if (m) fetch("/flag/" + e); } off("c");`)
        ).toEqual(["GET /any/a", "GET /flag/c", "POST /post/b"]);
        // next-auth: only a server-side request makes it a POST
        const got = callsOf(`
            function data(e, t) { return run.apply(this, arguments); }
            function run() { return (run = wrap(R.mark(function t(e, r) { var i, u, a, f, h, v = arguments; return R.wrap(function (t) { for (;;) switch ((t.prev = t.next)) { case 0:
                return ((u = (i = v.length > 2 && void 0 !== v[2] ? v[2] : {}).ctx), (f = void 0 === (a = i.req) ? null == u ? void 0 : u.req : a),
                    (h = { headers: {} }), null != f && f.body && ((h.body = JSON.stringify(f.body)), (h.method = "POST")), fetch("/auth/" + e, h)); } }, t); }))).apply(this, arguments); }
            data("providers", S);`);
        expect(got.map((c) => `${c.method} ${c.urls} ${c.body}`)).toEqual(["GET /auth/providers "]);
    });

    it("fills printf-style paths and compiled `x?.id`", () => {
        expect(
            reqs(`
            const fmt = (e, ...t) => { let r = 0; return e.replace(/%s/g, () => encodeURIComponent(t[r++])); };
            fetch(fmt("/1/push/%s", s));
            function own(e) { return fetch("/by-owner/".concat(null == e ? void 0 : e.id)); } own(null);`)
        ).toEqual(["GET /1/push/[var arg]", "GET /by-owner/[var e.id]"]);
    });

    it("doesn't take a cache or JSON.stringify({url}) for a client", () => {
        expect(
            reqs(`
            C.prototype.set = function (t, e) { this.lru.remove(t), this.lru.put(t, { data: e }); }; C.prototype.clear = function () { this.lru.removeAll(); };
            function C(n) { this.lru = make(n); } const c = new C(9); c.set("/api/v2", 1);
            function save(e, t) { localStorage[k] = JSON.stringify({ url: e, data: t }); } save("/entries", 1);`)
        ).toEqual([]);
    });

    it("copes with a condition on a value that depends on the condition", () => {
        const got = reqs(
            `function f(a) { var b = c ? a : "/x", c = b ? a : "/y"; if (c) fetch("/api" + b); } f("/z");`
        );
        expect(got.length).toBeGreaterThan(0);
    });

    it("lets the callers of a function that hands its parameter on decide a condition", () => {
        expect(
            reqs(`const call = (path, opts) => fetch("/api" + path, { method: opts?.body ? "POST" : "GET" });
                const token = (o) => call("/csrf", o); const session = (o) => call("/session", o);
                token(); session({ body: "x" });`)
        ).toEqual(["GET /api/csrf", "POST /api/session"]);
    });

    it("splits a URL that isn't fully known", () => {
        expect(
            reqs(`const send = (url, method) => {
                    const [path, query] = url.split("?");
                    return fetch("/api" + path, { method });
                };
                send("/checks/" + e.id + "?all=1", "DELETE"); send("/checks?all=1", "GET");`)
        ).toEqual(["DELETE /api/checks/[MemberExpression -> e.id]", "GET /api/checks"]);
    });

    it("finds the preload requests of Sapper pages", () => {
        expect(reqs("async function preload({ params: p }) { return this.fetch(`blog/${p.slug}.json`); }")).toEqual([
            "GET blog/[MemberExpression -> p.slug].json",
        ]);
    });
});

it("stays fast on objects merged from merged objects", () => {
    const steps = Array.from(
        { length: 11 },
        (_, i) => `const s${i + 1} = Object.assign({}, s${i}, s${i}, s${i}, s${i}, s${i});`
    );
    const start = Date.now();
    const got = reqs(`const s0 = { base: "/api" }; ${steps.join("\n")}
        fetch(s11.base + "/items"); fetch(s11.missing + "/other");`);
    expect(got).toContain("GET /api/items");
    expect(Date.now() - start).toBeLessThan(5000);
}, 60_000);
