const PLACEHOLDER = /^\[(?:MemberExpression -> |var |call:|unresolved: |param:|member:)/;
const UNRESOLVED_MEMBER = "[unresolved member expression]";

/**
 * Replaces all placeholders in a URL with their corresponding OpenAPI placeholder.
 *
 * Currently, supports the following placeholders:
 * - `[MemberExpression -> <member_expression>]`
 * - `[var <variable_name>]`
 * - `[call:<callee>()]`
 * - `[param:<name>]` and `[member:<name>]`
 * - `[unresolved member expression]`
 * - `[unresolved: <variable_name>]`
 *
 * The placeholders are replaced with `{<name>}`; `[unresolved member expression]` becomes
 * `{unres_mem_exp_<n>}`. A name only keeps characters that are valid in a path template, and the names in a
 * URL are unique, as OpenAPI requires: a repeated `{id}` becomes `{id_2}`.
 */
const replacePlaceholders = (url: string): string => {
    const seen = new Map<string, number>();
    let members = 0;
    let out = "";
    for (let i = 0; i < url.length;) {
        if (url.startsWith(UNRESOLVED_MEMBER, i)) {
            out += `{unres_mem_exp_${++members}}`;
            i += UNRESOLVED_MEMBER.length;
            continue;
        }
        const open = url[i] === "[" ? PLACEHOLDER.exec(url.slice(i, i + 24)) : null;
        if (!open) {
            out += url[i++];
            continue;
        }
        // the label is source text, which can have brackets of its own: `[MemberExpression -> a[0].b]`
        let end = i + 1;
        for (let depth = 1; end < url.length && depth > 0; end++)
            depth += url[end] === "[" ? 1 : url[end] === "]" ? -1 : 0;
        const label = url.slice(i + open[0].length, url[end - 1] === "]" ? end - 1 : end);
        const name =
            label
                .replace(/\(\)/g, "")
                .replace(/[^\w.$-]+/g, "_")
                .replace(/^_+(?=\w)|_+$/g, "")
                .slice(0, 64) || "value";
        const n = (seen.get(name) ?? 0) + 1;
        seen.set(name, n);
        out += n > 1 ? `{${name}_${n}}` : `{${name}}`;
        i = end;
    }
    return out;
};

/**
 * Splits a URL (placeholders already replaced) into the server it's sent to and the path on it. An unresolved base in
 * front of a path (`{env.API}/users`) is a server too, not a path segment. `server` is unset for a path of the target.
 */
export const splitServer = (url: string): { server?: string; path: string } => {
    const m = /^((?:https?:)?\/\/[^/?#]+|(?:\{[^{}]+\})+(?=\/))(.*)$/i.exec(url);
    if (!m) return { path: url };
    const path = m[2].startsWith("/") ? m[2] : `/${m[2]}`;
    return { server: m[1].startsWith("//") ? `https:${m[1]}` : m[1], path };
};

export default replacePlaceholders;
