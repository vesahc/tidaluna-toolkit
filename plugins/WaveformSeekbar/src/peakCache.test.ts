import assert from "node:assert/strict";
import { test } from "node:test";

import { peakCacheStats, peakIdsToClear, peakOrder, putPeak, type PeaksMap } from "./peakCache.ts";

function cache(ids: string[]): PeaksMap {
	const tracks: PeaksMap = {};
	for (const id of ids) tracks[id] = `p-${id}`;
	return tracks;
}

test("peakCacheStats counts marked and unmarked cached entries", () => {
	const stats = peakCacheStats(cache(["1", "2", "3"]), new Set(["2", "99"]));
	assert.deepEqual(stats, { total: 3, marked: 1, unmarked: 2 });
});

test("putPeak evicts the oldest unmarked entries first", () => {
	const result = putPeak(cache(["a", "b", "c"]), ["a", "b", "c"], "d", "p-d", 3, new Set());
	assert.deepEqual(result.evicted, ["a"]);
	assert.deepEqual(Object.keys(result.tracks).sort(), ["b", "c", "d"]);
	assert.deepEqual(result.order, ["b", "c", "d"]);
});

test("putPeak never evicts a marked track, even when it is the oldest", () => {
	const result = putPeak(cache(["a", "b", "c"]), ["a", "b", "c"], "d", "p-d", 3, new Set(["a"]));
	assert.deepEqual(result.evicted, ["b"]);
	assert.equal(result.tracks.a, "p-a");
	assert.equal(result.tracks.b, undefined);
	assert.deepEqual(result.order, ["a", "c", "d"]);
});

test("putPeak lets the cache exceed the limit when every old entry is marked", () => {
	const result = putPeak(cache(["a", "b"]), ["a", "b"], "c", "p-c", 2, new Set(["a", "b"]));
	assert.deepEqual(result.evicted, []);
	assert.deepEqual(Object.keys(result.tracks).sort(), ["a", "b", "c"]);
});

test("putPeak refreshing an existing track moves it to newest without evicting", () => {
	const result = putPeak(cache(["a", "b"]), ["a", "b"], "a", "p-a2", 2, new Set());
	assert.deepEqual(result.evicted, []);
	assert.equal(result.tracks.a, "p-a2");
	assert.deepEqual(result.order, ["b", "a"]);
});

test("putPeak works on numeric track ids via an explicit order", () => {
	// Numeric string keys enumerate in ascending id order in JS, so order must win over Object.keys.
	const tracks = cache(["100", "20", "3"]);
	const result = putPeak(tracks, ["3", "100", "20"], "40", "p-40", 3, new Set(["3"]));
	assert.deepEqual(result.evicted, ["100"]);
	assert.equal(result.tracks["3"], "p-3");
	assert.deepEqual(result.order, ["3", "20", "40"]);
});

test("peakOrder appends ids missing from the stored order", () => {
	assert.deepEqual(peakOrder(cache(["a", "b", "c"]), ["c"]), ["c", "a", "b"]);
	assert.deepEqual(peakOrder(cache(["a", "b"]), undefined), ["a", "b"]);
});

test("peakIdsToClear: unmarked scope spares marked tracks, all clears everything", () => {
	const tracks = cache(["a", "b", "c"]);
	const marked = new Set(["a", "c"]);
	assert.deepEqual(peakIdsToClear(tracks, "unmarked", marked), ["b"]);
	assert.deepEqual(peakIdsToClear(tracks, "all", marked), ["a", "b", "c"]);
});
