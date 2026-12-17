/**
 * TIDAL playlist writing for the Marked tracks page: list the user's own playlists, create a
 * playlist from track ids, add/remove track ids in an existing playlist (chunked by TIDAL's limit).
 */
import { Playlist, redux, TidalApi } from "@luna/lib";

import type { PlaylistEntryLike } from "./playlistLinks";

export interface UserPlaylist {
	uuid: string;
	title: string;
	trackCount?: number;
}

/** The signed-in user's playlists, newest first as TIDAL returns them; empty on failure. */
export async function listUserPlaylists(): Promise<UserPlaylist[]> {
	const session = redux.store.getState().session;
	const userId = session?.userId;
	if (userId === undefined) return [];
	const headers = await TidalApi.getAuthHeaders();
	const url = `https://desktop.tidal.com/v1/users/${userId}/playlists?${TidalApi.queryArgs()}&limit=100&offset=0`;
	let res: Response | undefined;
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			res = await fetch(url, { headers });
			break;
		} catch (err) {
			if (attempt === 1) throw err;
		}
	}
	if (res === undefined || !res.ok) return [];
	const body = (await res.json()) as { items?: { uuid?: unknown; title?: unknown; numberOfTracks?: unknown }[] };
	const out: UserPlaylist[] = [];
	for (const item of body.items ?? []) {
		if (typeof item.uuid !== "string" || item.uuid === "") continue;
		const title = typeof item.title === "string" && item.title.trim() !== "" ? item.title.trim() : "Untitled playlist";
		const trackCount = typeof item.numberOfTracks === "number" ? item.numberOfTracks : undefined;
		out.push({ uuid: item.uuid, title, ...(trackCount !== undefined ? { trackCount } : {}) });
	}
	return out;
}

/** Same cache refreshes TIDAL does after changing a playlist, so its UI shows the new tracks. */
function refreshPlaylist(uuid: string) {
	try {
		redux.store.dispatch({ type: "etag/REMOVE_PLAYLIST_ETAG", payload: { playlistId: uuid } } as never);
		redux.store.dispatch({ type: "content/INVALIDATE_TRACK_LIST", payload: { key: `playlists/${uuid}` } } as never);
		redux.store.dispatch({ type: "tidalOpenPlatformApi/invalidateTags", payload: ["playlists"] } as never);
	} catch {
		// Cache invalidation is best-effort; the playlist still changed on TIDAL
	}
}

/** Create an unlisted playlist owned by the user and fill it with `trackIds` in order. */
export async function createPlaylistWithTracks(name: string, trackIds: string[]): Promise<string> {
	const playlist = await Playlist.create(name, { mediaItems: trackIds.map((id) => ({ id, contentType: "track" as const })) });
	if (playlist === undefined) throw new Error("TIDAL did not return the new playlist");
	return String(playlist.uuid);
}

/**
 * A playlist's entries in order, read fresh: track id plus the entry id needed to remove it.
 * The server caches this list by URL, so a unique query string gets the current one.
 */
export async function playlistEntries(uuid: string): Promise<PlaylistEntryLike[]> {
	const url = `https://desktop.tidal.com/v1/playlists/${uuid}/items?${TidalApi.queryArgs()}&limit=-1&_=${Date.now()}`;
	const res = await fetch(url, { headers: await TidalApi.getAuthHeaders() });
	if (!res.ok) throw new Error(`Playlist items: ${res.status} ${res.statusText}`);
	const body = (await res.json()) as { items?: { item?: { id?: unknown; itemUuid?: unknown } }[] };
	const out: PlaylistEntryLike[] = [];
	for (const entry of body.items ?? []) {
		const item = entry?.item;
		if (item === undefined || item === null) continue;
		const trackId = typeof item.id === "number" || typeof item.id === "string" ? String(item.id) : "";
		if (trackId === "") continue;
		const itemId = typeof item.itemUuid === "string" && item.itemUuid !== "" ? item.itemUuid : trackId;
		out.push({ trackId, itemId });
	}
	return out;
}

/** Append `trackIds` to an existing playlist, chunked to TIDAL's per-request limit. `positionBefore` inserts at the top (chunks reversed so order holds). */
export async function addTracksToPlaylist(uuid: string, trackIds: string[], positionBefore?: string): Promise<void> {
	const items = trackIds.map((id) => ({ id, type: "tracks" as const }));
	const chunks: { id: string; type: "tracks" }[][] = [];
	for (let i = 0; i < items.length; i += TidalApi.maxPlaylistItemsPerRequest) chunks.push(items.slice(i, i + TidalApi.maxPlaylistItemsPerRequest));
	if (positionBefore !== undefined) chunks.reverse();
	for (const chunk of chunks) await TidalApi.addPlaylistItems(uuid, chunk, positionBefore);
	refreshPlaylist(uuid);
}

/** Delete one of the user's playlists through TIDAL's OpenAPI. */
export async function deletePlaylist(uuid: string): Promise<void> {
	const { response } = await TidalApi.openApi.DELETE("/playlists/{id}", { params: { path: { id: String(uuid) } } });
	if (!response.ok) throw new Error(`Delete playlist: ${response.status} ${response.statusText}`);
	try {
		redux.actions["folders/LOAD_FOLDER_ITEMS"]({ context: "page", reset: true });
	} catch {
		// Refresh is best-effort; the playlist is gone on TIDAL
	}
	refreshPlaylist(uuid);
}

/** Remove entries from a playlist, chunked to TIDAL's per-request limit. */
export async function removeTracksFromPlaylist(uuid: string, entries: readonly PlaylistEntryLike[]): Promise<void> {
	const items = entries.map((entry) => ({ id: entry.trackId, type: "tracks" as const, meta: { itemId: entry.itemId } }));
	for (let i = 0; i < items.length; i += TidalApi.maxPlaylistItemsPerRequest) {
		await TidalApi.removePlaylistItems(uuid, items.slice(i, i + TidalApi.maxPlaylistItemsPerRequest));
	}
	refreshPlaylist(uuid);
}
