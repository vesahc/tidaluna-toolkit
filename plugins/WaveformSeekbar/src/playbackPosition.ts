/** Longest gap (ms) the playhead may extrapolate from the last player signal before the anchor counts as stale. */
export const MAX_EXTRAPOLATION_MS = 1200;

/**
 * Playhead position in seconds from the last player-signal anchor. While playing, advance by the
 * time elapsed since that signal arrived, capped at MAX_EXTRAPOLATION_MS and at `duration`.
 * The cap matters because the anchor's age keeps growing while paused (or when the player stops
 * sending currenttime signals): without it, resuming added the whole paused stretch to the
 * position and threw the playhead to the end of the track.
 */
export function positionAt(lastPosition: number, elapsedMs: number, playing: boolean, duration: number): number {
	const base = Number.isFinite(lastPosition) ? Math.max(0, lastPosition) : 0;
	if (!playing || !Number.isFinite(elapsedMs) || elapsedMs <= 0) return base;
	const advanced = base + Math.min(elapsedMs, MAX_EXTRAPOLATION_MS) / 1000;
	return Number.isFinite(duration) && duration > 0 ? Math.min(duration, advanced) : advanced;
}
