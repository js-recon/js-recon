import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extract } from "tar";

// npm marks these optional dependencies as bundled through taintwire, but a
// normal install populates only the host platform. Include every supported
// prebuilt package and verify each tarball against the checked-in lockfile.
const lock = JSON.parse(fs.readFileSync("npm-shrinkwrap.json", "utf8"));
const targets = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-x64"];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "jsr-native-bundles-"));
try {
    for (const target of targets) {
        const name = `@ladybugdb/core-${target}`;
        const entry = lock.packages[`node_modules/${name}`];
        if (!entry?.version || !entry?.integrity || !entry.inBundle)
            throw new Error(`Missing bundled lock entry for ${name}`);
        const file = execFileSync("npm", ["pack", `${name}@${entry.version}`, "--silent", "--pack-destination", temp], {
            encoding: "utf8",
        })
            .trim()
            .split("\n")
            .pop();
        const archive = path.join(temp, file);
        const integrity = `sha512-${createHash("sha512").update(fs.readFileSync(archive)).digest("base64")}`;
        if (integrity !== entry.integrity) throw new Error(`Integrity mismatch for ${name}`);
        const destination = path.join("node_modules", name);
        fs.mkdirSync(destination, { recursive: true });
        await extract({ file: archive, cwd: destination, strip: 1, strict: true });
        if (!fs.existsSync(path.join(destination, "lbugjs.node"))) throw new Error(`Missing binary for ${name}`);
    }
    // The upstream published package's files list only names its current
    // platform output. Preserve its installer and JavaScript runtime when npm
    // repacks it as a bundled dependency, so installation can select a binary.
    const manifestPath = path.join("node_modules", "@ladybugdb", "core", "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.files = [...new Set([...(manifest.files ?? []), "*.js"])];
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    if (!fs.existsSync(path.join(path.dirname(manifestPath), "install.js")))
        throw new Error("Missing LadybugDB installer");
} finally {
    fs.rmSync(temp, { recursive: true, force: true });
}
