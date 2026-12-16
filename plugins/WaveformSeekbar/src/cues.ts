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

/** Longest marker label kept; anything longer is cut. */
export const MAX_LABEL_LENGTH = 32;

/**
 * Copy of `marks` with the marker at `index` moved to `time`, kept sorted. The caller
 * should not reuse `index` for that marker after calling this: moving it past another
 * marker changes its position in the list.
 */
export function moveMarker(marks: TrackMarks, index: number, time: number): TrackMarks {
	if (index < 0 || index >= marks.markers.length || !Number.isFinite(time)) return marks;
	const rounded = roundMs(time);
	const old = marks.markers[index]!;
	if (old.time === rounded) return marks;
	const moved: Marker = { ...old, time: rounded };
	const markers = marks.markers.map((m, i) => (i === index ? moved : m)).sort((a, b) => a.time - b.time);
	return { slots: [...marks.slots], markers };
}

/** Copy of `marks` with the marker at `index` labelled `label`; an empty label removes it. */
export function setMarkerLabel(marks: TrackMarks, index: number, label: string | undefined): TrackMarks {
	if (index < 0 || index >= marks.markers.length) return marks;
	const clean = (label ?? "").trim().slice(0, MAX_LABEL_LENGTH);
	const old = marks.markers[index]!;
	if ((old.label ?? "") === clean) return marks;
	const markers = marks.markers.map((m, i) => {
		if (i !== index) return m;
		const next: Marker = { time: m.time };
		if (clean !== "") next.label = clean;
		return next;
	});
	return { slots: [...marks.slots], markers };
}

/** A cue slot or marker picked out by position/time: what an edit or nudge acts on. */
export interface MarkTarget {
	time: number;
	slot?: number;
	markerIndex?: number;
}

/**
 * The cue slot or marker closest to `time` in seconds, within `maxDistance` seconds when given.
 * A hot cue wins a tie, matching how {@link checkpoints} merges marks at the same spot.
 */
export function nearestMark(marks: TrackMarks, time: number, maxDistance = Infinity): MarkTarget | undefined {
	let best: MarkTarget | undefined;
	let bestDistance = maxDistance;
	marks.slots.forEach((slotTime, i) => {
		if (slotTime === null) return;
		const d = Math.abs(slotTime - time);
		if (d < bestDistance) {
			best = { time: slotTime, slot: i + 1 };
			bestDistance = d;
		}
	});
	marks.markers.forEach((marker, index) => {
		const d = Math.abs(marker.time - time);
		if (d < bestDistance) {
			best = { time: marker.time, markerIndex: index };
			bestDistance = d;
		}
	});
	return best;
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

/** One stop on the jump-between-marks axis: a cue slot or a labelled marker. */
export interface Checkpoint {
	time: number;
	slot?: number;
}

/** How close to a mark counts as being on it when jumping, so stepping doesn't stick. */
export const CHECKPOINT_TOLERANCE = 0.4;

/**
 * Every cue slot and labelled marker, sorted by time. Entries closer together than a
 * tenth of a second collapse into one stop (the slot wins), so a cue placed on a marker
 * doesn't need two presses to get past.
 */
export function checkpoints(marks: TrackMarks): Checkpoint[] {
	const all: Checkpoint[] = [];
	marks.slots.forEach((time, i) => {
		if (time !== null) all.push({ time, slot: i + 1 });
	});
	for (const marker of marks.markers) all.push({ time: marker.time });
	all.sort((a, b) => a.time - b.time || (a.slot === undefined ? 1 : 0) - (b.slot === undefined ? 1 : 0));

	const out: Checkpoint[] = [];
	for (const cp of all) {
		const last = out[out.length - 1];
		if (last !== undefined && Math.abs(cp.time - last.time) < 0.1) {
			// A cue slot wins over a marker sitting on top of it, wherever they sorted
			if (cp.slot !== undefined && last.slot === undefined) out[out.length - 1] = cp;
			continue;
		}
		out.push(cp);
	}
	return out;
}

/**
 * The time of the next checkpoint after (direction 1) or before (direction -1) `position`.
 * Skips a checkpoint when `position` is within {@link CHECKPOINT_TOLERANCE} of it, so
 * pressing again moves on rather than re-seeking to the same place. Wraps around the track
 * when `wrap` (default): next from the last stop is the first, prev from the first is the last.
 * Undefined when the track has no checkpoints.
 */
export function nextCheckpoint(
	marks: TrackMarks,
	position: number,
	direction: 1 | -1,
	tolerance: number = CHECKPOINT_TOLERANCE,
	wrap = true,
): number | undefined {
	const points = checkpoints(marks);
	if (points.length === 0) return undefined;
	if (direction === 1) {
		const next = points.find((cp) => cp.time > position + tolerance);
		if (next !== undefined) return next.time;
		return wrap ? points[0]!.time : undefined;
	}
	for (let i = points.length - 1; i >= 0; i--) {
		if (points[i]!.time < position - tolerance) return points[i]!.time;
	}
	return wrap ? points[points.length - 1]!.time : undefined;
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

// #region Marked-tracks rows (the "Marked tracks" page)

/** Cached display fields for a track, written when its marks are saved (or resolved lazily). */
export interface TrackMeta {
	title?: string;
	artist?: string;
	duration?: number;
}

export interface TrackChip {
	/** "slot" for a hot cue, "marker" for an M marker. */
	kind: "slot" | "marker";
	/** Badge shown on the chip: "1".."10" for hot cues, "M1".."Mn" for markers in time order. */
	badge: string;
	time: number;
	timeText: string;
	label?: string;
}

export interface MarkedTrackRow {
	id: string;
	title: string;
	artist: string;
	duration: number;
	chips: TrackChip[];
}

const cleanMetaText = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Short label for something that has no title yet, e.g. "Track 12345". */
export const fallbackTitle = (id: string) => `Track ${id}`;

/** One row per track that has at least one hot cue or marker, sorted by title. */
export function buildMarkedRows(tracks: Record<string, TrackMarks>, meta: Record<string, TrackMeta> = {}): MarkedTrackRow[] {
	const rows: MarkedTrackRow[] = [];
	for (const [id, raw] of Object.entries(tracks)) {
		const marks = normalizeMarks(raw);
		if (!hasMarks(marks)) continue;
		const chips: TrackChip[] = [];
		marks.slots.forEach((time, i) => {
			if (time === null) return;
			chips.push({ kind: "slot", badge: String(i + 1), time, timeText: formatTime(time) });
		});
		marks.markers.forEach((marker, i) => {
			const chip: TrackChip = { kind: "marker", badge: `M${i + 1}`, time: marker.time, timeText: formatTime(marker.time) };
			if (marker.label !== undefined && marker.label !== "") chip.label = marker.label;
			chips.push(chip);
		});
		chips.sort((a, b) => a.time - b.time || (a.kind === b.kind ? 0 : a.kind === "slot" ? -1 : 1));
		const info = meta[id];
		const title = cleanMetaText(info?.title) || fallbackTitle(id);
		const artist = cleanMetaText(info?.artist);
		const duration = typeof info?.duration === "number" && Number.isFinite(info.duration) && info.duration > 0 ? info.duration : 0;
		rows.push({ id, title, artist, duration, chips });
	}
	rows.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id));
	return rows;
}

/** Rows matching every whitespace-separated token of `query` in the title, artist or track id. */
export function filterMarkedRows(rows: MarkedTrackRow[], query: string): MarkedTrackRow[] {
	const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (tokens.length === 0) return rows;
	return rows.filter((row) => {
		const haystack = `${row.title} ${row.artist} ${row.id}`.toLowerCase();
		return tokens.every((token) => haystack.includes(token));
	});
}

/** "3 cues · 5 markers" style summary for a row. */
export function rowSummary(row: MarkedTrackRow): string {
	const slots = row.chips.filter((chip) => chip.kind === "slot").length;
	const markers = row.chips.length - slots;
	const parts: string[] = [];
	if (slots > 0) parts.push(`${slots} cue${slots === 1 ? "" : "s"}`);
	if (markers > 0) parts.push(`${markers} marker${markers === 1 ? "" : "s"}`);
	return parts.join(" · ");
}

// #endregion
