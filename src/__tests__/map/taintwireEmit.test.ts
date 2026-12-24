import { beforeEach, describe, expect, it } from "vitest";
import { emitApiCalls, resolveApiCalls } from "../../map/taintwire/apiCalls.js";
import { FlowGraph } from "../../map/taintwire/flowGraph.js";
import * as globals from "../../utility/globals.js";
import { generateOpenapiV3Spec } from "../../utility/openapiGenerator.js";

/** The spec `map` would write for `code`. */
const specOf = (code: string) => {
    const before = globals.getOpenapiOutput().length;
    emitApiCalls(resolveApiCalls(FlowGraph.build([{ filename: "app.js", code }])), (c) => ({
        chunkId: "1",
        functionFile: c.file,
        label: c.file,
    }));
    return generateOpenapiV3Spec(globals.getOpenapiOutput().slice(before), {});
};

describe("OpenAPI spec of taintwire's calls", () => {
    beforeEach(() => globals.setOpenapi(true));

    it("writes one operation per method and path template, with what its call sites send", () => {
        const spec = specOf(`
            fetch("/users/" + a + "?page=1", { method: "POST", body: JSON.stringify({ name: n, age: 3 }) });
            fetch("/users/" + b + "?sort=asc", { method: "POST", body: JSON.stringify({ name: "x", tags: [{ id: 1 }] }) });
        `);
        expect(Object.keys(spec.paths)).toEqual(["/users/{a}"]);
        const op = spec.paths["/users/{a}"].post;
        expect(op.parameters!.map((p) => `${p.in} ${p.name}`)).toEqual(["path a", "query page", "query sort"]);
        const schema = op.requestBody!.content["application/json"].schema;
        expect(schema.properties).toMatchObject({
            name: { type: "string", example: "x" },
            age: { type: "number" },
            tags: { type: "array", items: { type: "object", properties: { id: { type: "number" } } } },
        });
    });

    it("keeps different GraphQL operations of one endpoint apart", () => {
        const spec = specOf(`
            fetch("/graphql", { method: "POST", body: JSON.stringify({ query: "{a}" }) });
            fetch("/graphql", { method: "POST", body: JSON.stringify({ query: "{b}" }) });
        `);
        expect(Object.keys(spec.paths)).toEqual(["/graphql", "/graphql#2"]);
    });

    it("records other servers, unresolved values, media types and HTTP auth", () => {
        const spec = specOf(`
            fetch("https://api.example.com/v1/a", { headers: { Authorization: "Bearer " + t } });
            fetch(env.API + "/b", { method: "PUT", body: new URLSearchParams({ q: term }) });
        `);
        const a = spec.paths["/v1/a"].get;
        expect(a.servers).toEqual([{ url: "https://api.example.com" }]);
        expect(a.security).toEqual([{ bearerAuth: [] }]);
        expect(spec.components!.securitySchemes.bearerAuth).toEqual({ type: "http", scheme: "bearer" });
        const b = spec.paths["/b"].put;
        expect(b.servers![0]).toMatchObject({ url: "{env.API}", variables: { "env.API": {} } });
        expect(b.description).toContain("Base URL not resolved from the code: {env.API}");
        const q = b.requestBody!.content["application/x-www-form-urlencoded"].schema.properties!.q;
        expect(q["x-unresolved"]).toBe(true);
    });
});
