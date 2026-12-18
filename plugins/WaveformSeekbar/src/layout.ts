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

/**
 * Change in footer height (px) needed so the controls row can lift by `target` px and the rail
 * fits inside the footer, given the `headroom` above the controls and the `overflow` below the
 * rail (signed: negative when there is slack) measured in the footer's current state. TIDAL pins
 * its footer to the bottom and centres its rows, so every 2 px of height moves the rows up 1 px
 * and the footer top up 2 px. The result is signed: negative means the footer can shrink back.
 */
export function footerGrowthFor(headroom: number, overflow: number, target: number): number {
	return 2 * Math.max(target - headroom, overflow);
}

/**
 * Left edge for a rail extended left of its row: `gap` px past the track-info block, but only when
 * that actually gains `minGain` px over the row's own left edge (otherwise the row is kept).
 */
export function extendLeftEdge(rowLeft: number, infoRight: number, gap: number, minGain = 16): number {
	const edge = infoRight + gap;
	return rowLeft - edge >= minGain ? edge : rowLeft;
}
