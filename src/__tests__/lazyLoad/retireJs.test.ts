import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn }));

import { RETIRE_JS_FORMATS, resolveRetireOutputPath, runRetireJs } from "../../lazyLoad/retireJs.js";

const directories: string[] = [];
const tempDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "js-recon-retire-test-"));
    directories.push(dir);
    return dir;
};

afterEach(() => {
    vi.resetAllMocks();
    for (const dir of directories.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("Retire.js report paths", () => {
    it("resolves single-target relative paths from the current directory", () => {
        expect(resolveRetireOutputPath("retire.txt", ".", false)).toBe(path.resolve("retire.txt"));
        expect(resolveRetireOutputPath("custom/findings.txt", ".", false)).toBe(path.resolve("custom/findings.txt"));
    });

    it("keeps batch reports separate for every target", () => {
        const root = tempDir();
        const first = path.join(root, "first");
        const second = path.join(root, "second");
        expect(resolveRetireOutputPath("reports/retire.txt", first, true)).toBe(path.join(first, "reports/retire.txt"));
        expect(resolveRetireOutputPath("reports/retire.txt", second, true)).toBe(
            path.join(second, "reports/retire.txt")
        );
    });

    it("rejects paths that would escape a batch target", () => {
        const root = tempDir();
        expect(() => resolveRetireOutputPath("../retire.txt", root, true)).toThrow();
        expect(() => resolveRetireOutputPath(path.join(root, "retire.txt"), root, true)).toThrow();
    });
});

describe("Retire.js formats", () => {
    it("maps formats to report extensions", () => {
        expect(RETIRE_JS_FORMATS.json).toBe("json");
        expect(RETIRE_JS_FORMATS.text).toBe("txt");
        expect(RETIRE_JS_FORMATS.cyclonedx).toBe("xml");
    });
});

describe("Retire.js invocation", () => {
    it("scans both JS extensions and treats findings as successful", async () => {
        const dir = tempDir();
        const report = path.join(dir, "retire.txt");
        spawn.mockImplementation((_executable, args: string[]) => {
            const child = new EventEmitter();
            queueMicrotask(() => {
                fs.writeFileSync(args[args.indexOf("--outputpath") + 1], "jquery 1.8.3 has known vulnerabilities\n");
                child.emit("close", 0);
            });
            return child;
        });

        await expect(runRetireJs(dir, report, "text")).resolves.toBeUndefined();
        expect(spawn).toHaveBeenCalledOnce();
        const [executable, args] = spawn.mock.calls[0];
        expect(executable).toBe(process.execPath);
        expect(args).toEqual(
            expect.arrayContaining([
                "--path",
                dir,
                "--outputformat",
                "text",
                "--outputpath",
                "--ext",
                "js,mjs",
                "--exitwith",
                "0",
            ])
        );
        expect(args[args.indexOf("--outputformat") + 1]).toBe("text");
        expect(args[args.indexOf("--outputpath") + 1]).not.toBe(report);
        expect(fs.readFileSync(report, "utf8")).toContain("jquery");
    });

    it("asks Retire.js for JSON by default", async () => {
        const dir = tempDir();
        spawn.mockImplementationOnce((_executable, args: string[]) => {
            const child = new EventEmitter();
            queueMicrotask(() => {
                fs.writeFileSync(args[args.indexOf("--outputpath") + 1], "{}");
                child.emit("close", 0);
            });
            return child;
        });
        await runRetireJs(dir, path.join(dir, "retire.json"));
        const [, args] = spawn.mock.calls[0];
        expect(args[args.indexOf("--outputformat") + 1]).toBe("json");
    });

    it("rejects scanner failure and missing output", async () => {
        const dir = tempDir();
        const report = path.join(dir, "retire.txt");
        fs.writeFileSync(report, "previous report");
        spawn.mockImplementationOnce(() => {
            const child = new EventEmitter();
            queueMicrotask(() => child.emit("close", 2));
            return child;
        });
        await expect(runRetireJs(dir, report)).rejects.toThrow();
        expect(fs.readFileSync(report, "utf8")).toBe("previous report");

        spawn.mockImplementationOnce(() => {
            const child = new EventEmitter();
            queueMicrotask(() => child.emit("close", 0));
            return child;
        });
        await expect(runRetireJs(dir, report)).rejects.toThrow();
    });

    it("includes the scanner's database error in the failure", async () => {
        const dir = tempDir();
        spawn.mockImplementationOnce((_command, args) => {
            const child = new EventEmitter();
            queueMicrotask(() => {
                fs.writeFileSync(args[args.indexOf("--outputpath") + 1], "Database download failed");
                child.emit("close", 1);
            });
            return child;
        });
        await expect(runRetireJs(dir, path.join(dir, "retire.txt"))).rejects.toThrow("Database download failed");
    });

    it("rejects subprocess startup errors", async () => {
        const dir = tempDir();
        spawn.mockImplementationOnce(() => {
            const child = new EventEmitter();
            queueMicrotask(() => child.emit("error", new Error("unable to start")));
            return child;
        });
        await expect(runRetireJs(dir, path.join(dir, "retire.txt"))).rejects.toThrow("unable to start");
    });
});
