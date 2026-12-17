/**
 * Luna plugin storage for waveform peaks plus the maintenance actions around it
 * (marked-track protection, clearing, dropping one track). The trimming rules themselves
 * are pure and tested in `peakCache.ts`.
 */
import { ReactiveStore } from "@luna/core";

import { hasMarks, normalizeMarks } from "./cues";
import { marksStore } from "./marksStore";
import { PEAK_CACHE_LIMIT, peakCacheStats, peakIdsToClear, peakOrder, putPeak, type PeakCacheScope, type PeakCacheStats, type PeaksMap } from "./peakCache";

export interface PeaksStore {
	tracks: PeaksMap;
	/** Least-recently-stored first; kept alongside `tracks` because numeric ids don't keep insertion order. */
	order?: string[];
}

// v2: 1200 buckets instead of 600, so old 600-bucket entries are ignored and recomputed
export const peaksStore = await ReactiveStore.getPluginStorage<PeaksStore>("WaveformSeekbar.peaks.v2", { tracks: {} });

/** Ids of tracks that have hot cues or markers: their cached waveform is never evicted. */
export function markedPeakIds(): Set<string> {
	const ids = new Set<string>();
	for (const [id, raw] of Object.entries(marksStore.tracks)) if (hasMarks(normalizeMarks(raw))) ids.add(id);
	return ids;
}

export function peakStats(): PeakCacheStats {
	return peakCacheStats(peaksStore.tracks, markedPeakIds());
}

/** Store a track's packed peaks; once the cache is full the oldest unmarked entries are dropped. */
export function storePackedPeaks(id: string, packed: string): void {
	const result = putPeak(peaksStore.tracks, peaksStore.order, id, packed, PEAK_CACHE_LIMIT, markedPeakIds());
	peaksStore.tracks = result.tracks;
	peaksStore.order = result.order;
}

/** Drop one track's cached waveform (before recomputing it). Returns whether anything was removed. */
export function dropCachedPeaks(id: string): boolean {
	if (peaksStore.tracks[id] === undefined) return false;
	const tracks: PeaksMap = { ...peaksStore.tracks };
	delete tracks[id];
	peaksStore.tracks = tracks;
	if (peaksStore.order !== undefined) peaksStore.order = peaksStore.order.filter((old) => old !== id);
	return true;
}

/** Cached ids, least-recently-stored first. */
export function cachedPeakIds(): string[] {
	return peakOrder(peaksStore.tracks, peaksStore.order);
}

/** Which of the given track ids have no cached waveform. */
export function missingPeakIds(ids: readonly string[]): string[] {
	return ids.filter((id) => peaksStore.tracks[id] === undefined);
}

/** Remove cached waveforms — unmarked tracks only, or every track. Returns how many were removed. */
export function clearCachedPeaks(scope: PeakCacheScope): number {
	const ids = peakIdsToClear(peaksStore.tracks, scope, markedPeakIds());
	if (ids.length === 0) return 0;
	const drop = new Set(ids);
	const tracks: PeaksMap = {};
	for (const [id, packed] of Object.entries(peaksStore.tracks)) if (!drop.has(id)) tracks[id] = packed;
	peaksStore.tracks = tracks;
	if (peaksStore.order !== undefined) peaksStore.order = peaksStore.order.filter((id) => !drop.has(id));
	return ids.length;
}
