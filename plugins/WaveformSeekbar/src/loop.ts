/**
 * A-B loop rules: place the start mark with `L`, finish on an end mark with the second `L`,
 * and restart at the start once playback reaches the end. Dependency-free (the caller passes
 * sorted checkpoint times) so `node --test` can cover the edge cases without a player.
 */

export interface LoopRange {
	start: number;
	end: number;
}

export interface LoopState extends LoopRange {
	trackId: string;
	/** `performance.now()` of the last loop jump, for the stale-signal / repeat guard. */
	restartAt: number;
}

/** A loop start dropped by the first `L`, waiting for the second `L` to place the end mark. */
export interface LoopAnchor {
	trackId: string;
	start: number;
}

/** How close to a mark the playhead counts as being on it (also the tolerance for leaving a loop by seek). */
export const LOOP_POSITION_TOLERANCE = 0.05;

/** Ignore a stale position signal and back-to-back restarts this long after a loop jump (ms). */
export const LOOP_RESTART_GUARD_MS = 400;

/** Shortest loop the two-press `L` flow starts (seconds); also longer than the restart guard. */
export const LOOP_MIN_SPAN_S = 0.5;

/** True when playback has reached the loop end and is not inside the post-jump guard window. */
export function loopShouldRestart(position: number, range: LoopRange, restartAt: number, now: number, guardMs = LOOP_RESTART_GUARD_MS): boolean {
	if (position < range.end) return false;
	return now - restartAt >= guardMs;
}

/** True when an explicit seek has left the loop region, so the loop should be dropped. */
export function leavesLoopRange(position: number, range: LoopRange): boolean {
	return position < range.start - LOOP_POSITION_TOLERANCE || position > range.end + LOOP_POSITION_TOLERANCE;
}

/** True when both loop bounds still sit on checkpoints (editing other marks keeps the loop). */
export function loopBoundsExist(points: readonly number[], range: LoopRange): boolean {
	const has = (time: number) => points.some((point) => Math.abs(point - time) <= LOOP_POSITION_TOLERANCE);
	return has(range.start) && has(range.end);
}

/** The checkpoint time within `tolerance` of `position`, if any, so a loop bound reuses a mark already there. */
export function checkpointTimeAt(points: readonly number[], position: number, tolerance = LOOP_POSITION_TOLERANCE): number | undefined {
	let best: number | undefined;
	let bestDistance = Infinity;
	for (const point of points) {
		const distance = Math.abs(point - position);
		if (distance <= tolerance && distance < bestDistance) {
			best = point;
			bestDistance = distance;
		}
	}
	return best;
}

/** Round a playhead time to the millisecond precision markers are stored at. */
export function roundMarkerTime(time: number): number {
	return Math.round(time * 1000) / 1000;
}

/**
 * The saved loop after `current` in the list, wrapping around; the first loop when none is
 * active or the active one is not in the list. Undefined when there are no saved loops.
 */
export function nextLoop(loops: readonly LoopRange[], current: LoopRange | undefined): LoopRange | undefined {
	if (loops.length === 0) return undefined;
	if (current === undefined) return loops[0];
	const index = loops.findIndex(
		(loop) => Math.abs(loop.start - current.start) <= LOOP_POSITION_TOLERANCE && Math.abs(loop.end - current.end) <= LOOP_POSITION_TOLERANCE,
	);
	return loops[(index + 1) % loops.length];
}
