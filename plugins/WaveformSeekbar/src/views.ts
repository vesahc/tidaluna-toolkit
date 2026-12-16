/**
 * Saved views for the Marked tracks page: a named filter + sort that is re-applied on demand
 * (dynamic — tracks matching the query appear/disappear as marks and metadata change).
 * Pure helpers; persistence lives in index/marksStore under `WaveformSeekbar.views`.
 */
import type { MarkedSort, SortDirection } from "./cues";

export interface SavedView {
	id: string;
	name: string;
	query: string;
	sort: MarkedSort;
	direction: SortDirection;
	/** Track ids pinned into the view in addition to whatever its filter matches. */
	pinned?: string[];
}

const VALID_SORTS: MarkedSort[] = ["title", "artist", "edited", "added", "published", "bpm", "key", "duration", "marks"];

/** Read whatever is in storage without trusting its shape; drops corrupt entries. */
export function normalizeViews(raw: unknown): SavedView[] {
	if (!Array.isArray(raw)) return [];
	const out: SavedView[] = [];
	const seen = new Set<string>();
	for (const value of raw) {
		if (value === null || typeof value !== "object") continue;
		const item = value as Partial<SavedView>;
		if (typeof item.id !== "string" || item.id === "" || seen.has(item.id)) continue;
		const name = typeof item.name === "string" ? item.name.trim().slice(0, 60) : "";
		if (name === "") continue;
		seen.add(item.id);
		const sort = VALID_SORTS.includes(item.sort as MarkedSort) ? (item.sort as MarkedSort) : "title";
		const direction: SortDirection = item.direction === "desc" ? "desc" : item.direction === "asc" ? "asc" : sortDefault(sort);
		const view: SavedView = { id: item.id, name, query: typeof item.query === "string" ? item.query : "", sort, direction };
		const pinned = Array.isArray(item.pinned)
			? Array.from(new Set(item.pinned.filter((id): id is string => typeof id === "string" && id !== ""))).slice(0, 500)
			: [];
		if (pinned.length > 0) view.pinned = pinned;
		out.push(view);
	}
	return out.slice(0, 100);
}

function sortDefault(sort: MarkedSort): SortDirection {
	return sort === "edited" || sort === "added" || sort === "published" || sort === "marks" ? "desc" : "asc";
}

/** A stable unused id for a new view ("view-1", "view-2", ...). */
export function newViewId(views: SavedView[]): string {
	const ids = new Set(views.map((view) => view.id));
	let n = 1;
	while (ids.has(`view-${n}`)) n++;
	return `view-${n}`;
}

/** Add `view`, replacing any view with the same id. */
export function addView(views: SavedView[], view: SavedView): SavedView[] {
	return [...views.filter((existing) => existing.id !== view.id), view];
}

/** Remove the view with `id`; same array when nothing matched. */
export function removeView(views: SavedView[], id: string): SavedView[] {
	return views.some((view) => view.id === id) ? views.filter((view) => view.id !== id) : views;
}

/** Trim a typed view name; falls back to a description of the filter. */
export function viewName(input: string, query: string): string {
	const trimmed = input.trim().slice(0, 60);
	if (trimmed !== "") return trimmed;
	const q = query.trim();
	return q === "" ? "All marked tracks" : q.slice(0, 60);
}

/** True when `trackId` is pinned into `view`. */
export function isPinned(view: SavedView, trackId: string): boolean {
	return view.pinned?.includes(trackId) ?? false;
}

/** Copy of `view` with `trackId` pinned (or unpinned); pinned is omitted when empty. */
export function setPinned(view: SavedView, trackId: string, pinned: boolean): SavedView {
	const current = view.pinned ?? [];
	if (pinned) {
		if (current.includes(trackId)) return view;
		return { ...view, pinned: [...current, trackId].slice(0, 500) };
	}
	if (!current.includes(trackId)) return view;
	const next = current.filter((id) => id !== trackId);
	const copy: SavedView = { ...view };
	if (next.length > 0) copy.pinned = next;
	else delete copy.pinned;
	return copy;
}

/** Pin or unpin `trackId` on one view; returns the same array when nothing changed. */
export function pinTrack(views: SavedView[], viewId: string, trackId: string, pinned = true): SavedView[] {
	let changed = false;
	const next = views.map((view) => {
		if (view.id !== viewId) return view;
		const updated = setPinned(view, trackId, pinned);
		if (updated !== view) changed = true;
		return updated;
	});
	return changed ? next : views;
}
