import { describe, it, expect } from "vitest";
import { getZodPlaceholderType, getOpenApiType, generateOpenapiV3Spec } from "../../utility/openapiGenerator.js";
import type { OpenapiOutputItem } from "../../utility/globals.js";

describe("getZodPlaceholderType", () => {
    it("returns string for <string>", () => {
        expect(getZodPlaceholderType("<string>")).toBe("string");
    });

    it("returns number for <number>", () => {
        expect(getZodPlaceholderType("<number>")).toBe("number");
    });

    it("returns boolean for <boolean>", () => {
        expect(getZodPlaceholderType("<boolean>")).toBe("boolean");
    });

    it("returns array for <array>", () => {
        expect(getZodPlaceholderType("<array>")).toBe("array");
    });

    it("returns object for <object>", () => {
        expect(getZodPlaceholderType("<object>")).toBe("object");
    });

    it("returns null for non-placeholder string", () => {
        expect(getZodPlaceholderType("hello")).toBeNull();
    });

    it("returns null for non-string input", () => {
        expect(getZodPlaceholderType(42)).toBeNull();
        expect(getZodPlaceholderType(null)).toBeNull();
        expect(getZodPlaceholderType({})).toBeNull();
    });

    it("returns null for partial placeholder (no closing bracket)", () => {
        expect(getZodPlaceholderType("<string")).toBeNull();
    });
});

describe("getOpenApiType", () => {
    it("returns string for string value", () => {
        expect(getOpenApiType("hello")).toBe("string");
    });

    it("returns number for number value", () => {
        expect(getOpenApiType(42)).toBe("number");
    });

    it("returns boolean for boolean value", () => {
        expect(getOpenApiType(true)).toBe("boolean");
    });

    it("returns object for plain object", () => {
        expect(getOpenApiType({})).toBe("object");
    });

    it("returns array for array value", () => {
        expect(getOpenApiType([])).toBe("array");
    });

    it("returns string for null (OpenAPI 3.0 has no null type)", () => {
        expect(getOpenApiType(null)).toBe("string");
    });

    it("uses Zod placeholder type for <number>", () => {
        expect(getOpenApiType("<number>")).toBe("number");
    });

    it("uses Zod placeholder type for <boolean>", () => {
        expect(getOpenApiType("<boolean>")).toBe("boolean");
    });

    it("returns string for <unknown> placeholder (fallback in map)", () => {
        expect(getOpenApiType("<unknown>")).toBe("string");
    });
});

const makeItem = (overrides: Partial<OpenapiOutputItem>): OpenapiOutputItem => ({
    url: "https://example.com/api/test",
    path: "/api/test",
    method: "GET",
    chunkId: "chunk1",
    headers: {},
    body: null,
    ...overrides,
});

describe("generateOpenapiV3Spec", () => {
    it("returns a valid OpenAPI 3.0 spec skeleton when no items provided", () => {
        const spec = generateOpenapiV3Spec([], {});
        expect(spec.openapi).toBe("3.0.0");
        expect(spec.paths).toEqual({});
    });

    it("adds a path entry for a single item", () => {
        const items = [makeItem({ path: "/api/users", method: "GET" })];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/users"]).toBeDefined();
        expect(spec.paths["/api/users"]["get"]).toBeDefined();
    });

    it("normalises method to lowercase", () => {
        const items = [makeItem({ path: "/api/create", method: "POST" })];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/create"]["post"]).toBeDefined();
    });

    it("prepends a leading slash to paths that lack one", () => {
        const items = [makeItem({ path: "api/no-slash", method: "GET" })];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/no-slash"]).toBeDefined();
    });

    it("strips absolute URL and keeps only pathname", () => {
        const items = [makeItem({ path: "https://example.com/api/data", method: "GET" })];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/data"]).toBeDefined();
    });

    it("keeps path placeholders of absolute URLs as path params", () => {
        const items = [makeItem({ path: "https://example.com/api/[var id]/posts", method: "GET" })];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/{id}/posts"]["get"].parameters).toContainEqual(
            expect.objectContaining({ name: "id", in: "path" })
        );
    });

    it("deduplicates identical (path, method) with fragment suffix", () => {
        const items = [
            makeItem({ path: "/api/users", method: "GET" }),
            makeItem({ path: "/api/users", method: "GET" }),
        ];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/users"]).toBeDefined();
        expect(spec.paths["/api/users#2"]).toBeDefined();
    });

    it("replaces placeholder tokens in path using replacePlaceholders", () => {
        const items = [makeItem({ path: "/api/[var userId]/profile", method: "GET" })];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/{userId}/profile"]).toBeDefined();
    });

    it("puts the methods of one path template on one path, whatever their parameters are called", () => {
        const items = [
            makeItem({ path: "/api/users/[var a]", method: "GET" }),
            makeItem({ path: "/api/users/[var b]", method: "DELETE" }),
        ];
        const spec = generateOpenapiV3Spec(items, {});
        expect(Object.keys(spec.paths)).toEqual(["/api/users/{a}"]);
        expect(spec.paths["/api/users/{a}"]["delete"].parameters).toEqual([
            expect.objectContaining({ name: "a", in: "path" }),
        ]);
    });

    it("falls back to GET for unknown method string", () => {
        const items = [makeItem({ path: "/api/weird", method: "PROPFIND" })];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/api/weird"]["get"]).toBeDefined();
    });

    it("gives GET and HEAD no request body, but keeps one when the method is unknown", () => {
        const op = (method: string, body: string) => {
            const { requestBody, description } = generateOpenapiV3Spec([makeItem({ path: "/a", method, body })], {})
                .paths["/a"][method === "HEAD" ? "head" : "get"]; // prettier-ignore
            return [!!requestBody, /passes a body/.test(description ?? "")];
        };
        expect(op("GET", '{"q":"x"}')).toEqual([false, true]);
        expect(op("HEAD", "[var e]")).toEqual([false, false]);
        expect(op("[var m]", '{"q":"x"}')).toEqual([true, false]);
        expect(op("[var m]", "[var e]")).toEqual([false, false]);
    });

    it("types a value that wasn't resolved by the conversion that made it", () => {
        const body = '{"qty":"[call:Number()]","page":"[call:parseInt()]","on":"[call:Boolean()]","code":"[var x]"}';
        const op = generateOpenapiV3Spec([makeItem({ path: "/a", method: "POST", body })], {}).paths["/a"]["post"];
        const fields = op.requestBody!.content["application/json"].schema.properties!;
        expect(Object.values(fields).map((f) => f.type)).toEqual(["number", "integer", "boolean", "string"]);
        expect(fields.qty).toEqual({
            type: "number",
            description: "Not resolved from the code: [call:Number()]",
            "x-unresolved": true,
        });
    });

    it("says nothing about responses it can't know", () => {
        const op = generateOpenapiV3Spec([makeItem({ path: "/a", method: "GET" })], {}).paths["/a"]["get"];
        expect(Object.keys(op.responses)).toEqual(["200", "default"]);
        for (const r of Object.values(op.responses)) expect(r.content).toEqual({ "*/*": { schema: {} } });
    });

    it("includes tags when collectionFolder is set on item", () => {
        const items = [
            { ...makeItem({ path: "/graphql", method: "POST" }), collectionFolder: "GraphQL" } as OpenapiOutputItem,
        ];
        const spec = generateOpenapiV3Spec(items, {});
        expect(spec.paths["/graphql"]["post"].tags).toContain("GraphQL");
    });
});
