import { OpenapiOutputItem } from "./globals.js";
import { Chunks } from "./interfaces.js";
import * as globalsUtil from "./globals.js";
import replacePlaceholders, { splitServer } from "./replaceUrlPlaceholders.js";

export interface Schema {
    type: string;
    description?: string;
    example?: any;
    nullable?: boolean;
    items?: Schema | Record<string, never>;
    properties?: { [key: string]: Schema };
    /** The value wasn't resolved: `example` is a placeholder, and the type is a guess. */
    "x-unresolved"?: true;
}

export interface Parameter {
    name: string;
    in: "query" | "header" | "path" | "cookie";
    description?: string;
    required?: boolean;
    schema: Schema;
}

export interface RequestBody {
    content: {
        [mediaType: string]: {
            schema: Schema;
            example?: any;
        };
    };
}

export interface Response {
    description: string;
    content?: { [mediaType: string]: { schema: Schema | Record<string, never> } };
}

export interface Server {
    url: string;
    description?: string;
    variables?: { [name: string]: { default: string; description?: string } };
}

export interface OperationObject {
    summary: string;
    description?: string;
    responses: {
        [statusCode: string]: Response;
    };
    parameters?: Parameter[];
    requestBody?: RequestBody;
    tags?: string[];
    servers?: Server[];
    security?: { [scheme: string]: string[] }[];
    [key: string]: any; // allows x- extension fields
}

export interface PathItemObject {
    [method: string]: OperationObject;
}

export interface OpenAPISpec {
    openapi: string;
    info: {
        title: string;
        description: string;
        version: string;
    };
    servers: Array<{
        url: string;
        description: string;
    }>;
    paths: {
        [path: string]: PathItemObject;
    };
    components?: { securitySchemes: { [name: string]: { type: string; scheme: string } } };
}

/**
 * Returns the OpenAPI type string corresponding to the given value.
 *
 * If the value is null, returns "string" as OpenAPI 3.0 doesn't have a 'null' type.
 * If the value is an array, returns "array".
 * If the value is a primitive type (string, number, boolean), returns the corresponding OpenAPI type.
 * If the value is an object, returns "object".
 * For other types, returns "string" as a fallback.
 * @param value - The value to determine the OpenAPI type for
 * @returns The OpenAPI type string corresponding to the given value
 */
// Zod-style placeholder strings emitted by traceBody (e.g. "<number>", "<date>",
// "<array>") carry the field's real type even though they're stringified. Map
// them back to an OpenAPI type so the spec doesn't collapse every body field
// to `type: "string"`.
const ZOD_PLACEHOLDER_TYPE_MAP: { [k: string]: string } = {
    string: "string",
    number: "number",
    integer: "integer",
    bigint: "integer",
    boolean: "boolean",
    date: "string",
    array: "array",
    object: "object",
    enum: "string",
    literal: "string",
    unknown: "string",
    coerce: "string",
};

export const getZodPlaceholderType = (value: any): string | null => {
    if (typeof value !== "string") return null;
    const match = /^<([a-zA-Z]+)>$/.exec(value);
    if (!match) return null;
    return ZOD_PLACEHOLDER_TYPE_MAP[match[1]] ?? null;
};

export const getOpenApiType = (value: any): string => {
    if (value === null) {
        return "string"; // OpenAPI 3.0 doesn't have a 'null' type, use nullable
    }
    if (Array.isArray(value)) {
        return "array";
    }
    const placeholderType = getZodPlaceholderType(value);
    if (placeholderType) return placeholderType;
    const jsType = typeof value;
    if (["string", "number", "boolean", "object"].includes(jsType)) {
        return jsType;
    }
    return "string"; // Fallback for other types
};

const isPlaceholder = (value: any): boolean => typeof value === "string" && /^(?:\[[^\][]+\]|\{[^{}]+\})$/.test(value);

/** The type a conversion in the code gives a value that wasn't resolved: `Number(x)`, `parseInt(x, 10)`, `Boolean(x)`. */
const convertedType = (value: any): string | undefined => {
    const by = isPlaceholder(value) ? /^\[call:(?:\w+\.)?(\w+)\(\)\]$/.exec(value)?.[1] : undefined;
    return /^(?:Number|parseFloat)$/.test(by ?? "")
        ? "number"
        : by === "parseInt"
          ? "integer"
          : by === "Boolean"
            ? "boolean"
            : undefined;
};

const schemaOf = (value: any, depth = 0): Schema => {
    const converted = convertedType(value);
    if (converted)
        return { type: converted, description: `Not resolved from the code: ${value}`, "x-unresolved": true };
    const schema: Schema = { type: getOpenApiType(value) };
    // OpenAPI requires `items`; `{}` means any
    if (schema.type === "array")
        schema.items = Array.isArray(value) && value.length > 0 && depth < 8 ? schemaOf(value[0], depth + 1) : {};
    else if (value && typeof value === "object" && depth < 8)
        schema.properties = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, schemaOf(v, depth + 1)]));
    if (depth === 0 || value === null || typeof value !== "object") schema.example = value;
    if (value === null) schema.nullable = true;
    if (isPlaceholder(value)) schema["x-unresolved"] = true;
    return schema;
};

/** Without `content` a response is declared to have no body. */
const ANY_BODY = { "*/*": { schema: {} } };

const serverOf = (url: string): Server => {
    const names = [...url.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]);
    if (names.length === 0) return { url };
    const variables = Object.fromEntries(
        names.map((n) => [n, { default: n, description: "Not resolved from the code" }])
    );
    return { url, variables };
};

const originOf = (url: string): string | undefined => {
    try {
        return new URL(url).origin;
    } catch {
        return undefined;
    }
};

/**
 * Generates an OpenAPI v3 spec based on the given OpenAPI output items.
 *
 * @param items - The OpenAPI output items to generate the spec from
 * @param chunks - The chunks of API endpoints that the items belong to
 * @returns The generated OpenAPI v3 spec
 */
export const generateOpenapiV3Spec = (items: OpenapiOutputItem[], _chunks: Chunks): OpenAPISpec => {
    const spec: OpenAPISpec = {
        openapi: "3.0.0",
        info: {
            title: "API Collection",
            description: "A collection of API endpoints discovered by js-recon.",
            version: "1.0.0",
        },
        servers: [
            {
                url: globalsUtil.getTargetUrl() || "{{baseUrl}}",
                description: "Base URL for the API",
            },
        ],
        paths: {},
    };

    // Tracks how many times we've already seen the same (path, method) so a
    // second callsite gets a disambiguating fragment on its path key rather than
    // being silently dropped. OpenAPI paths are opaque strings so a `#N` suffix
    // is preserved by tools that key on it.
    const callsiteCounts = new Map<string, number>();
    const templates = new Map<string, string>();

    for (const item of items) {
        const { server, path: urlPath } = splitServer(
            replacePlaceholders(typeof item.path === "string" ? item.path : "")
        );
        const [pathOnly, queryString = ""] = urlPath.split("#")[0].split(/\?([\s\S]*)/);
        const ownPathKey = (pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`).replace(
            /[\s"<>\\^`|[\]]/g,
            encodeURIComponent
        );
        // OpenAPI takes `/users/{a}` and `/users/{b}` for one path: the first names are kept
        const template = ownPathKey.replace(/\{[^{}]+\}/g, "{}");
        const basePathKey = templates.get(template) ?? ownPathKey;
        templates.set(template, basePathKey);
        const VALID_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);
        const rawMethod = typeof item.method === "string" ? item.method.toLowerCase() : "";
        const methodIsValid = VALID_METHODS.has(rawMethod);
        const method = methodIsValid ? rawMethod : "get";

        const dedupeKey = `${method} ${basePathKey}`;
        const seenBefore = callsiteCounts.get(dedupeKey) ?? 0;
        const pathKey = seenBefore === 0 ? basePathKey : `${basePathKey}#${seenBefore + 1}`;
        callsiteCounts.set(dedupeKey, seenBefore + 1);

        if (!spec.paths[pathKey]) {
            spec.paths[pathKey] = {};
        }

        // Avoid overwriting if the same path & method already processed (only
        // possible now when two identical items collide on the disambiguated
        // path — guard kept for safety).
        if (spec.paths[pathKey][method]) {
            continue;
        }

        const parameters: Parameter[] = Object.entries(item.headers || {}).map(([name, value]): Parameter => ({
            name,
            in: "header",
            required: true, // Assuming headers found are required for the call to succeed as intended
            schema: schemaOf(value),
        }));

        // Extract path parameters. The negative lookbehind/lookahead avoids
        // matching the inner braces of a `{{var}}` collection-level placeholder
        // (e.g. `{{graphqlEndpoint}}`) as a path parameter.
        const pathParams = pathKey.match(/(?<!\{)\{([^{}]+)\}(?!\})/g);
        if (pathParams) {
            for (const p of pathParams) {
                const paramName = p.slice(1, -1);
                parameters.push({
                    name: paramName,
                    in: "path",
                    required: true,
                    schema: { type: "string", example: "any" },
                });
            }
        }

        // Query parameters, from the URL and from the call's options. A query that isn't resolved at all (`?{qs}`) has no names.
        const query = new Map<string, unknown>(
            [...new URLSearchParams(queryString)].filter(([name]) => name && !isPlaceholder(name))
        );
        for (const [name, value] of Object.entries(item.query ?? {})) if (!query.has(name)) query.set(name, value);
        for (const [name, value] of query)
            parameters.push({ name, in: "query", required: false, schema: schemaOf(value) });

        // Build a location description for server action entries.
        let locationDescription: string | undefined;
        if (item.serverActionCallFile || item.functionFile) {
            const defLoc = `chunk ${item.chunkId} at ${item.functionFile}:${item.functionFileLine}`;
            const callLoc = item.serverActionCallFile
                ? `chunk ${item.serverActionCallChunkId} at ${item.serverActionCallFile}:${item.serverActionCallLine}`
                : undefined;
            locationDescription = `Defined in ${defLoc}`;
            if (callLoc && callLoc !== `chunk ${item.chunkId} at ${item.functionFile}:${item.functionFileLine}`) {
                locationDescription += `\nArguments from ${callLoc}`;
            } else if (callLoc) {
                locationDescription += `\nArguments from ${callLoc}`;
            }
        }

        const operationObject: OperationObject = {
            summary: item.summary || `${pathKey}`,
            ...(locationDescription ? { description: locationDescription } : {}),
            responses: {
                "200": {
                    description: "Successful response. The actual response will vary.",
                    content: ANY_BODY,
                },
                default: {
                    description: "Any other response. Responses can't be known from the client's code.",
                    content: ANY_BODY,
                },
            },
            tags: item.collectionFolder
                ? [item.collectionFolder]
                : globalsUtil.getOpenapiChunkTag()
                  ? [item.chunkId]
                  : [],
        };

        if (!methodIsValid) {
            const note = `Note: original HTTP method ${JSON.stringify(item.method)} could not be determined; defaulted to GET — verify before use.`;
            operationObject.description = [note, locationDescription].filter(Boolean).join("\n");
        }

        const target = globalsUtil.getTargetUrl();
        const origin = originOf(target ?? "");
        const servers = [...new Set((item.servers ?? [server]).map((s) => (s === origin ? undefined : s)))];
        if (servers.some((s) => s)) operationObject.servers = servers.map((s) => serverOf(s ?? (target || "/")));
        const bases = servers.filter((s) => s?.startsWith("{"));
        if (bases.length > 0) {
            const note = `Base URL not resolved from the code: ${bases.join(", ")}`;
            operationObject.description = [operationObject.description, note].filter(Boolean).join("\n");
        }

        const auth = Object.entries(item.headers || {}).find(([name]) => name.toLowerCase() === "authorization")?.[1];
        const scheme = /^(bearer|basic)\b/i.exec(String(auth ?? ""))?.[1].toLowerCase();
        if (scheme) {
            spec.components ??= { securitySchemes: {} };
            spec.components.securitySchemes[`${scheme}Auth`] = { type: "http", scheme };
            operationObject.security = [{ [`${scheme}Auth`]: [] }];
        }

        if (parameters.length > 0) {
            operationObject.parameters = parameters;
        }

        // Browsers don't send a body with GET and HEAD: fetch() throws, XHR drops it
        const knownBody = !!item.body && (item.body.startsWith('{"') || !isPlaceholder(item.body));
        const bodyless = /^(?:get|head)$/.test(method) && (methodIsValid || !knownBody);
        if (bodyless && knownBody) {
            const note = `The code passes a body to this ${method.toUpperCase()} request, which browsers don't send: ${item.body}`;
            operationObject.description = [operationObject.description, note].filter(Boolean).join("\n");
        } else if (item.body && !bodyless) {
            let requestBody: RequestBody;
            const declared = Object.entries(item.headers || {}).find(([name]) => name.toLowerCase() === "content-type");
            const mediaType =
                /^[\w.+-]+\/[\w.+-]+/.exec(String(declared?.[1] ?? ""))?.[0].toLowerCase() ??
                item.bodyType ??
                "application/json";
            try {
                const body = JSON.parse(item.body);
                if (Array.isArray(body)) {
                    // JSON-array body (e.g. Next.js Server Action arguments sent as
                    // text/plain).  Represent as a raw string with the parsed array
                    // as the example so tools show the actual expected shape.
                    requestBody = {
                        content: {
                            "text/plain": {
                                schema: { type: "string" },
                                example: item.body,
                            },
                        },
                    };
                } else if (typeof body === "object" && body !== null) {
                    const properties = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, schemaOf(v)]));
                    requestBody = { content: { [mediaType]: { schema: { type: "object", properties } } } };
                } else {
                    throw new Error("Body is not a JSON object.");
                }
            } catch (error) {
                // Fallback for non-JSON bodies
                const unresolved = isPlaceholder(item.body) ? ({ "x-unresolved": true } as const) : {};
                requestBody = {
                    content: { [mediaType]: { schema: { type: "string", ...unresolved }, example: item.body } },
                };
            }
            operationObject.requestBody = requestBody;
        }

        spec.paths[pathKey][method] = operationObject;
    }

    return spec;
};
