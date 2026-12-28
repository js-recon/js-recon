import { describe, it, expect } from "vitest";
import { explain, notes, suppression } from "../../taintwire/confined.js";
import { sarifResult } from "../../taintwire/index.js";

const guard = { id: "g", kind: "if", text: "must be true", file: "a.js", line: 2, col: 4 };
const query = { id: "c", kind: "query", text: 'after "/s?q="', file: "a.js", line: 3, col: 9 };
const queryBarrier = { ...query, barrier: "the value lands in the query of a fixed URL" };
const number = {
    id: "n",
    kind: "sanitizer",
    text: "number: Number",
    file: "a.js",
    line: 3,
    col: 2,
    barrier: "the value becomes a number",
};

describe("suppression", () => {
    it("is suppressed only when a row carries a barrier, as the query pack declares", () => {
        expect(suppression({ confinements: [queryBarrier] })).toEqual({
            suppressed: true,
            suppressReason: "confinement query: the value lands in the query of a fixed URL",
        });
        expect(suppression({ interceptors: [guard], confinements: [query] })).toEqual({ suppressed: false });
        expect(suppression({})).toEqual({ suppressed: false });
    });

    it("names the barrier rows of both mechanisms, each once", () => {
        expect(
            suppression({ interceptors: [guard, number, number], confinements: [queryBarrier] }).suppressReason
        ).toBe(
            "interceptor sanitizer: the value becomes a number; confinement query: the value lands in the query of a fixed URL"
        );
    });
});

describe("explanation", () => {
    it("keeps interceptors and confinements apart, each side only when present", () => {
        expect(explain({ interceptors: [guard] })).toEqual({
            interceptors: { barrier: false, kinds: ["if"], reason: "no row is a barrier at this sink" },
        });
        expect(explain({ interceptors: [guard, number], confinements: [query, queryBarrier] })).toEqual({
            interceptors: {
                barrier: true,
                kinds: ["if", "sanitizer"],
                reason: "sanitizer: the value becomes a number",
            },
            confinements: {
                barrier: true,
                kinds: ["query"],
                reason: "query: the value lands in the query of a fixed URL",
            },
        });
        expect(explain({})).toEqual({});
    });
});

describe("notes", () => {
    const noted = { ...query, note: "might stay on this site" };

    it("lists each note once, and a note never suppresses", () => {
        expect(notes({ interceptors: [guard], confinements: [noted, noted] })).toEqual({
            notes: ["might stay on this site"],
        });
        expect(notes({ interceptors: [guard] })).toEqual({});
        expect(suppression({ confinements: [noted] })).toEqual({ suppressed: false });
    });
});

describe("sarifResult", () => {
    const finding = (confinements: object[]) => ({
        ruleId: "open_redirect_url",
        severity: "medium" as const,
        message: "m",
        id: "s",
        file: "a.js",
        line: 3,
        col: 4,
        source: { id: "src", file: "a.js", line: 1, col: 0 },
        hops: 2,
        interceptors: [guard],
        confinements: confinements as never,
    });

    it("adds confinements as related locations after the interceptors and in the property bag", () => {
        const r = sarifResult(finding([query]), "u", ["u"], ['"/s?q=" + u']);
        expect(r.relatedLocations!.map((l) => [l.id, l.message.text])).toEqual([
            [1, "source"],
            [2, "interceptor: if, must be true"],
            [3, 'confinement: query, after "/s?q="'],
        ]);
        expect(r.properties.confinements).toEqual([
            { kind: "query", text: 'after "/s?q="', file: "a.js", line: 3, column: 10, code: '"/s?q=" + u' },
        ]);
        // a confinement isn't a step of the code flow
        expect(r.codeFlows![0].threadFlows[0].locations).toHaveLength(3);
        expect(r).not.toHaveProperty("suppressions");
    });

    it("puts notes in the property bag and on their row, without a suppression", () => {
        const r = sarifResult(finding([{ ...query, note: "might stay on this site" }]), "u", ["u"], ["u"]);
        expect(r.properties.notes).toEqual(["might stay on this site"]);
        expect(r.properties.confinements![0]).toMatchObject({ note: "might stay on this site" });
        expect(r).not.toHaveProperty("suppressions");
        expect(sarifResult(finding([query]), "u").properties).not.toHaveProperty("notes");
    });

    it("marks a suppressed result with SARIF's own suppressions, and keeps the barrier on its row", () => {
        const r = sarifResult(finding([queryBarrier]), "u", ["u"], ['"/s?q=" + u']);
        expect(r.suppressions).toEqual([
            {
                kind: "external",
                status: "accepted",
                justification: "confinement query: the value lands in the query of a fixed URL",
            },
        ]);
        expect(r.properties.confinements![0]).toMatchObject({ barrier: queryBarrier.barrier });
        expect(r.properties.explanation!.confinements).toMatchObject({ barrier: true });
    });
});
