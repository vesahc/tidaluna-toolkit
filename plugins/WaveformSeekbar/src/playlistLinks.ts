/**
 * Linked playlists: TIDAL playlists kept in sync with the Marked tracks crate (or with one saved
 * view). Pure data rules only — storage, API calls and the sync loop live in linkedPlaylists.ts.
 */

export interface PlaylistLink {
	/** Saved view whose tracks this playlist follows; omitted = the whole Marked tracks crate. */
	viewId?: string;
	/** TIDAL playlist uuid. */
	uuid: string;
	/** Playlist title at the time it was linked (shown in the UI; refreshed when picking it again). */
	title: string;
	/** Mirror removals: tracks that leave the scope are removed from the playlist. */
	removeUnmarked: boolean;
	/** Add new tracks to the top of the playlist instead of the end. */
	appendTop: boolean;
	/** On a mark/cue/loop edit, remove + re-add a track already in the playlist so its date added updates. */
	bumpOnMark: boolean;
}

export interface PlaylistEntryLike {
	/** Track id. */
	trackId: string;
	/** Playlist entry id (`itemUuid`), used to remove that entry. */
	itemId: string;
}

export const DEFAULT_LINKED_PLAYLIST_TITLE = "Marked Tracks";

/** Stable key for a link's scope: "all" or "view:<id>". */
export function scopeKey(viewId?: string): string {
	return viewId === undefined ? "all" : `view:${viewId}`;
}

export function linkScopeKey(link: PlaylistLink): string {
	return scopeKey(link.viewId);
}

/** Tolerate missing/junk stored links; one link per scope and one scope per playlist. */
export function normalizeLinks(raw: unknown): PlaylistLink[] {
	if (!Array.isArray(raw)) return [];
	const out: PlaylistLink[] = [];
	const scopes = new Set<string>();
	const uuids = new Set<string>();
	for (const item of raw) {
		if (item === null || typeof item !== "object") continue;
		const rec = item as Record<string, unknown>;
		const uuid = typeof rec.uuid === "string" ? rec.uuid.trim() : "";
		if (uuid === "") continue;
		const viewId = typeof rec.viewId === "string" && rec.viewId.trim() !== "" ? rec.viewId.trim() : undefined;
		const key = scopeKey(viewId);
		if (scopes.has(key) || uuids.has(uuid)) continue;
		scopes.add(key);
		uuids.add(uuid);
		const title = typeof rec.title === "string" && rec.title.trim() !== "" ? rec.title.trim() : "Untitled playlist";
		out.push({
			...(viewId !== undefined ? { viewId } : {}),
			uuid,
			title,
			removeUnmarked: rec.removeUnmarked !== false,
			appendTop: rec.appendTop === true,
			bumpOnMark: rec.bumpOnMark === true,
		});
	}
	return out;
}

export function findLink(links: readonly PlaylistLink[], viewId?: string): PlaylistLink | undefined {
	const key = scopeKey(viewId);
	return links.find((link) => linkScopeKey(link) === key);
}

/** Replace the link for `link`'s scope (and any other scope already using that playlist). */
export function upsertLink(links: readonly PlaylistLink[], link: PlaylistLink): PlaylistLink[] {
	const key = linkScopeKey(link);
	return [...links.filter((existing) => linkScopeKey(existing) !== key && existing.uuid !== link.uuid), link];
}

export function removeLink(links: readonly PlaylistLink[], viewId?: string): PlaylistLink[] {
	const key = scopeKey(viewId);
	return links.filter((link) => linkScopeKey(link) !== key);
}

/** Track ids from `candidates` that are not in `existing`, deduped in candidate order. */
export function missingTrackIds(existing: readonly string[], candidates: readonly string[]): string[] {
	const have = new Set(existing.map(String));
	const out: string[] = [];
	for (const candidate of candidates) {
		const id = String(candidate);
		if (id === "" || have.has(id)) continue;
		have.add(id);
		out.push(id);
	}
	return out;
}

/** Playlist entries whose track is no longer in the scope (mirror-removal candidates). */
export function entriesToRemove(existing: readonly PlaylistEntryLike[], scopeIds: readonly string[]): PlaylistEntryLike[] {
	const keep = new Set(scopeIds.map(String));
	return existing.filter((entry) => !keep.has(String(entry.trackId)));
}

/** Default name for a newly linked playlist: the view's name, or "Marked Tracks" for the crate. */
export function suggestedPlaylistTitle(viewName?: string): string {
	const name = viewName?.trim() ?? "";
	return name === "" ? DEFAULT_LINKED_PLAYLIST_TITLE : name;
}

/** Existing playlist with that title (case-insensitive), so "create" reuses instead of duplicating. */
export function findPlaylistByTitle<T extends { title: string }>(playlists: readonly T[], title: string): T | undefined {
	const wanted = title.trim().toLowerCase();
	if (wanted === "") return undefined;
	return playlists.find((playlist) => playlist.title.trim().toLowerCase() === wanted);
}
