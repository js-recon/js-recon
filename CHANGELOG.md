# Change Log

## Unreleased

### Added

- `run --taintwire-output-json <file>` (default `taintwire.json`) and `run --taintwire-output-sarif <file>` write the taintwire findings of `--analyze-taintwire` to their own files, as JSON in the `analyze.json` format and, when asked, as SARIF 2.1.0. `analyze.json` still has every finding. With several targets, the paths are relative to each target's directory. (`run`)

## 2.1.0-alpha.11 - 2026-12-21

### Security

- Update the locked `semver` to 7.8.6 to address `GHSA-rfgr-cjwv-66j6` (ReDoS in range parsing), and the development-only `vite` to 8.4.5 to address `GHSA-p4f5-76q4-ffq7`.
- Override `parse5` to 8.1.1 (with `parse5-htmlparser2-tree-adapter` 8.0.2 and `parse5-parser-stream` 8.1.1) to address `GHSA-wp8c-jm64-5g84` (denial of service through incorrect low-surrogate pairing) in the `cheerio` dependency tree.

### Added

- `run --retire-js-format <format>` picks the Retire.js report format: `json` (default), `jsonsimple`, `text`, `cyclonedx` (XML), `cyclonedxJSON`, `cyclonedxJSON1_6`, `cyclonedxJSON1_6_VEX`, `cyclonedxJSON1_7` or `cyclonedxJSON1_7_VEX`. (`run`)

### Changed

- The Retire.js report is now JSON by default. Without `--retire-js-output`, the report is written to `retire.json`, `retire.txt` or `retire.xml` to match the format. Use `--retire-js-format text` for the previous text report. (`run`)
- Use taintwire 0.2.0-alpha.10: a function that returns one of its parameters unchanged or a falsy value records `returnsParamOrFalsy`, so queries can follow values through such helpers. (`analyze`, `run`, `taintwire`)

## 2.1.0-alpha.10 - 2026-12-13

### Security

- Override `css-what` to 8.1.0 to address `GHSA-4x64-245j-54h4`, `GHSA-2xp8-p559-r942` and `GHSA-9j36-46c5-8qff` (stack overflow on deeply nested selectors) in the `cheerio` dependency tree.

### Added

- `taintwire analyze --show-explained-fp` prints findings that the query pack explains as safe. By default, a finding with an interceptor or confinement row that the pack declares a `barrier` is hidden from the console, and a count line says how many were hidden. (`taintwire`)
- Every taintwire finding in `taintwire.json`, `analyze.json` and SARIF has `suppressed` and, when suppressed, `suppressReason`. SARIF results also carry native `suppressions`. Findings from `analyze`/`run --analyze-taintwire` (YAML rules) are never suppressed. (`analyze`, `run`, `taintwire`)

### Changed

- Removed `taintwire analyze --suppress-confined`. The query pack now decides which interceptor and confinement rows are a barrier (taintwire-queries `lib/barriers.pgq`, v0.2.2 or later), in place of the confinement table built into js-recon. Interceptors can now be barriers too, and the `explanation` reports `barrier` for both sides. (`taintwire`)
- In a `.tw`, a finding reported without a barrier by a later unit replaces a suppressed copy at the same place. (`taintwire`)
- Use taintwire 0.2.0-alpha.9: annotation rows may return a `barrier`, query results are cached within a run, and flow searches stop at the rule's `maxHops`. (`analyze`, `run`, `taintwire`)

## 2.1.0-alpha.9 - 2026-12-04

### Fixed

- Include native binaries for all supported platforms in the npm package, restoring Homebrew installation on macOS.

### Changed

- Update the JS Recon tagline to “Reverse-engineer the modern web”.

## 2.1.0-alpha.8 - 2026-12-04

### Fixed

- Include the browser plugin's `fs-extra` dependency in the npm package so browser-based scans work in global and container installations.

## 2.1.0-alpha.7 - 2026-12-03

### Security

- Updated `tar`, `ws`, and transitive `glob`, `minimatch`, and `cross-spawn` dependencies to address npm audit vulnerabilities. Archive creation uses the updated `tar` streaming API. (`lazyload`, `run`)
- The npm package now includes only distribution files, preventing local scan output and cache files from being packaged accidentally.

### Added

- `run --retire-js` scans downloaded JavaScript for libraries with known vulnerabilities using Retire.js. It writes a text report to `retire.txt` by default, or to the path given by `--retire-js-output`. Batch runs write a separate report per target. The scan runs after discovery and before compression; findings do not make the run fail. Retire.js may download its vulnerability database and cannot be combined with `--cache-only`. (`run`)

## 2.1.0-alpha.6 - 2026-11-29

### Added

- Two Next.js lazyload methods check the response of a route that redirects an unauthenticated request. If the redirect comes from a layout's `redirect()`, Next.js still renders the page under it and includes the page's output in the redirect response. `next_rsfRedirectBodyLeak` checks the 3xx HTML. `next_rsfRscHeaderLeak` requests the route with `RSC: 1`, following the one redirect Next.js 16 adds to the same path with a `_rsc` parameter. A response is reported when it holds both the `NEXT_REDIRECT` record and a rendered page. A page that calls `redirect()` itself, or a middleware or proxy redirect, is not reported. This also covers statically rendered routes, where a `Next-Router-State-Tree` claim can't help. (`lazyload`, `run`)
- Every route revealed by a router-state method (`next_rsf*` and `next_interceptRouteNextUrl`) prints in red, and so does every JS file that only a router-state response referenced. Each revealing response body is saved to `<output>/<host>/___rsf_revealed/<method>/`, with an `index.json` listing the method, URL, request headers and chunk URLs for each one. (`lazyload`, `run`)

### Changed

- Updated taintwire to 0.2.0-alpha.8, adding path-aware interceptors and sink exclusions and improving local variable flow precision. (`analyze`, `map`, `run`, `taintwire`)
- `next_interceptRouteNextUrl` also reports a response that carries an intercepting segment (such as `(..)photo`) missing from the plain response. Intercepting routes built only from Server Components load no new chunks, so they were missed before. (`lazyload`, `run`)

## 2.1.0-alpha.5 - 2026-11-26

### Added

- `--compress-js-files <compression-type>` archives the JS output directory once everything that reads it has finished, then deletes the directory. Types: `tar` (`.tar`), `gzip` (`.tar.gz`), `brotli` (`.tar.br`), `zstd` (`.tar.zst`, Node.js 22.15 or later) and `zip` (`.zip`, up to 65,535 files and 4 GiB). `run` archives `output` in single-target mode and each target's directory in batch mode after it is merged into the global `js-recon.db`. `lazyload` archives its output directory when it finishes. Only regular files and directories are stored: symlinks are left out, hard links are stored as copies, member names stay under the archived directory, modes are reset to 0644/0755 with no owner, and the archive is created owner-only (0600). An existing file or symlink at the archive path is never overwritten. If the type is invalid or the archive can't be written, the command exits with `42` and the directory is kept. If the archive is written but the directory can't be removed afterwards, the archive is kept and the command also exits with `42`. In batch mode `42` takes precedence over the exit code for failed targets. (`lazyload`, `run`)
- `taintwire analyze` prints a finding's confinements under it: where the tainted value lands in the sink (a same-origin path, the query or fragment, a fixed origin, a jQuery selector that doesn't start with `<`, or a sink API that confines it, such as same-origin `history.pushState` or a `postMessage` with a pinned target origin). They come from the taintwire-queries pack and are kept in `taintwire.json` (`confinements`) and SARIF (related locations and `properties.confinements`). `--analyze-taintwire` writes them to `analyze.json` too. (`analyze`, `run`, `taintwire`)
- `taintwire analyze --suppress-confined` leaves out findings whose confinement is a barrier for their rule. Navigation and link rules accept a path, query, fragment or origin; client-side path traversal rules accept only the query or fragment, since `../` still traverses after a fixed path; jQuery selector rules accept a selector; `dom_data_manipulation` and `web_message_manipulation` accept a confining sink API. Other rules, including custom rules not in that list, are never suppressed. A suppressed finding doesn't hide the same location when another graph reports it unconfined. (`taintwire`)
- Each finding with interceptors or confinements gets an `explanation`, in the JSON output and in SARIF `properties.explanation`, that keeps the two apart: the confinements side says whether they are a barrier for the rule (the `--suppress-confined` policy), which kinds were found and why; the interceptors side always has `barrier: null`, since there is no interceptor policy yet. SARIF related locations are labelled `interceptor:` or `confinement:`. (`analyze`, `run`, `taintwire`)

### Changed

- taintwire is updated to 0.2.0-alpha.7, which runs the confinement queries of a sink selector. `taintwire analyze` without `-q` now downloads taintwire-queries v0.2.0, which adds interceptors, confinements and the `dom_clobbering_sanitizer`, `innerhtml_detached_decode` and `jquery_selector_url` rules. (`analyze`, `map`, `run`, `taintwire`)

## 2.1.0-alpha.4 - 2026-11-23

### Added

- `taintwire analyze` uses the taintwire-queries pack when `-q` is not given. It is downloaded to `~/.js-recon/taintwire-queries` and checked against the latest GitHub release, like the rules pack (`--disable-rules-version-check` skips the check). The `-w-rules` Docker images ship it. (`taintwire`)
- `taintwire analyze` prints the conditions a value passes before it reaches the sink (from the pack's interceptors) under each finding, and keeps them in the output. It always writes `--output-json` (default `taintwire.json`, the `analyze.json` finding shape), and writes SARIF 2.1.0 with `--output-sarif <file>`, where the conditions are related locations, branch steps of the code flow and properties. `-o` is removed. (`taintwire`)
- `taintwire build` and `taintwire analyze` show progress bars. (`taintwire`)
- `--map-taintwire` loads every file into one linked graph (no prefilter), so calls are resolved across webpack, Turbopack and ES-module chunks and classic scripts. For Next.js it loads the chunk files and maps results back to modules. Its value resolver follows destructuring, object and array literals, and React hooks (`useState` with its setter and `slicedToArray`, `useRef`, `useMemo`, `useReducer`, `useContext`). (`map`, `run`)
- The generic lazyload saves the JavaScript in event-handler attributes (`on*`) as `<attr>-N.js` and in `javascript:` attribute URLs as `javascript-N.js`, next to the page's inline scripts, with a `File Source` header. Identical bodies on a page are saved once. (`lazyload`, `run`)

### Changed

- The refactor step of `run` is now opt-in with `--enable-refactor`, which replaces `--disable-refactor`. A `run.disableRefactor` key left in an existing config file is ignored. (`run`)
- The Next.js lazyload method `next_routerStateForge` is split into two methods, so each technique can be turned on or off on its own. `next_rsfAncestorClaim` claims the route's parent path segments as ordinary segments (the full parent chain, then only the first segment). `next_rsfParamBruteforce` claims the last parent segment as a dynamic route segment, guessing its parameter name from the wordlist and then from names found in responses already received (`--rsc-param-bruteforce-limit`). With both on, the requests are the same, in the same order, as before. `next_routerStateForge` is no longer a valid name for `--include-methods` or `--exclude-methods`. The research-output keys `next_routerStateForge`, `next_routerStateForge_metadataOnly` and `next_routerStateForge_legacyKeyAccepted` are replaced by `next_rsfAncestorClaim`, `next_rsfParamBruteforce` (each with a `_metadataOnly` variant) and `next_rsf_legacyKeyAccepted`. (`lazyload`, `run`)

### Fixed

- `--analyze-taintwire` runs the rules on one linked graph of every chunk, with the prefilter applied per linked unit, so flows across classic scripts and chunks are found. (`analyze`, `run`)
- `--analyze-taintwire` skips known vendor library builds (by `File Source` name or banner) unless `--taintwire-include-vendor` is set. Unminified UMD React, ReactDOM or AngularJS builds on sites without a bundler made it run for over 15 minutes with no output. It now prints progress per graph and rule, and rewrites `analyze.json` after every rule so an interrupted run keeps its findings. (`analyze`, `run`)
- `--map-taintwire` only takes a config call whose method or type is an HTTP verb, rejects client-call URLs that contain whitespace or markup, only treats `{url}` objects with request keys as config calls, and caches resolver lookups (each point query on a whole-app graph cost 5-20 ms). (`map`, `run`)
- A site that loads React or Vue as a global script build with no bundler is now crawled with the generic lazyload. (`lazyload`, `run`)
- Pages that differ only by query string (`/post?id=1`, `/post?id=2`) share an output directory, and each one's inline and attribute scripts overwrote the previous page's. A taken file name is now skipped if the body is the same, and otherwise the next free number is used. (`lazyload`, `run`)
- taintwire is updated to 0.2.0-alpha.6. Classic scripts are linked through their shared global scope, ES-module chunks (Vite, Rollup, esbuild) through their imports and exports, a sink can list the conditions before it, and a sloppy-mode global assigned without a declaration (`x = v`, common in inline event handlers) now carries its value to later reads of `x`. (`analyze`, `map`, `run`, `taintwire`)

### Security

- `hono` is overridden to 4.13.19 (GHSA-4m76-xfj5-7975 and others), a dependency of `@modelcontextprotocol/sdk`. (`mcp`)

## 2.1.0-alpha.3 - 2026-11-09

### Added

- `taintwire build -o <file>.tw` writes one PookieGraph per unit instead of one graph of every file: each file plus the files that define the modules it loads through the webpack or Turbopack registry, transitively. The unit graphs and a `manifest.json` are packed into one `.tw` file (a tar archive), and `taintwire analyze -g <file>.tw` runs the rules on each unit's graph in turn, reporting a finding once even if several units contain it. A `.tw` saves memory only when every unit is much smaller than the app; in most framework builds the shared framework and vendor chunks are loaded into every unit, so it is larger and slower than a `.pg`. The default output stays `graph.pg`. A `.tw` whose `manifest.json` is missing, malformed or empty, or names a file outside the archive, exits with `39`. (`taintwire`)
- `--buffer-pool <MB>` and `--threads <n>` on `taintwire build` and `taintwire analyze` set the memory taintwire's database may use per graph and its query threads. (`taintwire`)

### Changed

- taintwire is updated to 0.2.0-alpha.3. Its database now takes at most half of the memory the process may use, which is the container's limit inside Docker or Kubernetes. Before, the limit was sized from the host's RAM even inside a container, so a large app could grow past the container's limit until the container killed the process; past the new limit, a load or query fails with `The buffer pool is full`. Queries run on 2 threads instead of one per core of the host, which lowered the peak CPU of `taintwire analyze` by about a third with the same run time. Query results are freed as soon as they are read, which lowers memory when graphs are built one after another. (`analyze`, `map`, `run`, `taintwire`)

## 2.1.0-alpha.2 - 2026-11-06

### Security

- `npm audit` is clean again; it had reported 51 vulnerabilities (32 high). `zod` moves to 4.6.7: no 3.x release fixes the memory-exhaustion advisory, and `jimp`, which `cli-print-img` uses, is overridden to the same version. `undici` moves to 7.30.2. Transitive `@hono/node-server`, `body-parser`, `fast-uri`, `glob`, `ip-address`, `minimatch` and `qs` are updated, and `deepmerge` is pinned to 4.1.2, which predates the prototype-poisoning advisory. (all)

### Added

- New `taintwire` command builds a PookieGraph (a `.pg` file) once and queries it with `.pgq` files. `taintwire build -d <dir> -o graph.pg` loads every JS file of a directory (for example lazyload's `output/<host>`) into one [taintwire](https://taintwire.js-recon.io) graph. The files are linked through the webpack or Turbopack module registry, so a value can flow from one chunk into another. `taintwire analyze -g graph.pg -q <file/dir>` runs the rules in `.pgq` query files against it and writes the findings to `taintwire.json` (the `analyze.json` shape). `taintwire validate -q <file/dir>` checks query files without a graph. A `.pgq` file is a TypeScript module of Cypher selectors and rules, evaluated in a separate, locked-down Node.js process that can read only its query pack (Node.js 22.15 or newer); the [taintwire-queries](https://github.com/js-recon/taintwire-queries) repository is the public pack. Each finding's `message` is the rule's own message. A rule that fails while running is reported and the other rules still run; the command then exits with `41`. New exit codes `37` to `41`. (`taintwire`)
- New rule type `taintwire` and the `--analyze-taintwire` flag on `analyze` and `run`. A taintwire rule's steps are Cypher queries over a [taintwire](https://taintwire.js-recon.io) graph of each `mapped.json` chunk: a step's row ids are passed to later steps as `$<step name>`, and a step with `taintFrom` keeps only the rows that a value from that step flows into (strict, lenient or deep, with an optional `maxHops`), following variables, function arguments and return values. An optional rule-level `prefilter` regex skips chunks before they are loaded. The rules run through taintwire's pgq runner (`runPgq`). They are opt-in because loading the graphs is slow: without the flag, `analyze` prints `Skipped N taintwire rule(s)`. A `taintFrom` must name an earlier step and `maxHops` can be `0`; a step whose `requires` names no earlier step gives no findings. Chunks over 8 MB are skipped with a warning, like `map --map-taintwire` files. When a taintwire rule fails, the other rules' findings are still written and the command exits with `41` (`run` still writes the report). js-recon-rules 2.0.0 ships 31 of them. (`analyze`, `run`)
- New Next.js lazyload method `next_interceptRouteNextUrl` covers intercepting routes defined under a path that middleware guards, such as `app/admin/@modal/(..)pub/[id]`. Next.js serves such a route through its public source route when the request sends a `Next-Url` header naming the guarded path, and the middleware matcher only sees the public URL. The method reads the intercepting-route rules from `_buildManifest.js` (`__rewrites.beforeFiles`, the `next-url` condition). When the crawl hasn't found that file, it builds the URL from the buildId in the landing page. Each rule's parent path and every crawled, `strings`-extracted or `--wordlist` path gets a plain request. A path that redirects then gets the same path and its `/_next/data/<buildId>/<path>.json` route with `x-nextjs-data: 1`. The path counts as middleware-guarded if a response carries a header only middleware sets (any `x-middleware-*`, `x-nextjs-redirect` or `x-nextjs-rewrite`). For each rule whose condition matches a guarded path, the public route is requested with `Next-Url: <parent>`, and chunk paths that are missing from the plain response are downloaded. Without a manifest, the method tries every pair of guarded path and public page, up to 200 pairs. Manifest strings that Next.js hoisted into the manifest function's parameters are resolved, only `header` conditions count, and a manifest that doesn't parse falls back to the pairs mode. Each matching guarded path is also tried as `Next-Url`, next to the rule's parent path. Data routes keep the `basePath`, new chunks resolve against the asset prefix or `basePath` of the known chunk URLs, and the crawl target is always a candidate. The rule's `next-url` regex comes from the target, so each match runs with a 100 ms time limit. It runs after `next_routerStateForge` on every Next.js lazyload pass, and `--include-methods`/`--exclude-methods` control it. (`lazyload`, `run`)

### Changed

- taintwire is updated to 0.2.0-alpha.2. (`analyze`, `map`, `run`, `taintwire`)
- `--wordlist` entries now also feed `next_interceptRouteNextUrl`, as well as `next_routerStateForge`. (`lazyload`, `run`)

### Fixed

- `mcp --server` no longer prints the banner. The banner is an image written to stdout, which is the server's JSON-RPC channel, so MCP clients got a corrupted stream. (`mcp`)

## 2.1.0-alpha.1 - 2026-10-21

### Added

- `js-recon.db` now has a `raw_files` table holding the JavaScript files `lazyload` downloaded, so the database is a self-contained export of a session. Each row stores the file's path (relative to the database's directory), the URL it was downloaded from, and its contents. `run` fills it automatically; the `report` module fills it when given the new `-d/--js-dir <dir>` option (the MCP `report` tool takes `jsDir`). In a batch run the combined database gets the same table with a `domain` column. (`report`, `run`)
- New `--map-taintwire` flag on `map` and `run` resolves API calls with [taintwire](https://taintwire.js-recon.io) instead of the Babel resolvers, for every tech (`next`, `react`, `vue`/Nuxt, `svelte`, `angular`). taintwire loads the JavaScript files (for Next.js, each webpack/Turbopack module) into a graph of their syntax tree and value flow, and Cypher queries find the calls and trace where their URL, method, headers and body come from: `fetch` and `$fetch`, a `fetch` passed in by destructuring (SvelteKit `load`), Nuxt's compiled `useFetch`, `XMLHttpRequest`, HTTP clients (`.get`/`.post`/..., prefixed with the `baseURL` of the `create()` call the client comes from), `({ url, method })` config-object calls such as `axios({...})` and `new X({...})`, and Next.js Server Actions. It follows local wrappers to each caller, so a wrapper called with two paths yields both URLs. The Babel resolvers moved to `src/map/babel-legacy/` with no change in behavior, and are still the default. (`map`, `run`)
- OpenAPI output keeps `{param}` placeholders of absolute URLs as path parameters instead of percent-encoding them to `%7Bparam%7D`. (`map`)

### Changed

- `report` now creates any missing tables in an existing `js-recon.db`, so a database from an older version gains new tables such as `raw_files` instead of failing on insert. (`report`)
- A batch run (`-u <file>`) in which some targets fail now exits with code `36` instead of `1`, after printing `[!] Batch completed: <failed> of <total> targets failed`. The targets that succeeded have already written their output and been merged into the batch's `js-recon.db`, so a caller can keep them instead of discarding the whole run. A batch in which every target fails, or one stopped by an error outside the per-target loop, still exits with `1`. (`run`)

### Fixed

- An Angular target whose script URLs all answered with an HTML fallback page made `map` fail with `ENOENT ... scandir` on the host directory lazyload never created, which failed the target and, in a batch, the whole run's exit code. In a batch run the same target instead went through `map`, `analyze` and `report` with no files. The target now ends after lazyload with a notice in both modes, as a generic target without JavaScript does. (`run`)

## 2.0.1 - 2026-10-20

### Security

- Bumped `hono` to 4.13.13 (GHSA-5r4p-p66f-jhc7, via `@modelcontextprotocol/sdk`) and the dev dependency `vite` to 8.3.4 (GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-587h-7wmj-h5pm, via `vitest`).

### Changed

- 2.0.1 promotes 2.0.1-beta.8 to stable with no code changes apart from the dependency updates above. See the 2.0.1-alpha.* and 2.0.1-beta.* entries below for what changed since 1.4.4.

## 2.0.1-beta.8 - 2026-10-17

### Fixed

- `lazyload` and `run` no longer treat ordinary pages from sites with Cloudflare JavaScript Detections (Bot Fight Mode / Bot Management) as challenges. Cloudflare injects its `/cdn-cgi/challenge-platform/scripts/jsd/main.js` beacon into every page it serves successfully, and that path matched the challenge-platform marker, so every crawled page started a headless-browser retry that could never "clear" it. A 200-page generic crawl spent about 20 minutes per target this way. Real interstitials are still detected by their `.../orchestrate/chl_page/...` script, challenge title, `_cf_chl_opt` or `cf-mitigated: challenge` header. (`proxy`, `utility`)
- The CDN/WAF headless-browser fallback reuses one browser, with a fresh browser context per request, instead of launching Chrome for every blocked request. After 3 consecutive challenges the browser cannot clear on a host, it stops retrying that host for the rest of the run. In the Docker image every launch left Chrome's helper processes behind as zombies; one long Kubernetes crawl launched about 5,300 browsers and leaked about 55,000 zombie processes until the node ran out of PIDs and evicted the pod. (`utility`)
- The lazyload hard timeout (`--lazyload-timeout`) now stops `next_routerStateForge` and every other batch built on `runWithConcurrency` or the raw request helper. They ignored the timeout and kept probing every remaining candidate route: on a large Next.js app the step logged "waiting for in-flight work" for about 2.5 hours after a 30-minute timeout. (`lazyload`, `utility`)
- In a multi-target run, a target whose redirects end on a page another target already crawled with the generic crawler (wildcard-DNS subdomains, `http`/`https` pairs of one host) now skips the duplicate crawl instead of crawling the same site again. (`lazyload`)
- A framework detection that times out or is cancelled no longer hands the previous target's intercepted URLs to the generic crawl, which downloaded the earlier target's JavaScript into the current target's output. (`lazyload`)
- `lazyload` resolves a page's relative script, module-preload and link paths against the URL its redirects ended on, as a browser does: in the generic crawler, framework detection, and the React, Vue and Svelte page parsers. They resolved against the requested URL, so on a target that redirects elsewhere (`http` to `https`, an apex domain to `www`, a vanity host) relative scripts were requested from the wrong host, and a redirect that dropped the path returned the landing page in place of the script. Responses from `makeRequest` now carry the final URL in `response.url`, including those served from the response cache (a new `final_url` column, added to existing cache files) and from the headless-browser fallback. Only a target's own redirect decides where it lives: a crawled page that redirects elsewhere, such as to an SSO provider, contributes no scripts or links, so following a redirect never widens a crawl. (`lazyload`, `utility`)
- The generic crawler no longer saves challenge pages, error pages or HTML fallbacks as `.js` files. Each download is checked first: a non-2xx response, a CDN/WAF challenge or block, or an HTML document body is skipped and reported as an invalid response. Any content type is still accepted, because some servers send real JavaScript as `text/html`. A crawled page that is still a CDN/WAF challenge after the fallbacks contributes no scripts, since they belong to the challenge rather than the site. (`lazyload`)

### Changed

- The Docker images now run js-recon under `tini` (`tini -s`), which reaps the helper processes Chrome leaves behind when a browser closes. Previously js-recon ran as PID 1 and never reaped them, so zombies piled up for as long as the container ran.

## 2.0.1-beta.7 - 2026-10-11

### Changed

- Updated runtime dependencies: `marked` 16.1.2 to 18.1.0, `puppeteer` 25.9.0 to 25.13.0, `openai` 7.8.0 to 7.30.1, `@anthropic-ai/sdk` 0.122.0 to 0.132.1, `@aws-sdk/client-api-gateway` 3.1121.0 to 3.1147.0, `@babel/*` to 8.0.6/8.0.7, and patch updates to `chalk`, `inquirer`, `ollama`, `prettier`, `ws` and `yaml`. The Docker image now builds on `puppeteer/puppeteer` 25.12.0.

## 2.0.1-beta.6 - 2026-10-09

### Changed

- Log messages on the normal recon path use neutral wording instead of "exploit", "forged", "bypass" and "bruteforcing" (for example `Raw exploit request failed` is now `Raw request failed`, and `Forged next-router-state-tree bypass` is now `Router-state request (content)`). AI coding and analysis agents were refusing to continue when this output was pasted into them. Only the wording changed; behavior, method names and `--include-methods`/`--exclude-methods` values are the same. (`lazyload`, `map`, `run`, `proxy`, `utility`)

## 2.0.1-beta.5 - 2026-10-07

### Security

- Bumped `undici` to 7.30.0 (GHSA-3wwx-pv8p-q78v, GHSA-pmjh-fq2x-6v4x, GHSA-r53p-7pc4-xj5r, GHSA-rfgv-xxqx-mfg5, GHSA-3xpg-4rpp-hhhm, GHSA-2jfj-6hjv-fm6j, GHSA-2gqq-gqf2-x968, GHSA-w293-vg96-wgc3, GHSA-8436-99hf-9mmv, GHSA-rx4f-c7p8-82vq), `shell-quote` to 1.12.0 (GHSA-pqg4-j6r4-53mv) and `@modelcontextprotocol/sdk` to 1.32.1, and refreshed transitive dependencies (`proxy-addr`, `source-map-js`, `brace-expansion`, `fast-uri`, `ip-address`) to their patched versions.
- Replaced `patch-package` with a small postinstall script (`scripts/postinstall-patch.mjs`) that applies the same `puppeteer-extra-plugin-user-data-dir` fix for `rimraf@6`. This removes the `patch-package` → `find-yarn-workspace-root` → `micromatch` → `braces` chain, which has no patched `braces` release (GHSA-vfj7-8cjw-p6xm).

### Fixed

- Puppeteer now routes the `oxylabs` proxy method through the same datacenter entry endpoint as every other request, `dc.oxylabs.io:8000`. When the method moved to the datacenter proxy scheme, only the request path changed. Browser launches still pointed `--proxy-server` at the residential entry endpoint `pr.oxylabs.io:7777` while authenticating with the datacenter username. (`proxy`, `lazyload`, `run`)

### Added

- The Oxylabs entry endpoint is configurable as `host:port`, and still defaults to the datacenter endpoint `dc.oxylabs.io:8000`. Set it with `oxylabs.endpoint` in the YAML config (used by `--oxylabs-waf-fallback`), with `endpoint` in the `oxylabs` block of a proxy config file, with `proxy -i --oxylabs-endpoint`, or with `JS_RECON_OXYLABS_ENDPOINT`, which overrides both files unless `--ignore-proxy-env` is set. Requests and Puppeteer launches both use it. A value with a scheme, credentials, a path or no port is rejected before any request is sent, as is a numeric host that is not a plain IPv4 address (an octet over 255, or an octal or hex form such as `010.0.0.1` that the URL parser would turn into another address). Because the endpoint receives the Oxylabs password, an endpoint in a proxy config file or the YAML config only receives a password from that same file, never one from the command line, the environment or the `proxy -i` prompt. (`proxy`, `lazyload`, `run`)

## 2.0.1-beta.4 - 2026-09-28

### Fixed

- `lazyload` no longer exits `33` with `TypeError: Response constructor: Invalid response status code 204` when a request returns HTTP `204`. The request helper rebuilds every buffered, cached or API Gateway response with a body, and the Fetch `Response` constructor rejects any body (even an empty one) for null-body statuses (`204`, `205`, `304`). These statuses are now rebuilt with a `null` body. (`lazyload`, `utility`)
- `lazyload` no longer exits `34` with an unhandled `TypeError: Cannot read properties of undefined (reading 'e')` rejection when a Next.js page has `async` chunk URL builders. Every matched builder was run synchronously in the sandbox. An `async` builder depends on outer webpack runtime state, so it returned a Promise that rejected, and nothing awaited or caught it. The sandbox now catches a Promise returned by any builder and skips that builder's output. This applies to the Next.js, Nuxt.js, Vue.js and shared webpack chunk parsers. (`lazyload`)
- `lazyload` no longer exits `33` with `TypeError: Cannot read properties of undefined (reading 'split')` when the Nuxt.js chunk URL builder is a map literal (e.g. `function(t){return ({...})[t]+".js"}`). The AST parser assumed every builder reads a public-path member such as `f.p` and indexed the first one without checking it existed. Builders with no such member are self-contained, so they now run as-is (with a warning) and their chunks are still collected. (`lazyload`)
- `run` and `lazyload` no longer exit `34` with an unhandled `Protocol error (Network.setUserAgentOverride): Target closed` rejection when framework detection times out while the browser page is still being set up. The stealth plugin sends that user-agent override without awaiting it, so closing the browser on cancellation left a rejection nothing could catch, and detection also started a second close that raced the first. Cancellation now owns a single awaited close, and `Target closed` errors are treated as expected only while that close is running (plus a 1-second grace window). Any other unhandled rejection still exits `34`. (`lazyload`, `run`)
- `run` and `lazyload` no longer die with Node's exit `13` ("unsettled top-level await") after the lazyload hard timeout or framework-detection timeout fires. Framework detection waited without limit for every response body the browser captured, and a body read can stay pending forever once cancellation closes the browser (or for a streaming response that never ends). Detection now waits at most 10 seconds for captured bodies after page load, and at most 1 second once cancelled, then abandons the rest, so the run moves on with what was already downloaded. (`lazyload`, `run`)
- `map` no longer runs out of heap memory (exit `134`) while resolving `fetch` calls in a single large React, Vue.js, Svelte/Astro or Angular bundle that is still under the 8 MB file-size limit. Each pass of the `fetch` resolver kept its parsed file's Babel AST alive after the pass finished. Two things held it: the parse was an inline local of the async resolver, which stays reachable until the resolver returns, and each saved call site's outer-function chain still pointed at AST nodes. A Babel AST plus its path/scope caches can be around 200 times its source size, so a few-MB bundle had two copies pinned before the caller-resolution pass parsed a third. Per-file parsing now runs in its own function, and saved call sites drop every AST node reference in the chain (the `XMLHttpRequest` resolver too). Only one file's AST is alive at a time. (`map`)
- `map` no longer runs out of heap memory (exit `134`) in the Vue.js HTTP client cross-file resolution pass on sites with many JavaScript chunks. The resolver parsed every downloaded chunk and kept all of their Babel ASTs alive in its module index. The index now stores only module IDs and file paths, and parsed chunks are held in an LRU cache capped by retained AST size (1,000,000 Babel nodes, not a file count, so a few very large chunks can't blow the heap either). Evicted chunks are re-parsed when needed. (`map`)
- `map` no longer runs out of heap memory (exit `134`) while resolving Vue.js `XMLHttpRequest` (and `fetch`/HTTP client) callers, before the cross-file pass above even starts. The caller lookup parsed every candidate file on its first search, including files that could not contain the caller, and kept every Babel AST for the rest of the pass. The existing 50 MB cap only limited raw source size, and a Babel AST is many times larger than its source. The lookup now parses a file only when it contains a candidate call, and it keeps parsed files in an LRU cache capped at 4 MB of source. Evicted files are re-parsed when needed, so caller coverage stays the same. (`map`)
- `run` no longer exits `1` after a completed analysis when the optional post-report refactor fails. A React webpack chunk with a duplicate lexical declaration (e.g. two `const` bindings of the same name in one scope) made Babel's traverse throw `TypeError: Duplicate declaration`, which aborted the whole refactor and the run. The `react-webpack` refactor now logs and skips only the offending chunk, and `run` treats any refactor failure as a warning for every framework branch, since lazyload, map, analyze and report have already finished. (`refactor`, `run`)
- A corrupt or stale cached banner logo (`~/.js-recon/logo.png`) no longer aborts the CLI at startup, before any command runs. The logo render error (e.g. `Could not find MIME for Buffer`) escaped the banner and crashed the process with exit `255`. The banner image is now best-effort: a render failure is ignored, the bad cache file is deleted so the next run downloads it again, and the text banner and command still run. A write error while downloading the logo is also caught instead of crashing. (`utility`)
- Upgraded `better-sqlite3` from `12.5.0` to `13.0.3`. 12.x only shipped per-ABI prebuilt binaries and had none for Node.js 26 (`NODE_MODULE_VERSION 147`), where building from source also failed, so the response cache database (`.resp_cache.db`) couldn't open and every module logged `Could not open response cache database`. 13.x is built on N-API and bundles its prebuilt binaries in the package, so one binary works across Node.js versions without a rebuild. This also drops the deprecated `prebuild-install` dependency tree. (`utility`, `report`)

### Security

- Pinned every dependency to an exact version: all `^` ranges in `package.json` (`dependencies`, `devDependencies`, `overrides`) are replaced with the exact versions already resolved in the lockfile, and a new `.npmrc` sets `save-exact=true` so future installs stay pinned.
- `package-lock.json` is replaced by `npm-shrinkwrap.json`. A `package-lock.json` is ignored when the package is installed from npm (`npm install -g @js-recon/js-recon`), so users' transitive dependencies could still float to newer, unreviewed versions. `npm-shrinkwrap.json` is published with the package and pins the whole dependency tree, with each tarball checked against its sha512 `integrity` hash. The `Dockerfile` and the release CI's `depx audit` step now use `npm-shrinkwrap.json`.
- Bumped the transitive `hono` dependency (via `@modelcontextprotocol/sdk`) from `4.13.0` to `4.13.9`, clearing moderate advisories GHSA-gqvv-2mrq-wpjv, GHSA-g6gw-c38x-mqfc and GHSA-crvj-82cr-hjcx that failed CI's `npm audit` gate.

## 2.0.1-beta.3 - 2026-09-03

### Changed

- Bumped dependencies via Dependabot: `puppeteer`/`puppeteer-core` (Docker images, #179), the `actions/*` GitHub Actions group (#181), the npm minor/patch group covering 10 packages (#182), and `inquirer` to 14.0.2 (#176).
- Removed the `@types/chalk` dev dependency — it's a deprecated stub package superseded by `chalk`'s own bundled type definitions (unused since the `chalk` v6 bump); nothing in `src/` referenced it (#177, closed instead of merged).

### Fixed

- Reverted `datatables.net-dt` back to `^2.3.8` after #175 bumped it to `3.0.1` — DataTables' styling package must match the core `datatables.net` library's major version, and `datatables.net` itself stayed on `^2.3.6`. `report`'s local asset path (`genHtml.ts`) resolves both from `node_modules`, so the mismatch would have shipped 2.x DataTables JS paired with 3.x CSS in generated HTML reports.

### Security

- Removed `safePath()` from `src/lazyLoad/sourcemap.ts`, an unused path-sanitization function whose single-pass `../` regex strip could leave a traversal sequence behind (CodeQL `js/incomplete-multi-character-sanitization`). The function had no callers anywhere in the codebase; the actual source-map output write path is already bounded correctly by `resolveSourceMapOutputPath()` in `src/sourcemaps/index.ts`. (`lazyload`)

## 2.0.1-beta.2 - 2026-09-03

### Added

- New `--header-file <path>` option on `run`: a private-header alternative to `-H/--header` for credential-bearing headers. Unlike `-H`, which is sent with every request, a header from `--header-file` is only ever attached to a request whose destination origin exactly matches one of the URLs explicitly supplied via `-u` — never a cross-origin subresource, a redirect off that origin, or any AI/MCP/proxy call. The file must be owner-only (`chmod 600`), not a symlink, and contain 1-16 `Name: value` lines; any violation, or a collision with `-H`/`--header`, or combination with `--oxylabs-waf-fallback`/`--proxy-waf-fallback`, fails before any network activity (exit code `35`). (`run`)

### Security

- `--header-file` private headers are now withheld from plain-HTTP destinations, even when the origin exactly matches an explicitly-supplied `-u` target. `getPrivateHeadersForUrl` (`src/utility/globals.ts`) — the single choke point every private-header call site routes through — now requires `https:` in addition to the existing origin-allowlist check, so a credential-bearing header can never be sent in cleartext. (`run`, `utility`)

## 2.0.1-beta.1 - 2026-08-17

### Added

- New `nuxt-dev` tech: detects a Nuxt.js dev server (`nuxi dev` / `npm run dev`) as a distinct tech from a production `nuxt` build, mirroring `next-dev`/`vue-dev`/`svelte-dev`/`react-dev`/`angular-dev` (#194). Nuxt 3/4 (Vite) and Nuxt 2 (webpack) dev-server markers were **both** confirmed live this round — unlike several sibling `*-dev` webpack branches. `checkNuxtDevServer.ts` looks for Nuxt's own `/_nuxt/`-prefixed Vite client path (`/_nuxt/@vite/client`, distinct from vanilla Vite's root `/@vite/client`) plus a weak `__NUXT_DEVTOOLS_TIME_METRIC__` inline-script signal for Nuxt 3/4, and an unhashed `_nuxt/app.js` entry filename plus a `/__webpack_hmr` intercepted-request pathname for Nuxt 2. The gate is checked only after `checkNuxtJS` matches, at both the HTML-level check and the intercepted-URL fallback. No dedicated crawler was needed — the existing `nuxt_js/*` pipeline already handles dev mode once two shared (not dev-specific) bugs were fixed: `nuxt_stringAnalysisJSFiles.ts`'s literal-path scanner previously matched only a bare `.js` suffix, missing every cache-busted (`?v=<hash>`) Vite import and every raw `.mjs`/`.ts`/`.vue` dev-mode source reference; and a malformed/oversized literal (e.g. an entire module's source embedded in a webpack `eval`-devtool string) could throw inside the per-file resolver and permanently block that file from ever being marked analyzed, spinning the discovery loop forever. A third, general bug (affecting every `*-dev` webpack branch, not just Nuxt's) was also fixed: `techDetect/index.ts` no longer reads the full response body of an intercepted `text/event-stream` connection (e.g. a webpack-hot-middleware HMR socket), which previously hung tech detection indefinitely against any webpack dev server with an open HMR connection. `run`'s tech allow-list and pipeline condition were extended accordingly (Nuxt's map/analyze calls already hardcode `"vue"` regardless of dev/prod, so no new remap arm was needed). Benchmarked at effectively complete recovery for both Nuxt generations against an independent `katana` crawl (Nuxt 3: 176/177 URLs, the one miss being a Vite-internal-only file never fetched as app content; Nuxt 2: 0 missed, full overlap) and cross-checked with a `jsr-network-bench` dual-capture pass showing zero real discovery gaps. (`lazyload`, `run`)

### Fixed

- `run`'s generated OpenAPI spec and Postman collection now use the actual target URL instead of a placeholder: `openapiGenerator.ts`'s `servers[].url` and `postmanGenerator.ts`'s `baseUrl` variable read a new `targetUrl` global (`src/utility/globals.ts`), set from the `-u` value at the start of `processUrl`, falling back to the previous `{{baseUrl}}`/`https://example.com` placeholder if unset. `setTargetUrl` strips `username`/`password`/`search`/`hash` before storing, so a `-u` value carrying basic-auth credentials or a signed query token doesn't leak into the generated artifacts. (`run`, `openapi`, `postman`)
- Nuxt 2 dev-server detection (`checkNuxtDevServer.ts`) no longer misclassifies a production build as `nuxt-dev`: the unhashed-entry marker now requires the full `/_nuxt/app.js` suffix (was matching any `app.js` basename, e.g. `/assets/app.js`), and the webpack-HMR marker requires a complete `__webpack_hmr` path segment instead of a bare substring match.
- `techDetect/index.ts`'s event-stream content-type check is now case-insensitive, so a server returning `Text/Event-Stream; charset=utf-8` (mixed case, with parameters) still gets skipped instead of hanging tech detection on that persistent HMR connection.
- `refactor -t react-webpack`'s webpack-async-chunk-loading rewrite (`requireParam.e(N).then(requireParam.bind(requireParam, N))` → dynamic import) now emits a real `ImportExpression` node (`t.importExpression`) instead of a `CallExpression` with an `Import`-type callee — the latter is Babel 7's legacy shape and is no longer a valid expression under the `@babel/types` v8 migrated in this same release, which silently broke `renameRouteComponents`' route-component renaming for any React-Router lazy route using this webpack pattern.
- AI SDK clients (`src/utility/ai.ts`) are now constructed lazily on first use instead of at module load. The `openai` dependency's v7 line changed its `OpenAI` client constructor to throw immediately when no `apiKey` is configured, which crashed **every** js-recon invocation on import — not just runs that actually use an AI feature (`mcp`'s AI chat, `analyze`'s AI-assisted rule helpers) — for any user who hadn't set an AI API key. The OpenAI, Ollama, and Anthropic clients are now held behind `??=`-memoized getters and only instantiated the first time `ai()` resolves a provider, so an unconfigured AI provider is inert until actually selected. (`ai`)
- Migrated `@babel/types`, `@babel/parser`, and `@babel/traverse` from v7 to v8 (`^8.0.4`), dropping the now-stale `@types/babel__traverse` pin that was shipping a duplicate nested v7 type copy. Beyond the mechanical fallout of v8 dropping default exports (namespace imports) and no longer CJS-interop-wrapping `traverse`/`generator` (removing the `(_x.default ?? _x)` unwrap pattern) across roughly 120 call sites, the upgrade carried one real functional risk that was caught and fixed in the same change: v8's parser now emits a dynamic `import(...)` call as an `ImportExpression` node directly, rather than the v7 shape (a `CallExpression` with an `Import`-type callee). Four dynamic-import detection call sites still checked for the old shape — `angular_recursiveChunkImports.ts`, `vue_jsImports.ts`, `react-vite`'s and `refactor/react/transform.ts`'s import-rewriting — and would have silently stopped matching any dynamic import in every affected pipeline had they not been updated to also recognize `ImportExpression`. Verified with a clean `tsc` build, the full unit suite, an end-to-end `run` against local targets, and a `refactor -t react-webpack` pass against a real code-split React bundle. (`lazyload`, `map`, `analyze`, `refactor`, `endpoints`, `strings`)

### Security

- CI workflow checkouts that don't perform an authenticated git operation (`codeql.yml`, `plumber.yml`, `pr_checker.yml`, the smoke-test workflows, most jobs in `build-and-prettify.yaml`/`promote-js-recon.yml`) now set `persist-credentials: false`, so the ambient `GITHUB_TOKEN` isn't left in `.git/config` for later steps or third-party actions in that job to read.

### Fixed

- `@babel/generator` (imported directly by `map`'s `esquery` interactive command) is now declared as a direct `dependencies` entry instead of only being present transitively via `@babel/traverse`/`@babel/core`.

## 2.0.1-alpha.3 - 2026-08-14

### Added

- New `vue-dev` tech: detects a Vue.js dev server (`npm run dev` under Vite, or `vue-cli-service serve` under webpack) as a distinct tech from a production `vue` build, mirroring `next-dev` (#137). `checkVueDevServer.ts` looks for a `<script type="module">` whose pathname resolves to `/@vite/client` or an inline `<script>` containing `import.meta.hot` (Vite, live-validated); or `webpackHotUpdate` in an inline script, a `/sockjs-node/`-pathname URL, or an unhashed `app.js`/`chunk-vendors.js` entry filename (webpack/`vue-cli`, implemented from spec but not live-validated — no webpack-based Vue dev-server test app was available). The gate is checked only after `checkVueJS` matches and the Nuxt sub-check returns false, so `nuxt dev` (also Vite-based) isn't misclassified. `lazyload`'s existing `src/lazyLoad/vue/*` pipeline is reused wholesale for `vue-dev` — no dedicated crawler was needed once two small, additive gaps were fixed: `vue_jsImports.ts` now also follows dynamic `import("...")` calls (not just static `import` declarations — Vite dev servers serve Vue Router's lazy-route pattern as a literal dynamic import), and `downloadResponse.ts` now accepts JS content types for `.vue`-pathname downloads (Vite compiles a requested `.vue` file to `text/javascript`, not raw SFC source). `run`'s tech allow-list and `map`/`analyze` remap (`vue-dev` → `vue`, same pattern as `next-dev` → `next`) were extended accordingly. Benchmarked at 100% source-file recovery across three Vite-based test apps against both the known source tree and an independent `katana` crawl. New `scripts/dev-server-benchmark.mjs` generalizes the katana-diff benchmark methodology into reusable tooling for re-checking dev-server discovery coverage as a regression check. (`lazyload`, `run`)
- New `react-dev` tech: detects a React dev server (Vite `npm run dev`, or CRA/custom `webpack-dev-server`) as a distinct tech from a production `react` build, mirroring `next-dev`/`vue-dev`. `checkReactDevServer.ts` reuses `checkReact.ts`'s existing `@react-refresh`/`injectIntoGlobalHook`/`/@react-refresh` markers for Vite (live-validated), and adds a same-origin same-script-body fetch for webpack's `webpack-dev-server/client`, `webpackHotUpdate`, and `[HMR]` markers (live-validated against a real running `webpack-dev-server` config — both bundler shapes were confirmed live for this issue, unlike `vue-dev`'s untested webpack path). The gate is checked only after `checkReact` matches. `lazyload`'s existing `src/lazyLoad/react/*` pipeline is reused wholesale for `react-dev` once three additive gaps were fixed: `react_followImports.ts`'s import-specifier regexes now match `.jsx`/`.tsx`/`.ts` extensions and an optional trailing query string (Vite dev servers serve component modules under their real source extension, with cache-busting `?v=<hash>` suffixes on vendor deps — neither was previously matched); `outputPath.ts`'s `getSanitizedAssetFilename` now recognizes `.jsx`/`.tsx`/`.ts`, so a genuinely discovered dev-mode source file no longer silently fails to get an output filename; and a new `extractStringKeyedChunkMap` parser in `webpackChunkParsers.ts` handles webpack 5's named-chunk-id chunk-path-builder pattern (`{"name":"hash",...}[chunkId]`), which none of the three existing numeric-id-oriented parsers recognized — this benefits `generic`'s structural discovery too, since the parser is shared. `run`'s tech allow-list and `map`/`analyze`/`detectBundler` remap (`react-dev` → `react`) were extended accordingly. Benchmarked at 100% recovery across both a Vite and a webpack dev-server test app, validated against **two** independent ground-truth sources — `katana` and `jsr-network-bench`'s headless-browser CDP capture (the private-tool-dependent half of the benchmark lives in the private `js-recon-tests` workspace, not this repo). `scripts/dev-server-benchmark.mjs` also gained a `--cache-file`-per-run fix so successive benchmark runs against the same host:port (e.g. piloting two bundlers on the same local port) don't silently serve a prior run's cached responses. (`lazyload`, `run`)
- New `svelte-dev` tech: detects a SvelteKit dev server (always Vite-based — SvelteKit has no webpack dev-server tool-chain) as a distinct tech from a production `svelte` build, mirroring `next-dev`/`vue-dev`/`react-dev`. Unlike Vue/React, SvelteKit's dev server does not inject a `<script src="/@vite/client">` tag into the served HTML at all; `checkSvelteDevServer.ts`'s primary, live-validated marker is instead the `__sveltekit_dev` global assigned inside the app's own inline hydration `<script>` block, with `/@vite/client` (script/link pathname, or an intercepted request URL) as a secondary signal. The gate is checked only after `checkSvelte` matches. A research spike found `lazyload`'s existing `src/lazyLoad/svelte/*` pipeline (plus the shared `react_followImports.ts` ESM-follower it reuses) already recovers most of a dev server's source tree unmodified — the one gap was that SvelteKit's dev-mode per-route node files re-export a route's compiled component directly from its `.svelte` source path (`export { default as component } from "/src/routes/+page.svelte"`), an extension none of the three shared gates recognized: `react_followImports.ts`'s import-specifier regex, `downloadQueue.ts`/`downloadFilesUtil.ts`'s URL-eligibility pre-filter, and `outputPath.ts`'s `getSanitizedAssetFilename` all now recognize `.svelte` (alongside the `.ts` extension already needed for `.ts` route/hook files, which had the same three-gate shape). Once fixed, the crawler follows into the compiled `.svelte` module the same way it already followed `.js`/`.ts` files, recovering the rest of the `.vite/deps`/`@sveltejs/kit` runtime subtree transitively. `run`'s tech allow-list and `map`/`analyze` remap (`svelte-dev` → `svelte`) were extended accordingly. Benchmarked at effectively complete source-file recovery against a live SvelteKit dev server, validated against an independent `katana` crawl. (`lazyload`, `run`)
- New `angular-dev` tech: detects an Angular dev server (`ng serve`) as a distinct tech from a production `angular` build, mirroring `next-dev`/`vue-dev`/`svelte-dev`/`react-dev` (#193). Angular CLI has shipped two structurally different dev-server implementations — the pre-17 `:browser` webpack-dev-server builder, and the Angular 17+ `:application` esbuild builder, which serves dev builds through Vite in middleware mode. `checkAngularDevServer.ts`'s esbuild/Vite markers (`<script type="module" src="/@vite/client">`, `import.meta.hot`, unhashed `main.js`/`polyfills.js` entry filenames) are live-validated against a running `ng serve`; the legacy webpack markers (`webpack-dev-server/client`, a `/sockjs-node/`-pathname URL, unhashed `main.js`/`polyfills.js`/`vendor.js`/`runtime.js` entry filenames) are implemented from spec but not live-validated, since every Angular research app available uses the esbuild builder — same situation `checkVueDevServer.ts`'s webpack markers are in. The gate is checked only after `checkAngularJS` matches. No dedicated crawler was needed: a gap check confirmed `lazyload`'s existing `src/lazyLoad/angular/*` pipeline already recovers Angular's Vite-pre-bundled framework dependency chunks (served from absolute-filesystem-path `/@fs/.../vite/deps/@angular_*.js` routes) via its existing static/dynamic import-following logic, with zero additive fixes. `run`'s tech allow-list and `map`/`analyze` remap (`angular-dev` → `angular`) were extended accordingly. Benchmarked against a live esbuild/Vite-generation dev server via an independent `katana` crawl plus a static import-graph gap check; full Puppeteer-driven E2E validation and the legacy webpack generation are follow-up work (documented in the internal-docs write-up). (`lazyload`, `run`)

### Fixed

- `lazyload`'s Svelte/SvelteKit inline-`<script type="module">` boot-pattern scan (`svelte_getFromPageSource`) now also matches a **static** ES `import ... from "...js"` declaration, in addition to the dynamic `import("...")` call form it already handled. Some SvelteKit builds bootstrap the client via a static import (`import { start } from "./_app/immutable/start-<hash>.js"; start(...)`) instead of the `Promise.all([import(...)])` pattern; since the entry chunk seeds the entire downstream chunk-discovery graph, missing it caused the whole crawl to collapse to a single JS file even though framework detection succeeded. (`lazyload`)

### Security

- Removed the `extract-zip` dependency, which carried a high-severity, unfixed advisory (`GHSA-jmr9-qjv8-65gv`, unvalidated symlink path traversal on archive extraction) with no patched release available upstream. `analyze`'s rules downloader (`initRules`) now fetches the `js-recon-rules` release as a tarball (GitHub's `tarball_url`, alongside the existing `zipball_url`) and extracts it with the already-depended-on, actively maintained `tar` package instead. (`analyze`)

## 2.0.1-alpha.2 - 2026-08-12

### Fixed

- The response cache (`makeReq.ts`) is now backed by a single SQLite file (`.resp_cache.db`, via the existing `better-sqlite3` dependency) instead of the previous two coexisting JSON formats — a legacy whole-file cache and a later per-entry sidecar directory (`<file>.entries/<digest>.json`). One row per URL/request-header identity digest replaces both; lookups and writes go through a lazily-opened, path-keyed singleton connection (`src/utility/cacheDb.ts`) rather than synchronous `fs` calls on every request. This is a clean break, not an in-place migration: an existing `.resp_cache.json`/`.entries/` directory from a prior version is left untouched but never read again — the first run after upgrading simply starts with an empty cache, which is the intended (and only) migration path, matching how cache-write failures were already treated as non-fatal/best-effort. `--cache-file`'s default changed accordingly, from `.resp_cache.json` to `.resp_cache.db` (`lazyload`, `run`, `load`, `mcp`).
- `load` (Caido/Burp import) now writes each imported entry directly into the SQLite cache instead of building one large in-memory JSON object and serializing it in a single `fs.writeFileSync` at the end. This also removes the "cache too large to serialize as one JSON string" `RangeError` failure mode entirely — SQLite has no equivalent whole-file size ceiling. (`load`)
- `lazyload`'s cache pre-creation step now opens the SQLite cache DB up front (which also creates it and its schema if missing) instead of writing an empty `{}` JSON stub; a failure to open it is now a fatal error with a dedicated exit code (`32`), since this step's entire purpose is ensuring a writable cache exists before the crawl starts. (`lazyload`)

### Security

- Removed the `fs` npm package from dependencies. It was never referenced by the codebase — every `import fs from "fs"` resolves to Node's builtin module — and sat unused in `package-lock.json` as an extraneous entry. The `fs` package on npm (distinct from Node's builtin) is flagged as malicious by OSV (`MAL-2025-21003`); removing it clears the finding ahead of the new CI dependency audit below.
- Enabled Dependabot version updates (`.github/dependabot.yml`) for the npm, Docker, and GitHub Actions ecosystems, opening weekly PRs against `dev` so outdated dependencies surface automatically instead of only being caught at release time by `depx-audit`. Minor/patch bumps per ecosystem are grouped into a single PR; majors open individually for dedicated review.

### Added

- `lazyload`/`run` now decode inline (base64 or percent-encoded) `data:` URI sourcemaps found in `//# sourceMappingURL=...` comments — e.g. Vite's `build.sourcemap: 'inline'` or webpack's `devtool: 'inline-source-map'`/`eval-source-map` — instead of treating the reference as a fetchable URL and losing the sourcemap entirely. Handled for every framework the crawler supports: React, Vue, and Svelte (which already scanned for `sourceMappingURL`) gained a `data:` branch; Next.js, Angular, and Nuxt (which had no such scanning before) gained it new, via a shared `discoverSourcemapUrls` helper (Next.js, Angular) or by extending their existing per-file string-analysis pass (Nuxt). Angular and Nuxt also gained the `extractSourceMaps` post-processing step they were missing entirely. New `next_sourcemapUrls` / `angular_sourcemapUrls` methods are visible in `--list-methods` and toggleable via `--include-methods`/`--exclude-methods`. (`lazyload`, `run`)
- Release CI (`publish-js-recon.yml`) now runs a `depx-audit` job before `publish-npm`: it downloads [`depx`](https://github.com/projectdiscovery/depx), verifies the binary's SHA256 against a hash pinned in the workflow, and runs `depx audit package-lock.json --require-clean` to block the release if any dependency is a known malicious package.
- `report.html` has a fancier, dark-mode-aware UI: a light/dark theme toggle (defaults to the OS color scheme, persisted via `localStorage`) restyles the navbar, collapsible sections, and the DataTables findings/mapped views; severity values render as colored badges in both the Home markdown view and the sortable Data Tables view. The generator also closes a gap in the "single self-contained file" contract — `highlight.js`'s code-block theme and the `marked` markdown-rendering library were previously always pulled from a CDN at view time; both are now inlined from local `node_modules` at generation time (the About page's markdown is pre-rendered server-side instead), so `report.html` no longer depends on any CDN to render correctly, including when opened directly via `file://`. (`report`)
- New `-H/--header <name: value>` flag for authenticated scanning: repeatable, parses each value as `Name: Value` and stores the result on a new `customHeaders` global (`src/utility/globals.ts`) rather than threading it through every request call site. `makeReq.ts`'s header-building logic (both the default-headers Referer/no-Referer retry path and the explicit-headers path) merges these in before the request goes out, so all five outbound methods — direct, SOCKS, HTTP, Oxylabs, and AWS — carry them identically, since SOCKS/HTTP/Oxylabs/direct share one dispatcher-agnostic header object and AWS reads the same object via `Object.fromEntries(new Headers(...))`. Puppeteer's initial page load (the front-end-framework crawl and tech detection) and its firewall-bypass fallback now call `page.setExtraHTTPHeaders()` before navigating, since that transport previously had no header-injection path at all. The `generic`-tech redirect-chain scope resolver and `exploit`'s raw-request helper (a separate fetch client from `makeReq.ts`) merge the same global in too, so a target requiring auth is scoped and probed correctly instead of only being crawled with it. Available on `lazyload`, `run`, and `exploit`. (`lazyload`, `run`, `exploit`)

## 2.0.1-alpha.1 - 2026-08-11

### Added

- New Next.js `lazyload` method `next_routerStateForge`: for every route the crawl finds redirecting an unauthenticated request (a session/auth gate), it retries the route as an RSC fetch with a forged `Next-Router-State-Tree` header claiming a known ancestor path segment is already client-rendered, plus the matching `_rsc` cache-busting key (SHA-256 of the four cache-busting inputs, truncated to 96 bits, base64url — not a secret, computable from headers the client itself sends). Some Next.js apps put their only auth check inside a layout component instead of middleware; Next.js skips re-executing that layout's component function when the client's router-state claims it's already mounted, which can return the protected child content — and any JS chunk references inside that Flight payload — for a request with no session at all. A response is only treated as a hit when it's `200`, has an RSC (`text/x-component`) content type, and does not contain a `NEXT_REDIRECT` record. Runs as the crawler's final phase, after brute-force `.map` discovery; opt out per-target via `--exclude-methods next_routerStateForge`. If no full-body ancestor claim succeeds for a candidate (e.g. a tenant-scoped layout the ancestor heuristic doesn't cleanly match), the method also tries marking the leaf segment `metadata-only` instead — this narrower claim can still leak dynamic `generateMetadata()` output even where the full-body claim doesn't apply, and is reported separately from full-body hits. Every forged request now tries the cheap legacy `_rsc` key (32-bit djb2 hash, base36, 5 characters — no SHA-256 needed) before falling back to the strong key; some Next.js builds accept the legacy key as a fallback when the strong-key check fails, so this can skip the crypto step entirely, and which key mode actually worked is reported as `next_routerStateForge_legacyKeyAccepted` in `--research-output` — a signal for which build line is running, since only builds with the legacy-key fallback path accept it at all. Ancestor claims also try common dynamic-route param-name guesses (`id`, `slug`, `org`, `tenant`, `username`) for the last ancestor segment: Next.js's `matchSegment` requires an exact `[paramName, value]` tuple for a dynamic route (e.g. `app/organizations/[org]/layout.js`) — a bare string never matches one — and a black-box crawl can only observe the URL's literal value, not the app's real param name. Chunk-path extraction from a bypassed Flight payload matches the actual wire format (`static/chunks/*.js`, no `_next/` prefix — the client resolves that against its own asset prefix at runtime) rather than assuming one. (`lazyload`)
- `next_routerStateForge`'s dynamic-route param-name guessing is expanded from 5 names (`id`, `slug`, `org`, `tenant`, `username`) to a larger fixed set (`orgId`, `organization`, `tenantId`, `userId`, `user`, `account`, `accountId`, `workspace`, `workspaceId`, `project`, `projectId`, `team`, `teamId`, `handle`, `name`, `key`) and gains a bounded fallback: when every fixed-list guess fails for a candidate ancestor segment, the Flight/RSC response bodies already fetched during those failed attempts are scanned (no extra requests — the bodies are already paid for) for the app's real param name via two anchored patterns — a value-anchored `"key":"value"` match against the ancestor's already-known literal value (Flight serializes plain-object Client Component props this way even though the payload isn't valid JSON/JS), and a dev-mode-only pattern that reads bracketed segment names straight out of embedded webpack module source paths (`.../[paramName]/...`). This fallback only runs after the fixed list fails, and only spends extra requests if harvesting actually finds a name not already tried — new `--rsc-param-bruteforce-limit <n>` (default `20`, `0` disables the fallback) caps how many harvested names get tried per candidate URL. (`lazyload`)
- New Next.js `lazyload` method `next_serverActionIdScan`: after every chunk is downloaded, scans each `.js` file for `createServerReference("<id>", ...)` call sites (matching the same ID-format validation `map`'s AST-based Server Action resolver already uses, `/^[0-9a-f]{40,}$/i`, but on raw chunk text — a lightweight signal available immediately at `lazyload` time, before `map` runs its full resolution) and writes any discovered IDs to `server_action_ids.json` in the target's output directory (`{ actionIdsByFile, allActionIds }`). This is endpoint enumeration only — no action is invoked; a Server Action ID shipped in a public chunk for a page the crawl couldn't reach unauthenticated is itself a disclosure signal (the same shape as the historical CVE-2026-64643 endpoint-ID disclosure). Opt out per-target via `--exclude-methods next_serverActionIdScan`. (`lazyload`)
- New `exploit` subcommand: `js-recon exploit -u <url> --cve <id>` attempts exploitation of known framework CVEs to surface hidden attack surface (e.g. bypassing Next.js middleware auth reveals admin-only JS chunks a normal crawl never sees), rather than just flagging vulnerabilities. `--list-cve` prints every supported CVE grouped by framework and sorted by ID. Covers CVE-2025-29927 and CVE-2026-64645 (Next.js), CVE-2025-30208 and CVE-2026-39363 (Vite), CVE-2026-71320 and CVE-2026-71315/CVE-2026-53721 (Nuxt), CVE-2026-68945 (Angular), and CVE-2025-55182 "React2Shell" (React RSC). Findings write both a rich `exploit.json` (with any newly discovered URLs) and an `EngineOutput`-compatible file consumable by `report`'s new `--exploit-json` flag, which renders exploit findings in the existing HTML/SQLite report alongside `analyze`'s findings. Two of the eight CVEs (`CVE-2026-71320`, `CVE-2025-55182`) are RCE-class — their proof executes a real command server-side via `--exec-cmd` (default `id`); this is intentional, active exploitation, not passive detection, and should only be run against targets you're authorized to test. (`exploit`, `report`)

- `--research`/`--research-output <file>` (`lazyload`, `run`) is now supported for every framework the tool detects, not just Next.js. Vue, Nuxt, Svelte, Angular, and React crawls now record a technique-name → discovered-URL-list mapping and write it to the research output file, mirroring the existing Next.js `NextJsCrawler.techniqueEfficiencyMapping` behavior. (`lazyload`)
- New `generic` fallback tech in `lazyload` for sites running no supported framework: previously an undetected framework triggered a separate Puppeteer pass just to watch loaded requests and retry framework detection, and if that still found nothing the target was otherwise left with only whatever the browser happened to load. `generic` now recursively crawls the site's own `<a href>`/`<iframe src>` links, plus absolute URLs embedded in any other attribute value such as an `onclick`-driven `window.open(...)` popup (breadth-first, capped by `--max-pages`, downloading JS incrementally per page) rather than stopping at the landing page, since the JS a site's homepage references is rarely all the JS the site has. Unless `-s`/`--strict-scope` is set, the crawl's default scope is now the host reached after following redirects from `-u` (new `--max-redirects` flag, default 20) instead of the unrestricted `*` default used elsewhere. On every page, `generic` extracts `<script src>`/inline scripts/`<link rel="modulepreload">` the same way the framework crawlers do (decoding `data:` URI script sources; skipping `<script type="...">` values that indicate non-JS content, e.g. `application/ld+json`/`speculationrules`), and additionally walks every HTML attribute value, resolving each with the `URL` constructor and — for any URL with a path segment ending in `.js` (catching cachebuster-suffixed paths like `.../beacon.min.js/v124/token` that don't end in `.js` themselves) — confirms it's actually JavaScript via its response `Content-Type` (accepting `text/javascript` per RFC 9239, plus RFC 4329's now-obsoleted `application/javascript`/`application/ecmascript` and other legacy variants) rather than trusting the extension alone. `generic` is also now seeded with every request tech detection's own Puppeteer session intercepted while live-rendering the page — this catches JS requested only because a runtime-injected script asked for it (e.g. a bot-mitigation script self-injecting its own next stage via `element.innerHTML`), which no static-fetch crawl could ever see. A new `--strings` flag chains the `strings` module into the crawl to catch JS referenced only as a string literal inside an already-downloaded file (e.g. a plugin config's `"pdfWorker": "https://.../pdf.worker.js"`), resolving each extracted string against the URL the file it was found in was itself downloaded from, and recursing (`--strings-max-iterations`, default 5) until a pass finds nothing new. `run` continues to only download JS for this tech, same as any other tech outside its supported list. (`lazyload`)
- `generic` tech now detects content stagnation on effectively unbounded sites (blogs, news feeds) that keep serving byte-identical JS under a different, cache-busted URL on every page — a pattern the existing URL-level dedup doesn't catch, which previously burned the full `--max-pages`/`--lazyload-timeout` budget on a site whose real JS surface was already fully mapped. New flags `--stagnation-timein <mins>` (default 30, `0` disables the feature), `--stagnation-percentage <percent>` (default 80), and `--stagnation-monitor <mins>` (default 1) control a debounced check: once one content hash accounts for `--stagnation-percentage`% of everything discovered so far, the crawl arms a pending state rather than stopping immediately — if a genuinely new content hash appears within the next `--stagnation-monitor` interval, monitoring resets; only if the same dominant hash persists with no new content does the crawl stop early. New exit code 30 if `--stagnation-timein` exceeds `--lazyload-timeout`, since stagnation monitoring could then never trigger before the whole crawl times out. (`lazyload`)
- New `--verbose` flag (`lazyload`, `run`) gates the file-write error message previously always printed when a downloaded JS chunk fails to write to disk (`[!] Failed to write file: <path>`). It is now silent by default and only shown with `--verbose`; no other error messages are affected. (`lazyload`)
- New `--determine-compatible-version`/`--apply-compatible-versions` flags (`analyze`) report or auto-correct the `js_recon_version`/`js_recon_max_version` a rule file actually requires, computed from a hand-maintained map (`src/utility/ruleVersionMap.ts`) of which tool version introduced each schema/engine feature (tech values, rule types, step sub-fields). Previously rule authors had to guess the compatibility string by hand, which could under- or over-restrict a rule relative to what it actually uses. Rules also now support an optional `js_recon_max_version` field for features that have since been retired; version-compatibility mismatches reported by `--determine-compatible-version` reuse exit code 20 ("invalid rules found"), same as schema errors. (`analyze`)
- `run`: added `--sj`/`--sj-bin`/`--sj-args` to integrate [swagger-jacker](https://github.com/AlexPistola/swagger-jacker) against the generated OpenAPI output after `report`; also available standalone on `report`. Exits with code 31 if the `sj` binary can't be found and `--sj-bin` wasn't given. (`run`, `report`)
- `run`: added `--web-stats-dashboard`/`--web-stats-port` — an optional local HTTP dashboard showing live per-target progress (current step, running/completed/skipped/errored) while a batch run is in flight. (`run`)
- `map`/`run`: `--ai-provider` now accepts `anthropic` in addition to `openai`; the option and its API key flag are renamed `--ai-api-key` (was `--openai-api-key`) to reflect the broader provider choice. (`map`, `run`)
- New CI workflow `.github/workflows/framework-detection-smoke-test.yaml` runs `fingerprint` against a matrix of lab apps (Next.js, Vue, Nuxt, SvelteKit, Angular, React/Vite, React/webpack) from `js-recon-labs/detection/*` and asserts each is correctly identified, verified by the new `scripts/framework-detect-smoke-test.js`. The existing `rules-smoke-test.yaml` only exercised the rule engine against a single Next.js app; this closes the gap for tech-detection regressions across every other supported framework/bundler. Runs on push/PR to `dev`/`main` and after a release is published. (`ci`)

### Fixed

- `downloadFilesUtil.ts`/`DownloadQueue` (used by every framework crawler except `generic`) determined a downloaded file's on-disk name by checking only the URL's final `/`-separated path segment for a recognized extension, with a fallback loop that scanned every segment but was unreachable in practice — it lived in a `catch` block after a regex `.match()` call that returns `undefined` on no match rather than throwing. URLs where a token or cachebuster segment follows the actual filename (e.g. `.../beacon.min.js/v124/token`) were logged as `Could not determine filename for URL: ... Skipping.` and never downloaded, even though `generic`'s own downloader already handled this exact shape. Filename resolution is now handled by dev's `getSanitizedAssetFilename`/`resolveAssetOutputDirectory` helpers (`src/utility/outputPath.ts`), which already scan every path segment for the first one ending in a recognized extension. (`lazyload`)
- `run`'s Ctrl-C interrupt menu could show a stray leftover message from the step that was in flight when the interrupt fired: `Promise.race` doesn't cancel the loser, so the interrupted step's own promise kept running in the background and could still call `console.log`/`console.error` while the menu/prompt was on screen, interleaving its output with the prompt. All ad-hoc `console.log`/`console.error` calls across the CLI have been replaced with a new `printMsg(MSG.Level, message)` helper (`src/utility/printMsg.ts`) that funnels every message through one call site; `run/interruptHandler.ts` now calls `lockPrintMsg()` before showing the menu and `unlockPrintMsg()` after the choice is read, so any message from an orphaned in-flight step is silently discarded instead of printing over the prompt. (`run`)
- `checkAssignmentExist`/`findMemberExpressionAssignment` (used by rules like `detect_postMessage_innerHtml_sink` and `detect_postMessage_function_href`) crashed `analyze`/`run` entirely with `SES_UNHANDLED_REJECTION: Couldn't find a Program` when the resolved `postMessage` handler's sensitive assignment was nested inside an `if` block. The helper called `@babel/traverse`'s scope-aware form with a raw `File`/`Program` AST node passed in place of a real `Scope` instance, which broke Babel's internal scope-chain construction for some node shapes. Fixed by traversing with `noScope: true` instead, since the helper never reads `path.scope`. (`analyze`)
- The response cache (`makeReq.ts`) stored a live `Headers` object directly into data later passed to `JSON.stringify()`. `Headers` has no own enumerable properties, so this silently serialized to `{}` on every cache write, discarding all response headers (not just `Content-Type`) for any URL cached earlier in a run. Any header-dependent check that hit a cached URL a second time (e.g. `generic`'s Content-Type-based JS confirmation) could silently fail depending on whether something upstream had already cached that URL. Fixed by converting to a plain object (`Object.fromEntries(headers.entries())`) before serialization. (`utility`)
- `checkVueJS.ts`'s last-resort tech-detection fallback scanned every externally-referenced `<script src>`, including cross-origin third-party scripts, for the substring `__vue`. A third-party widget that internally bundles Vue for its own UI could cause a site with no Vue anywhere in its own code to be misclassified as Vue.js. The fallback now only scans same-origin scripts. (`lazyload`)
- `strings`: a single file that fails to parse as JS (e.g. non-JS content saved with a `.js` extension) no longer aborts extraction for every other file in the scan — the parse error is now caught, logged, and skipped per-file. (`strings`)
- `lazyload --strings` (generic tech): each recursive strings-discovery pass rescans the same (ever-growing) output directory, since the `strings` module has no incremental-scan mode. Every already-confirmed URL from a prior pass was being re-confirmed via a fresh live `GET` request on every subsequent pass, compounding badly on large multi-hundred-page crawls. Already-known URLs are now filtered out before the Content-Type confirmation step, not after. (`lazyload`)
- `DownloadQueue`'s write-error log interpolated the raw error object (`${writeErr}`). For a `prettier.format()` parse failure the thrown `SyntaxError`'s message has Babel's codeframe appended after the first line, and on minified JS (a single giant line) that codeframe is the entire file — dumping the whole source to the terminal instead of just the error. The logged message is now truncated to the first line (`String(writeErr).split("\n")[0]`), e.g. `SyntaxError: Missing semicolon. (2:4)`. (`lazyload`)
- `map`'s per-file size guard (`MAX_MAP_FILE_SIZE_BYTES`, present identically across `getReactConnections.ts`/`getViteConnections.ts`/`getAngularConnections.ts` and the shared fetch/XHR/HTTP-client resolvers) skipped any file over 1.5 MB with no fallback chunk, so a single large un-split app bundle vanished from `mapped.json` entirely — `refactor` then ran against whatever small chunks were left instead of the app, reporting near-zero recovery. Raised the cap to 8 MB; the guard's purpose is capping the many-large-files case (ad-heavy sites), not a single reasonably-large main bundle. Also hardens `run`'s CS-MAST-S bundler detection (react-webpack vs react-vite): adds a cheap literal bundler-runtime-marker pre-check that short-circuits the structural comparison when unambiguous, and raises the random sample size to cover the current signature bucket, since undersampling could previously flip which tech "won" between identical runs against the same bundle. (`map`, `run`)
- The startup banner logo rendered visibly distorted (stretched, overlapping the following text) in Kitty-protocol terminals (Kitty, Ghostty). Root cause was in `@shriyanss/cli-print-img`'s Kitty renderer, which specified both `c` (columns) and `r` (rows) in the same escape sequence — per the Kitty Graphics Protocol, giving both stretches the image to fill that exact cell box instead of preserving its aspect ratio, and it also suppressed cursor movement without advancing by the actual rendered height. Bumped `@shriyanss/cli-print-img` to `1.1.1`, which fixes both issues upstream. (`cli`, `banner`)
- `map`'s Next.js webpack chunk-code extraction (`getWebpackConnections.ts`) stripped a chunk's numeric-ID object-literal prefix (e.g. `0:function(e,t,n){...}` → `function webpack_0(e,t,n){...}`) via two regexes that both assumed the minifier inserts whitespace between the colon/`function` keyword and the following token. Real-world minified output commonly omits that whitespace, so the prefix was left in place — invalid syntax that failed to parse downstream in `refactor -t next-webpack`, silently dropping the module instead of processing it. Also affected `refactor`'s CS-MAST library classification, since a chunk that never parses can never be checked against the signature set either. Fixed by relaxing both regexes' whitespace assumption (`\s+` → `\s*`, plus a missing `\s` escape in the arrow-form regex). Verified against a real-world target: eliminated all parse failures on a previously 96%-failing chunk set and raised its library-classification rate from ~3% to 94%. Follow-up: the arrow-form regex still required a literal `(` immediately after the numeric-ID colon, missing JS's single-parameter arrow shorthand with no parens (`3562:e=>{...}`, common in lodash-style utility functions). Fixed by matching either `(` or a bare identifier followed by `=>` via lookahead, stripping only the `id:` prefix and leaving the arrow's own param syntax untouched. (`map`)

**Note:** `post-1.4.1`'s independent proxy rework (renaming `api-gateway` to `proxy`, subcommand-per-provider design) was superseded during the `post-1.4.1` → `dev` promotion merge by `dev`'s own concurrent proxy rework, which reached the same rename via a single `proxy` command with `--proxy-method <aws|socks|http|oxylabs>` plus CloudFront/Cloudflare firewall detection, crash-safe AWS Gateway cleanup, and full test coverage — see the `1.4.1-beta.2` entry below for the proxy rename actually shipped. (`proxy`)

## 1.4.4 - 2026-08-03

### Added

- `run`, `lazyload`, `fingerprint`: `-u/--url` now accepts one URL, the flag repeated multiple times, a comma-separated list of URLs, or a target file (previously a single URL or a single target file). Precedence across environment variable, CLI flag, and YAML config is preserved for all forms. (`run`, `lazyload`, `fingerprint`)
- `run`: output directory handling is now non-destructive by default. An existing **empty** output directory is reused; an existing **non-empty** one is left untouched and js-recon allocates the next available sibling (`output-2`, `output-3`, ...) instead. `--output-overwrite` is now scoped to canonical, js-recon-owned directories — it rejects symlinked or otherwise protected paths rather than overwriting them. Concurrent runs targeting the same output coordinate via PID/host-aware atomic locks with stale-owner recovery and signal cleanup, so simultaneous invocations no longer race on the same directory. (`run`)
- Added application-level YAML configuration. On first use, js-recon creates `~/.config/js-recon/config.yaml` (restrictive permissions) with a key for every command option; an alternate file can be selected with the new top-level `--config <file>` flag (before the subcommand) or `JS_RECON_CONFIG`. Values resolve as environment variable → CLI flag → YAML config → built-in default, using `JS_RECON_<COMMAND>_<OPTION>` for any command option (e.g. `JS_RECON_RUN_THREADS=8`). Targets can also be configured as a YAML list under `commands.<command>.url`; an env value or CLI `-u` replaces the whole list per the usual precedence. See `config.dist.yaml` for the full schema. The existing command-specific `proxy --config` / `mcp --config` flags are unaffected — place the application-level `--config` before the subcommand to avoid ambiguity. (`config`, `run`, `lazyload`, `fingerprint`)
- `run`/`lazyload`: added opt-in Oxylabs recovery for strongly corroborated CDN/WAF blocks, enabled via the new `--oxylabs-waf-fallback` flag once `oxylabs.username`/`oxylabs.password` are set in an explicitly selected YAML config (`JS_RECON_OXYLABS_USERNAME`/`_PASSWORD`/`_COUNTRY` override the YAML values unless `--ignore-proxy-env` is set). Direct requests remain the default path; Oxylabs is only used after direct header-based strategies are exhausted, bounded by new `--oxylabs-fallback-max-requests` (default `10`, per origin), `--oxylabs-fallback-max-total` (default `100`, per run), and `--oxylabs-fallback-max-origins` (default `25`, per run) flags. (`run`, `lazyload`, `proxy`)
- React/webpack chunk downloads now show a responsive, TTY-aware aggregate progress bar; piped/CI output stays compact with no per-file error spam. Download/response/formatting/write failures are tracked independently and cooperative cancellation is honored throughout discovery, requests, browser fallback, cache access, and post-processing. URL host/path/filename sanitization is now centralized to prevent malformed JS-expression paths, queries, ports, IPv6 hosts, traversal attempts, or hostile source-map entries from escaping or overwriting output boundaries. (`lazyload`, `run`)

### Fixed

- `run`: batch mode (`-u <target-file>`) aborted the entire run if any single line in the target file was malformed, even when other lines were valid targets that appeared before it — no output was produced at all. A malformed line is now logged with a `[!]` warning and skipped; the rest of the file's valid targets are still processed. The run only fails outright if the target file contains zero valid targets. (`run`)
- `checkFireWallBlocking` (used by `proxy --feasibility` and the AWS API Gateway request path in `makeReq.ts`) hardcoded a fake `503` status and never passed real response headers to `detectBlockedResponse`'s CDN-header-corroborated detection path, so a genuine `403` "Access Denied" WAF/CDN block (e.g. a real Cloudflare `cf-ray` header) was silently missed even though the underlying detector correctly flags it when given real inputs. `checkFireWallBlocking` now accepts the real HTTP status and headers at all three call sites; when they genuinely aren't available, the status-corroborated detection path is skipped rather than spoofed against the wrong status. (`proxy`)
- `strings`: the main per-file parse loop had no `try/catch`, unlike the `___subsequent_requests` branch a few lines above (and unlike `sourcemaps`/`cs-mast`). A single malformed or truncated `.js` file among otherwise-valid files threw an uncaught `SyntaxError` and aborted the entire strings extraction with no output at all — including for the `run` pipeline's steps 2/4/4.6. Unparseable files are now skipped with a warning instead of crashing the run. (`strings`, `run`)
- `run`: requesting `-o <path>` where `<path>` already exists as a regular file (not a directory) silently fell through to the output-reservation retry loop and created `<path>-2` instead of reporting the problem, unless `--output-overwrite` was passed — with `--output-overwrite` it already errored correctly, but without it (the default) there was no indication the requested path wasn't a directory at all. A file at the output path is now rejected outright regardless of `--output-overwrite`. (`run`)
- `lazyload`/`run`: the output-directory host-nesting heuristic (used to avoid double-nesting a batch target's already-host-owned per-target directory) was applied unconditionally at every call site instead of only the batch per-target root it was written for. A single-target `-o <dir>` run whose directory basename happened to match the sanitized target host silently collapsed the output layout instead of nesting under `<dir>/<host>/...`. The heuristic is now gated behind an explicit batch-only flag threaded through lazyload/crawler/download-queue internals, so single-target runs always nest correctly. (`lazyload`, `run`)
- `proxy`: the AWS API Gateway resource path (`resourcePathPart`) mixed a per-call random UUID into its hash, so it was never the same twice for the same URL — the existing-resource reuse lookup could never match a previously-provisioned resource, and every proxied request via the `aws` proxy method created a brand-new API Gateway resource instead of reusing one. It's now derived from the URL alone (still SHA-256) so resource reuse works across repeat requests to the same URL. (`proxy`)

## 1.4.3 - 2026-07-30

### Added

- `run`: added an `--output-overwrite` flag (also settable via the `JS_RECON_OUTPUT_OVERWRITE=true` environment variable) that overwrites the output directory instead of erroring out when it already exists, in both single-URL and batch mode. This was needed for Docker usage: a bind-mounted `output/` directory always pre-exists from the mount itself, so `run` inside a container previously failed immediately. Both `Dockerfile` and `Dockerfile.release` now set `JS_RECON_OUTPUT_OVERWRITE=true` and pre-create `output/` by default. (`run`, `docker`)
- `docker`: the official images now start as root and drop to the unprivileged `pptruser` at runtime via a new `docker-entrypoint.sh`, after `chown`-ing the bind-mounted output directory. Previously, a bind-mounted `output/` directory created by Docker (or Kubernetes) with host/root ownership was unwritable by the container's non-root user, causing the pipeline to fail before processing any target. This makes `docker run -v $(pwd)/output:/home/pptruser/output ...` work out of the box regardless of who owns the directory on the host, with no manual `chown` step required. `HOME` is now pinned to `/home/pptruser` so path resolution (Puppeteer's Chrome cache, the rules cache, etc.) stays consistent whether a process runs as root or as `pptruser` — needed for invocations that bypass the entrypoint via `--entrypoint`. (`docker`)

### Fixed

- `run`: batch mode (`-u <file>`) could fail silently with no output and exit code 0 if an unhandled error occurred before or during target iteration (e.g. an unwritable output directory). The error is now printed and the process exits with a non-zero code. (`run`)

## 1.4.2 - 2026-07-29

### Fixed

- Front-end framework detection (`lazyload`/`run`'s first step) could stall for a very long time on sites with many third-party script tags (analytics, tag managers, ad SDKs, etc.). `checkVueJS` and `checkReact` (`techDetect/`) fetched every `<script src>`/`<link rel="modulepreload">` URL referenced on the page — including third-party and `data:` URI ones — with no same-origin restriction, and each of those fetches could retry up to 10 times against an unreachable/slow host. Both checks now only fetch same-origin assets during detection, matching the intent already documented for this kind of check. (`lazyload`, `run`)

### Added

- `lazyload`/`run`: added a `--detection-timeout <seconds>` flag (default `30`, `0` disables) that bounds the front-end framework detection step. If it fires, detection falls back to the same "framework not detected" path used for a genuine no-match. (`lazyload`, `run`)
- `run`: added a `--proxy-waf-fallback` flag. When a proxy is configured (`--proxy-config`), it runs the same feasibility check as `proxy --feasibility` against each target before processing it, and automatically decides whether to use the proxy: skips it if no firewall/WAF is detected without a proxy, keeps using it if it bypasses a detected firewall, or skips the target (new exit code 29 in single-URL mode) if the proxy can't bypass it. (`run`, `proxy`)

## 1.4.1 - 2026-07-27

### Fixed

- `-t/--threads` was ignored by most of the per-file discovery loops in `lazyLoad` (sourcemap URL discovery, import-following, webpack chunk-path brute forcing, string-reference scanning, layout.js parsing, and several Next.js/Vue/Svelte helpers), which fetched one file at a time regardless of the configured thread count. These loops now use a shared bounded-concurrency helper (`utility/concurrency.ts`) and respect `-t`. (`lazyload`, `run`)
- Angular: the `lazyload` crawler only followed the import graph one hop deep from `main.js`, so chunk-to-chunk imports (a downloaded chunk importing further chunks, and so on) were never resolved and those files never reached `map`/`analyze`. A new recursive chunk-import follower (`angular_recursiveChunkImports`) re-scans each newly-discovered chunk for further dynamic and static imports until no new chunks are found. (`lazyload`)
- Resolved npm-audit advisories: a path-traversal advisory in `postcss`, and a DoS advisory in `brace-expansion` (pulled in transitively via `puppeteer-extra-plugin-stealth`'s `rimraf`/`glob`/`minimatch` chain) by overriding `rimraf` to `^6.0.1`. (`deps`)
- The `rimraf` override above broke `puppeteer-extra-plugin-user-data-dir` (a transitive dependency of `puppeteer-extra-plugin-stealth`), which still calls the old `rimraf(path, opts, callback)` API; `rimraf@6` no longer exports a default callable function, causing `TypeError: rimraf is not a function` whenever a Puppeteer session disconnected during `run`. Patched via `patch-package` to use `fs.rm` instead of `rimraf` in that plugin. (`run`, `deps`)
- `run` (batch mode, `-u <file>`): the per-URL loop had no `catch` around `processUrl()`, so an unhandled exception for one target propagated into the outer `finally`'s unconditional `process.exit(process.exitCode ?? 0)` — terminating the process with a false "success" exit code before Node's default uncaught-exception reporting could print anything, and silently abandoning every subsequent target in the batch. Each target's `processUrl()` call is now wrapped in its own `try/catch`: a failure is logged, `process.exitCode` is set to `1`, and the loop continues to the next URL. (`run`)

## 1.4.1-beta.2 - 2026-07-22

### Added

- The `api-gateway` module has been renamed to **`proxy`** and now supports three outbound-proxy methods: AWS API Gateway IP rotation (as before), generic SOCKS5/HTTP proxies, and Oxylabs. Proxy setup is driven by an interactive configuration wizard, and `lazyload`/`run` now consume proxy settings exclusively from the generated config file (`proxy_config.json`). Proxy request logic is centralized in `makeReq.ts`. (`proxy`, `lazyload`, `run`)
- `analyze`: added a `--disable-rules-version-check` flag (and a corresponding `JS_RECON_DISABLE_RULES_VERSION_CHECK` environment variable) so the rules version-compatibility check can be skipped. A new rules-bundled Docker image variant (`ghcr.io/js-recon/js-recon:<version>-w-rules`) ships with `js-recon-rules` baked in, allowing `analyze` to run without a rules mount or `-r` flag. (`analyze`, `docker`)
- `run`: added `--disable-refactor` flag to skip the automatic bundler-detection and refactor step that otherwise runs after `report`. (`run`)
- `run` (batch mode, `-u <file>`): each domain still gets its own `<output>/<host>/js-recon.db`, but a combined `<output>/js-recon.db` is now also maintained across the whole batch, so findings/endpoints/mapped chunks can be queried across every target without opening each per-domain database individually. Every table in the combined database gains a `domain` column (the sanitized host, doubling as a foreign key back to the corresponding output directory), and primary keys that were only unique within a single domain (`mapped`'s chunk `id`, `mapped_openapi`'s `(path, method)`, `endpoints`' `url`) are widened or replaced with an autoincrement `globalId` so rows from different domains never collide. (`run`, `report`)

### Fixed

- Tech detection's intercepted-URL fallback (`techDetect/index.ts`) accepted a framework-shaped URL path (e.g. `/_nuxt/`, `/_next/`) as detection evidence without checking its actual response. A framework-shaped path resolving to a non-JS response (e.g. an error/maintenance page) could mis-fingerprint the whole target and send it down the wrong per-framework pipeline. The fallback now also confirms the captured response is a genuine 2xx JS response (status + `Content-Type` + body shape) before accepting the match. (`lazyload`)
- `proxy`: corrected the Oxylabs method to use the datacenter proxy scheme (verified against a live account); the module now fails cleanly on a malformed proxy config or URL, warns on a malformed config parse, and exits with an error when AWS credentials are missing for `-l`/`-d`. (`proxy`)
- `run`: replaced a fragile `@ts-ignore` on the final `analyze()` call with an explicit cast, and the Ctrl-C interrupt menu now waits for user input instead of exiting immediately. (`run`)
- Suppressed the misleading suggestion to pass `-k` when SSL verification is already disabled. (`run`, `lazyload`)
- Resolved npm-audit advisories: a path-traversal advisory in `@hono/node-server`, plus `fast-uri`/`hono` and `body-parser`/`brace-expansion` advisories. (`deps`)

## 1.4.1-beta.1 - 2026-07-16

### Fixed

- Homebrew: documented the fix for `Formulae found in multiple taps` / `Refusing to load formula ... from untrusted tap ...` errors hit by users who still have the old `shriyanss/tap` tapped from before the `js-recon` org migration. `js-recon/homebrew-tap` was created by renaming `shriyanss/homebrew-tap`, so GitHub still transparently resolves the old tap name to the same repo content — leaving two tap names serving an identically-named `js-recon` formula. Run `brew untap shriyanss/tap` before installing from `js-recon/tap` (see README.md and the Homebrew installation docs). (`docs`, `homebrew`)

## 1.4.1-alpha.10 - 2026-07-15

### Changed

- The project has moved to the `js-recon` GitHub organization. The npm package is now published as **`@js-recon/js-recon`** (previously `@shriyanss/js-recon`) — update your install commands accordingly. Container images are now published only to `ghcr.io/js-recon/js-recon` (Docker Hub publishing has been discontinued). The Homebrew tap is now `js-recon/tap` (`brew tap js-recon/tap`), and the Terraform modules are published under the `js-recon/js-recon/<cloud>` registry namespace. (`all`, `ci`, `docker`, `homebrew`)

## 1.4.1-alpha.9 - 2026-07-15

### Fixed

- Homebrew: `brew install js-recon` now always installs the latest **stable** release instead of whichever version (including alphas/betas) was most recently promoted. `promote-js-recon.yml`'s Homebrew tap job is now channel-aware — it updates `Formula/js-recon-alpha.rb` / `Formula/js-recon-beta.rb` for prerelease promotions and leaves the main `Formula/js-recon.rb` (stable) formula untouched. Alpha/beta channels are now available via `brew install js-recon/tap/js-recon-alpha` / `js-recon-beta`, mirroring the existing `:alpha`/`:beta` Docker/GHCR tags. (`ci`, `homebrew`)
- `run` (batch mode, `-u <file>`): the generated OpenAPI spec and Postman collection (`mapped-openapi.json`, `mapped-openapi.postman_collection.json`) are no longer contaminated with endpoints from previously-processed targets in the same batch run. `openapiOutput` in `utility/globals.ts` is an accumulator that every map resolver pushes into, and it was never cleared between targets — so target N's output silently inherited every endpoint discovered for targets `1..N-1`. A new `clearOpenapiOutput()` is now called alongside the existing `clearJsUrls()`/`clearJsonUrls()` reset at the start of each target's pipeline. (`run`, `utility`)
- `refactor`: when the remote CS-MAST-S signature lookup for the active tech/scat/branch combination comes back empty (e.g. a non-default `--scat` value not yet covered by the dataset), the run's final summary now prints an explicit, high-visibility recap block (`LIBRARY STRIPPING WAS SKIPPED FOR THIS RUN`, naming the tech/scat/branch) in addition to the existing inline warning. Previously this was a single line that could scroll by unnoticed mid-run, so batch/automated invocations could silently lose library stripping with no easy signal that the output still contains library code. (`refactor`)
- `refactor -t next-webpack`: chunks whose module wrapper is a named `function` declaration (`function webpack_<id>(...)`, synthesized whenever the original bundle module was itself a `function` expression — the dominant form on real-world bundles) are now correctly recovered. Previously the traversal only visited `ArrowFunctionExpression` nodes, so these chunks were reported as `No module function found`, and in the rare cases where a nested arrow function's immediate parent happened to be an assignment, that unrelated inner fragment was captured as a false-positive "recovered" module. Both wrapper forms are now supported and the top-level check requires the wrapper to be a direct child of `Program`. Also fixes `next/validator.ts`'s `_generator` import, which was missing the `?? _generator` ESM interop fallback present in the react validator and broke under Vitest, blocking unit test coverage of this module. (`refactor`)
- `refactor`: the per-file signature cache's 7-day age-based TTL had no way to detect that the upstream HuggingFace dataset content changed within that window, so a stale-but-not-expired (or emptied/corrupted) cache entry was silently trusted, producing non-deterministic `chunks_library_skip`/`files_recovered` results across otherwise identical runs. Each bucket file's content hash is now fetched from the HF tree API once per branch per run and compared against the hash recorded when the entry was cached (`remote_hash.txt`); a mismatch invalidates the cache immediately regardless of age, and an unavailable remote hash falls back to the pre-existing age-based check. The hash-fetch call is wrapped in try/catch so a transient failure (e.g. HF API rate-limiting under concurrent invocations) degrades gracefully to the age-based check instead of throwing an unhandled rejection that silently aborted the whole run (`chunks_total: 0`, no visible error). (`refactor`)

## 1.4.1-alpha.8 - 2026-07-14

### Changed

- CI: `promote-js-recon.yml`'s Homebrew tap job now reads its push token (`HOMEBREW_TAP_GH_PAT`) from a scoped `homebrew-publish` GitHub Environment, restoring push access after the previous repo-wide `HOMEBREW_TAP_TOKEN` was retired. (`ci`)

## 1.4.1-alpha.7 - 2026-07-14

### Changed

- CI: bot commits (`chore: prettify code`, `chore: merge changes after release vX.Y.Z`) are now cryptographically signed via SSH (using [`shriyanss/verified-commit-action`](https://github.com/shriyanss/verified-commit-action)) and show as "Verified" on GitHub, under a dedicated `js-recon-bot` identity. The signing key is scoped to a `commit-signing` GitHub Environment so it's only readable by the jobs that need it, not the whole repo. `promote-js-recon.yml`'s Docker/GHCR publish job now reads `DOCKER_SECRET` from a similarly scoped `docker-publish` environment, and the Homebrew tap job no longer references a token secret. (`ci`)

## 1.4.1-alpha.6 - 2026-07-13

### Changed

- CI: npm publishing now uses OIDC trusted publishing with staged releases (`npm stage publish`) instead of a classic auth token, since NPM is restricting tokens that bypass MFA. Promoting a staged release to live still requires a manual, 2FA-gated `npm stage approve` — this cannot be automated. The Homebrew tap update and Docker/GHCR image publishing have moved out of `publish-js-recon.yml` into a new manually-triggered workflow, `promote-js-recon.yml`, run after the staged release is approved. That workflow installs js-recon from the published npm registry artifact (`npm pack`/`npm install <pkg>@<version>`) rather than building from git source, as an additional supply-chain safeguard — what ships in the Docker/GHCR images and what Homebrew hashes is provably the same bits that were reviewed and approved on npm. (`ci`)

## 1.4.1-alpha.5 - 2026-07-13

### Fixed

- Homebrew install: `puppeteer-extra` now receives the ESM `puppeteer` instance directly via `addExtra()` instead of relying on its internal `require('puppeteer')` call. On newer Node.js versions (22+, as shipped by Homebrew), a synchronous `require()` of an ESM module triggers `ExperimentalWarning` on every run. Using `addExtra()` bypasses the `require()` entirely and silences the warning. (`all`)
- `lazyload` (tech detect, react): React framework detection now works for Vite dev-mode servers. Vite's `@vitejs/plugin-react` and `@vitejs/plugin-react-swc` inject an inline `<script>` block containing `import { injectIntoGlobalHook } from "/@react-refresh"` into every dev-served page. Previously, none of the `REACT_MARKERS` matched this content, so dev-mode targets returned `unknown`. Two fixes: (1) `@react-refresh` and `injectIntoGlobalHook` are now included in `REACT_MARKERS` so the inline-script branch of `checkReact` fires immediately; (2) `/@react-refresh` is now a fast-path match in `fetchAndCheck` so any script src pointing at the HMR endpoint is also caught; (3) the intercepted-URL fallback in `frameworkDetect` now recognises `/@react-refresh` as a React signal alongside the existing Next.js / Nuxt / Svelte URL patterns. (`lazyload`, `fingerprint`, `run`)
- `lazyload` (tech detect, angular): Angular framework detection is now more robust. Three HTML-level signals are checked before fetching `main.js` — `data-beasties-container` (Angular's Beasties SSR/prerendering marker), `ng-version` (set by the Angular runtime on the root component element after bootstrapping, visible in Puppeteer-rendered DOM), and `_nghost-*` view-encapsulation attributes. These checks require no extra HTTP request and work even for zoneless Angular apps (Angular 16+) that omit Zone.js and therefore lack the previous `isAngularZone`/`this.ngZone` patterns. The `main.js` src pattern was also broadened from `main-` (hashed production builds only) to also match `main.js` (unhashed development builds). (`lazyload`, `fingerprint`, `run`)
- `lazyload`, `map`, `strings`: `.mjs` (ES module) files are now fully supported across all framework pipelines. Previously, extension filters in `downloadQueue.ts`, `downloadFilesUtil.ts`, `downloadLoadedJsUtil.ts`, `react_followImports.ts`, `getReactConnections.ts`, `getViteConnections.ts`, `getAngularConnections.ts`, `vue_resolveHttpClient.ts`, `vue_resolveFetch.ts`, `vue_resolveXhr.ts`, `crossFileResolver.ts`, and `strings/index.ts` only matched `.js` files. Sites that bundle all application code as `.mjs` (e.g. Framer/Rolldown) were silently ignored — all chunks were downloaded but zero files were scanned for connections, strings, or secrets. All affected paths now match both `.js` and `.mjs`. (`run`, `lazyload`, `map`, `strings`)
- `run` (react): The map step now receives the full `outputDir` (all downloaded hosts) rather than only the target host's subdirectory. Previously, when a React site served all its JS from a CDN host, the map step was pointed at an empty target-host directory and reported zero chunks. Now mirrors the Vue pipeline's directory-passing behaviour so CDN-hosted chunks are analysed correctly. (`run`, `map`)
- `lazyload` (react): `react_followImports` now discovers dynamic imports written as template literals (``import(`./chunk.mjs`)``) in addition to single/double-quoted strings. Bundlers that use Rolldown (e.g. Framer) emit all dynamic import paths as template literals; the previous regex only matched quoted strings, silently missing all lazily-loaded page and collection chunks. (`lazyload`, `run`)
- `lazyload`: `.mjs.map` sourcemap files are now handled correctly. The filename extraction regex now prefers the `.mjs.map` suffix over the shorter `.mjs` match, preventing sourcemap JSON content from being written with a `.mjs` extension (which caused Prettier's Babel parser to throw a `SyntaxError` and discard the file). The sourcemap write path now uses the JSON parser for both `.js.map` and `.mjs.map` files. (`lazyload`, `run`)
- `lazyload` (Puppeteer): `downloadLoadedJsUtil` now uses `waitUntil: "networkidle0"` with a 10 s timeout on `page.goto()`. Previously the call had no timeout and no error handling, so pages whose `load` event never fires (deferred JS, service workers, some SPA patterns) caused the lazyload step to hang indefinitely. Navigation errors and timeouts are now caught and the URLs collected up to that point are returned normally. (`lazyload`, `run`)
- `lazyload` (Puppeteer): `browser.close()` in `downloadLoadedJsUtil` is now wrapped in a try/catch; if it hangs, the Chrome process is force-killed via `SIGKILL`. Previously a stuck `browser.close()` caused the process to hang after download was otherwise complete. (`lazyload`, `run`)
- `lazyload` (Puppeteer): All three Puppeteer-using modules (`downloadLoadedJsUtil`, `next_GetLazyResourcesWebpackJs`, `techDetect/index`) now abort non-http/s requests (e.g. `mailto:`, `data:`, `blob:`, `chrome-extension:`, `tel:`) in the request interceptor instead of calling `request.continue()`. Calling `continue()` on these schemes throws an unhandled error and can trigger OS protocol handlers. (`lazyload`, `run`)
- `lazyload` (Puppeteer): `downloadLoadedJsUtil` and `next_GetLazyResourcesWebpackJs` now pass `--disable-external-protocol-dialog` to Chrome at launch and install an `evaluateOnNewDocument` guard that overrides `window.open` and suppresses clicks on non-http/s anchors. This provides a three-layer defence (Chrome flag + JS intercept + request interceptor abort) ensuring that non-http protocol links on target pages never invoke OS handlers (mail client, phone, etc.). (`lazyload`, `run`)
- `lazyload` (Puppeteer): All three Puppeteer-using modules now issue a `Page.setDownloadBehavior({ behavior: "deny" })` CDP command immediately after page creation. This prevents accidental file downloads triggered by download-link clicks or JavaScript during crawl, which could block the browser and fill the output directory with unexpected files. (`lazyload`, `run`)
- `lazyload` (tech detect): After `waitUntil: "load"` resolves, if no framework URL has been captured in `interceptedUrls` yet, a conditional `page.waitForNavigation({ timeout: 5000 })` is now issued to wait for a second navigation event. This catches sites that serve a JS proof-of-work bot challenge (e.g. Vercel's `challenge.v2.min.js`) that fires its own `load` event before calling `window.location` to redirect to the real app. Previously, Puppeteer exited on the challenge page's `load` event and tech detection returned null (exit 10). On sites with no redirect the navigation wait times out after 5 s and detection continues normally. (`lazyload`, `run`)
- `lazyload`: When `frameworkDetect` returns null and `downloadLoadedJs` is used as a fallback, the downloaded file URL paths are now scanned for `/_next/`, `/_nuxt/`, and `/_app/immutable/` signatures as a second-chance tech detection pass. Previously, sites that serve their framework app at a non-root `basePath` (e.g. Next.js at `/app` instead of `/`) caused the initial Puppeteer-based detection to miss the framework because the intercepted JS paths didn't match any framework pattern, resulting in exit 10. (`lazyload`, `run`)
- `lazyload` (next_js): `next_parseLayoutJs` now applies a 1.5 MB per-file size guard — checked from both the `Content-Length` response header and the fetched content body — before passing layout files to the AST parser. Files exceeding the limit are skipped with a yellow warning. Previously, Next.js App Router sites with 50+ nested pages each loading a large `layout.js` caused cumulative AST memory of ~2 GB, exhausting the V8 heap and crashing with SIGSEGV (exit 139). (`lazyload`, `run`)
- `cs-mast`: `--scat`, `--sinc`, `--all-scat-permutations`, `--perm-output`, and `--perm-concurrency` flags were declared in the CLI but not wired to the underlying function, causing a TypeScript compile error (`TS2554: Expected 5 arguments, but got 10`). The function now accepts all five additional parameters: `--scat`/`--sinc` override the active CS-MAST config, and `--all-scat-permutations` runs all 511 non-empty scat subsets in parallel batches and writes one collision file per subset to `--perm-output`. (`cs-mast`)

- `refactor -t react-vite`: vendor chunks (`vendor-react-*.js`, `rolldown-runtime-*.js`) that are absent from `mapped.json` are now automatically located in the downloaded assets directory and injected before the refactor pass. Previously, `mapped.json` typically contained only app chunks — vendor chunks are excluded from mapping because they hold only third-party code. This left `vendorExportMaps` empty, so the `rewriteVendorImports` pass had nothing to match against and vendor import statements like `import { d as t } from './vendor-react-CLFLfR9F.js'` survived into the output, causing the Vite build check to fail with "Could not resolve". The fix uses the existing `findAssetsDir`/`findVendorChunkFiles` helpers (already used by the webpack branch) to discover the assets directory from `// File Source:` headers in chunk code.
- `lazyload` (nuxt): `nuxt_getFromPageSource` now prints the number of new JS files discovered (delta from the global URL set) instead of the running total. Previously the count included every URL already known from earlier in the session.
- `lazyload` (vue): Each discovery method in `vue_discoverJsFiles` now prints only the count of URL that are genuinely new — URLs already known from earlier methods are excluded. Previously `fromImports.length`, `fromStringRefs.length`, etc. could include URLs already in the accumulator and over-count.
- Error messages emitted by `makeReq` (fetch failures, cache errors, timeout notices, firewall detection) now use `progressError`/`progressLog` instead of `console.error`/`console.log`, so they are routed through the active progress bar's logger and no longer clutter the bar line when errors occur during a scan.
- `refactor` (`react-webpack`, `react-vite`): new `--detect-version` flag. When set, the tool fetches per-version `reliable_signatures.json` files from the `shriyanss/cs-mast-s-dataset` HuggingFace bucket (path: `version/react/<bundler>/<version>/<scat>/reliable_signatures.json`) and matches them against CS-MAST signatures generated from the target bundle's chunks. The best-matching React version is used to set `react` and `react-dom` version pins in the refactored output's `package.json` instead of the default `^18.3.1`. Signatures are cached under `~/.js-recon/refactor/version_sigs_cache/` with a 7-day TTL. Supports all webpack versions (react-0.12 through react-19) and all Vite versions (react-16 through react-19) available in the dataset. (`refactor`)

### Added

- `fingerprint`: output files are now written incrementally — each result is flushed to disk immediately after detection rather than buffered and written at the end. For text, csv, and jsonl formats the result is appended; for json the full array is rewritten. Output files are also created (and csv headers written) before the worker pool starts, so a partial file always exists if the scan is interrupted. (`fingerprint`)
- CLI: help output is now colorized. Section titles (`Usage:`, `Options:`, `Commands:`) are bold cyan; flag names are yellow; `<required>` argument placeholders are magenta; `[optional]` argument placeholders are cyan; descriptions are dimmed; and `(default: …)` suffixes are dim italic. Applies to every subcommand.
- `run`: the pipeline now runs an optional `refactor` pass after the report step for React, Vue, Nuxt, and Next.js targets. The bundler (webpack vs vite) is detected automatically using CS-MAST-S signatures sampled from the `shriyanss/cs-mast-s-dataset` HuggingFace bucket — the same bucket and caching layer used by `refactor --remote-collisions`. If the detected match count meets `--cs-mast-tech-detect-threshold` (default `50`), `refactor` is called with the full tech identifier (e.g. `react-webpack`); otherwise the step is silently skipped. Refactored output is written to `refactored/` (single-URL mode) or `<workingDir>/refactored/` (batch mode). Currently only React bundles have bucket entries; Vue, Nuxt, and Next.js gracefully skip until their signatures are added to the bucket. (`run`, `refactor`)
- `run`: new `--cs-mast-tech-detect-threshold <n>` flag (default `50`). Sets the minimum number of CS-MAST-S signature matches required to consider a bundler detected for the refactor step. Pass `0` to disable refactor entirely. (`run`)
- `refactor` (`react-vite`, `react-webpack`): new `--remote-collisions <path>` flag. Accepts a HuggingFace bucket path (e.g. `react/vite/large-0.1.8`) and uses it as the signature source instead of the automatic `TECH_TO_BRANCH` mapping. When the path does not exist in the `shriyanss/cs-mast-s-dataset` bucket the tool exits with code 25. The existing caching layer is fully reused — signatures are cached under `~/.js-recon/refactor/signature_cache/` and the file list is cached in `~/.js-recon/refactor/cs-mast-s-list-cache.json`. Feature directories that contain no collision records in the dataset are skipped during intersection rather than collapsing the result to zero.
- `refactor` (`react-webpack`, `react-vite`): `--detect-version` now uses multiple scat configurations for improved accuracy. Three new flags control the behaviour: `--detect-version-config` (default `dynamic`), `--detect-version-dynamic-threshold` (default `3`), and `--detect-version-dynamic-conf-purge`. In `dynamic` mode the tool automatically selects up to `--detect-version-dynamic-threshold` scat configs that have non-empty reliable signatures across all known React versions, caches the selection in `~/.js-recon/refactor/config.json`, and aggregates match counts across all configs per version for a stronger detection signal. Alternatively, passing comma-separated scat categories (e.g. `lit,decl,loop,cond`) to `--detect-version-config` fixes the config; the tool validates signatures are non-empty for every version and exits with code 26 if not. Use `--detect-version-dynamic-conf-purge` to force recomputation of the cached config.

### Changed

- Set `react/webpack/large-0.1.8` as default cs-mast-s dataset for react + webpack refactoring

## 1.4.1-alpha.4 - 2026-06-29

### Added

- `sourcemaps`: new subcommand to extract original source files from `.map` sourcemaps without running the full pipeline. Accepts a single `.map` file or a directory of `.map` files via `-i`/`--input`; writes recovered sources to `-o`/`--output` (default: `extracted`).
- Homebrew tap distribution: `brew tap js-recon/tap && brew install js-recon` installs js-recon via the `js-recon/homebrew-tap` Homebrew tap. The formula (`Formula/js-recon.rb`) auto-updates on every npm publish via the `update-homebrew-tap` CI job in `publish-js-recon.yml`.

### Changed

- `lazyload`: sourcemap extraction logic moved to the new `sourcemaps` module (`src/sourcemaps/`). Behaviour is identical; `lazyload` now delegates to `extractSourceMaps` from that module rather than containing a private copy.

## 1.4.1-alpha.3 - 2026-06-25

### Added

- `run`: `--include-methods`, `--exclude-methods`, and `--list-methods` flags are now available on the `run` command, mirroring the same flags on `lazyload`. All three lazyload passes inside the `run` pipeline (initial, subsequent-requests, and re-pass) honour the method filter. `--list-methods [framework]` prints available method names and exits before any network work, so it can be used without a `-u` target URL.

- `run` (angular): Full 4-step pipeline support for Angular apps — lazyload → map → analyze → report. Previously the pipeline halted after lazyload with a warning; Angular targets now get the same depth of analysis as React and Vue. The map step resolves Angular `HttpClient` calls (`n.get(url)`, `n.post(url, body)`, etc.) via the shared HTTP-client resolver and native `fetch()` calls via the shared fetch resolver; the analyze step runs all rules whose `tech` array includes `"angular"` (or `"all"`); the report step generates the HTML/SQLite report as for other frameworks.

- `map`: Angular support via new `angular_js/` module. `getAngularConnections` reads Angular CLI (esbuild) chunks from the download directory and emits one chunk per JS file. Polyfill bundles (`polyfills-*.js`) are excluded (vendor code only). Registered as a new tech option (`-t angular`) alongside `next`, `vue`, `react`, and `svelte`.

- `analyze`: Angular added as a valid `tech` value in rule YAML and the Zod schema. Rules whose `tech` array lists `angular` (or `all`) now run when `--tech angular` is set (or when `run` detects Angular automatically).

- `rules` (angular): New rule `detect_angular_bypass_security_trust` detects calls to `bypassSecurityTrustHtml`, `bypassSecurityTrustScript`, `bypassSecurityTrustStyle`, `bypassSecurityTrustUrl`, and `bypassSecurityTrustResourceUrl` — Angular's DomSanitizer bypass methods that disable built-in XSS protection. Severity: high. Added `angular` to the `tech` array of all 17 existing AST rules that previously covered only `next`, `vue`, `react`, and `svelte`.

- `refactor -t react-vite`: new Vite (rolldown) React refactor mode. Takes a `mapped.json` whose chunks are Vite-produced ESM files and outputs one `.jsx` file per app chunk with library boilerplate removed and readable source recovered:
    - Analyzes all vendor chunks (`vendor-react-*.js`) to classify every export as `react`, `react/jsx-runtime`, `react-dom/client`, or `react-router-dom`
    - Detects CJS interop vars — both `__toESM(getter(), 1)` and bare `getter()` forms — and rewrites `(0, x.prop)(args)` calls to bare canonical names (`useState(args)`, `jsx(...)`, etc.)
    - Rewrites the vendor import statement to direct canonical library imports (`import { useState, useEffect } from 'react'`, etc.)
    - Reuses shared cleanup passes from the webpack refactor: `slicedToArray` collapse, JSX recovery (handles rolldown's template literal tag names `` `div` ``), Babel helper removal, unused-import pruning
    - Runs a Vite build check after writing output: scaffolds a minimal Vite project in the output directory, renames `.js` → `.jsx`, rewrites relative dynamic imports, installs dependencies, and runs `vite build` to confirm the refactored code compiles

- `refactor -t react-webpack`: new `--scat <categories>` flag overrides the CS-MAST scat category set used for both the remote signature download and the module classifier. Accepts a comma-separated list of categories from `lit,id,op,decl,loop,cond,name,val,op_name` (e.g. `--scat lit,decl,cond`). The flag correctly maps to bucket directory names following the canonical `ALL_SCAT_CATEGORIES` ordering (the same ordering used by `jsr-cs-mast-s-gen`), so `--scat lit,cond,decl` and `--scat decl,lit,cond` both resolve to the `lit-decl-cond` bucket directory.

- `lazyload` (svelte): `svelte_getVersionJson` — probes `/<appDir>/version.json` when SvelteKit is detected. SvelteKit generates this file at build time and serves it for the `updated` store; because it has no `<script src>`, `<link href>`, or `import()` reference anywhere it is invisible to all other discovery steps and must be fetched directly. The `appDir` is derived from the entry-point URLs already discovered (default: `_app`). The method is registered in `methodFilter.ts` and can be skipped via `--exclude-methods svelte_getVersionJson`.

- `run` (nuxt): Full 4-step pipeline support for Nuxt.js apps — lazyload → map → analyze → report. Previously the pipeline halted after lazyload because `nuxt` was not in the supported-techs allowlist; Nuxt targets now run the same pipeline as Vue.

- `lazyload` (nuxt): `nuxt_getBuildsManifest` — probes `/_nuxt/builds/latest.json` and derives `/_nuxt/builds/meta/<id>.json` from it. Both files are fetched at runtime by the Nuxt client for incremental-deployment support but are never referenced from HTML or JS string literals, making them invisible to all other discovery steps. The method is registered in `methodFilter.ts` and can be skipped via `--exclude-methods nuxt_getBuildsManifest`.

### Changed

- `refactor -t react-webpack`: remote signatures now load from the HuggingFace bucket `shriyanss/cs-mast-s-dataset` (bucket prefix `react/webpack/large`) instead of the old dataset branch `react-small`. The bucket uses a structured prefix layout (`main/`, `react/webpack/small/`, `react/webpack/large/`). The local cache key changes from `react-small/` to `react/webpack/large/`, automatically invalidating any stale cache.

### Fixed

- `refactor -t react-webpack`: lazy-loaded components are now converted to true dynamic `import()` calls (Pass 4.5). Previously, webpack's async chunk-loading expression `__webpack_require__.e(N).then(__webpack_require__.bind(__webpack_require__, N))` was emitted as-is with `__webpack_require__` undefined in the output, causing a runtime `ReferenceError`. Pass 4.5 detects this pattern by matching the `.e(N)` / `.bind(requireParam, N)` shape and replaces it with `import('./N.js')`, producing a valid dynamic import that works in any ES module environment.
- `refactor -t react-webpack`: minified route-component variable names are now renamed to descriptive names derived from their `<Route path="…">` attributes. `renameRouteComponents` traverses the JSX `<Routes>` tree, accumulates path segments, generates a PascalCase component name per route (e.g. `/admin/users` → `AdminUsers`, `/admin/index` → `AdminDashboard`), and renames the corresponding `lazy(() => import('./N.js'))` declarations via `scope.rename`. The Suspense fallback component is renamed `Loading`. The App component function is renamed `App`.

- `lazyload` (svelte): `svelte_getFromPageSource` now extracts JS entry-point paths from inline `<script>` bodies by matching `import("...")` call arguments. SvelteKit `adapter-node` boots the client via `Promise.all([import("./_app/immutable/entry/start.js"), ...])` with no `src` attribute, which the previous HTML-attribute-only parser missed entirely, causing 0 JS files to be downloaded. The fix seeds the entry-point URLs so the downstream ESM import-following loop (`react_followImports`) can traverse the full chunk graph.
- `lazyload` (react): `react_followImports` `__vite_mapDeps` handler now correctly resolves SvelteKit's file-relative chunk paths (`"../nodes/0.js"`) in addition to Vue/React's root-relative paths (`"/assets/chunk.js"`). Previously all non-absolute paths had `/` prepended before URL resolution, causing `"../nodes/0.js"` to become `"/../nodes/0.js"` which the URL constructor normalized to `"/nodes/0.js"` — a wrong origin-root path that produced 404 responses. The fix resolves paths starting with `/` against `baseUrl` (origin root) and all other paths against `fileUrl` (the chunk containing the mapDeps table). This eliminates 32 spurious "Failed to write file" errors per SvelteKit run; the correct 34 chunk files were still downloaded via `svelte_stringAnalysisJSFiles`, so analysis results were unaffected.

## 1.4.1-alpha.2 - 2026-06-20

### Fixed

- `lazyload`: `--include-methods`, `--exclude-methods`, and `--list-methods` flags were listed as Added in v1.4.1-alpha.1 but the CLI wiring was absent from that release; they are now fully implemented and functional
- `lazyload`: `--list-methods` works without `-u`; the URL option is now validated manually so `--list-methods` can run standalone
- `refactor`: `-l`/`--list` no longer errors with "Mapped JSON file does not exist" when listing technologies — the list early-return now runs before the file-existence check

## 1.4.1-alpha.1 - 2026-06-20

### Added

- `lazyload`: `--include-methods <methods>` and `--exclude-methods <methods>` flags for selective method execution. Comma-separated method names are matched against the file-based method registry in `src/lazyLoad/methodFilter.ts`; invalid names exit with code 22. Methods are named after their source files (e.g. `next_bruteForceJsFiles`).
- `lazyload`: `--list-methods [framework]` flag prints all available method names grouped by framework (`next_js`, `vue`, `nuxt_js`, `svelte`, `angular`, `react`) and exits. Optionally pass a framework name to filter the output.
- `lazyload`: `--research` now tracks and writes technique efficiency output for all frameworks (Vue, Nuxt, Angular, React, Svelte), not just Next.js.

- `cs-mast`: new subcommand that computes CS-MAST-S (Context-Stratified Merkelized Abstract Syntax Tree) signatures for every downloaded `.js` file and finds structural hash collisions across targets (`cs-mast`)
    - `--ct / --collision-table`: print a collision table sorted by frequency (files sharing the same CS-MAST-S root signature)
    - `--min-collisions <n>`: minimum number of files that must share a signature to appear in the table (default: 2)
    - `--co / --collision-output <file>`: write collision results to a file; independent of `--ct` (file is written without printing the table if `--ct` is omitted)
    - `--cf / --collision-format json|csv`: output format (default: csv); if `--co` is a directory or has no extension, the file is written as `collisions.<fmt>` in the current working directory
    - Uses `@shriyanss/cs-mast` with `scat: [lit, decl, loop, cond]`, SHA-256, `sourceType: unambiguous`; parse errors are skipped with a warning

- `refactor -t react-webpack`: new React webpack refactor mode that splits a webpack 5 bundle into individual ES module files (`refactor`)
    - Numeric module map (`var e = { 540: fn, … }`) is extracted and each module written to `<id>.js` with full ES import/export conversion (require→import hoisting, exports→named/default export rewriting, outer wrapper stripped)
    - Non-module IIFE content (bootstrap helpers, root component, `ReactDOM.render` call) is captured into `index.js`
    - Webpack require helper is detected by its `return (moduleMap[id](…), mod.exports)` return shape and stripped from `index.js`
    - Top-level `requireFn(N)` calls in `index.js` are hoisted to `import * as x from "./N.js"`; remaining inline calls are replaced recursively throughout the file
- `refactor --collisions` now accepts a per-feature results directory (a directory whose immediate subdirs each contain `<scat>/collisions.json`, e.g. a 18-feature corpus with `01-usestate-hook-webpack/lit-decl-loop-cond/collisions.json` etc.) — reads only the scat-relevant file per feature subdir, intersects the max-count signature sets across all features, and uses the intersection as the library baseline; works even when the full dataset is hundreds of GB (`refactor`)
- `refactor -t react-webpack`: Pass G now strips three additional Babel inline helpers emitted to the IIFE body — `_typeof` (lazy self-reassignment typeof polyfill, detected by single-return body reassigning its own binding), `_defineProperty`/`_toPropertyKey`/`_toPrimitive` (property-setter helpers, detected by `Object.defineProperty` call with `{value, enumerable, configurable, writable}` descriptor), and `_objectSpreadPropsHelper` (detected by `Object.keys` first-statement + `getOwnPropertySymbols` reference) — cleaning up noise left by JSX spread and object spread (`refactor`)

### Fixed

- Puppeteer browser launch now resolves a usable Chrome/Chromium via a new `getChromiumPath` utility (`PUPPETEER_EXECUTABLE_PATH` env var → well-known system paths → `which`) and passes it as `executablePath`; also adds `--disable-dev-shm-usage` to the sandbox-disabled arg list — fixes crashes on systems where Puppeteer's bundled Chrome is absent or has missing shared libraries (`lazyload`, `makeReq`)
- `refactor --collisions`: `scanExportMap` now records a self-reference when a module export's RHS is a complex expression (e.g. a function declaration) so it participates in canonical library classification checks instead of being silently dropped (`refactor`)
- `refactor --collisions`: added `Profiler` to `REACT_CANONICAL` export set (`refactor`)

### Changed

- `refactor -t react` renamed to `refactor -t react-webpack` to make the bundler explicit
- Improved tool description in `globalConfig.ts`

## 1.3.2 - 2026-07-15

### Fixed

- Rules auto-download now works under the `js-recon` GitHub organization. Backported stable hotfix (functionally identical to 1.3.1), released so `@js-recon/js-recon` has a working stable `latest` after the org migration: `initRules` fetches from `js-recon/js-recon-rules` and matches the `js-recon-js-recon-rules-` release-archive prefix (previously `shriyanss`), which otherwise broke `js-recon run`'s rule download. Shipped from the `hotfix/1.3.2` branch and is intentionally not part of the `1.4.1-alpha` line on `dev`/`main`. (`analyze`)

## 1.3.1-beta.1 - 2026-06-08

### Added

### Changed

### Fixed

- `--max-heap` on `map` and `run` is now opt-in: without the flag, no process re-exec occurs and the existing `--max-old-space-size` from the npm start script is preserved. Previously, the default `0` caused every invocation to re-exec with `os.totalmem()` as the heap ceiling, which could trigger OOM kills on memory-constrained hosts and changed the default runtime for all users who never specified the flag. (`map`, `run`)
- XHR and HTTP-client taint resolvers (`vue_resolveXhr`, `vue_resolveHttpClient`) now sort the JS file list alphabetically before applying the 50 MB caller-lookup cap. Previously the cap was applied in `readdirSync` order, which is filesystem-dependent and made the included file set non-deterministic across runs — on large bundles this could silently exclude different API call sites depending on inode ordering. (`map`)

## 1.3.1 - 2026-06-16

### Added

- `--max-heap <mb>` flag on `map` and `run` — caps the V8 heap before any analysis work starts. Default `0` uses 100% of available RAM (`os.totalmem()`); a positive integer sets an explicit MB ceiling. Implemented via process re-exec so the limit is always honoured regardless of the value in `npm run start`. Addresses SIGSEGV (exit 139) on memory-constrained hosts and containers during the map step. (`map`, `run`)
- `--max-pages <pages>` flag on `lazyload` and `run` — caps the number of HTML pages the Next.js crawler visits across all recursive passes. Default `200` (matches the previously hardcoded limit from beta.2); set `0` to disable. Prevents OOM crashes during the lazyload step on event-heavy or listing sites where every visited page surfaces 10–20 more anchor links, causing the crawl queue to fan out to hundreds of pages and exhaust available RAM before the hard timeout fires. (`lazyload`, `run`)

### Fixed

- XHR and HTTP-client taint resolvers (`vue_resolveXhr`, `vue_resolveHttpClient`) now apply the same 1.5 MB per-file size guard when building the caller-lookup file set passed to `makeGetCallers`, plus a cumulative 50 MB total-size cap. Previously, on sites that downloaded hundreds of third-party library source files (e.g. a Vue app without `--strict-scope` that linked to compiler or polyfill source trees), `buildAliasMap` parsed all of them at once, exhausting the V8 heap before any XHR entry was resolved. The fix caps the caller set while leaving the per-file XHR/HTTP scanning loop unchanged. (`map`)

## 1.3.1-beta.2 - 2026-06-12

### Fixed

- All error and warning messages (chalk.red, chalk.bgRed, chalk.yellow `[!]`, chalk.magenta `[!]`, chalk.dim `[!]`) now write to `stderr` instead of `stdout` — affects 62 source files across every subcommand; fixes machine-readable pipelines and shell redirects that expected clean stdout
- Framework detection now falls back to checking Puppeteer-intercepted network request URLs when all HTML-attribute checks fail — catches Nuxt.js and Next.js sites that load their framework chunks dynamically (e.g. behind a Cloudflare challenge or SSO redirect) rather than referencing them in static HTML (`lazyload`)
- Map step no longer crashes with SIGSEGV (JavaScript heap out of memory) on ad-heavy or large-bundle targets — all file-parsing loops in the Vue/React/Svelte resolvers now skip files larger than 1.5 MB before calling Babel, preventing unbounded AST memory accumulation on sites that download 100+ third-party JS files (`map`)
- `run` now calls `process.exit(0)` after all pipeline steps complete — previously, abandoned Puppeteer navigations left by the lazyload hard timeout kept Node.js's event loop open indefinitely, causing the container to be SIGKILL'd (exit 137) even when analysis finished successfully (`run`)
- Next.js lazyload recursive page-crawl now stops visiting pages after 200 unique page visits per crawl instance — prevents runaway crawl explosion on sites that expose many locale or language variants in their navigation, where each locale page links to every other locale causing the crawl frontier to grow exponentially and exhaust the lazyload timeout (`lazyload`)
- Next.js fetch resolver now skips CSS stylesheet lazy-loader chunks (`markAssetError`, `fetchStyleSheet`) and Next.js internal data-fetcher chunks (`x-nextjs-data`) to avoid emitting false-positive API endpoints from framework internals (`map`)
- Next.js fetch resolver resolves `[param:X]` URL placeholders by tracing callers of the enclosing wrapper function — tries same-module callers first, then falls back to cross-chunk exported callers; reduces unresolved placeholder markers in output (`map`)
- Next.js fetch resolver guards `callHeaders` assignment against non-object values so a `null` or primitive returned by header resolution no longer causes a downstream crash (`map`)
- `resolveWebpackChunkImport` in `utils.ts` now calls `resolveVariableInChunk` on identifier nodes inside template-literal expressions and function-call arguments, cutting `[var X]` placeholder noise in resolved chunk URLs (`map`)

### Performance

- Next.js subsequent-requests passes (steps 3/8 and 4.5/8) no longer re-run webpack chunk URL builder analysis — `next_GetLazyResourcesWebpackJs` (a full Puppeteer session) is now skipped when `subsequentRequestsFlag` is true, saving 3-6 minutes per call since the chunk URL builders are static and were already resolved in the initial lazyload (`lazyload`)
- HTML inline-chunk scraping in `subsequentRequests` is now parallelised using the same thread-count semaphore as the RSC pass — previously sequential over all extracted paths, cutting the HTML phase from ~17 min to ~2 min for sites with 1000+ extracted paths (`lazyload`)

## 1.3.1-beta.1 - 2026-06-08

### Added

### Changed

### Fixed

- Bumped versions for dependencies
- Fixed container

## 1.3.1-alpha.4 - 2026-06-08

### Performance

- `makeGetCallers` now caches per-file content + Babel AST tuples for the lifetime of the resolver instance, so repeated caller searches at high recursion depth no longer re-read and re-parse every JS file on each call — depth-8 runs that previously took 200+ minutes on a large real-world target now complete in under a minute (`map`)
- `map -t svelte/vue/react`: `getViteConnections` now parses each JS file exactly once instead of twice (single-pass replaces the two-pass approach), cutting parse-time memory in half for large applications (`map`)
- `map -t svelte/vue/react`: replaced `JSON.stringify(chunks)` (which allocated a string equal in size to the entire output file) with a streaming `createWriteStream` write that serialises one chunk at a time, eliminating the peak in-memory JSON string (`map`)
- `map -t svelte/vue/react`: `vue_resolveFetch` no longer caches all parsed ASTs and file contents for "fetch"-containing files simultaneously; ASTs are now parsed on-demand and discarded after each file, with a bounded LRU cache of at most 20 ASTs kept alive for cross-file caller lookup (`map`)
- `map -t svelte/vue/react`: `FetchEntry.enclosingFn.node` (an AST node reference that pinned each file's full Babel AST through the entries array until the end of the second pass) is now nulled out — the field is not read in the second pass; `FetchEntry.fileContent` is similarly cleared to avoid retaining all processed file contents in memory (`map`)

### Added

- GraphQL operation extraction during `--openapi` generation — `map` now scans every downloaded JS file's string and template literals, feeds candidates through the official `graphql` library's `parse()`, and emits each parsed query/mutation/subscription as a POST request. Output is placed under a flat top-level `GraphQL` folder in the Postman collection and tagged `GraphQL` in the OpenAPI spec, with method `POST`, path `/{{graphqlEndpoint}}`, and a JSON body of shape `{"operationName": "...", "query": "...", "variables": {...}}`. The printed query inlines transitively-referenced fragment definitions so each emitted request is self-contained. Disabled with `--no-graphql` (alias `--ngql`) on both `map` and `run` (`map`, `run`)
- `collectionFolder` optional field on `OpenapiOutputItem` — when set, the OpenAPI generator uses it as the operation's `tags` value and the Postman generator places the item under a flat top-level folder with that name, bypassing the path-segment-derived hierarchy. Used by the new GraphQL resolver to group all operations under a single `GraphQL` folder regardless of transport URL (`map`)
- `--lazyload-timeout <minutes>` flag on both `lazyload` and `run` commands (default 30, 0 = disabled) — sets a hard ceiling on how long each lazyLoad step runs. When the timer fires the module logs a warning and the pipeline continues to the next step; in-flight Puppeteer pages and downloads may still complete in the background but their results are discarded (`lazyload`, `run`)
- Next.js lazyload now scans ALL downloaded JS files for webpack chunk URL builder functions (`__webpack_require__.u` pattern), not just `webpack-*.js` files — covers module federation entry points and other non-standard filenames. Scanning runs iteratively after the initial crawl until no new chunk URLs are discovered, with a CLI progress bar (`lazyload`)
- `--max-recursion-depth <n>` flag on `map` (default 3) — controls how far the HTTP-client URL fan-out and cross-file resolver recurse through caller chains. Higher values resolve more `[param:X]` markers at the cost of runtime; the per-entry deadline scales with depth so deeper recursion still terminates (`map`)
- `deepSubstituteBodyValue` body resolver — when a request body contains a `[param:X]` leaf whose call-site value is a structured object (e.g. a credentials/config object passed by an outer caller), the leaf is now replaced with the full nested object rather than left as a placeholder string. Used by both the HTTP-client and fetch resolvers (`map`)
- `makeGetCallersSameFile` fallback for body-param resolution — when the param-owning function has a short minifier-local binding name (≤ 2 chars), `resolveParamToAnyValue` now does a targeted same-file AST search to catch direct in-file callers that `makeGetCallers` skips to avoid cross-file false positives. Same-file short-name calls are unambiguous because the binding is in scope (`map`)
- Object-preference in `resolveParamToAnyValue` — prefers a caller whose argument resolves to a structured object/array over one that resolves to a bare string, since body params are typically objects and string-arg overloads are usually unrelated dispatch calls. Also skips resolved values where every leaf is still an unresolved placeholder marker (`map`)
- `OptionalMemberExpression` AST node handling in `deepResolveValue`, `resolveReturnInline`, and `resolveNodeValue` — optional chaining (`a?.b`) in URL/body expressions is now resolved the same way as regular member expressions instead of returning the opaque "unsupported node type" marker (`map`)
- HTTP-client method-call resolver for Vue/React/Svelte bundles — captures `<obj>.<verb>(<url>, [body], [config])` callsites (where `<verb>` ∈ {get,post,put,delete,patch,head,options}), runs same-function assignment recovery for late-bound locals, fans the URL out across every caller chain, and emits one OpenAPI entry per resolved caller. Designed for bundles whose transport layer overrides `XMLHttpRequest.prototype.{open,send,setRequestHeader}` (axios xhrAdapter and similar wrappers), where the literal URL is composed at the client-instance method call site rather than inside the adapter (`map`)
- `EnclosingFn.paramNames` + `parent` chain in the shared taint primitives — taint substitution can now resolve `[param:X]` for any parameter at any index in any enclosing function, including across anonymous Promise-chain callbacks where the immediate enclosing function doesn't declare X (`map`)
- Per-file alias map in `makeGetCallers` — recognizes `{ name: Binding }` re-exports and `{ name: () => Binding }` webpack getter exports so callsites that hit the binding through its public name (e.g. `ae.request(...)`, `r.default.postUnchecked(...)`) are correctly matched as callers of the local minified symbol. Aliases are scoped per file because minifier locals collide across modules (`map`)
- Member-expression callsite matching in `makeGetCallers` — `<anything>.<exportedName>(...)` is now recognised as a caller of the bound function, in addition to bare-identifier calls (`map`)
- XMLHttpRequest detection and resolution for Vue.JS, React, and Svelte/Astro bundles — resolves `.open()` method/URL, `.setRequestHeader()` header pairs, and `.send()` body from each XHR binding's call chain; results are registered in the OpenAPI output (`map`)
- Detect Next.js Server Actions registered via `createServerReference` and emit them as POST endpoints in the OpenAPI spec and Postman collection — includes `next-action` / `Accept` / `Content-Type` headers, route derived from App Router file path, and argument hints traced from the first call site (`map`)
- Argument hints in Server Action request bodies carry the inferred type alongside the variable name (e.g. `<string:userId>`) instead of an opaque placeholder (`map`)
- Location metadata for Server Actions: definition chunk + absolute file path + line and call-site chunk + absolute file path + line, surfaced as the `description` field in both the OpenAPI spec and Postman collection (`map`)
- `list server_actions` interactive command — prints all discovered Server Actions with route, body args, and source locations (`map -i`)
- Svelte/Astro framework support — `lazyload` now discovers island JS files via recursive HTML page crawl and ESM import following; `map` decodes Vite production chunks using the same logic as Vue; `analyze` and `run` pipeline added for Svelte/Astro apps (`lazyload`, `map`, `analyze`, `run`)
- `fingerprint` subcommand — batch framework detection against one or more target URLs; outputs detected framework and version to stdout in `text` (default), `json`, `jsonl`, or `csv` format; useful for triaging large target lists before running the full pipeline (`fingerprint`)
- React (Vite/Rolldown) framework detection via `<link rel="modulepreload">` elements and fast-path filename matching, in addition to inline `<script>` tags (`lazyload`)
- Recursive ESM import following for React bundles — static imports, dynamic `import()`, and Vite `__vite_mapDeps` arrays are parsed from each downloaded file so all referenced chunks are fetched transitively (`lazyload`)
- `map` and `analyze` pipeline support for React (Vite/Rolldown) applications, using the same fetch-resolver and analyze engine as Vue with vendor-chunk filtering (`map`, `analyze`, `run`)
- Content-entropy deduplication in `lazyload` — query-param variants of the same path are probed and only skipped when their extracted script sets are identical, so genuinely distinct parameterised routes are still crawled (`lazyload`)
- Ctrl-C interrupt menu in `run` — pressing Ctrl-C during a pipeline step shows an interactive prompt (skip current step / skip current target / exit) instead of immediately killing the process; in batch mode an extra "skip target" option is offered (`run`)
- `regexMatch` step type in the AST rule engine — matches string and template literals against a regex pattern, enabling rules that detect hardcoded credentials and other value-pattern findings (`analyze`)
- React tech added to all tech-gated type definitions and rule schemas (`analyze`)
- Model Context Protocol stdio server (`mcp --server`) — speaks the MCP protocol so js-recon can be wired into Claude Code, Cursor, and other MCP-aware hosts as a tool provider. Registers `lazyload`, `strings`, `map`, `endpoints`, `analyze`, `report`, `run`, `list_skills`, and `run_skill` as MCP tools. Subcommand stdout is captured and redirected to stderr so the chatty `console.log` output never corrupts the JSON-RPC frame; captured text is returned as the tool result (`mcp`)
- One-shot chat flag `-c/--chat <prompt>` on `mcp` (repeatable) — sends a single prompt to the AI agent non-interactively, prints the reply, and exits. Intent-detected `lazyload`/`run` jobs are awaited before the reply so the LLM sees the captured output (`mcp`)
- Claude Code OAuth credential reuse — when no API key is configured, `mcp --cli` and `mcp -c` fall back to the OAuth bearer token stored by the official Claude Code CLI (macOS keychain service `Claude Code-credentials`, or `~/.claude/.credentials.json` on Linux). The Anthropic SDK is constructed with `authToken` + `anthropic-beta: oauth-2025-04-20`. Tokens are auto-refreshed when expired (with a warning); refresh tokens are written back to the source credential store. OAuth tokens are never persisted to `~/.js-recon/mcp.yaml`. Disable refresh with `--no-refresh-claude-creds` (`mcp`)
- Background-job runner for `mcp --cli` — `lazyload` and `run` actions now spawn child processes (`node build/index.js <subcmd> ...`) and return immediately so the REPL stays responsive. The user can chat with the LLM while a job runs; tails of running jobs are auto-injected into the LLM context on every turn so the model can answer "how's it going?" naturally. New slash commands: `/jobs`, `/log <id>`, `/tail <id> [n]`, `/cancel <id>`. Ctrl-C cancels the most recent running job (SIGTERM → SIGKILL after 3s) before falling through to the exit warning (`mcp --cli`)
- Skills system — workflow prompts shipped under `~/.js-recon/skills/*.md` (delivered via a new `skills/` directory in the `js-recon-rules` release zipball, staged by `initRules`). Each skill carries YAML frontmatter (`name`, `description`, `params`, optional `pre_actions`). Invoke from the REPL with `/skill <name> [--param value …]`, via natural-language intent (e.g. `pentest <url>` routes to `web_app_pentest`), or from external MCP hosts via the `run_skill` MCP tool. `pre_actions` declare tool jobs (e.g. `run`) that are spawned before the rendered skill prompt is handed to the LLM. Ships with `graphql_pentest` and `web_app_pentest` (`mcp`, `analyze`)
- `--claude-client-id <id>` flag on `mcp` — OAuth client ID used when auto-refreshing Claude Code credentials; required in environments where the default Anthropic client ID is not registered (`mcp --cli`, `mcp -c`)

### Changed

- Fetch resolution log lines now include the resolved URL, method, headers, and body immediately after the `[+] Found fetch call in "file":line` line instead of being grouped at the end (`map`)
- Fetch resolution logs correctly label the framework ("React" or "Vue.JS") in the start and summary messages (`map`)
- `mcp --cli` launches in the user's current working directory and prints a `Working directory: <abs>` + `Artifacts are preserved across runs.` banner. Spawned job child processes inherit that cwd explicitly so artifacts always land next to the user's other working files (`mcp --cli`)
- Intent detector now requires word-boundary matches on `scan|run|check|test` so the substring `pentest` no longer accidentally routes to `run`; "pentest" + URL now routes to the `web_app_pentest` skill (or any `*_pentest` skill) when one is loaded (`mcp --cli`)
- Updated `@anthropic-ai/sdk` dependency to **0.102.0**

### Fixed

- `refactor -t react`: chunks whose AST already contains `export { X as default }` or `export default X` no longer receive a second trailing `export default` statement — the refactor pass now checks for an existing default export in the generated code before appending one (`refactor`)
- Fetch resolver second pass now handles `[param:X]` markers in request bodies — previously `MARKER_RE` matched only `[member:]` / `[urlsearchparams:]` and the resolver explicitly excluded `[param:]` markers, so a fetch wrapper whose body was an outer function parameter (`fetch(url, { body: JSON.stringify({ ..., body: E }) })`) was emitted with the literal placeholder string instead of the structured object the caller actually passed. The body JSON is now parsed and walked with `deepSubstituteBodyValue` so nested object/array call-site values replace the marker leaves (`map`)
- `[MemberExpression -> X]`, `[var X]`, and other unresolved placeholders in URLs are now substituted with their OpenAPI equivalents (`{X}`) before URL parsing in the OpenAPI spec generator, preventing spurious `Invalid URL` errors for placeholder-containing paths (`map`)
- Silenced the `Invalid URL` catch in the OpenAPI query-parameter extractor — URLs that remain unparseable after placeholder substitution (e.g. absolute URLs with placeholder hostnames) are skipped silently, since this is expected behaviour (`map`)
- Add error handling if webpack JS file is not valid
- `getRuleFilesRecursive` now skips hidden directories (e.g. `.github`) so GitHub Actions workflow YAML files are not loaded as rules (`analyze`)
- `run` now deletes stale map artifacts (`mapped.json`, `mapped-openapi.json`, `mapped-openapi.postman_collection.json`) before invoking `map`, preventing a leftover file from a previous run being reused when the output directory has been cleared without a full `cleanup` — which caused `resolveFetch` to look up file paths from the wrong target (`run`)
- `regexMatch` engine step now collects all matching string/template-literal nodes instead of stopping at the first hit; each matched node emits its own finding, so all hardcoded secrets in a single chunk are reported individually rather than only the first one (`analyze`)
- Taint propagation now follows callback parameters: when a tainted value is passed alongside an inline function argument in a call (e.g. Vue `watch(source, cb)`), the parameters of the inline function are marked tainted, fixing false-negatives where the callback param received a tainted value at runtime but was not tracked (`analyze`)
- CSPT rule no longer treats `route.params.*` and `useParams()` as taint sources — route segment params are validated against the router's path pattern and cannot carry arbitrary `../` traversal strings; only query params (`route.query`, `URLSearchParams`, `location.search/hash`) are high-confidence CSPT sources (`analyze`)
- Vue and React pipelines now also delete stale map artifacts before invoking `map`, applying the same fix as the Next.js pipeline; previously a stale `mapped.json` from a prior run would cause the analyze step to report findings against the wrong target's chunk IDs (`run`)
- `mcp --cli` "Thinking..." spinner no longer ticks forever after a provider error — the `setInterval` is now declared outside the `try` and cleared in `finally`, so 4xx/network failures render cleanly and the next prompt is not mangled (`mcp --cli`)
- Job/skill announcements (e.g. `[Job 1] run started ...`, `[Invoking skill: web_app_pentest]`) are now echoed to the REPL the moment `handleToolExecution` returns, in addition to being baked into the LLM context. Previously, if the subsequent LLM call failed (quota / auth), the user had no visible signal that a background scan had actually been spawned (`mcp --cli`)
- Ctrl-C in `mcp --cli` no longer crashes the readline with `SES_UNCAUGHT_EXCEPTION: readline was closed`. The SIGINT handler is wrapped in a try/catch and `prompt()` is guarded by a `promptingActive` flag so a re-entrant call against an already-pending `rl.question` is dropped instead of tearing the interface down (`mcp --cli`)
- `extractSourceMaps` no longer crashes with `EISDIR` when a source map entry has a degenerate path (e.g. a bare `webpack://` prefix with no trailing path) that `normalizePath` reduces to `"."` — such entries are now silently skipped (`lazyload`, `run`)
- Source map files extracted during `run` are now written to `output/<domain>/extracted/` (or the equivalent per-target subdirectory) instead of a bare `extracted/` directory in the current working directory (`lazyload`, `run`)

## 1.3.1-alpha.3 - 2026-05-20

### Added

- Add version for rule templates
- Add Vue js support for analyze module
- `esquery` interactive command + headless `-c/--command` runner for `map` and `run`, with `&&` chaining (`map`)
- Line-editor behavior in interactive mode: cursor movement (left/right/home/end/ctrl-a/ctrl-e), word-wise motion/delete (ctrl-w, ctrl-left/right), kill-to-start/end (ctrl-u/ctrl-k), delete-at-cursor, mid-string insertion so paste lands at the cursor, and horizontal scroll for long inputs (`map -i`)

### Changed

- Removed `mouse: true` from the interactive output pane so terminal-native text selection/copy works in the output area (`map -i`)
- Vue.js fetch resolver now walks back to the enclosing wrapper function's caller(s) so `URLSearchParams(param.subprop)` expands to real `?k1={k1}&k2={k2}` query strings and spread-header / member-value placeholders get substituted from the caller's object literal — including transitive resolution when the caller passes its own param through (`map`)
- Vue.js fetch resolver recognises destructured fetch wrappers (e.g. `const { wrapperKey: x } = factory({ ... })`) and resolves their callsites as fetch calls, with positional-first-arg filtering to avoid mis-identifying object-shaped wrappers that construct the URL from a property of their input (`map`)
- Distinct callsites for the same `(path, method)` are preserved in both the OpenAPI spec (path key gets a `#N` suffix) and the Postman collection (request name gets a `#N` suffix) instead of being collapsed to a single entry (`map`)

### Fixed

- Spread elements in request bodies and option objects are no longer silently dropped when the spread argument is unresolvable — the output surfaces a sentinel key (e.g. `"...arg": "<spread>"`, `"...call()": "<spread>"`) so downstream readers know more fields exist at runtime (`map`)

## 1.3.1-alpha.2 - 2026-05-18

### Added

- Added taint analysis in the `analyze` engine for Next.js
- Download JS files as soon as they are discovered (`lazyload`)
- Recursively resolve HTTP requests in Next.js (`map`)
- Stream JS file downloads during Vue.js discovery — downloads start as soon as each discovery step finds files instead of waiting for the full pipeline (`lazyload`)
- Resolve `UnaryExpression` nodes (`!x`, `void 0`, `-x`, `typeof x`) so request bodies surface real boolean/null values instead of `[unsupported node type: UnaryExpression]` (`map`)
- Resolve `ArrayExpression` nodes recursively so array body fields render their element shape instead of `[unsupported node type: ArrayExpression]` (`map`)
- Resolve `JSON.stringify(variable)` calls by tracing the argument, replacing the opaque `[call:JSON.stringify()]` placeholder (`map`)
- Resolve `new URLSearchParams({...})` to a real query string, using `{key}` placeholders for values that can't be statically resolved (`map`)
- Partial-concatenation fallback for binary `+` expressions so resolvable fragments are preserved when one side is unresolved (`map`)

### Changed

- Nested `JSON.stringify(expr)` inside a body object now resolves `expr` instead of emitting `[call to object...]` (`map`)

### Fixed

- Invalidate request cache if the memory is full
- Progress bars no longer hide the terminal cursor permanently when they exit without a clean `stop()` — all bars now use `hideCursor: false` (`lazyload`)
- Removed the concurrent download progress bar in the Vue.js section that was causing display corruption — discovery `console.log` calls no longer collide with the bar's render line (`lazyload`)
- API spec / Postman collection URLs no longer get `{{baseUrl}}` prepended to already-absolute URLs — full URLs are now reduced to their pathname (`map`)
- Spread elements that can't be resolved are now skipped instead of being emitted as fake `"...spread": "[spread:e]"` body fields (`map`)
- Request bodies that reduce to an empty `{}` after resolution are now omitted from the Postman collection (`map`)

## 1.3.1-alpha.1 - 2026.05.13

### Added

- Added MCP CLI support with model and provider configuration
- Vue.js support to get JS files from the page source
- Vue.js suppor to get JS files from runtime.js file
- Pass a URL list to `run -u`
- Turbopack support for Next.js `map`
- Added an `inScopeOf` option to AST `esquery` steps so a rule can scope a query to the subtree of a previous match — useful for requiring source and sink to live inside the same function rather than just the same chunk.
- Added a re-pass of the subsequent-requests crawl after the second strings extraction in `run` so dynamic-route paths (e.g. `/post/1`, `/profile/2`) that are only discovered after the first crawl + strings extraction get their chunks downloaded.
- Added interactive mode support `-i` for vue
- Use `puppeteer-extra` rather than `puppeteer`
- Added React Support
- Added Cloudfront firewall bypass

### Changed

- AST rules now fire when every declared step matches at least once in the chunk (counted as distinct completed steps), instead of requiring an exact total count of matches — multiple matches in a single step no longer prevent the rule from firing.

### Fixed

- Added try-catch for .map file bruteforce requests
- Subsequent-request chunk discovery regexes now accept the `~` character so Turbopack content-hashed filenames such as `static/chunks/18865ghy~7gi9.js` are picked up.

## 1.2.2 - 2026.04.04

### Added

- Implemented recursive crawling in Next.js modules to discover more JS files
- Added `--max-iterations` flag to limit recursive crawl iterations in `lazyload` module

### Changed

### Fixed

## 1.2.2-alpha.11 - 2026.03.01

### Added

- Added support for finding JS files through the single JS file on homepage for Vue.js
- Added support to get JS files from `../` paths in import statements for Vue.js

### Changed

### Fixed

- Add the single JS file to the list of files to download in Vue.js

## 1.2.2-alpha.10 - 2026.02.07

### Added

### Changed

### Fixed

- CI pipline failed to release package on NPM - fixed

## 1.2.2-alpha.9 - 2026.02.07

### Added

- Added `--research` and `--research-output` flag to lazyload module

### Changed

### Fixed

## 1.2.2-alpha.8 - 2026.01.27

### Added

- Add sourcemap reconstruction for Next.js

### Changed

### Fixed

- Add error handling for AST parsing in next_parseLayoutJs.ts
- Fixed scope issue in parseLayoutJs.ts

## 1.2.2-alpha.7 - 2026.01.24

### Added

- Added support for extracting JS files from client-side paths (HTML) in Next.js

### Changed

- Fixed recursive script tag parsing

### Fixed

## 1.2.2-alpha.6 - 2026.01.18

### Added

- Added support for parsing layout.js files in Next.js

### Changed

### Fixed

## 1.2.2-alpha.5 - 2025.01.18

### Added

- Add support to bruteforce request `.js.map` files
- Add support for Promise.all-based lazy loading in Next.js Turbopack builds

### Changed

- Add referer header to requests for improved stability

### Fixed

## 1.2.2-alpha.4 - 2025.12.05

### Added

- Added support for direct axios calls like `axios.Z.get()` for Next.js
- Added support for axios with URLs exported to chunks
- Added new method for Vue.js detection using `app.js` `Vue.component()` calls
- Added new method to find JS files through the single JS file on homepage for Vue.js
- Added new method to find JS files through import statements for Vue.js
- Added support for sourcemap reconstruction for Vue.js

### Changed

- Improved node value resolver with research about Axios library
- Improved node value resolver with research about fetch() usage

### Fixed

- Fixed CDN handling for Next.js applications with custom ports

## 1.2.2-alpha.3 - 2025.11.23

### Added

- Added support for `.Z.create()` axios pattern detection in Next.js

### Changed

### Fixed

- Fixed build ID extraction for Next.js applications when the subsequent requests directory is missing or inaccessible
- Fixed handling of exit when tech in one target can't be detected
- Fixed syntax error issue in Next.js build manifest parsing
- Fixed SECURITY issues by upgrading the packages

## 1.2.2-alpha.2 - 2025.10.28

### Added

- Added Angular support to lazyload module

### Changed

- Added root path (`/`) to endpoints list for Next.js subsequent requests

### Fixed

## 1.2.2-alpha.1 - 2025.10.09

### Added

- Added `--timeout` flag to run and lazyload modules
- Added `--no-sandbox` flag to disable browser sandbox
- Added `--build-id` flag to lazyload module to get the buildId from the Next.js app

### Changed

### Fixed

## 1.2.1 - 2025.09.23

### Added

### Changed

### Fixed

- Add try-catch block when checking version from GH for rules

## 1.2.1-beta.2 - 2025.08.10

### Added

- Added tabular view to the report

### Changed

- The run module will skip the target if it is invalid, rather than exiting the program

### Fixed

- Fix "Attempted to use detached Frame" error by adding try-catch block
- Fix "Cannot read properties of undefined (reading 'split')" error in openapi generator by adding try catch

## 1.2.1-beta.1 - 2025.08.07

### Added

### Changed

- Added `-k` as shorthand flag to the `run` module
- Added standard exit codes to the application

### Fixed

- Fix errors when the target is using a CDN
- Fix "possible EventEmitter memory leak detected" error
- Fix "Maximum call stack size exceeded" error in resolveNodeValue
- Fix "UND_ERR_HEADERS_OVERFLOW" error

## 1.2.1-alpha.2 - 2025.08.06

### Added

- Added support for parsing URL list in the run module

### Changed

### Fixed

## 1.2.1-alpha.1 - 2025.08.04

### Added

- Added `-k/--insecure` flag to disable SSL certificate verification
- Added `json` output feature to analyze module
- Added `analyze` module auto-run to `run` module
- Added `report` module

### Changed

- Updated the `postMessageFunctionResolve` step to resolve function expressions
- Updated the `postMessageFunctionResolve` step to resolve arrow function expressions
- Remove `--map-openapi` flag from run module (enabled by default)
- Remove `--map-openapi-output` flag from run module

### Fixed

## 1.1.4 - 2025.08.01

### Added

### Changed

- Replace `:` with `_` when creating host directories in `output/`
- Rename `esquery` engine to `ast` engine
- Allow any string type for `CheckAssignmentExistStep`

### Fixed

- Fix the issue in ast engine to handle direct assignments in `checkAssignmentExist`

## 1.1.4-alpha.4 - 2025.07.31

### Added

- Added HTTP method condition support in request analysis engine
- Added esquery engine for static code analysis with AST queries
- Added support for multiple technologies in esquery engine

### Changed

### Fixed

- Fix the issue when tech wasn't checked before running a rule
- Fix the issue with next.js lazy loading (support URLs starting with http, or CDN URLs)
- Fixed broken logic in next_GetLazyResourcesWebpackJs.ts when re-building JS URLs

## 1.1.4-alpha.3 - 2025.07.30

### Added

- Added `analyze` module
- Added analysis of OpenAPI spec file (requestEngine)
- Use the repo <https://github.com/js-recon/js-recon-rules> to remotely store and download rules

### Changed

### Fixed

## 1.1.4-alpha.2 - 2025.07.29

### Added

- Add description to chunks in mapped.json by default when using `map` module (an axios lib is detected) or when using the `endpoints` module (when a client-side path is detected)
- Add `list desc` command to show functions with non-empty descriptions in interactive mode
- Add `refactor` module
- Iterate through all the chunks, and write it to a separate file, and add export statements

### Changed

### Fixed

## 1.1.4-alpha.1 - 2025.07.28

### Added

- Get the exports of the chunks in next.js
- Added command to get the exports of a chunk in next.js - `list exportnames`
- Added `--mapped-json` flag to endpoints module

### Changed

- Type for `exports` is now `string[]` rather than `string` in `mapped.json`
- Remove `md` output format for endpoints module
- Removed `--subsequent-requests-dir` option from endpoints module (now use `-d` only)

### Fixed

## 1.1.3 - 2025.07.28

### Added

### Changed

### Fixed

## 1.1.3-beta.3 - 2025.07.26

### Added

- Added path and query parameter extraction to OpenAPI spec generation

### Changed

### Fixed

## 1.1.3-beta.2 - 2025.07.25

### Added

- Added flags for generating OpenAPI config

### Changed

- Prepend the baseUrl when printing the URL of axios.create() calls in next.js

### Fixed

## 1.1.3-beta.1 - 2025.07.24

### Added

- Added support for axios.create() detection in Next.js resolver

### Changed

### Fixed

- Fixed [issue 30](https://github.com/js-recon/js-recon/issues/30): `FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory`

## 1.1.3-alpha.2 - 2025.07.23

### Added

- Added request body extraction and display for axios calls
- Resolve `.concat()` operations when traversing code

### Changed

- Display full file path in fetch call log message
- Improve output in the openapi file

### Fixed

## 1.1.3-alpha.1 - 2025.07.22

### Added

- Added axios URL resolution in next.js (those using `.concat()`)
- Added openapi spec generation for map module

### Changed

### Fixed

## 1.1.2 - 2025.07.21

### Added

### Changed

### Fixed

## 1.1.2-alpha.4 - 2025.07.21

### Added

### Changed

### Fixed

- Fix CI pipeline for GitHub Container Registry publishing

## 1.1.2-alpha.3 - 2025.07.21

### Added

### Changed

- Remove `--no-sandbox` arg when launching browser (security)

### Fixed

- Disable chrome sandbox when running in docker to fix errors

## 1.1.2-alpha.2 - 2025.07.20

### Added

- Created docker image for js-recon

### Changed

### Fixed

## 1.1.2-alpha.1 - 2025.07.19

### Added

- Added axios client detection in next.js
- Added `list axios` command in interactive mode for next.js

### Changed

### Fixed

- Provide proper directory for JS files to the `map` module when the `run` module is used
- Added output directory conflict check when using `run` module

## 1.1.1 - 2025.07.18

### Added

### Changed

### Fixed

- Fixed the version number mismatch in `CHANGELOG.md` (stated 1.1.0) and `package.json` (stated 1.1.0-beta.5)

## 1.1.0/1.1.0-beta.5 - 2025.07.18

### Added

- Detect next in servers in which src includes '/\_next/' rather than just startsWith
- Detect webpack chunks in \_buildManifest.js

### Changed

### Fixed

## 1.1.0-beta.4 - 2025.07.09

### Added

- Added `set funcdesc <functionId> <description>` command to interactive mode

### Changed

- Pressing C-c in input box (interactive mode) will now also print the command like OS terminal
- Set the default value of `set writeimports` as `false`
- Do not store dupe and non-existent entries in `state.functionNavHistory` (interactive mode)

### Fixed

- Fix error of body has been read when running the tool for first time
- Print an error when the user passes a URL list (file) to the run command
- Add error recovery in Nuxt ast parse

## 1.1.0-beta.3 - 2025.07.08

### Added

- Added command `set writeimports` in interactive mode for next.js
- Detect ArrowFunctionExpression when getting webpack connections (Next.JS)

### Changed

### Fixed

- Implement proper error handling in `list nav` in interactive mode
- Implement error handling when going to non-existent function by `back` and `ahead` in interactive mode
- Add errorRecovery in all parser.parse to enable parsing the file even if invalid due to any reason
- Implement coderabbit suggestion: 'Truthiness check can skip fd 0'

## 1.1.0-beta.2 - 2025.07.07

### Added

### Changed

### Fixed

- Fix build errors (type errors)

## 1.1.0-beta.1 - 2025.07.07

### Added

- Svelte framework detection, and JS extraction
- JSON-based file cache
- Auto-approve executing JS code (`-y`/`--yes`)
- Added max threads for downloading JS files `-t`/`--threads`
- Add timeout handling and network idle check for page load in tech detection
- Parse script tags to extract additional JavaScript URLs from page
- Add secret scanning
- Add feasibility check to API gateway function
- Add endpoints module to support client-side path extraction
- Add subsequent-requests feature (`RSC: 1`) in Next.JS
- Add map module
    - Webpack chunk parsing
    - Interactive mode
    - `fetch()` detection
- Permutation in `strings` module
- OpenAI and Ollama integration for AI descriptions

### Changed

### Fixed

- Standardize UTF-8 encoding and improve URL path handling in lazy load module

## 1.0.0 - 2025.06.18

### Added

- Lazy Load Support for Next.js and Nuxt.js
- JavaScript String Extraction from downloaded JS files
- API Gateway Proxying to rotate IP addresses

### Changed

### Fixed
