/** Vertical extent of an element as reported by getBoundingClientRect. */
export interface VerticalBox {
	top: number;
	height: number;
}

import type { TimePlacement } from "./paint";

/** Extra breathing room (px) choices above the rail for the lifted playback row. */
export const LIFT_BREATHING_OPTIONS = [0, 4, 8, 12, 16] as const;
export type LiftBreathing = (typeof LIFT_BREATHING_OPTIONS)[number];

/**
 * Extra translateY (px, negative = back down) needed to line up `row`'s vertical centre with
 * `target`'s. It is a delta against the row's current lift, so it settles to 0 once aligned and
 * goes negative when a layout change leaves the row too high. Upward moves are capped by the
 * room above the row (`minTop`), so the row never leaves its container.
 */
export function alignLift(row: VerticalBox, target: VerticalBox, minTop: number): number {
	const deficit = Math.round(row.top + row.height / 2 - (target.top + target.height / 2));
	if (deficit <= 0) return deficit;
	return Math.min(deficit, Math.max(0, Math.floor(row.top - minTop)));
}

/** Cap on the extra footer height the plugin adds (px), so a footer that doesn't centre its content can't run away. */
export const MAX_FOOTER_GROWTH = 64;

/** Gap (px) between the footer top and the buttons in the plugin's own footer stack. */
export const STACK_TOP_MARGIN = 2;
/** Gap (px) between the buttons row and the waveform in the plugin's own footer stack. */
export const STACK_MIDDLE_MARGIN = 6;
/** Gap (px) between the rail (label band bottom) and the footer bottom in the plugin's own footer stack. */
export const STACK_BOTTOM_MARGIN = 2;

/**
 * Footer height (px) for the plugin's own vertical stack: top margin, controls row, middle
 * margin, rail (waveform + label band), middle margin. Used when the plugin grows a too-short
 * footer — the waveform takes the height the setting asks for and the margins stay fixed
 * (top / buttons→waveform / bottom), with
 * the rail anchored under the lifted playback buttons instead of on TIDAL's seekbar row. Needs
 * the plugin's own times at the rail band ends because the rail no longer sits on TIDAL's row centre.
 */
export function stackedFooterHeight(controlHeight: number, railTotalHeight: number): number {
	return STACK_TOP_MARGIN + controlHeight + STACK_MIDDLE_MARGIN + railTotalHeight + STACK_BOTTOM_MARGIN;
}

/**
 * Extra px added above the stack when the natural footer is taller than it needs (e.g. genre/date
 * rows): half the leftover, floored, so the spare height splits evenly between top and bottom.
 */
export function stackTopOffset(naturalFooterHeight: number, wantedFooterHeight: number): number {
	return Math.max(0, Math.floor((naturalFooterHeight - wantedFooterHeight) / 2));
}

/**
 * Left edge for a rail extended left of its row: `gap` px past the track-info block, but only when
 * that actually gains `minGain` px over the row's own left edge (otherwise the row is kept).
 */
export function extendLeftEdge(rowLeft: number, infoRight: number, gap: number, minGain = 16): number {
	const edge = infoRight + gap;
	return rowLeft - edge >= minGain ? edge : rowLeft;
}

/** Canvases narrower than this (compact mini player, narrow Now Playing) don't have room for side times. */
export const BESIDE_MIN_WIDTH_PX = 480;

/**
 * Where the rail really draws its times for a canvas of `canvasWidth`. `beside` needs a 48 px
 * gutter on each end, which would swallow a small rail (the compact mini player), so narrow
 * canvases fall back to the time band below the waveform instead.
 */
export function effectiveTimePlacement(chosen: TimePlacement, canvasWidth: number): TimePlacement {
	return chosen === "beside" && canvasWidth < BESIDE_MIN_WIDTH_PX ? "below" : chosen;
}
