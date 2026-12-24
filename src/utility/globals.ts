import { originAllowed } from "./headerFile.js";

// Proxy Configuration
/** Path to the proxy configuration file */
export let proxyConfigFile = ".proxy_config.json";
/** Whether to route requests through a proxy */
export let useProxy = false;
/** Selected proxy method */
export let proxyMethod: "aws" | "socks" | "http" | "oxylabs" | null = null;
/** Resolved SOCKS/HTTP proxy URL (method === "socks" | "http") */
export let proxyUrl: string | undefined;
/** Resolved Oxylabs datacenter proxy config (method === "oxylabs") */
export let oxylabsConfig:
    | { username: string; password: string; country?: string; city?: string; sessionId?: string; endpoint?: string }
    | undefined;
/** Whether to skip reading JS_RECON_* env vars during proxy config resolution */
export let ignoreProxyEnv = false;

/**
 * Sets the proxy configuration file path.
 * @param file - Path to the proxy configuration file
 */
export const setProxyConfigFile = (file: string): void => {
    proxyConfigFile = file;
};

/**
 * Gets the proxy configuration file path.
 * @returns Path to the proxy configuration file
 */
export const getProxyConfigFile = (): string => {
    return proxyConfigFile;
};

/**
 * Enables or disables routing requests through a proxy.
 * @param value - Whether to use a proxy
 */
export const setUseProxy = (value: boolean): void => {
    useProxy = value;
};

/**
 * Gets whether requests should be routed through a proxy.
 * @returns Whether to use a proxy
 */
export const getUseProxy = (): boolean => {
    return useProxy;
};

/**
 * Sets the selected proxy method.
 * @param value - The proxy method
 */
export const setProxyMethod = (value: "aws" | "socks" | "http" | "oxylabs" | null): void => {
    proxyMethod = value;
};

/**
 * Gets the selected proxy method.
 * @returns The proxy method
 */
export const getProxyMethod = (): "aws" | "socks" | "http" | "oxylabs" | null => {
    return proxyMethod;
};

/**
 * Sets the resolved SOCKS/HTTP proxy URL.
 * @param value - The proxy URL
 */
export const setProxyUrl = (value: string | undefined): void => {
    proxyUrl = value;
};

/**
 * Gets the resolved SOCKS/HTTP proxy URL.
 * @returns The proxy URL
 */
export const getProxyUrl = (): string | undefined => {
    return proxyUrl;
};

/**
 * Sets the resolved Oxylabs datacenter proxy config.
 * @param value - The Oxylabs config
 */
export const setOxylabsConfig = (
    value:
        | { username: string; password: string; country?: string; city?: string; sessionId?: string; endpoint?: string }
        | undefined
): void => {
    oxylabsConfig = value;
};

/**
 * Gets the resolved Oxylabs datacenter proxy config.
 * @returns The Oxylabs config
 */
export const getOxylabsConfig = ():
    | { username: string; password: string; country?: string; city?: string; sessionId?: string; endpoint?: string }
    | undefined => {
    return oxylabsConfig;
};

/**
 * Sets whether to skip reading JS_RECON_* env vars during proxy config resolution.
 * @param value - Whether to ignore proxy-related env vars
 */
export const setIgnoreProxyEnv = (value: boolean): void => {
    ignoreProxyEnv = value;
};

/**
 * Gets whether JS_RECON_* env vars are skipped during proxy config resolution.
 * @returns Whether to ignore proxy-related env vars
 */
export const getIgnoreProxyEnv = (): boolean => {
    return ignoreProxyEnv;
};

// Response Cache Configuration
/** Whether response caching is disabled */
export let disableCache = false;
/** Path to the response cache file */
export let respCacheFile = ".resp_cache.db";

/**
 * Disables or enables response caching.
 * @param value - Whether to disable caching
 */
export const setDisableCache = (value: boolean): void => {
    disableCache = value;
};

/**
 * Sets the response cache file path.
 * @param file - Path to the response cache file
 */
export const setRespCacheFile = (file: string): void => {
    respCacheFile = file;
};

/**
 * Gets the current cache disable status.
 * @returns Whether caching is disabled
 */
export const getDisableCache = (): boolean => {
    return disableCache;
};

/**
 * Gets the current response cache file path.
 * @returns Path to the response cache file
 */
export const getRespCacheFile = (): string => {
    return respCacheFile;
};

// Cache-only Configuration
/** When true, makeRequest never hits the network — only the cache is consulted */
export let cacheOnly = false;

export const setCacheOnly = (value: boolean): void => {
    cacheOnly = value;
};

export const getCacheOnly = (): boolean => {
    return cacheOnly;
};

// Sandbox Configuration
/** Whether to disable the browser sandbox */
export let disableSandbox = false;

/**
 * Sets the disable sandbox flag.
 * @param value - Whether to disable the sandbox
 */
export const setDisableSandbox = (value: boolean): void => {
    disableSandbox = value;
};

/**
 * Gets the current disable sandbox status.
 * @returns Whether the sandbox is disabled
 */
export const getDisableSandbox = (): boolean => {
    return disableSandbox;
};

// Insecure Mode Configuration
/** Whether SSL certificate verification is disabled */
export let insecure = false;

/**
 * Sets the insecure mode flag.
 * @param value - Whether SSL certificate verification is disabled
 */
export const setInsecure = (value: boolean): void => {
    insecure = value;
};

/**
 * Gets the current insecure mode status.
 * @returns Whether SSL certificate verification is disabled
 */
export const getInsecure = (): boolean => {
    return insecure;
};

// Auto-execution Configuration
/** Whether to auto-approve code execution */
export let yes = false;

/**
 * Sets the auto-approval flag for code execution.
 * @param value - Whether to auto-approve code execution
 */
export const setYes = (value: boolean): void => {
    yes = value;
};

/**
 * Gets the current auto-approval status.
 * @returns Whether auto-approval is enabled
 */
export const getYes = (): boolean => {
    return yes;
};

// Request Timeout Configuration
/** Request timeout in milliseconds */
export let requestTimeout = 30000;

/**
 * Sets the request timeout value.
 * @param value - Timeout in milliseconds
 */
export const setRequestTimeout = (value: number): void => {
    requestTimeout = value;
};

/**
 * Gets the current request timeout value.
 * @returns Timeout in milliseconds
 */
export const getRequestTimeout = (): number => {
    return requestTimeout;
};

// Custom Header Configuration
/** Custom headers to send with every outbound request (name/value pairs; later entries win on duplicate names) */
export let customHeaders: { name: string; value: string }[] = [];

/**
 * Sets the custom headers to send with every outbound request.
 * @param value - Array of name/value header pairs
 */
export const setCustomHeaders = (value: { name: string; value: string }[]): void => {
    customHeaders = value;
};

/**
 * Gets the custom headers to send with every outbound request.
 * @returns Array of name/value header pairs
 */
export const getCustomHeaders = (): { name: string; value: string }[] => {
    return customHeaders;
};

// Private Header Configuration (--header-file, run command only)
/** Header/value pairs sourced from --header-file. Kept as a separate array from `customHeaders` —
 * these are only ever attached to requests whose destination origin is in `privateHeaderOrigins`,
 * never merged into CONFIG, YAML config, or any other serializable global. See `utility/headerFile.ts`. */
let privateHeaders: { name: string; value: string }[] = [];
/** Normalized (scheme://host:port) origins of the explicitly-supplied scan targets — the only
 * origins private headers may ever be attached to. */
let privateHeaderOrigins: ReadonlySet<string> = new Set();

/**
 * Sets the private headers and the origin allowlist they're scoped to. Called once, before any
 * network activity, by the `run` command's action handler in `cliProgram.ts`.
 * @param headers - Array of name/value header pairs read from --header-file
 * @param allowedOrigins - Normalized origins of the explicitly-supplied scan targets
 */
export const setPrivateHeaders = (
    headers: { name: string; value: string }[],
    allowedOrigins: ReadonlySet<string>
): void => {
    privateHeaders = headers;
    privateHeaderOrigins = allowedOrigins;
};

/** True when --header-file supplied at least one private header for this run. */
export const hasPrivateHeaders = (): boolean => privateHeaders.length > 0;

/**
 * Returns the private headers to attach to a request to `url`, or `{}` when no private headers are
 * configured, `url`'s origin isn't in the explicitly-supplied target allowlist, or `url` isn't HTTPS.
 * The HTTPS requirement holds even for an origin the user explicitly targeted — these headers are
 * unconditionally credential-bearing (see `headerFile.ts`), so sending one over plaintext HTTP would
 * expose it to any network observer regardless of destination intent. Callers must check this per
 * request (and per redirect hop) rather than caching the result — see `makeReq.ts`.
 * @param url - The destination URL a request is about to be sent to
 */
export const getPrivateHeadersForUrl = (url: string): Record<string, string> => {
    if (privateHeaders.length === 0 || !originAllowed(url, privateHeaderOrigins)) return {};
    try {
        if (new URL(url).protocol !== "https:") return {};
    } catch {
        return {};
    }
    const record: Record<string, string> = {};
    for (const { name, value } of privateHeaders) {
        record[name] = value;
    }
    return record;
};

// AI Configuration
/** Array of AI analysis options */
export let ai: string[] = [];
/** API key for the configured AI provider */
export let aiApiKey = "";
/** AI model to use for analysis */
export let aiModel = "gpt-4o-mini";
/** AI service provider (openai, ollama, anthropic, etc.) */
export let aiServiceProvider = "openai";
/** Number of AI analysis threads */
export let aiThreads = 5;
/** Custom AI endpoint URL */
export let aiEndpoint: string | undefined = undefined;

/**
 * Sets the AI analysis options.
 * @param value - Array of AI options (e.g., ['description'])
 */
export const setAi = (value: string[]): void => {
    ai = value;
};

/**
 * Sets the API key for the configured AI provider.
 * @param value - AI provider API key
 */
export const setAiApiKey = (value: string): void => {
    aiApiKey = value;
};

/**
 * Gets the current AI analysis options.
 * @returns Array of AI options
 */
export const getAi = (): string[] => {
    return ai;
};

/**
 * Gets the API key for the configured AI provider.
 * @returns AI provider API key
 */
export const getAiApiKey = (): string => {
    return aiApiKey;
};

/**
 * Gets the current AI model.
 * @returns AI model identifier
 */
export const getAiModel = (): string => {
    return aiModel;
};

/**
 * Sets the AI model to use.
 * @param value - AI model identifier
 */
export const setAiModel = (value: string): void => {
    aiModel = value;
};

/**
 * Sets the number of AI analysis threads.
 * @param value - Number of threads
 */
export const setAiThreads = (value: number): void => {
    aiThreads = value;
};

/**
 * Gets the number of AI analysis threads.
 * @returns Number of threads
 */
export const getAiThreads = (): number => {
    return aiThreads;
};

/**
 * Sets the AI service provider.
 * @param value - Service provider identifier
 */
export const setAiServiceProvider = (value: string): void => {
    aiServiceProvider = value;
};

/**
 * Gets the AI service provider.
 * @returns Service provider identifier
 */
export const getAiServiceProvider = (): string => {
    return aiServiceProvider;
};

/**
 * Sets a custom AI endpoint URL.
 * @param value - Custom endpoint URL
 */
export const setAiEndpoint = (value: string): void => {
    aiEndpoint = value;
};

/**
 * Gets the custom AI endpoint URL.
 * @returns Custom endpoint URL or undefined
 */
export const getAiEndpoint = (): string | undefined => {
    return aiEndpoint;
};

// Quiet mode — suppresses verbose detection logs (used by fingerprint)
export let quiet = false;

export const setQuiet = (value: boolean): void => {
    quiet = value;
};

export const getQuiet = (): boolean => {
    return quiet;
};

// Verbose mode — shows detailed file write error messages
export let verbose = false;

export const setVerbose = (value: boolean): void => {
    verbose = value;
};

export const getVerbose = (): boolean => {
    return verbose;
};

// Technology Detection
/** Detected technology stack */
export let tech = "";

/**
 * Sets the detected technology stack.
 * @param value - Technology identifier (e.g., 'next', 'nuxt', 'svelte')
 */
export const setTech = (value: string): void => {
    tech = value;
};

/**
 * Gets the currently detected technology stack.
 * @returns Technology identifier
 */
export const getTech = (): string => {
    return tech;
};

// Target URL Configuration
/** Target URL currently being processed by `run` (the `-u` value) */
export let targetUrl = "";

/**
 * Sets the target URL currently being processed.
 * @param value - Target URL
 */
export const setTargetUrl = (value: string): void => {
    try {
        const parsed = new URL(value);
        parsed.username = "";
        parsed.password = "";
        parsed.search = "";
        parsed.hash = "";
        targetUrl = parsed.toString();
    } catch {
        targetUrl = value;
    }
};

/**
 * Gets the target URL currently being processed.
 * @returns Target URL
 */
export const getTargetUrl = (): string => {
    return targetUrl;
};

// OpenAPI Configuration
/** Whether to generate OpenAPI specifications */
export let openapi = false;
/** Output file path for OpenAPI specifications */
export let openapiOutputFile = "mapped-openapi.json";

/**
 * Enables or disables OpenAPI specification generation.
 * @param value - Whether to generate OpenAPI specs
 */
export const setOpenapi = (value: boolean): void => {
    openapi = value;
};

/**
 * Gets the OpenAPI generation status.
 * @returns Whether OpenAPI generation is enabled
 */
export const getOpenapi = (): boolean => {
    return openapi;
};

/**
 * Sets the OpenAPI output file path.
 * @param value - Path to the OpenAPI output file
 */
export const setOpenapiOutputFile = (value: string): void => {
    openapiOutputFile = value;
};

/**
 * Gets the OpenAPI output file path.
 * @returns Path to the OpenAPI output file
 */
export const getOpenapiOutputFile = (): string => {
    return openapiOutputFile;
};

// openapi output
export interface OpenapiOutputItem {
    url: string;
    method: string;
    path: string;
    headers: {
        [key: string]: string;
    };
    body: string;
    /** The body's media type, when the code shows it (FormData, URLSearchParams, JSON.stringify). */
    bodyType?: string;
    /** Query parameters given apart from the URL (axios `params`, jQuery GET `data`). */
    query?: Record<string, unknown>;
    /** Every server the call sites of `path` use, as in splitServer(); undefined is the target. */
    servers?: (string | undefined)[];
    chunkId: string;
    functionFile: string;
    functionFileLine: number;
    crossChunkParams?: Array<{ chunkId: string; params: string; file: string; line: number }>;
    summary?: string;
    serverActionCallChunkId?: string;
    serverActionCallFile?: string;
    serverActionCallLine?: number;
    /**
     * Optional override for collection grouping. When set, the OpenAPI generator
     * uses this as the operation's tag and the Postman generator places the
     * item under a flat top-level folder with this name (bypassing path-segment
     * folder derivation).
     */
    collectionFolder?: string;
}
/** Array of OpenAPI output items */
export let openapiOutput: OpenapiOutputItem[] = [];

/**
 * Adds an item to the OpenAPI output collection.
 * @param value - OpenAPI output item to add
 */
export const addOpenapiOutput = (value: OpenapiOutputItem): void => {
    openapiOutput.push(value);
};

/**
 * Gets the current OpenAPI output collection.
 * @returns Array of OpenAPI output items
 */
export const getOpenapiOutput = (): OpenapiOutputItem[] => {
    return openapiOutput;
};

/**
 * Clears the OpenAPI output collection. Must be called between targets in
 * batch mode, otherwise later targets accumulate earlier targets' entries.
 */
export const clearOpenapiOutput = (): void => {
    openapiOutput = [];
};

// OpenAPI Chunk Tag Configuration
/** Whether to add chunk ID tags to OpenAPI specifications */
export let openapiChunkTag = false;

/**
 * Enables or disables chunk ID tags in OpenAPI specs.
 * @param value - Whether to add chunk ID tags
 */
export const setOpenapiChunkTag = (value: boolean): void => {
    openapiChunkTag = value;
};

/**
 * Max recursion depth for HTTP-client URL fan-out and cross-file resolution.
 * Set via --max-recursion-depth on `map`. Higher values produce more endpoint
 * variations at the cost of runtime.
 */
let maxRecursionDepth = 3;

export const setMaxRecursionDepth = (value: number): void => {
    maxRecursionDepth = value;
};

export const getMaxRecursionDepth = (): number => {
    return maxRecursionDepth;
};

/**
 * Gets the chunk tag configuration status.
 * @returns Whether chunk ID tags are enabled
 */
export const getOpenapiChunkTag = (): boolean => {
    return openapiChunkTag;
};

// GraphQL Extraction Configuration
/** Whether to scan JS for embedded GraphQL operations during `map` */
export let graphqlEnabled = true;

export const setGraphqlEnabled = (value: boolean): void => {
    graphqlEnabled = value;
};

export const getGraphqlEnabled = (): boolean => {
    return graphqlEnabled;
};

// taintwire Resolution Configuration
/** Whether `map` resolves API calls with taintwire (value flow over a graph of the whole app) instead of the legacy Babel resolvers */
export let mapTaintwire = false;

export const setMapTaintwire = (value: boolean): void => {
    mapTaintwire = value;
};

export const getMapTaintwire = (): boolean => {
    return mapTaintwire;
};

/** Whether `analyze` runs `type: taintwire` rules (they are skipped otherwise: loading the graphs is slow) */
export let analyzeTaintwire = false;

export const setAnalyzeTaintwire = (value: boolean): void => {
    analyzeTaintwire = value;
};

export const getAnalyzeTaintwire = (): boolean => {
    return analyzeTaintwire;
};

/** Whether taintwire rules also run on known vendor library files (skipped by default: they are large and hold no app code) */
export let taintwireIncludeVendor = false;

export const setTaintwireIncludeVendor = (value: boolean): void => {
    taintwireIncludeVendor = value;
};

export const getTaintwireIncludeVendor = (): boolean => {
    return taintwireIncludeVendor;
};
