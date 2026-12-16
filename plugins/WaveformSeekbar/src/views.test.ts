import assert from "node:assert/strict";
import { test } from "node:test";

import { addView, isPinned, newViewId, normalizeViews, pinTrack, removeView, viewName } from "./views.ts";

test("normalizeViews drops bad entries and fills defaults", () => {
	assert.deepEqual(normalizeViews(undefined), []);
	assert.deepEqual(normalizeViews("nope"), []);
	assert.deepEqual(
		normalizeViews([
			{ id: "v1", name: "  Funk  ", query: "genre:funk", sort: "bpm", direction: "desc" },
			{ id: "v2", name: "Defaults", query: 5, sort: "bogus", direction: "sideways" },
			{ id: "v3", name: "Dates", query: "", sort: "added" },
			{ id: "v4", name: "   ", query: "x" },
			{ id: "v1", name: "Duplicate", query: "" },
			{ id: "", name: "No id", query: "" },
			null,
		]),
		[
			{ id: "v1", name: "Funk", query: "genre:funk", sort: "bpm", direction: "desc" },
			{ id: "v2", name: "Defaults", query: "", sort: "title", direction: "asc" },
			{ id: "v3", name: "Dates", query: "", sort: "added", direction: "desc" },
		],
	);
});

test("newViewId picks the next unused view-N id", () => {
	assert.equal(newViewId([]), "view-1");
	assert.equal(
		newViewId([
			{ id: "view-1", name: "a", query: "", sort: "title", direction: "asc" },
			{ id: "view-3", name: "c", query: "", sort: "title", direction: "asc" },
		]),
		"view-2",
	);
});

test("addView replaces the same id and removeView drops one", () => {
	const base = [
		{ id: "view-1", name: "One", query: "genre:funk", sort: "title" as const, direction: "asc" as const },
		{ id: "view-2", name: "Two", query: "", sort: "bpm" as const, direction: "asc" as const },
	];
	const updated = addView(base, { id: "view-1", name: "One edited", query: "key:8A", sort: "title", direction: "asc" });
	assert.deepEqual(
		updated.map((v) => [v.id, v.name, v.query]),
		[
			["view-2", "Two", ""],
			["view-1", "One edited", "key:8A"],
		],
	);
	assert.deepEqual(
		removeView(updated, "view-2").map((v) => v.id),
		["view-1"],
	);
	assert.equal(removeView(updated, "nope"), updated);
});

test("viewName falls back to the filter text or a default", () => {
	assert.equal(viewName("  Drums  ", "genre:funk"), "Drums");
	assert.equal(viewName("", "  genre:funk  "), "genre:funk");
	assert.equal(viewName("   ", "   "), "All marked tracks");
	assert.equal(viewName("x".repeat(100), "").length, 60);
});

test("views carry pinned track ids and pinTrack toggles them", () => {
	const views = normalizeViews([
		{ id: "v1", name: "Funk", query: "genre:funk", sort: "title", direction: "asc", pinned: ["10", "10", "", 5] },
		{ id: "v2", name: "Plain", query: "", sort: "title", direction: "asc" },
	]);
	assert.deepEqual(views[0]!.pinned, ["10"]);
	assert.equal(views[1]!.pinned, undefined);
	assert.equal(isPinned(views[0]!, "10"), true);
	assert.equal(isPinned(views[1]!, "10"), false);
	const pinned = pinTrack(views, "v2", "20");
	assert.deepEqual(pinned[1]!.pinned, ["20"]);
	assert.equal(pinTrack(pinned, "v2", "20"), pinned, "already pinned is a no-op");
	const unpinned = pinTrack(pinned, "v2", "20", false);
	assert.equal(unpinned[1]!.pinned, undefined);
	assert.equal(pinTrack(views, "missing", "20"), views, "unknown view is a no-op");
	assert.equal(pinTrack(views, "v1", "10"), views);
});
