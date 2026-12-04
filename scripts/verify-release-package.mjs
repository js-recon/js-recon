import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { list } from "tar";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "jsr-release-package-"));
try {
    const output = execFileSync("npm", ["pack", "--ignore-scripts", "--silent", "--pack-destination", temp], {
        encoding: "utf8",
    }).trim();
    const entries = new Set();
    await list({ file: path.join(temp, output.split("\n").pop()), onReadEntry: (entry) => entries.add(entry.path) });
    const required = [
        "package/node_modules/fs-extra/lib/index.js",
        "package/node_modules/@ladybugdb/core/install.js",
        "package/node_modules/@ladybugdb/core/database.js",
        ...["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-x64"].map(
            (target) => `package/node_modules/@ladybugdb/core-${target}/lbugjs.node`
        ),
    ];
    for (const entry of required) if (!entries.has(entry)) throw new Error(`Missing release package file: ${entry}`);
} finally {
    fs.rmSync(temp, { recursive: true, force: true });
}
