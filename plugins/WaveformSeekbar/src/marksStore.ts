/**
 * Luna plugin storage for marks and cached track metadata, plus a tiny change bus so the
 * "Marked tracks" page re-renders when the rail saves an edit.
 */
import { ReactiveStore } from "@luna/core";

import type { TrackMarks } from "./cues";
import type { TrackMeta } from "./cues";
import type { SavedView } from "./views";

export interface MarksStore {
	tracks: Record<string, TrackMarks>;
}
export interface MetaStore {
	tracks: Record<string, TrackMeta>;
}
export interface ViewsStore {
	views: SavedView[];
}

// Separate stores so writing a 600-byte peak array doesn't rewrite every track's marks.
export const marksStore = await ReactiveStore.getPluginStorage<MarksStore>("WaveformSeekbar.marks", { tracks: {} });
// Title/artist/duration cached at save time so the marked-tracks list loads without fetching each track.
export const metaStore = await ReactiveStore.getPluginStorage<MetaStore>("WaveformSeekbar.meta", { tracks: {} });
// Saved dynamic views: named filter + sort for the Marked tracks page.
export const viewsStore = await ReactiveStore.getPluginStorage<ViewsStore>("WaveformSeekbar.views", { views: [] });

const listeners = new Set<() => void>();

/** Subscribe to marks/meta changes; returns the unsubscribe function. */
export function subscribeMarks(listener: () => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

/** Tell the marked-tracks page (if mounted) that marks or metadata changed. */
export function notifyMarksChanged(): void {
	for (const listener of [...listeners]) listener();
}
