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
 * Footer growth target (px) for the current state: `current` growth corrected by `overflow`
 * (the rail's signed overhang past the footer bottom — negative when the rail already fits),
 * never below 0. Then 2 px per px of extra lift above the rail, but only for a footer the plugin
 * had to grow to fit the rail: a footer that is already tall enough (e.g. extended by other
 * plugins' rows) is left at its natural height and the lift just moves the controls within it.
 * Lift 0 ("none") never grows the footer — TIDAL's own footer, with no extra lift.
 * TIDAL pins its footer to the bottom and centres its rows, so 2 px of height moves the rows up
 * 1 px and the footer top up 2 px.
 */
export function footerGrowthTarget(current: number, overflow: number, lift: number): number {
	if (lift <= 0) return 0;
	const fit = Math.max(0, current + 2 * overflow);
	if (fit === 0) return 0;
	return Math.min(MAX_FOOTER_GROWTH, fit + 2 * lift);
}

/**
 * Left edge for a rail extended left of its row: `gap` px past the track-info block, but only when
 * that actually gains `minGain` px over the row's own left edge (otherwise the row is kept).
 */
export function extendLeftEdge(rowLeft: number, infoRight: number, gap: number, minGain = 16): number {
	const edge = infoRight + gap;
	return rowLeft - edge >= minGain ? edge : rowLeft;
}
