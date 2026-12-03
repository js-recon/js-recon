import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createSync } from "tar";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const Downloader = require("cmake-js/lib/downloader.js");
const Dist = require("cmake-js/lib/dist.js");
const directories: string[] = [];

const fixture = (): { archive: Buffer; output: string } => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "jsr-cmake-tar-"));
    directories.push(root);
    const input = path.join(root, "input");
    const output = path.join(root, "output");
    fs.mkdirSync(input);
    fs.mkdirSync(output);
    fs.writeFileSync(path.join(input, "node.h"), "fixture header contents");
    const tarBytes = Buffer.concat(Array.from(createSync({ cwd: input }, ["node.h"]), (chunk) => Buffer.from(chunk)));
    return { archive: zlib.gzipSync(tarBytes), output };
};

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    for (const dir of directories.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("cmake-js tar compatibility", () => {
    it("does not cache unverified headers and waits for parallel downloads", async () => {
        const { output } = fixture();
        vi.spyOn(Dist.prototype, "_downloadShaSums").mockResolvedValue([]);
        vi.spyOn(Dist.prototype, "_downloadTar").mockImplementation(async function (this: any) {
            fs.writeFileSync(path.join(this.internalPath, "bad.h"), "unverified");
            throw new Error("checksum mismatch");
        });
        let finished = false;
        vi.spyOn(Dist.prototype, "_downloadLibs").mockImplementation(async () => {
            await new Promise((resolve) => setTimeout(resolve, 30));
            finished = true;
        });
        await expect(new Dist({ runtimeDirectory: output }).download()).rejects.toThrow("checksum mismatch");
        expect(finished).toBe(true);
        expect(fs.existsSync(path.join(output, "bad.h"))).toBe(false);
    });
    it("extracts headers and waits for extraction to finish", async () => {
        const { archive, output } = fixture();
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(archive)));
        const sum = createHash("sha256").update(archive).digest("hex");
        await expect(
            new Downloader().downloadTgz("https://example.invalid/headers.tgz", {
                cwd: output,
                hash: "sha256",
                sum,
            })
        ).resolves.toBe(sum);
        expect(fs.readFileSync(path.join(output, "node.h"), "utf8")).toBe("fixture header contents");
    });

    it("rejects a downloaded archive whose checksum does not match", async () => {
        const { archive, output } = fixture();
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(archive)));
        await expect(
            new Downloader().downloadTgz("https://example.invalid/headers.tgz", {
                cwd: output,
                hash: "sha256",
                sum: "not-the-hash",
            })
        ).rejects.toThrow("mismatch");
    });

    it("drains a gzip response after the tar end marker", async () => {
        const { archive, output } = fixture();
        const trailing = zlib.gzipSync(Buffer.alloc(1024 * 1024));
        const bytes = Buffer.concat([archive, trailing]);
        const stream = new ReadableStream({
            async start(controller) {
                controller.enqueue(archive);
                await new Promise((resolve) => setTimeout(resolve, 50));
                controller.enqueue(trailing);
                controller.close();
            },
        });
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream)));
        const sum = createHash("sha256").update(bytes).digest("hex");
        await expect(
            new Downloader().downloadTgz("https://example.invalid/headers.tgz", { cwd: output, hash: "sha256", sum })
        ).resolves.toBe(sum);
    });
});
