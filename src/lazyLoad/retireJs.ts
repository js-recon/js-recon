import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

// Retire.js output formats (`--outputformat`) and the extension of the default report file for each.
export const RETIRE_JS_FORMATS: Record<string, string> = {
    text: "txt",
    json: "json",
    jsonsimple: "json",
    cyclonedx: "xml",
    cyclonedxJSON: "json",
    cyclonedxJSON1_6: "json",
    cyclonedxJSON1_6_VEX: "json",
    cyclonedxJSON1_7: "json",
    cyclonedxJSON1_7_VEX: "json",
};

export const resolveRetireOutputPath = (
    output: string,
    workingDir: string,
    isBatch: boolean,
    label: string = "Retire.js"
): string => {
    if (!output.trim()) throw new Error(`${label} output path cannot be empty`);
    if (isBatch && path.isAbsolute(output)) throw new Error(`${label} output path must be relative in batch mode`);
    const root = path.resolve(workingDir);
    const result = path.resolve(root, output);
    const relative = path.relative(root, result);
    if (
        isBatch &&
        (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    ) {
        throw new Error(`${label} output path must stay inside the target directory in batch mode`);
    }
    return result;
};

export const runRetireJs = async (downloadDir: string, outputPath: string, format: string = "json"): Promise<void> => {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const temporary = path.join(path.dirname(outputPath), `.retire-${randomUUID()}.tmp`);
    try {
        const cli = require.resolve("retire/lib/cli.js");
        await new Promise<void>((resolve, reject) => {
            const child = spawn(
                process.execPath,
                [
                    cli,
                    "--path",
                    downloadDir,
                    "--outputformat",
                    format,
                    "--outputpath",
                    temporary,
                    "--ext",
                    "js,mjs",
                    "--exitwith",
                    "0",
                ],
                { stdio: "inherit" }
            );
            child.once("error", reject);
            child.once("close", (code) => {
                if (code === 0) return resolve();
                const detail = fs.existsSync(temporary) ? fs.readFileSync(temporary, "utf8").trim() : "";
                reject(new Error(`Retire.js exited with code ${code}${detail ? `: ${detail}` : ""}`));
            });
        });
        if (!fs.existsSync(temporary)) throw new Error("Retire.js did not write a report");
        fs.renameSync(temporary, outputPath);
    } finally {
        fs.rmSync(temporary, { force: true });
    }
};
