/**
 * Whether a taintwire finding is explained as safe, and why. The query pack decides, not js-recon: an interceptor or
 * confinement row that fully restricts what the value can do at its sink RETURNs a `barrier` reason
 * (taintwire-queries `lib/barriers.pgq`). Rows without one are annotations: a guard, a check, a position or an
 * escape that a payload can still work around. `taintwire analyze` hides a finding with a barrier row from the
 * console unless --show-explained-fp, and writes `suppressed` / `suppressReason` for every finding.
 * A row's `note` is weaker: why the finding might be a false positive. It never suppresses.
 */
type Row = { kind: string; barrier?: string; note?: string };

/** Each row with a barrier as "kind: reason", once. */
const barriers = (rows: Row[] = []) => [
    ...new Set(rows.filter((r) => r.barrier).map((r) => `${r.kind}: ${r.barrier}`)),
];

/** One side of a finding's `explanation`: whether a row is a barrier, the kinds, and why. Undefined without rows. */
const side = (rows: Row[] = []) => {
    if (!rows.length) return undefined;
    const why = barriers(rows);
    return {
        barrier: why.length > 0,
        kinds: [...new Set(rows.map((r) => r.kind))],
        reason: why.length ? why.join("; ") : "no row is a barrier at this sink",
    };
};

/** A finding's `explanation` (taintwire.json and SARIF `properties`): each side only when the finding has its rows. */
export const explain = (f: { interceptors?: Row[]; confinements?: Row[] }) => {
    const interceptors = side(f.interceptors);
    const confinements = side(f.confinements);
    return { ...(interceptors && { interceptors }), ...(confinements && { confinements }) };
};

/** `suppressed`, and `suppressReason` when it is: the barrier rows of both mechanisms. */
export const suppression = (f: { interceptors?: Row[]; confinements?: Row[] }) => {
    const why = [
        ...barriers(f.interceptors).map((r) => `interceptor ${r}`),
        ...barriers(f.confinements).map((r) => `confinement ${r}`),
    ];
    return { suppressed: why.length > 0, ...(why.length > 0 && { suppressReason: why.join("; ") }) };
};

/** A finding's `notes`: the pack's reasons why it might be a false positive, each once. Undefined without any. */
export const notes = (f: { interceptors?: Row[]; confinements?: Row[] }) => {
    const all = new Set([...(f.interceptors ?? []), ...(f.confinements ?? [])].flatMap((r) => r.note ?? []));
    return all.size ? { notes: [...all] } : {};
};
