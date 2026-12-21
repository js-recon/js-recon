import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listSync } from "tar";
import { describe, expect, it } from "vitest";

describe("npm package contents", () => {
    it("keeps runtime files and excludes local scan artifacts", () => {
        const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "js-recon-pack-test-"));
        try {
            const project = process.cwd();
            const manifest = JSON.parse(fs.readFileSync(path.join(project, "package.json"), "utf8"));
            // Exercise the real package allowlist without installing or bundling dependencies in the fixture.
            fs.writeFileSync(
                path.join(fixture, "package.json"),
                JSON.stringify({
                    name: manifest.name,
                    version: manifest.version,
                    files: manifest.files,
                })
            );
            fs.writeFileSync(
                path.join(fixture, "npm-shrinkwrap.json"),
                JSON.stringify({
                    name: manifest.name,
                    version: manifest.version,
                    lockfileVersion: 3,
                    packages: { "": { name: manifest.name, version: manifest.version } },
                })
            );
            fs.copyFileSync(path.join(project, ".npmignore"), path.join(fixture, ".npmignore"));
            const put = (name: string) => {
                const destination = path.join(fixture, name);
                fs.mkdirSync(path.dirname(destination), { recursive: true });
                fs.writeFileSync(destination, "fixture");
            };
            const required = [
                "build/index.js",
                "scripts/postinstall-patch.mjs",
                "scripts/postinstall-completion.mjs",
                "vendor/cmake-js/package.json",
                "config.dist.yaml",
                "npm-shrinkwrap.json",
            ];
            const excluded = [
                ".resp_cache.db",
                ".resp_cache.db-wal",
                ".resp_cache.db-shm",
                ".claude/settings.local.json",
                "output/target/script.js",
                "mapped.json",
                "retire.txt",
                "retire.json",
                "retire.xml",
                "report.html",
                "run.log",
                "unrelated-local-file.txt",
            ];
            for (const name of [...required, ...excluded]) if (name !== "npm-shrinkwrap.json") put(name);
            execFileSync("npm", ["pack", "--ignore-scripts", "--offline", "--cache", path.join(fixture, "cache")], {
                cwd: fixture,
                encoding: "utf8",
                timeout: 20_000,
                env: { PATH: process.env.PATH, HOME: fixture, LANG: "C.UTF-8" },
                stdio: ["ignore", "pipe", "pipe"],
            });
            const archive = fs.readdirSync(fixture).find((file) => file.endsWith(".tgz"));
            expect(archive).toBeDefined();
            const files = new Set<string>();
            listSync({
                file: path.join(fixture, archive!),
                onReadEntry: (entry) => files.add(entry.path.replace(/^package\//, "")),
            });
            for (const name of required) expect(files.has(name), `missing ${name}`).toBe(true);
            for (const name of excluded) expect(files.has(name), `unexpected ${name}`).toBe(false);
        } finally {
            fs.rmSync(fixture, { recursive: true, force: true });
        }
    }, 30_000);
});
