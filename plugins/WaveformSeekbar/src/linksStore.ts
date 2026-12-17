/**
 * Luna plugin storage for linked playlists: which TIDAL playlist follows the Marked tracks crate
 * (or one saved view). Kept apart from marks/settings so syncing one field doesn't rewrite them.
 */
import { ReactiveStore } from "@luna/core";

import type { PlaylistLink } from "./playlistLinks";

export interface LinksStore {
	links: PlaylistLink[];
}

export const linksStore = await ReactiveStore.getPluginStorage<LinksStore>("WaveformSeekbar.links", { links: [] });
