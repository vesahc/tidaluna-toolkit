/**
 * Pure peak-cache maintenance: LRU trimming that spares marked tracks, cache clearing
 * scopes and stats. Storage lives in `peaksStore.ts`; this module has no Luna imports so
 * `node --test` can exercise it.
 */

/** How many tracks' peak shapes to keep in plugin storage before dropping the oldest unmarked ones. */
export const PEAK_CACHE_LIMIT = 3000;

/** Track id → packed peaks (base64, see `peaks.ts`). */
export type PeaksMap = Record<string, string>;

export type PeakCacheScope = "unmarked" | "all";

export interface PeakCacheStats {
	total: number;
	/** Cached entries whose track has hot cues or markers. */
	marked: number;
	/** Cached entries whose track has no marks (safe to clear). */
	unmarked: number;
}

export interface PeakInsertResult {
	tracks: PeaksMap;
	/** Least-recently-stored first, ending with the just-stored `id`. */
	order: string[];
	evicted: string[];
}

/**
 * Cached ids, least-recently-stored first. `order` is authoritative when present; ids it
 * doesn't mention (a hand-edited or older store) follow in key order.
 */
export function peakOrder(tracks: PeaksMap, order?: readonly string[]): string[] {
	const present = new Set(Object.keys(tracks));
	const seen = new Set<string>();
	const out: string[] = [];
	for (const id of order ?? []) {
		if (present.has(id) && !seen.has(id)) {
			seen.add(id);
			out.push(id);
		}
	}
	for (const id of Object.keys(tracks)) {
		if (!seen.has(id)) out.push(id);
	}
	return out;
}

export function peakCacheStats(tracks: PeaksMap, markedIds: ReadonlySet<string>): PeakCacheStats {
	let marked = 0;
	const ids = Object.keys(tracks);
	for (const id of ids) if (markedIds.has(id)) marked++;
	return { total: ids.length, marked, unmarked: ids.length - marked };
}

/**
 * Store `packed` for `id` as the newest entry, trimming the least-recently-stored entries
 * while over `limit`. Ids in `markedIds` are never evicted: if every older entry is marked
 * the cache is allowed to exceed `limit` rather than drop a marked track's waveform.
 */
export function putPeak(
	tracks: PeaksMap,
	order: readonly string[] | undefined,
	id: string,
	packed: string,
	limit: number,
	markedIds: ReadonlySet<string>,
): PeakInsertResult {
	const current = peakOrder(tracks, order).filter((old) => old !== id);
	let overflow = current.length + 1 - limit;
	const evicted: string[] = [];
	const keep: string[] = [];
	for (const old of current) {
		if (overflow > 0 && !markedIds.has(old)) {
			evicted.push(old);
			overflow--;
		} else keep.push(old);
	}
	const nextTracks: PeaksMap = {};
	for (const old of keep) nextTracks[old] = tracks[old]!;
	nextTracks[id] = packed;
	return { tracks: nextTracks, order: [...keep, id], evicted };
}

/** Ids that a clear with `scope` would remove. */
export function peakIdsToClear(tracks: PeaksMap, scope: PeakCacheScope, markedIds: ReadonlySet<string>): string[] {
	return Object.keys(tracks).filter((id) => scope === "all" || !markedIds.has(id));
}
