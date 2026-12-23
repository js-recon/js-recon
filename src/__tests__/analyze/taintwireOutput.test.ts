import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

vi.mock("../../analyze/helpers/initRules.js", () => ({ default: vi.fn(), initTaintwireQueries: vi.fn() })); // no download

import analyze from "../../analyze/index.js";
import { setAnalyzeTaintwire } from "../../utility/globals.js";

const AT = "n.id AS id, n.file AS file, n.line AS line, n.col AS col";
const TAINTWIRE_RULE = {
    id: "hash_html",
    name: "Hash to innerHTML",
    author: "test",
    description: "location.hash reaches innerHTML",
    js_recon_version: ">=2.1.0-alpha.2",
    tech: ["all"],
    severity: "high",
    type: "taintwire",
    steps: [
        {
            name: "source",
            message: "source",
            taintwire: {
                query: `MATCH (n:MemberExpression)-[:SON {key: 'property'}]->(p:Identifier) WHERE p.name = 'hash' RETURN ${AT}`,
            },
        },
        {
            name: "sink",
            message: "sink",
            taintwire: {
                query: `MATCH (a:AssignmentExpression)-[:SON {key: 'left'}]->(:MemberExpression)-[:SON {key: 'property'}]->(p:Identifier), (a)-[:SON {key: 'right'}]->(n) WHERE p.name = 'innerHTML' RETURN ${AT}`,
                taintFrom: "source",
            },
        },
    ],
};
const AST_RULE = {
    ...TAINTWIRE_RULE,
    id: "any_member",
    type: "ast",
    steps: [{ name: "m", message: "m", esquery: { type: "esquery", query: "MemberExpression" } }],
};

describe("analyze taintwireOutput", { timeout: 60000 }, () => {
    let dir: string;
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const run = (output?: { json: string; sarif?: string }) =>
        analyze(
            path.join(dir, "rules"),
            path.join(dir, "mapped.json"),
            "react",
            false,
            "",
            false,
            path.join(dir, "analyze.json"),
            true,
            false,
            false,
            output
        );
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "jsr-tw-out-"));
        fs.mkdirSync(path.join(dir, "rules"));
        // JSON is YAML
        fs.writeFileSync(path.join(dir, "rules/tw.yml"), JSON.stringify(TAINTWIRE_RULE));
        fs.writeFileSync(path.join(dir, "rules/ast.yml"), JSON.stringify(AST_RULE));
        const code = "const h = location.hash; document.body.innerHTML = h;";
        fs.writeFileSync(path.join(dir, "mapped.json"), JSON.stringify({ m1: { id: "m1", code } }));
        setAnalyzeTaintwire(true);
    });
    afterEach(() => {
        setAnalyzeTaintwire(false);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it("writes only the taintwire findings, as JSON and SARIF, into a directory that doesn't exist yet", async () => {
        await run({ json: path.join(dir, "out/tw.json"), sarif: path.join(dir, "out/tw.sarif") });
        const ids = (fs: { ruleId: string }[]) => new Set(fs.map((f) => f.ruleId));
        expect(ids(read("analyze.json"))).toEqual(new Set(["any_member", "hash_html"]));
        const json = read("out/tw.json");
        expect(json).toHaveLength(1);
        expect(json[0]).toMatchObject({ ruleId: "hash_html", ruleType: "taintwire" });
        const { tool, results } = read("out/tw.sarif").runs[0];
        expect(tool.driver.rules).toEqual([
            expect.objectContaining({ id: "hash_html", fullDescription: { text: TAINTWIRE_RULE.description } }),
        ]);
        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({ ruleId: "hash_html", level: "error", message: { text: "sink" } });
        const { artifactLocation, region } = results[0].locations[0].physicalLocation;
        expect(artifactLocation.uri).toBe("m1");
        expect(region).toMatchObject({ startLine: 1, startColumn: 52, snippet: { text: "h" } });
    });

    it("writes no SARIF unless asked, and an empty JSON without taintwire rules", async () => {
        fs.rmSync(path.join(dir, "rules/tw.yml"));
        fs.writeFileSync(path.join(dir, "tw.json"), `["stale"]`);
        await run({ json: path.join(dir, "tw.json") });
        expect(read("tw.json")).toEqual([]);
        expect(fs.readdirSync(dir).filter((f) => f.endsWith(".sarif"))).toEqual([]);
    });

    it("writes neither file without --analyze-taintwire", async () => {
        setAnalyzeTaintwire(false);
        await run({ json: path.join(dir, "tw.json"), sarif: path.join(dir, "tw.sarif") });
        expect(fs.existsSync(path.join(dir, "tw.json"))).toBe(false);
        expect(fs.existsSync(path.join(dir, "tw.sarif"))).toBe(false);
    });
});
