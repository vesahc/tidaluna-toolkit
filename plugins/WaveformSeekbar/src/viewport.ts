/**
 * Horizontal zoom window over the rail.
 *
 * A viewport is a slice of the track (fractions 0..1) that fills the waveform width, so a
 * zoomed rail gives each second more pixels and cues can be dropped more precisely. All
 * geometry helpers are pure so they can be tested without a canvas.
 */

export interface Viewport {
	/** First track fraction shown at the left edge, 0..1. */
	start: number;
	/** Track fraction shown at the right edge, 0..1. */
	end: number;
}

export const FULL_VIEWPORT: Viewport = { start: 0, end: 1 };

/** Closest zoom: the view never gets narrower than this fraction of the track (50x on a full track). */
export const MIN_VIEW_SPAN = 0.02;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Six decimals is ~3 ms on a 4 minute track: plenty for geometry, and keeps float noise out. */
const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** True when the viewport shows less than the whole track. */
export function isZoomed(view: Viewport): boolean {
	return view.start > 0 || view.end < 1;
}

/** Clamp a viewport to the track and to the minimum span, keeping it inside 0..1. */
export function normalizeViewport(start: number, end: number, minSpan: number = MIN_VIEW_SPAN): Viewport {
	const safeStart = Number.isFinite(start) ? round(start) : 0;
	const safeEnd = Number.isFinite(end) ? round(end) : 1;
	let span = round(clamp(safeEnd - safeStart, minSpan, 1));
	if (span >= 1) return { ...FULL_VIEWPORT };
	const s = round(clamp(safeStart, 0, 1 - span));
	return { start: s, end: round(s + span) };
}

/**
 * Zoom by `factor` (>1 zooms in, <1 zooms out) keeping `focusFrac` at its current on-screen
 * position. When the window hits a track edge it stops there rather than sliding away.
 */
export function zoomViewport(view: Viewport, focusFrac: number, factor: number, minSpan: number = MIN_VIEW_SPAN): Viewport {
	const current = normalizeViewport(view.start, view.end, minSpan);
	const currentSpan = current.end - current.start;
	if (!Number.isFinite(factor) || factor <= 0) return current;
	const nextSpan = clamp(currentSpan / factor, minSpan, 1);
	if (nextSpan === 1) return { ...FULL_VIEWPORT };
	const focus = clamp(focusFrac, 0, 1);
	// Keep the focus at the same relative position inside the window: start' = focus - offset*span'/span
	const offset = clamp((focus - current.start) / currentSpan, 0, 1);
	const start = focus - offset * nextSpan;
	return normalizeViewport(start, start + nextSpan, minSpan);
}

/** Slide the window by `deltaFrac` track fractions, keeping its span and staying in the track. */
export function panViewport(view: Viewport, deltaFrac: number): Viewport {
	const span = clamp(view.end - view.start, MIN_VIEW_SPAN, 1);
	if (span >= 1 || !Number.isFinite(deltaFrac)) return view;
	const start = round(clamp(view.start + deltaFrac, 0, 1 - span));
	return { start, end: round(start + span) };
}

/**
 * Keep the playhead in view while zoomed: no-op while it is inside the window, otherwise
 * scroll a page so it lands 10% from the edge it crossed. Outside a zoomed view it returns
 * the viewport unchanged.
 */
export function followViewport(view: Viewport, frac: number): Viewport {
	if (!isZoomed(view) || !Number.isFinite(frac)) return view;
	const span = view.end - view.start;
	if (frac >= view.start && frac <= view.end) return view;
	if (frac > view.end) return normalizeViewport(frac - span * 0.1, frac - span * 0.1 + span);
	return normalizeViewport(frac - span * 0.9, frac - span * 0.9 + span);
}

/** Centre a window of `span` on `frac`, clamped to the track. */
export function centerViewport(frac: number, span: number, minSpan: number = MIN_VIEW_SPAN): Viewport {
	const safeSpan = clamp(span, minSpan, 1);
	const start = round(clamp(frac - safeSpan / 2, 0, 1 - safeSpan));
	return { start, end: round(start + safeSpan) };
}

/** Screen fraction (0..1 across the rail) of a track fraction; may fall outside 0..1 when panned. */
export function viewFrac(view: Viewport, frac: number): number {
	const span = view.end - view.start;
	if (span <= 0) return 0;
	return (frac - view.start) / span;
}

/** Track fraction for a screen fraction (0..1 across the rail), clamped to the track. */
export function trackFrac(view: Viewport, screenFrac: number): number {
	const span = view.end - view.start;
	return clamp(view.start + clamp(screenFrac, 0, 1) * span, 0, 1);
}

/** Zoom factor relative to the whole track, e.g. 4 for a quarter-track window. */
export function zoomFactor(view: Viewport): number {
	const span = view.end - view.start;
	return span > 0 ? 1 / span : 1;
}

/**
 * Index of the marker/hot-cue glyph nearest `frac` (a TRACK fraction) on a rail showing `view`,
 * within `tolerancePx`; undefined when the mark is outside the window or farther than that.
 * Glyph `frac`s are track fractions, so they are projected through the viewport before comparing
 * with the pointer's on-screen position — the same space the rail is painted in.
 */
export function markerAtTrackFrac(
	glyphs: readonly { frac: number }[],
	frac: number,
	view: Viewport,
	width: number,
	tolerancePx: number,
): number | undefined {
	if (width <= 0) return undefined;
	const screen = viewFrac(view, frac);
	if (screen < 0 || screen > 1) return undefined;
	const x = screen * width;
	let best: number | undefined;
	let bestDistance = Infinity;
	for (let i = 0; i < glyphs.length; i++) {
		const distance = Math.abs(viewFrac(view, glyphs[i]!.frac) * width - x);
		if (distance <= tolerancePx && distance < bestDistance) {
			best = i;
			bestDistance = distance;
		}
	}
	return best;
}

/** Slice of bucket values (0..1 across the track) visible in the viewport, at least one bucket. */
export function visibleBuckets(peaks: readonly number[], view: Viewport): number[] {
	const n = peaks.length;
	if (n === 0) return [];
	const a = clamp(Math.floor(view.start * n), 0, n - 1);
	const b = clamp(Math.ceil(view.end * n), a + 1, n);
	return peaks.slice(a, b);
}
