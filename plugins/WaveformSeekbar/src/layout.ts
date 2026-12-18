/** Vertical extent of an element as reported by getBoundingClientRect. */
export interface VerticalBox {
	top: number;
	height: number;
}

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

/** Vertical gap around each block in the plugin's own footer stack (top margin, button→rail, rail→bottom). */
export const STACK_MARGIN = 2;

/**
 * Footer height (px) for the plugin's own vertical stack: margin, controls row, margin, rail
 * (waveform + label band), margin. Used when the plugin grows a too-short footer — the waveform
 * takes the height the setting asks for and every spacing stays 2 px, with the rail anchored
 * 2 px under the lifted playback buttons instead of on TIDAL's seekbar row. Needs the plugin's
 * own times at the rail band ends because the rail no longer sits on TIDAL's row centre.
 */
export function stackedFooterHeight(controlHeight: number, railTotalHeight: number): number {
	return controlHeight + railTotalHeight + 3 * STACK_MARGIN;
}

/**
 * Left edge for a rail extended left of its row: `gap` px past the track-info block, but only when
 * that actually gains `minGain` px over the row's own left edge (otherwise the row is kept).
 */
export function extendLeftEdge(rowLeft: number, infoRight: number, gap: number, minGain = 16): number {
	const edge = infoRight + gap;
	return rowLeft - edge >= minGain ? edge : rowLeft;
}
