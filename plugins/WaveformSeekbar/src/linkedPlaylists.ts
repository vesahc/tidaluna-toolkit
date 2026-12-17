/**
 * Linked playlist sync: keeps the chosen TIDAL playlist(s) in step with the Marked tracks crate
 * and saved views. Edits are debounced and serialised; every pass reads the playlist fresh so
 * tracks already in it are never re-added, and removals only touch tracks that left the scope.
 */
import { Tracer } from "@luna/core";

import { buildMarkedRows, filterMarkedRows, sortMarkedRows, type TrackMarks, type TrackMeta } from "./cues";
import { linksStore } from "./linksStore";
import { metaStore, marksStore, viewsStore } from "./marksStore";
import { addTracksToPlaylist, createPlaylistWithTracks, deletePlaylist, listUserPlaylists, playlistEntries, removeTracksFromPlaylist } from "./playlists";
import {
	entriesToRemove,
	findLink,
	findPlaylistByTitle,
	missingTrackIds,
	normalizeLinks,
	removeLink,
	upsertLink,
	type PlaylistLink,
} from "./playlistLinks";
import { normalizeViews, type SavedView } from "./views";

const { trace } = Tracer("[WaveformSeekbar]");

export interface LinkedPlaylistsStatus {
	text: string;
	error?: boolean;
}

let status: LinkedPlaylistsStatus | undefined;
/** Track ids currently in each linked playlist, as last read/updated by a sync pass. */
const membership = new Map<string, Set<string>>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let chain: Promise<void> = Promise.resolve();
/** Track ids edited by the user since the last queued sync (candidates for date-added refreshes). */
const touched = new Set<string>();

function notify(): void {
	for (const listener of [...listeners]) listener();
}

export function subscribeLinkedPlaylists(listener: () => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

export function getLinks(): PlaylistLink[] {
	return normalizeLinks(linksStore.links);
}

export function getLinkedStatus(): LinkedPlaylistsStatus | undefined {
	return status;
}

/** Track ids currently in `uuid`'s playlist, or undefined until a sync has read it. */
export function linkedMembership(uuid: string): ReadonlySet<string> | undefined {
	return membership.get(uuid);
}

/** Track ids that belong to a link's scope right now (undefined when a linked view was deleted). */
export function scopeIdsFor(viewId?: string): ReadonlySet<string> | undefined {
	const ids = scopeTrackIds(marksStore.tracks, metaStore.tracks, viewsStore.views, viewId);
	return ids === undefined ? undefined : new Set(ids);
}

/** Queue a debounced reconcile pass; a no-op while nothing is linked. `trackIds` are the tracks just edited. */
export function scheduleLinkedSync(delay = 600, trackIds?: Iterable<string>): void {
	if (trackIds !== undefined) for (const id of trackIds) touched.add(String(id));
	if (getLinks().length === 0) return;
	if (timer !== undefined) clearTimeout(timer);
	timer = setTimeout(() => {
		timer = undefined;
		enqueue(false);
	}, delay);
}

/** Reconcile now (the Sync now action). */
export function syncLinkedPlaylists(): Promise<void> {
	if (timer !== undefined) {
		clearTimeout(timer);
		timer = undefined;
	}
	return enqueue(true);
}

function takeTouched(): ReadonlySet<string> {
	const snapshot = new Set(touched);
	touched.clear();
	return snapshot;
}

function enqueue(announce: boolean): Promise<void> {
	const edited = takeTouched();
	chain = chain
		.then(() => syncAllLinks(announce, edited))
		.catch((err: unknown) => {
			trace.warn.withContext("linkedPlaylists")(err);
			status = { text: `Linked playlist: ${errorText(err)}`, error: true };
			notify();
		});
	return chain;
}

async function syncAllLinks(announce: boolean, edited: ReadonlySet<string>): Promise<void> {
	const links = getLinks();
	if (links.length === 0) {
		if (status !== undefined) {
			status = undefined;
			notify();
		}
		return;
	}
	const changes: string[] = [];
	const failures: string[] = [];
	for (const link of links) {
		try {
			const result = await syncOneLink(link, edited);
			if (result.added > 0 || result.removed > 0 || result.refreshed > 0) {
				const bits: string[] = [];
				if (result.added > 0) bits.push(`+${result.added} added`);
				if (result.removed > 0) bits.push(`−${result.removed} removed`);
				if (result.refreshed > 0) bits.push(`↻${result.refreshed} date refreshed`);
				changes.push(`“${link.title}”: ${bits.join(", ")}`);
			}
			if (result.failed.length > 0) {
				const titles = result.failed
					.slice(0, 3)
					.map((id) => metaStore.tracks[id]?.title || `track ${id}`)
					.join(", ");
				const more = result.failed.length > 3 ? `, +${result.failed.length - 3} more` : "";
				failures.push(`${result.failed.length} track${result.failed.length === 1 ? "" : "s"} couldn't be added to “${link.title}” (unavailable?): ${titles}${more}`);
			}
		} catch (err) {
			trace.warn.withContext("linkedPlaylists")(err);
			failures.push(`“${link.title}”: ${errorText(err)}`);
		}
	}
	if (failures.length > 0) {
		status = { text: `Linked playlist: ${[...changes, ...failures].join("; ")}`, error: true };
	} else if (changes.length > 0) {
		status = { text: `Linked playlist: ${changes.join("; ")}.` };
	} else if (announce) {
		const names = links.map((link) => `“${link.title}”`).join(", ");
		status = { text: `Linked playlist${links.length === 1 ? "" : "s"} ${names} up to date.` };
	} else if (status?.error) {
		status = undefined;
	}
	notify();
}

async function syncOneLink(link: PlaylistLink, edited: ReadonlySet<string>): Promise<{ added: number; removed: number; refreshed: number; failed: string[] }> {
	const scope = scopeTrackIds(marksStore.tracks, metaStore.tracks, viewsStore.views, link.viewId);
	// The linked view was deleted: leave its playlist as it is (copy the current entries for badges)
	const entries = await playlistEntries(link.uuid);
	if (scope === undefined) {
		membership.set(link.uuid, new Set(entries.map((entry) => entry.trackId)));
		return { added: 0, removed: 0, refreshed: 0, failed: [] };
	}
	let current = entries;
	let removed = 0;
	if (link.removeUnmarked) {
		const drop = entriesToRemove(entries, scope);
		if (drop.length > 0) {
			await removeTracksFromPlaylist(link.uuid, drop);
			const dropped = new Set(drop.map((entry) => entry.itemId));
			current = entries.filter((entry) => !dropped.has(entry.itemId));
			removed = drop.length;
		}
	}
	// Date-added refresh: remove the existing entry of tracks just marked so the add below stamps today
	let refreshed = 0;
	const bumped = new Set<string>();
	if (link.bumpOnMark) {
		const scopeIds = new Set(scope);
		const bumpIds = new Set([...edited].filter((id) => scopeIds.has(id)));
		const bumpEntries = current.filter((entry) => bumpIds.has(entry.trackId));
		if (bumpEntries.length > 0) {
			await removeTracksFromPlaylist(link.uuid, bumpEntries);
			const bumpedEntries = new Set(bumpEntries.map((entry) => entry.itemId));
			for (const entry of bumpEntries) bumped.add(entry.trackId);
			current = current.filter((entry) => !bumpedEntries.has(entry.itemId));
			refreshed = bumped.size;
		}
	}
	const toAdd = missingTrackIds(
		current.map((entry) => entry.trackId),
		scope,
	);
	const { added, failed } = toAdd.length > 0 ? await addResilient(link.uuid, toAdd, link.appendTop ? current[0]?.itemId : undefined) : { added: [], failed: [] };
	const next = new Set(current.map((entry) => entry.trackId));
	for (const id of added) next.add(id);
	membership.set(link.uuid, next);
	return { added: added.filter((id) => !bumped.has(id)).length, removed, refreshed, failed };
}

/** Add tracks; if the batch is rejected (e.g. one unavailable track), retry one by one and report the failures. */
async function addResilient(uuid: string, ids: string[], positionBefore: string | undefined): Promise<{ added: string[]; failed: string[] }> {
	try {
		await addTracksToPlaylist(uuid, ids, positionBefore);
		return { added: ids, failed: [] };
	} catch (err) {
		if (ids.length === 1) {
			trace.warn.withContext("linkedPlaylists")(err);
			return { added: [], failed: ids };
		}
		const added: string[] = [];
		const failed: string[] = [];
		for (const id of ids) {
			try {
				await addTracksToPlaylist(uuid, [id]);
				added.push(id);
			} catch (one) {
				trace.warn.withContext("linkedPlaylists")(one);
				failed.push(id);
			}
		}
		return { added, failed };
	}
}

/** Link (or retarget) a scope to a playlist; existing marked tracks are backfilled right away. */
export function linkPlaylist(
	viewId: string | undefined,
	target: { uuid: string; title: string },
	options?: Partial<Pick<PlaylistLink, "removeUnmarked" | "appendTop" | "bumpOnMark">>,
): void {
	const existing = findLink(getLinks(), viewId);
	const link: PlaylistLink = {
		...(viewId !== undefined ? { viewId } : {}),
		uuid: target.uuid,
		title: target.title,
		removeUnmarked: options?.removeUnmarked ?? existing?.removeUnmarked ?? false,
		appendTop: options?.appendTop ?? existing?.appendTop ?? false,
		bumpOnMark: options?.bumpOnMark ?? existing?.bumpOnMark ?? false,
	};
	linksStore.links = upsertLink(getLinks(), link);
	membership.delete(target.uuid);
	void syncLinkedPlaylists();
	notify();
}

export function updateLinkOptions(viewId: string | undefined, options: Partial<Pick<PlaylistLink, "removeUnmarked" | "appendTop" | "bumpOnMark">>): void {
	const existing = findLink(getLinks(), viewId);
	if (existing === undefined) return;
	linksStore.links = upsertLink(getLinks(), { ...existing, ...options });
	scheduleLinkedSync(0);
	notify();
}

/** What to do with the playlist itself when unlinking. */
export type UnlinkMode = "keep" | "removeTracks" | "deletePlaylist";

/**
 * Stop following the playlist. `keep` leaves it untouched; `removeTracks` removes the tracks
 * that were in this link's scope; `deletePlaylist` deletes the playlist on TIDAL.
 */
export async function unlinkPlaylist(viewId: string | undefined, mode: UnlinkMode = "keep"): Promise<void> {
	const existing = findLink(getLinks(), viewId);
	if (existing === undefined) return;
	const scope = mode === "removeTracks" ? scopeIdsFor(viewId) : undefined;
	linksStore.links = removeLink(getLinks(), viewId);
	membership.delete(existing.uuid);
	if (status !== undefined) status = undefined;
	notify();
	if (mode === "keep") return;
	try {
		if (mode === "removeTracks") {
			const keep = scope ?? new Set<string>();
			const entries = await playlistEntries(existing.uuid);
			const drop = entries.filter((entry) => keep.has(entry.trackId));
			if (drop.length > 0) await removeTracksFromPlaylist(existing.uuid, drop);
		} else {
			await deletePlaylist(existing.uuid);
		}
	} catch (err) {
		trace.warn.withContext("linkedPlaylists")(err);
		status = { text: `Unlink (${mode === "deletePlaylist" ? "delete playlist" : "remove tracks"}): ${errorText(err)}`, error: true };
		notify();
		throw err;
	}
}

/** Link an existing playlist with this title, or create it when none matches. */
export async function linkOrCreatePlaylist(viewId: string | undefined, rawTitle: string): Promise<{ uuid: string; title: string; created: boolean }> {
	const title = rawTitle.trim();
	if (title === "") throw new Error("Give the playlist a name first.");
	const playlists = await listUserPlaylists();
	const found = findPlaylistByTitle(playlists, title);
	if (found !== undefined) {
		linkPlaylist(viewId, { uuid: found.uuid, title: found.title });
		return { uuid: found.uuid, title: found.title, created: false };
	}
	const uuid = await createPlaylistWithTracks(title, []);
	// A playlist the link creates only ever holds scope tracks, so mirror-removal can default on;
	// an existing playlist may hold unrelated tracks, so its link starts with removal off
	const existing = findLink(getLinks(), viewId);
	linkPlaylist(viewId, { uuid, title }, { removeUnmarked: existing?.removeUnmarked ?? true });
	return { uuid, title, created: true };
}

/** Track ids that belong to a link's scope in page order; undefined when a linked view was deleted. */
function scopeTrackIds(marks: Record<string, TrackMarks>, meta: Record<string, TrackMeta>, views: readonly SavedView[], viewId?: string): string[] | undefined {
	const rows = buildMarkedRows(marks, meta);
	if (viewId === undefined) return sortMarkedRows(rows, "edited", "desc").map((row) => row.id);
	const view = normalizeViews(views).find((candidate) => candidate.id === viewId);
	if (view === undefined) return undefined;
	let visible = filterMarkedRows(rows, view.query);
	const pinned = new Set(view.pinned ?? []);
	if (pinned.size > 0) {
		const shown = new Set(visible.map((row) => row.id));
		for (const row of rows) if (pinned.has(row.id) && !shown.has(row.id)) visible = [...visible, row];
	}
	return sortMarkedRows(visible, view.sort, view.direction).map((row) => row.id);
}

function errorText(err: unknown): string {
	return err instanceof Error && err.message !== "" ? err.message : String(err);
}
