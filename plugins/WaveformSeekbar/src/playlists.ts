/**
 * TIDAL playlist writing for the Marked tracks page: list the user's own playlists, create a
 * playlist from track ids, and add track ids to an existing playlist (chunked by TIDAL's limit).
 */
import { Playlist, redux, TidalApi } from "@luna/lib";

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
	const countryCode = session?.countryCode ?? "US";
	const headers = await TidalApi.getAuthHeaders();
	const res = await fetch(`https://desktop.tidal.com/v1/users/${userId}/playlists?countryCode=${countryCode}&limit=100&offset=0`, { headers });
	if (!res.ok) return [];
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

/** Append `trackIds` to an existing playlist, chunked to TIDAL's per-request limit. */
export async function addTracksToPlaylist(uuid: string, trackIds: string[]): Promise<void> {
	const items = trackIds.map((id) => ({ id, type: "tracks" as const }));
	for (let i = 0; i < items.length; i += TidalApi.maxPlaylistItemsPerRequest) {
		await TidalApi.addPlaylistItems(uuid, items.slice(i, i + TidalApi.maxPlaylistItemsPerRequest));
	}
	refreshPlaylist(uuid);
}
