import fs from "fs";
import path from "path";
import { printMsg, MSG } from "../../../utility/printMsg.js";
import * as globals from "../../../utility/globals.js";
import { Chunk, Chunks } from "../../../utility/interfaces.js";
import { isNextJsFrameworkChunk } from "../../babel-legacy/next_js/resolveFetch.js";
import { buildImportedBy, routeForChunk } from "../../babel-legacy/next_js/resolveServerActions.js";
import { ApiCall, emitApiCalls, linkedGraphs, resolveApiCalls } from "../apiCalls.js";
import { FlowGraph, FlowNode, kids } from "../flowGraph.js";
import { asText, makeResolver, textOf } from "../valueResolver.js";

export interface ServerAction {
    /** The createServerReference call's offset in `file`. */
    offset: number;
    /** The graph file the action is defined in. */
    file: string;
    line: number;
    actionId: string;
    actionName?: string;
    /** JSON array of argument hints (`<string:name>` or a literal), "" when no call site was found. */
    body: string;
    call?: { offset: number; file: string; line: number };
}

// Same hint format as the legacy resolver: literals as-is, anything unresolved as `<string:name>`.
const hint = (value: string | undefined): string => {
    if (value === undefined) return "<string:arg>";
    if (!value.startsWith("[")) return value;
    const name = /([\w$]+)(?:\(\))?\]$/.exec(value)?.[1];
    return `<string:${name ?? "arg"}>`;
};

/**
 * Every `createServerReference(...)` in a taintwire graph, with its call-site argument hints when
 * the reference is called in the same module (cross-module calls aren't followed).
 */
export const resolveServerActions = (graph: FlowGraph): ServerAction[] => {
    const { ev, reached, calleeName } = makeResolver(graph);
    const first = (n: FlowNode | undefined) => (n ? ev(n).map((v) => asText(textOf(v)))[0] : undefined);
    const literal = (n: FlowNode | undefined) => (n?.type === "StringLiteral" ? (n.value ?? undefined) : undefined);
    const actions: ServerAction[] = [];
    // createServerReference(actionId, callServer, …, actionName): direct, `X.createServerReference(...)` or `(0, X.c)(...)`
    for (const c of graph.ofType("CallExpression")) {
        if (calleeName(c) !== "createServerReference") continue;
        const args = kids(c, "arguments");
        const actionId = literal(args[0]) ?? "";
        if (!/^[0-9a-f]{40,}$/i.test(actionId)) continue;
        // where the reference is called: its result flowing to a callee
        const site = [...reached(c)].find((x) => x.key === "callee" && x.parent?.type === "CallExpression")?.parent;
        const hints = site ? kids(site, "arguments").map((a) => hint(first(a))) : [];
        actions.push({
            offset: c.start,
            file: c.file,
            line: c.line,
            actionId,
            actionName: literal(args[4]),
            body: hints.length > 0 ? JSON.stringify(hints) : "",
            call: site && { offset: site.start, file: site.file, line: site.line },
        });
    }
    return actions;
};

/** A module's span in its chunk file. */
interface ModuleSpan {
    chunk: Chunk;
    start: number;
    end: number;
}

/**
 * Where each module of `chunks` sits in its chunk file. The legacy extractors store a factory's own
 * source behind a rewritten prefix (`func_<id> = ` or `function webpack_<id> `), so the rest of it is
 * found verbatim in the file.
 */
export const moduleSpans = (chunks: Chunks, directory: string): Map<string, ModuleSpan[]> => {
    const byFile = new Map<string, ModuleSpan[]>();
    const texts = new Map<string, string>();
    for (const chunk of Object.values(chunks)) {
        if (!chunk.code || !chunk.file) continue;
        if (!texts.has(chunk.file)) {
            const p = path.join(directory, chunk.file);
            texts.set(chunk.file, fs.existsSync(p) ? fs.readFileSync(p, "utf-8") : "");
        }
        const body = chunk.code.replace(/^(?:func_[\w$]+ = |function webpack_[\w$]+ )/, "");
        const start = texts.get(chunk.file)!.indexOf(body);
        if (start < 0) continue;
        if (!byFile.has(chunk.file)) byFile.set(chunk.file, []);
        byFile.get(chunk.file)!.push({ chunk, start, end: start + body.length });
    }
    return byFile;
};

/** The innermost module of `spans` containing `offset` of `file`. */
const moduleAt = (spans: Map<string, ModuleSpan[]>, file: string, offset: number): Chunk | undefined => {
    let best: ModuleSpan | undefined;
    for (const s of spans.get(file) ?? [])
        if (s.start <= offset && offset < s.end && (!best || s.end - s.start < best.end - best.start)) best = s;
    return best?.chunk;
};

/**
 * taintwire counterpart of the legacy Next.js resolvers (resolveFetch, resolveAxios,
 * resolveNewRequest, resolveServerActions): loads the chunk files the modules of `chunks` come from
 * into one linked taintwire graph, so values flow between modules through the webpack/Turbopack
 * registry, finds fetch / XHR / HTTP-client / config-object calls and Server Actions,
 * maps each back to the module it's in and registers it with the OpenAPI output collector.
 */
const taintwire_next = async (chunks: Chunks, directory: string): Promise<void> => {
    printMsg(MSG.Header, "[i] Resolving Next.JS API calls and Server Actions with taintwire");

    const spans = moduleSpans(chunks, directory);
    const files = [...new Set(Object.values(chunks).map((c) => c.file))].filter(
        (f) => f && fs.existsSync(path.join(directory, f))
    );

    // Each result is re-keyed to the module it sits in. Calls outside every module (webpack runtime) and
    // inside Next.js runtime modules (router, RSC, stylesheet loader) are dropped like the legacy resolver does.
    const calls: ApiCall[] = [];
    const actions: ServerAction[] = [];
    let dropped = 0;
    const moduleOf = (at: { file: string; offset: number }): string | undefined => {
        const chunk = moduleAt(spans, at.file, at.offset);
        return !chunk || isNextJsFrameworkChunk(chunk.code) ? undefined : chunk.id;
    };
    const found: ServerAction[] = [];
    for (const graph of linkedGraphs(directory, files)) {
        for (const call of resolveApiCalls(graph)) {
            const mod = moduleOf(call);
            if (mod === undefined) dropped++;
            else calls.push({ ...call, file: mod });
        }
        found.push(...resolveServerActions(graph));
    }
    for (const action of found) {
        const mod = moduleOf(action);
        if (mod === undefined) {
            dropped++;
            continue;
        }
        const callMod = action.call && moduleOf(action.call);
        const call = action.call && callMod !== undefined ? { ...action.call, file: callMod } : undefined;
        actions.push({ ...action, file: mod, call });
    }
    if (dropped > 0) printMsg(MSG.Info, `[i] Skipped ${dropped} call(s) in Next.js runtime code`);

    const emitted = emitApiCalls(calls, (call) => {
        const functionFile = path.join(directory, chunks[call.file].file);
        return { chunkId: call.file, functionFile, label: `chunk ${call.file} ("${functionFile}":${call.line})` };
    });

    const importedBy = buildImportedBy(chunks);
    const seenActionIds = new Set<string>();
    for (const action of actions) {
        if (seenActionIds.has(action.actionId)) continue;
        seenActionIds.add(action.actionId);
        const chunk = chunks[action.file];
        const route = routeForChunk(chunks, importedBy, chunk);
        const label = action.actionName ? `${action.actionName} (${action.actionId})` : action.actionId;
        printMsg(MSG.Info, `[+] Server Action '${label}' at route '${route}' (chunk ${chunk.id})`);
        if (action.body) printMsg(MSG.Run, `    Args: ${action.body}`);
        globals.addOpenapiOutput({
            url: route,
            method: "POST",
            path: route,
            headers: {
                Accept: "text/x-component",
                "next-action": action.actionId,
                "Content-Type": "text/plain;charset=UTF-8",
            },
            body: action.body,
            chunkId: chunk.id,
            functionFile: path.resolve(directory, chunk.file),
            functionFileLine: action.line,
            summary: action.actionName,
            serverActionCallChunkId: action.call?.file,
            serverActionCallFile: action.call ? path.resolve(directory, chunks[action.call.file].file) : undefined,
            serverActionCallLine: action.call?.line,
        });
    }

    printMsg(
        MSG.Run,
        `[✓] taintwire found ${calls.length} Next.JS API call(s) (${emitted} URL(s) registered) and ${seenActionIds.size} Server Action(s) across ${files.length} chunk file(s)`
    );
};

export default taintwire_next;
