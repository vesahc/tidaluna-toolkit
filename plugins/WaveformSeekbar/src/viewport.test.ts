import assert from "node:assert/strict";
import { test } from "node:test";

import {
	centerViewport,
	followViewport,
	FULL_VIEWPORT,
	isZoomed,
	markerAtTrackFrac,
	MIN_VIEW_SPAN,
	normalizeViewport,
	panViewport,
	trackFrac,
	viewFrac,
	visibleBuckets,
	zoomFactor,
	zoomViewport,
} from "./viewport.ts";

test("FULL_VIEWPORT is not zoomed; anything narrower is", () => {
	assert.equal(isZoomed(FULL_VIEWPORT), false);
	assert.equal(isZoomed({ start: 0, end: 0.5 }), true);
	assert.equal(isZoomed({ start: 0.5, end: 1 }), true);
});

test("normalizeViewport clamps to the track and to the minimum span", () => {
	assert.deepEqual(normalizeViewport(-0.2, 0.4), { start: 0, end: 0.6 });
	assert.deepEqual(normalizeViewport(0.8, 1.4), { start: 0.4, end: 1 });
	assert.deepEqual(normalizeViewport(0.5, 0.500001), { start: 0.5, end: 0.5 + MIN_VIEW_SPAN });
	assert.deepEqual(normalizeViewport(0.2, 1.2), FULL_VIEWPORT);
	assert.deepEqual(normalizeViewport(Number.NaN, Number.NaN), FULL_VIEWPORT);
});

test("zoomViewport keeps the focus at the same screen position", () => {
	const start = { start: 0.25, end: 0.75 };
	const zoomed = zoomViewport(start, 0.5, 2);
	assert.ok(Math.abs(zoomed.end - zoomed.start - 0.25) < 1e-9);
	assert.ok(Math.abs(viewFrac(zoomed, 0.5) - 0.5) < 1e-9);
	// An off-centre focus keeps its relative position too
	const off = zoomViewport(start, 0.6, 2);
	assert.ok(Math.abs(viewFrac(off, 0.6) - 0.7) < 1e-9);
});

test("zoomViewport stops at the track edges instead of sliding off", () => {
	const nearStart = zoomViewport(FULL_VIEWPORT, 0, 4);
	assert.deepEqual(nearStart, { start: 0, end: 0.25 });
	const nearEnd = zoomViewport(FULL_VIEWPORT, 1, 4);
	assert.deepEqual(nearEnd, { start: 0.75, end: 1 });
});

test("zoomViewport caps zoom-in at MIN_VIEW_SPAN and zoom-out at the whole track", () => {
	const deep = zoomViewport(FULL_VIEWPORT, 0.5, 1e9);
	assert.ok(Math.abs(deep.end - deep.start - MIN_VIEW_SPAN) < 1e-9);
	assert.deepEqual(zoomViewport({ start: 0.4, end: 0.6 }, 0.5, 0.01), FULL_VIEWPORT);
	assert.deepEqual(zoomViewport({ start: 0.4, end: 0.6 }, 0.5, 0), { start: 0.4, end: 0.6 });
});

test("zoomFactor reports the magnification", () => {
	assert.equal(zoomFactor(FULL_VIEWPORT), 1);
	assert.equal(zoomFactor({ start: 0.25, end: 0.5 }), 4);
});

test("panViewport slides while keeping span and stays inside the track", () => {
	assert.deepEqual(panViewport({ start: 0.2, end: 0.4 }, 0.1), { start: 0.3, end: 0.5 });
	assert.deepEqual(panViewport({ start: 0.2, end: 0.4 }, -1), { start: 0, end: 0.2 });
	assert.deepEqual(panViewport({ start: 0.8, end: 1 }, 1), { start: 0.8, end: 1 });
	// A full view has nowhere to pan
	assert.deepEqual(panViewport(FULL_VIEWPORT, 0.5), FULL_VIEWPORT);
});

test("followViewport pages the window when the playhead leaves it", () => {
	const view = { start: 0.4, end: 0.6 };
	assert.deepEqual(followViewport(view, 0.5), view);
	const past = followViewport(view, 0.61);
	assert.ok(Math.abs(past.end - past.start - 0.2) < 1e-9);
	assert.ok(past.start <= 0.61 && past.end >= 0.61);
	const before = followViewport(view, 0.39);
	assert.ok(Math.abs(before.end - before.start - 0.2) < 1e-9);
	assert.ok(before.start <= 0.39 && before.end >= 0.39);
	// Never follows while unzoomed
	assert.deepEqual(followViewport(FULL_VIEWPORT, 2), FULL_VIEWPORT);
});

test("centerViewport clamps the window into the track", () => {
	assert.deepEqual(centerViewport(0.5, 0.2), { start: 0.4, end: 0.6 });
	assert.deepEqual(centerViewport(0.05, 0.2), { start: 0, end: 0.2 });
	assert.deepEqual(centerViewport(0.99, 0.2), { start: 0.8, end: 1 });
});

test("viewFrac and trackFrac are inverses inside the viewport and clamp outside", () => {
	const view = { start: 0.25, end: 0.75 };
	assert.equal(viewFrac(view, 0.25), 0);
	assert.equal(viewFrac(view, 0.75), 1);
	assert.equal(viewFrac(view, 0.5), 0.5);
	assert.ok(viewFrac(view, 0.1) < 0);
	assert.equal(trackFrac(view, 0.5), 0.5);
	assert.ok(Math.abs(trackFrac(view, viewFrac(view, 0.6)) - 0.6) < 1e-9);
	assert.equal(trackFrac(view, -1), 0.25);
	assert.equal(trackFrac(view, 2), 0.75);
});

test("markerAtTrackFrac projects glyph track fractions through the zoom window", () => {
	const glyphs = [{ frac: 0.3 }, { frac: 0.5 }];
	// Unzoomed: pointer at 0.5 track is at 0.5 screen
	assert.equal(markerAtTrackFrac(glyphs, 0.5, FULL_VIEWPORT, 1000, 6), 1);
	assert.equal(markerAtTrackFrac(glyphs, 0.5 + 0.004, FULL_VIEWPORT, 1000, 6), 1);
	assert.equal(markerAtTrackFrac(glyphs, 0.5 + 0.02, FULL_VIEWPORT, 1000, 6), undefined);
	// Zoomed to 0.25..0.75, width 1000: glyph 0.3 sits at 100 px, 0.5 at 500 px
	const view = { start: 0.25, end: 0.75 };
	assert.equal(markerAtTrackFrac(glyphs, 0.3, view, 1000, 6), 0);
	assert.equal(markerAtTrackFrac(glyphs, 0.302, view, 1000, 6), 0); // 0.002 track = 4 px in the window
	assert.equal(markerAtTrackFrac(glyphs, 0.304, view, 1000, 6), undefined); // 8 px > 6 px tolerance
	assert.equal(markerAtTrackFrac(glyphs, 0.5, view, 1000, 6), 1);
	// A glyph outside the zoom window is never hit, even at the pointer's track fraction
	assert.equal(markerAtTrackFrac(glyphs, 0.1, view, 1000, 6), undefined);
	// And a glyph inside the window can't be grabbed from a pointer outside it
	assert.equal(markerAtTrackFrac(glyphs, 0.9, view, 1000, 6), undefined);
});

test("visibleBuckets slices the peaks shown in the window", () => {
	const peaks = Array.from({ length: 100 }, (_, i) => i);
	assert.equal(visibleBuckets(peaks, FULL_VIEWPORT).length, 100);
	assert.deepEqual(visibleBuckets(peaks, { start: 0.25, end: 0.5 }), peaks.slice(25, 50));
	assert.deepEqual(visibleBuckets(peaks, { start: 0.999, end: 1 }), [99]);
	assert.deepEqual(visibleBuckets([], FULL_VIEWPORT), []);
});
