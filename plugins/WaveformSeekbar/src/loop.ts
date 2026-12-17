/**
 * A-B loop rules: pick the region between two existing marks around the playhead and decide
 * when playback has run past the loop end. Dependency-free (the caller passes sorted
 * checkpoint times) so `node --test` can cover the edge cases without a player.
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

/** How close to a mark the playhead counts as being on it when choosing the loop region. */
export const LOOP_POSITION_TOLERANCE = 0.05;

/** Ignore a stale position signal and back-to-back restarts this long after a loop jump (ms). */
export const LOOP_RESTART_GUARD_MS = 400;

/**
 * The two marks to loop between for the playhead at `position`: the checkpoint times directly
 * before and after it. Before the first checkpoint that is the first pair, after the last it
 * is the last pair, and exactly on a checkpoint the next segment starts there. Undefined
 * when there are fewer than two checkpoints.
 */
export function loopRangeFor(points: readonly number[], position: number): LoopRange | undefined {
	const sorted = [...points].sort((a, b) => a - b);
	if (sorted.length < 2) return undefined;
	let startIndex = -1;
	for (let i = 0; i < sorted.length; i++) {
		if (sorted[i]! <= position + LOOP_POSITION_TOLERANCE) startIndex = i;
	}
	if (startIndex < 0) return { start: sorted[0]!, end: sorted[1]! };
	if (startIndex >= sorted.length - 1) return { start: sorted[sorted.length - 2]!, end: sorted[sorted.length - 1]! };
	return { start: sorted[startIndex]!, end: sorted[startIndex + 1]! };
}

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
