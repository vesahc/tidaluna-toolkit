import assert from "node:assert/strict";
import { test } from "node:test";

import {
	DEFAULT_LINKED_PLAYLIST_TITLE,
	entriesToRemove,
	findLink,
	findPlaylistByTitle,
	missingTrackIds,
	normalizeLinks,
	removeLink,
	scopeKey,
	suggestedPlaylistTitle,
	upsertLink,
} from "./playlistLinks.ts";

test("normalizeLinks keeps valid links, dedupes scopes and playlists, fills defaults", () => {
	const links = normalizeLinks([
		{ uuid: "a", title: "One" },
		{ uuid: "a", title: "Dup uuid" },
		{ uuid: "b", title: "  ", viewId: "v1", removeUnmarked: false, appendTop: true, bumpOnMark: true },
		{ uuid: "c", viewId: "v1", title: "Dup scope" },
		{ uuid: 5, title: "bad" },
		null,
	]);
	assert.deepEqual(links, [
		{ uuid: "a", title: "One", removeUnmarked: true, appendTop: false, bumpOnMark: false },
		{ uuid: "b", title: "Untitled playlist", viewId: "v1", removeUnmarked: false, appendTop: true, bumpOnMark: true },
	]);
	assert.deepEqual(normalizeLinks("junk"), []);
});

test("findLink / upsertLink / removeLink work by scope and keep playlists unique", () => {
	const all = { uuid: "a", title: "All", removeUnmarked: true, appendTop: false, bumpOnMark: false };
	const view = { uuid: "b", title: "Drums", viewId: "v1", removeUnmarked: true, appendTop: false, bumpOnMark: false };
	let links = [all];
	assert.equal(findLink(links, undefined)?.uuid, "a");
	assert.equal(findLink(links, "v1"), undefined);
	assert.equal(scopeKey(undefined), "all");
	assert.equal(scopeKey("v1"), "view:v1");
	links = upsertLink(links, view);
	assert.equal(links.length, 2);
	// Linking the same playlist to another scope moves it
	links = upsertLink(links, { ...view, uuid: "a" });
	assert.deepEqual(links.map((l) => l.uuid), ["a"]);
	assert.equal(links[0]!.viewId, "v1");
	// Replacing keeps the scope
	links = upsertLink(links, { ...view, uuid: "c" });
	assert.equal(findLink(links, "v1")?.uuid, "c");
	links = removeLink(links, "v1");
	assert.equal(links.length, 0);
});

test("missingTrackIds adds only absent tracks once, in candidate order", () => {
	assert.deepEqual(missingTrackIds(["1", "2"], ["2", "3", "3", "1", "4"]), ["3", "4"]);
	assert.deepEqual(missingTrackIds([], ["7", "7"]), ["7"]);
	assert.deepEqual(missingTrackIds(["1"], []), []);
});

test("entriesToRemove drops entries whose track left the scope", () => {
	const entries = [
		{ trackId: "1", itemId: "e1" },
		{ trackId: "2", itemId: "e2" },
		{ trackId: "3", itemId: "e3" },
	];
	assert.deepEqual(entriesToRemove(entries, ["1", "3"]), [{ trackId: "2", itemId: "e2" }]);
	assert.deepEqual(entriesToRemove(entries, ["1", "2", "3"]), []);
});

test("titles default to the view name or Marked Tracks, and existing playlists are reused", () => {
	assert.equal(suggestedPlaylistTitle(undefined), DEFAULT_LINKED_PLAYLIST_TITLE);
	assert.equal(suggestedPlaylistTitle("  "), "Marked Tracks");
	assert.equal(suggestedPlaylistTitle("Drums"), "Drums");
	const playlists = [
		{ uuid: "1", title: "Drums" },
		{ uuid: "2", title: "Marked tracks" },
	];
	assert.equal(findPlaylistByTitle(playlists, "marked TRACKS")?.uuid, "2");
	assert.equal(findPlaylistByTitle(playlists, "nope"), undefined);
	assert.equal(findPlaylistByTitle(playlists, "  "), undefined);
});
