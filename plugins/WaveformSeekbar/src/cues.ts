/**
 * Markers and cue points, per track. Pure data and pure functions: the plugin storage
 * persistence happens in index.ts, so everything here is testable without Luna.
 */

/** How many numeric cue slots a track has: keys 1..9 and 0 (slot 10). */
export const SLOTS = 10;

export interface Marker {
	/** Seconds from the start of the track. */
	time: number;
	label?: string;
}

export interface TrackMarks {
	/** Slot 1..10 at index slot-1; null when empty. */
	slots: (number | null)[];
	/** Labelled, slot-less markers, kept sorted by time. */
	markers: Marker[];
}

export const emptyMarks = (): TrackMarks => ({ slots: new Array<number | null>(SLOTS).fill(null), markers: [] });

const roundMs = (time: number) => Math.round(Math.max(0, time) * 1000) / 1000;

const isValidSlot = (slot: number) => Number.isInteger(slot) && slot >= 1 && slot <= SLOTS;

/** Read whatever is in storage without trusting its shape (older versions, hand edits). */
export function normalizeMarks(raw: Partial<TrackMarks> | undefined | null): TrackMarks {
	const marks = emptyMarks();
	if (raw?.slots !== undefined && Array.isArray(raw.slots)) {
		for (let i = 0; i < SLOTS; i++) {
			const v = raw.slots[i];
			if (typeof v === "number" && Number.isFinite(v)) marks.slots[i] = roundMs(v);
		}
	}
	if (Array.isArray(raw?.markers)) {
		for (const m of raw.markers) {
			if (m === null || typeof m !== "object") continue;
			if (typeof m.time !== "number" || !Number.isFinite(m.time)) continue;
			const marker: Marker = { time: roundMs(m.time) };
			if (typeof m.label === "string" && m.label !== "") marker.label = m.label;
			marks.markers.push(marker);
		}
		marks.markers.sort((a, b) => a.time - b.time);
	}
	return marks;
}

/** "1".."9" -> slot 1..9, "0" -> slot 10; anything else -> undefined. */
export function slotForKey(key: string): number | undefined {
	if (key.length !== 1 || key < "0" || key > "9") return undefined;
	return key === "0" ? SLOTS : Number(key);
}

/** Inverse of {@link slotForKey}: slot 10 -> "0". */
export function keyForSlot(slot: number): string | undefined {
	if (!isValidSlot(slot)) return undefined;
	return slot === SLOTS ? "0" : String(slot);
}

export function getSlot(marks: TrackMarks, slot: number): number | undefined {
	if (!isValidSlot(slot)) return undefined;
	return marks.slots[slot - 1] ?? undefined;
}

/** Copy of `marks` with `slot` set to `time` (replaces what was there). */
export function setSlot(marks: TrackMarks, slot: number, time: number): TrackMarks {
	if (!isValidSlot(slot) || !Number.isFinite(time)) return marks;
	const slots = [...marks.slots];
	slots[slot - 1] = roundMs(time);
	return { slots, markers: [...marks.markers] };
}

/** Copy of `marks` with `slot` emptied. No-op when it already was. */
export function clearSlot(marks: TrackMarks, slot: number): TrackMarks {
	if (!isValidSlot(slot) || marks.slots[slot - 1] == null) return marks;
	const slots = [...marks.slots];
	slots[slot - 1] = null;
	return { slots, markers: [...marks.markers] };
}

/** Copy of `marks` with a labelled marker added, kept sorted. */
export function addMarker(marks: TrackMarks, time: number, label?: string): TrackMarks {
	if (!Number.isFinite(time)) return marks;
	const marker: Marker = { time: roundMs(time) };
	if (label !== undefined && label !== "") marker.label = label;
	const markers = [...marks.markers, marker].sort((a, b) => a.time - b.time);
	return { slots: [...marks.slots], markers };
}

/** Copy of `marks` with the marker at `index` removed. */
export function removeMarkerAt(marks: TrackMarks, index: number): TrackMarks {
	if (index < 0 || index >= marks.markers.length) return marks;
	const markers = marks.markers.filter((_, i) => i !== index);
	return { slots: [...marks.slots], markers };
}

/** Index of the marker closest to `time` in seconds, undefined when there are none. */
export function nearestMarkerIndex(marks: TrackMarks, time: number): number | undefined {
	if (marks.markers.length === 0) return undefined;
	let best = 0;
	let bestDistance = Infinity;
	for (let i = 0; i < marks.markers.length; i++) {
		const d = Math.abs(marks.markers[i]!.time - time);
		if (d < bestDistance) {
			best = i;
			bestDistance = d;
		}
	}
	return best;
}

/** True when the track has anything worth drawing. */
export function hasMarks(marks: TrackMarks): boolean {
	return marks.markers.length > 0 || marks.slots.some((s) => s !== null);
}

/** "m:ss" or "h:mm:ss", the same shape the rail's time labels use. */
export function formatTime(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const s = total % 60;
	const m = Math.floor(total / 60) % 60;
	const h = Math.floor(total / 3600);
	const ss = String(s).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
