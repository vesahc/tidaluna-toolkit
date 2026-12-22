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

/** A saved A-B loop region for a track, in seconds. */
export interface LoopRegion {
	start: number;
	end: number;
}

export interface TrackMarks {
	/** Slot 1..10 at index slot-1; null when empty. */
	slots: (number | null)[];
	/** Labelled, slot-less markers, kept sorted by time. */
	markers: Marker[];
	/** Optional label per hot cue at index slot-1; omitted while no hot cue has a label. */
	slotLabels?: (string | null)[];
	/** Saved loop regions, sorted by start; omitted while none are saved. */
	loops?: LoopRegion[];
}

export const emptyMarks = (): TrackMarks => ({ slots: new Array<number | null>(SLOTS).fill(null), markers: [] });

const roundMs = (time: number) => Math.round(Math.max(0, time) * 1000) / 1000;

const isValidSlot = (slot: number) => Number.isInteger(slot) && slot >= 1 && slot <= SLOTS;

const cleanLabel = (label: string | undefined) => (label ?? "").trim().slice(0, MAX_LABEL_LENGTH);

/** Copy of the slot label list (length SLOTS) when the marks carry one, otherwise undefined. */
const labelsOf = (marks: TrackMarks): (string | null)[] | undefined => (marks.slotLabels === undefined ? undefined : [...marks.slotLabels]);

/** Slot-label field to spread into a result object: a fresh copy when present, nothing otherwise. */
const carryLabels = (marks: TrackMarks): Pick<TrackMarks, "slotLabels"> | Record<string, never> => (marks.slotLabels === undefined ? {} : { slotLabels: [...marks.slotLabels] });

/** Saved-loop field to spread into a result object: a fresh copy when present, nothing otherwise. */
const carryLoops = (marks: TrackMarks): Pick<TrackMarks, "loops"> | Record<string, never> =>
	marks.loops === undefined || marks.loops.length === 0 ? {} : { loops: marks.loops.map((loop) => ({ ...loop })) };

/** Encode a loop list, dropping the field while it is empty. */
function finishLoops(loops: LoopRegion[]): Pick<TrackMarks, "loops"> | Record<string, never> {
	return loops.length > 0 ? { loops: loops.map((loop) => ({ ...loop })) } : {};
}

/** Drop an all-empty label list so ordinary objects never carry dead fields. */
function finishLabels(labels: (string | null)[] | undefined): Pick<TrackMarks, "slotLabels"> | Record<string, never> {
	return labels !== undefined && labels.some((label) => label !== null) ? { slotLabels: labels } : {};
}

/** Read whatever is in storage without trusting its shape (older versions, hand edits). */
export function normalizeMarks(raw: Partial<TrackMarks> | undefined | null): TrackMarks {
	const marks = emptyMarks();
	if (raw?.slots !== undefined && Array.isArray(raw.slots)) {
		for (let i = 0; i < SLOTS; i++) {
			const v = raw.slots[i];
			if (typeof v === "number" && Number.isFinite(v)) marks.slots[i] = roundMs(v);
		}
	}
	if (Array.isArray(raw?.slotLabels)) {
		const labels: (string | null)[] = new Array<string | null>(SLOTS).fill(null);
		let any = false;
		for (let i = 0; i < SLOTS; i++) {
			const v = raw.slotLabels[i];
			if (typeof v !== "string" || marks.slots[i] === null) continue;
			const clean = cleanLabel(v);
			if (clean === "") continue;
			labels[i] = clean;
			any = true;
		}
		if (any) marks.slotLabels = labels;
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
	if (Array.isArray(raw?.loops)) {
		const loops: LoopRegion[] = [];
		for (const item of raw.loops) {
			if (item === null || typeof item !== "object") continue;
			const start = roundMs(typeof item.start === "number" && Number.isFinite(item.start) ? item.start : NaN);
			const end = roundMs(typeof item.end === "number" && Number.isFinite(item.end) ? item.end : NaN);
			if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
			if (loops.some((loop) => loop.start === start && loop.end === end)) continue;
			loops.push({ start, end });
		}
		loops.sort((a, b) => a.start - b.start || a.end - b.end);
		if (loops.length > 0) marks.loops = loops;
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

/** Label of hot cue `slot`, or undefined when empty, unlabelled or the slot is unoccupied. */
export function getSlotLabel(marks: TrackMarks, slot: number): string | undefined {
	if (!isValidSlot(slot) || marks.slots[slot - 1] == null) return undefined;
	const label = marks.slotLabels?.[slot - 1];
	return label === null || label === undefined || label === "" ? undefined : label;
}

/** Copy of `marks` with hot cue `slot` labelled `label`; empty clears it. No-op when unchanged. */
export function setSlotLabel(marks: TrackMarks, slot: number, label: string | undefined): TrackMarks {
	if (!isValidSlot(slot) || marks.slots[slot - 1] == null) return marks;
	const clean = cleanLabel(label);
	const current = marks.slotLabels?.[slot - 1] ?? null;
	if ((current ?? "") === clean) return marks;
	const labels = labelsOf(marks) ?? new Array<string | null>(SLOTS).fill(null);
	labels[slot - 1] = clean === "" ? null : clean;
	return { slots: [...marks.slots], markers: [...marks.markers], ...finishLabels(labels), ...carryLoops(marks) };
}

/** Copy of `marks` with `slot` set to `time` (replaces what was there). */
export function setSlot(marks: TrackMarks, slot: number, time: number): TrackMarks {
	if (!isValidSlot(slot) || !Number.isFinite(time)) return marks;
	const slots = [...marks.slots];
	slots[slot - 1] = roundMs(time);
	return { slots, markers: [...marks.markers], ...carryLabels(marks), ...carryLoops(marks) };
}

/** Copy of `marks` with `slot` emptied (its label goes with it). No-op when it already was. */
export function clearSlot(marks: TrackMarks, slot: number): TrackMarks {
	if (!isValidSlot(slot) || marks.slots[slot - 1] == null) return marks;
	const slots = [...marks.slots];
	slots[slot - 1] = null;
	let labels = labelsOf(marks);
	if (labels !== undefined) {
		labels[slot - 1] = null;
	}
	return { slots, markers: [...marks.markers], ...finishLabels(labels), ...carryLoops(marks) };
}

/** Copy of `marks` with a labelled marker added, kept sorted. */
export function addMarker(marks: TrackMarks, time: number, label?: string): TrackMarks {
	if (!Number.isFinite(time)) return marks;
	const marker: Marker = { time: roundMs(time) };
	if (label !== undefined && label !== "") marker.label = label;
	const markers = [...marks.markers, marker].sort((a, b) => a.time - b.time);
	return { slots: [...marks.slots], markers, ...carryLabels(marks), ...carryLoops(marks) };
}

/** Copy of `marks` with the marker at `index` removed. */
export function removeMarkerAt(marks: TrackMarks, index: number): TrackMarks {
	if (index < 0 || index >= marks.markers.length) return marks;
	const markers = marks.markers.filter((_, i) => i !== index);
	return { slots: [...marks.slots], markers, ...carryLabels(marks), ...carryLoops(marks) };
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
	return { slots: [...marks.slots], markers, ...carryLabels(marks), ...carryLoops(marks) };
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
	return { slots: [...marks.slots], markers, ...carryLabels(marks), ...carryLoops(marks) };
}

/**
 * Turn markers into hot cues, earliest first, filling the lowest-numbered free slots only
 * (an occupied slot is never overwritten). A marker's label moves onto its new hot cue.
 * Markers that don't fit stay as markers. Returns the same object when there are no markers
 * or no free slots.
 */
export function promoteMarkers(marks: TrackMarks): TrackMarks {
	if (marks.markers.length === 0) return marks;
	const slots = [...marks.slots];
	const free: number[] = [];
	for (let i = 0; i < SLOTS; i++) if (slots[i] === null) free.push(i);
	if (free.length === 0) return marks;
	const sorted = [...marks.markers].sort((a, b) => a.time - b.time);
	const take = Math.min(free.length, sorted.length);
	let labels = labelsOf(marks);
	for (let i = 0; i < take; i++) {
		const marker = sorted[i]!;
		const index = free[i]!;
		slots[index] = roundMs(marker.time);
		if (marker.label !== undefined && marker.label !== "") {
			labels = labels ?? new Array<string | null>(SLOTS).fill(null);
			labels[index] = cleanLabel(marker.label);
		}
	}
	const remaining = sorted.slice(take).map((m) => ({ ...m }));
	return { slots, markers: remaining, ...finishLabels(labels), ...carryLoops(marks) };
}

/** Copy of `marks` with a saved loop region added; identical bounds are a no-op. */
export function addLoop(marks: TrackMarks, start: number, end: number): TrackMarks {
	if (!Number.isFinite(start) || !Number.isFinite(end)) return marks;
	const a = roundMs(start);
	const b = roundMs(end);
	if (b <= a) return marks;
	const loops = marks.loops === undefined ? [] : marks.loops.map((loop) => ({ ...loop }));
	if (loops.some((loop) => loop.start === a && loop.end === b)) return marks;
	loops.push({ start: a, end: b });
	loops.sort((x, y) => x.start - y.start || x.end - y.end);
	return { slots: [...marks.slots], markers: [...marks.markers], ...carryLabels(marks), ...finishLoops(loops) };
}

/** Copy of `marks` with the saved loop matching `start`/`end` removed; markers stay. */
export function removeLoop(marks: TrackMarks, start: number, end: number): TrackMarks {
	if (marks.loops === undefined) return marks;
	const a = roundMs(start);
	const b = roundMs(end);
	const loops = marks.loops.filter((loop) => !(Math.abs(loop.start - a) <= 0.001 && Math.abs(loop.end - b) <= 0.001));
	if (loops.length === marks.loops.length) return marks;
	return { slots: [...marks.slots], markers: [...marks.markers], ...carryLabels(marks), ...finishLoops(loops) };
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
	return marks.markers.length > 0 || marks.slots.some((s) => s !== null) || (marks.loops !== undefined && marks.loops.length > 0);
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
	/** Pitch class as TIDAL reports it (e.g. "C", "FSharp", "Eb", "UNKNOWN"). */
	key?: string;
	/** "MAJOR" / "MINOR" / a mode name, as TIDAL reports it. */
	keyScale?: string;
	bpm?: number;
	genre?: string;
	/** Release date, YYYY-MM-DD. */
	publishedAt?: string;
	/** Epoch ms when the track first got a cue/marker (or was first seen with marks). */
	addedAt?: number;
	/** Epoch ms of the last mark edit. */
	updatedAt?: number;
	/** Epoch ms when key/BPM/genre were last looked up (or lookup failed); missing means not resolved yet. */
	resolvedAt?: number;
	tags?: string[];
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
	/** "8A · Am" when the key is known */
	key?: string;
	camelot?: string;
	musical?: string;
	bpm?: number;
	genre?: string;
	publishedAt?: string;
	addedAt?: number;
	updatedAt?: number;
	tags: string[];
	/** Saved loop regions, only present when the track has at least one. */
	loops?: LoopRegion[];
}

const cleanMetaText = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Short label for something that has no title yet, e.g. "Track 12345". */
export const fallbackTitle = (id: string) => `Track ${id}`;

/** Trim, drop empties, cap length and dedupe (case-insensitively while keeping the first spelling). */
export function normalizeTags(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const out: string[] = [];
	const seen = new Set<string>();
	for (const value of raw) {
		if (typeof value !== "string") continue;
		const tag = value.replace(/\s+/g, " ").trim().slice(0, 24);
		if (tag === "") continue;
		const key = tag.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(tag);
	}
	return out;
}

/** Parse a comma-separated tag string ("soul, drums, loop") into clean tags. */
export function parseTags(input: string): string[] {
	return normalizeTags(input.split(","));
}

/** Local calendar day as YYYY-MM-DD. */
export function dayStamp(ms: number): string {
	const d = new Date(ms);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

// #region Musical key -> Camelot

const SEMITONES: Record<string, number> = {
	c: 0,
	"c#": 1,
	db: 1,
	d: 2,
	"d#": 3,
	eb: 3,
	e: 4,
	f: 5,
	"f#": 6,
	gb: 6,
	g: 7,
	"g#": 8,
	ab: 8,
	a: 9,
	"a#": 10,
	bb: 10,
	b: 11,
};

/** Semitone 0..11 -> [camelot, musical name] for major keys. */
const MAJOR_KEYS: [string, string][] = [
	["8B", "C"],
	["3B", "Db"],
	["10B", "D"],
	["5B", "Eb"],
	["12B", "E"],
	["7B", "F"],
	["2B", "F#"],
	["9B", "G"],
	["4B", "Ab"],
	["11B", "A"],
	["6B", "Bb"],
	["1B", "B"],
];
/** Semitone 0..11 -> [camelot, musical name] for minor keys. */
const MINOR_KEYS: [string, string][] = [
	["5A", "Cm"],
	["12A", "C#m"],
	["7A", "Dm"],
	["2A", "Ebm"],
	["9A", "Em"],
	["4A", "Fm"],
	["11A", "F#m"],
	["6A", "Gm"],
	["1A", "Abm"],
	["8A", "Am"],
	["3A", "Bbm"],
	["10A", "Bm"],
];

function pitchSemitone(raw: string): number | undefined {
	let s = raw.trim().toLowerCase().replace(/\s+/g, "");
	s = s.replace(/\u266f/g, "#").replace(/\u266d/g, "b").replace(/sharp$/, "#").replace(/flat$/, "b");
	return SEMITONES[s];
}

function isMinorScale(scale: string): boolean {
	const s = scale.trim().toUpperCase();
	if (s === "") return false;
	if (s.includes("MINOR")) return true;
	if (s.includes("MAJOR")) return false;
	return s === "AEOLIAN" || s === "DORIAN" || s === "PHRYGIAN" || s === "LOCRIAN";
}

/** Camelot code and musical name for a TIDAL key/keyScale pair, e.g. ("A", "MINOR") -> 8A / Am. */
export function keyDisplay(key: string | undefined | null, scale: string | undefined | null): { camelot?: string; musical?: string } {
	const raw = cleanMetaText(key);
	if (raw === "" || raw.toUpperCase() === "UNKNOWN") return {};
	const semitone = pitchSemitone(raw);
	if (semitone === undefined) return {};
	const [camelot, musical] = (isMinorScale(scale ?? "") ? MINOR_KEYS : MAJOR_KEYS)[semitone]!;
	return { camelot, musical };
}

export interface CamelotKey {
	n: number;
	letter: "A" | "B";
}

/** Parse "8A" / "12b" into wheel number and letter; undefined when invalid. */
export function parseCamelot(code: string | undefined): CamelotKey | undefined {
	if (code === undefined) return undefined;
	const match = /^(\d{1,2})([AB])$/i.exec(code.trim());
	if (match === null) return undefined;
	const n = Number(match[1]);
	if (n < 1 || n > 12) return undefined;
	return { n, letter: match[2]!.toUpperCase() as "A" | "B" };
}

/** Sort weight for a Camelot code (1A..12A before 1B..12B), undefined when unknown. */
export function camelotOrder(camelot: string | undefined): number | undefined {
	const key = parseCamelot(camelot);
	if (key === undefined) return undefined;
	return (key.letter === "B" ? 100 : 0) + key.n;
}

/** Harmonic-mix neighbours of a Camelot code: itself, ±1 on the wheel, and the relative major/minor. */
export function compatibleCamelot(code: string | undefined): string[] {
	const key = parseCamelot(code);
	if (key === undefined) return [];
	const prev = key.n === 1 ? 12 : key.n - 1;
	const next = key.n === 12 ? 1 : key.n + 1;
	const other = key.letter === "A" ? "B" : "A";
	return [`${key.n}${key.letter}`, `${prev}${key.letter}`, `${next}${key.letter}`, `${key.n}${other}`];
}

/** True when `candidate` falls in a Camelot range like "7A-9A" (wrap-around allowed, letters optional). */
export function camelotInRange(candidate: string | undefined, spec: string): boolean {
	const cand = parseCamelot(candidate);
	if (cand === undefined) return false;
	const match = /^(\d{1,2})([ab])?\s*-\s*(\d{1,2})([ab])?$/i.exec(spec.trim());
	if (match === null) return false;
	const lowN = Number(match[1]);
	const highN = Number(match[3]);
	const lowLetter = match[2]?.toUpperCase();
	const highLetter = match[4]?.toUpperCase();
	if (lowN < 1 || lowN > 12 || highN < 1 || highN > 12) return false;
	if (lowLetter !== undefined && cand.letter !== lowLetter) return false;
	if (highLetter !== undefined && cand.letter !== highLetter) return false;
	return lowN <= highN ? cand.n >= lowN && cand.n <= highN : cand.n >= lowN || cand.n <= highN;
}

/** Colour for a Camelot code: a hue per wheel position, B brighter than A. */
export function camelotColor(camelot: string | undefined): string | undefined {
	const order = camelotOrder(camelot);
	if (order === undefined) return undefined;
	const n = order % 100;
	const hue = ((n - 1) * 30) % 360;
	const isB = order >= 100;
	return `hsl(${hue} ${isB ? 90 : 70}% ${isB ? 72 : 58}%)`;
}

/** Colour for a BPM value: blue for slow, green mid, orange/red for fast. */
export function bpmColor(bpm: number | undefined): string | undefined {
	if (bpm === undefined || !Number.isFinite(bpm)) return undefined;
	const t = Math.min(1, Math.max(0, (bpm - 60) / 120));
	const hue = Math.round(210 * (1 - t));
	return `hsl(${hue} 80% 64%)`;
}

// #endregion

/** One row per track that has at least one hot cue or marker, sorted by title. */
export function buildMarkedRows(tracks: Record<string, TrackMarks>, meta: Record<string, TrackMeta> = {}): MarkedTrackRow[] {
	const rows: MarkedTrackRow[] = [];
	for (const [id, raw] of Object.entries(tracks)) {
		const marks = normalizeMarks(raw);
		if (!hasMarks(marks)) continue;
		const chips: TrackChip[] = [];
		marks.slots.forEach((time, i) => {
			if (time === null) return;
			const label = getSlotLabel(marks, i + 1);
			const chip: TrackChip = { kind: "slot", badge: String(i + 1), time, timeText: formatTime(time) };
			if (label !== undefined) chip.label = label;
			chips.push(chip);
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
		const row: MarkedTrackRow = { id, title, artist, duration, chips, tags: normalizeTags(info?.tags) };
		if (marks.loops !== undefined && marks.loops.length > 0) row.loops = marks.loops.map((loop) => ({ ...loop }));
		if (typeof info?.addedAt === "number" && Number.isFinite(info.addedAt)) row.addedAt = info.addedAt;
		if (typeof info?.updatedAt === "number" && Number.isFinite(info.updatedAt)) row.updatedAt = info.updatedAt;
		if (typeof info?.bpm === "number" && Number.isFinite(info.bpm) && info.bpm > 0) row.bpm = info.bpm;
		const genre = cleanMetaText(info?.genre);
		if (genre !== "") row.genre = genre;
		const published = cleanMetaText(info?.publishedAt);
		if (published !== "") row.publishedAt = published;
		const key = keyDisplay(info?.key, info?.keyScale);
		if (key.camelot !== undefined) row.camelot = key.camelot;
		if (key.musical !== undefined) row.musical = key.musical;
		if (key.camelot !== undefined || key.musical !== undefined) row.key = [key.camelot, key.musical].filter(Boolean).join(" · ");
		rows.push(row);
	}
	rows.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id));
	return rows;
}
export type MarkedSort = "title" | "artist" | "edited" | "added" | "published" | "bpm" | "key" | "duration" | "marks";

export const MARKED_SORTS: { id: MarkedSort; label: string }[] = [
	{ id: "title", label: "Title" },
	{ id: "artist", label: "Artist" },
	{ id: "edited", label: "Recently edited" },
	{ id: "added", label: "Date added" },
	{ id: "published", label: "Date published" },
	{ id: "bpm", label: "BPM" },
	{ id: "key", label: "Key" },
	{ id: "duration", label: "Duration" },
	{ id: "marks", label: "Most marks" },
];

export type SortDirection = "asc" | "desc";

/** Natural direction for each sort: newest/most first for date and mark-count sorts, A-Z/numeric ascending otherwise. */
export function defaultSortDirection(sort: MarkedSort): SortDirection {
	return sort === "edited" || sort === "added" || sort === "published" || sort === "marks" ? "desc" : "asc";
}

/** Copy of `rows` ordered by `sort` and `direction` (defaults to the sort's natural direction); ties fall back to title. */
export function sortMarkedRows(rows: MarkedTrackRow[], sort: MarkedSort = "title", direction: SortDirection = defaultSortDirection(sort)): MarkedTrackRow[] {
	const desc = direction === "desc";
	const byTitle = (a: MarkedTrackRow, b: MarkedTrackRow) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id);
	const numberCompare = (a: number | undefined, b: number | undefined) => {
		if (a === undefined && b === undefined) return 0;
		if (a === undefined) return 1;
		if (b === undefined) return -1;
		return desc ? b - a : a - b;
	};
	const stringCompare = (a: string | undefined, b: string | undefined) => {
		if (a === undefined && b === undefined) return 0;
		if (a === undefined) return 1;
		if (b === undefined) return -1;
		const result = a.localeCompare(b, undefined, { sensitivity: "base" });
		return desc ? -result : result;
	};
	const sorted = [...rows];
	sorted.sort((a, b) => {
		let result = 0;
		switch (sort) {
			case "artist":
				result = stringCompare(a.artist === "" ? undefined : a.artist, b.artist === "" ? undefined : b.artist);
				break;
			case "edited":
				result = numberCompare(a.updatedAt, b.updatedAt);
				break;
			case "added":
				result = numberCompare(a.addedAt, b.addedAt);
				break;
			case "published":
				result = stringCompare(a.publishedAt, b.publishedAt);
				break;
			case "bpm":
				result = numberCompare(a.bpm, b.bpm);
				break;
			case "key":
				result = numberCompare(camelotOrder(a.camelot), camelotOrder(b.camelot));
				break;
			case "duration":
				result = numberCompare(a.duration > 0 ? a.duration : undefined, b.duration > 0 ? b.duration : undefined);
				break;
			case "marks":
				result = numberCompare(a.chips.length, b.chips.length);
				break;
			default:
				result = stringCompare(a.title, b.title);
		}
		return result !== 0 ? result : byTitle(a, b);
	});
	return sorted;
}

/** Numeric spec: `85-110` / `85..110`, `>=85`, `>85`, `<=110`, `<110`, or an exact value. */
function rangeCompare(actual: number, spec: string, parse: (part: string) => number = Number): boolean {
	const op = /^(>=|<=|>|<)\s*(.+)$/.exec(spec);
	if (op !== null) {
		const target = parse(op[2]!.trim());
		if (!Number.isFinite(target)) return false;
		switch (op[1]) {
			case ">=":
				return actual >= target;
			case "<=":
				return actual <= target;
			case ">":
				return actual > target;
			default:
				return actual < target;
		}
	}
	const range = /^(.+?)\s*(?:-|\.\.)\s*(.+)$/.exec(spec);
	if (range !== null) {
		const min = parse(range[1]!.trim());
		const max = parse(range[2]!.trim());
		if (!Number.isFinite(min) || !Number.isFinite(max)) return false;
		return actual >= min && actual <= max;
	}
	const exact = parse(spec);
	if (!Number.isFinite(exact)) return false;
	return Math.abs(actual - exact) < 0.5;
}

function bpmMatches(bpm: number | undefined, spec: string): boolean {
	return bpm !== undefined && rangeCompare(bpm, spec);
}

/** Duration spec in seconds or `m:ss` (e.g. `3:30`, `180-240`, `>=180`, `>3:00`). */
function durationMatches(duration: number, spec: string): boolean {
	if (duration <= 0) return false;
	return rangeCompare(duration, spec, (part) => {
		const time = /^(\d+):(\d{1,2})$/.exec(part);
		if (time !== null) return Number(time[1]) * 60 + Number(time[2]);
		return Number(part);
	});
}

/** Date spec (YYYY, YYYY-MM or YYYY-MM-DD): `2019..2024`, `>=2024-01`, `<2020`, or a substring match. */
function dateMatches(date: string | undefined, spec: string): boolean {
	if (date === undefined || date === "") return false;
	const value = date.toLowerCase();
	const op = /^(>=|<=|>|<)\s*(.+)$/.exec(spec);
	if (op !== null) {
		const target = op[2]!.trim();
		switch (op[1]) {
			case ">=":
				return value >= target;
			case "<=":
				return value.slice(0, target.length) <= target;
			case ">":
				return value > target;
			default:
				return value < target;
		}
	}
	const range = /^(.+?)\.\.(.+)$/.exec(spec);
	if (range !== null) {
		const min = range[1]!.trim();
		const max = range[2]!.trim();
		return value >= min && value.slice(0, max.length) <= max;
	}
	return value.includes(spec);
}

function rowMatchesToken(row: MarkedTrackRow, token: string): boolean {
	const colon = token.indexOf(":");
	if (colon > 0) {
		const field = token.slice(0, colon);
		const value = token.slice(colon + 1);
		if (value !== "") {
			switch (field) {
				case "tag":
					return row.tags.some((tag) => tag.toLowerCase().startsWith(value));
				case "label":
					return row.chips.some((chip) => (chip.label ?? "").toLowerCase().includes(value));
				case "artist":
					return row.artist.toLowerCase().includes(value);
				case "title":
					return row.title.toLowerCase().includes(value);
				case "id":
					return row.id.toLowerCase().includes(value);
				case "genre":
					return (row.genre ?? "").toLowerCase().includes(value);
				case "key":
				case "camelot":
					if (value.includes("-")) return camelotInRange(row.camelot, value);
					return (row.camelot ?? "").toLowerCase() === value || (row.musical ?? "").toLowerCase() === value;
				case "compat": {
					const target = parseCamelot(value);
					if (target === undefined) return false;
					return compatibleCamelot(`${target.n}${target.letter}`).includes((row.camelot ?? "").toUpperCase());
				}
				case "bpm":
					return bpmMatches(row.bpm, value);
				case "duration":
					return durationMatches(row.duration, value);
				case "has":
					if (value === "cues") return row.chips.some((chip) => chip.kind === "slot");
					if (value === "markers") return row.chips.some((chip) => chip.kind === "marker");
					if (value === "tags") return row.tags.length > 0;
					if (value === "label" || value === "labels") return row.chips.some((chip) => (chip.label ?? "") !== "");
					if (value === "key" || value === "camelot") return row.key !== undefined;
					if (value === "bpm") return row.bpm !== undefined;
					if (value === "genre") return row.genre !== undefined;
					if (value === "published") return row.publishedAt !== undefined;
					return false;
				case "added":
					return dateMatches(row.addedAt !== undefined ? dayStamp(row.addedAt) : undefined, value);
				case "updated":
					return dateMatches(row.updatedAt !== undefined ? dayStamp(row.updatedAt) : undefined, value);
				case "published":
					return dateMatches(row.publishedAt, value);
				default:
					break; // unknown prefix: treat the whole token as text
			}
		}
	}
	const labels = row.chips.map((chip) => chip.label ?? "").join(" ");
	const bpm = row.bpm !== undefined ? `${row.bpm} ${Math.round(row.bpm)}` : "";
	const duration = row.duration > 0 ? `${row.duration} ${formatTime(row.duration)}` : "";
	const dates = [row.publishedAt ?? "", row.addedAt !== undefined ? dayStamp(row.addedAt) : "", row.updatedAt !== undefined ? dayStamp(row.updatedAt) : ""].join(" ");
	const haystack = `${row.title} ${row.artist} ${row.id} ${row.genre ?? ""} ${row.tags.join(" ")} ${row.key ?? ""} ${labels} ${bpm} ${duration} ${dates}`.toLowerCase();
	return haystack.includes(token);
}

/** Distinct labels across every track — marker labels and hot cue labels (trimmed, deduped case-insensitively, sorted A-Z), for label suggestions. */
export function collectMarkerLabels(tracks: Record<string, TrackMarks>): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	const add = (raw: unknown) => {
		const label = typeof raw === "string" ? raw.trim() : "";
		if (label === "") return;
		const key = label.toLowerCase();
		if (seen.has(key)) return;
		seen.add(key);
		out.push(label);
	};
	for (const marks of Object.values(tracks)) {
		if (marks === null || typeof marks !== "object") continue;
		if (Array.isArray(marks.slotLabels)) for (const label of marks.slotLabels) add(label);
		if (!Array.isArray(marks.markers)) continue;
		for (const marker of marks.markers) add(marker?.label);
	}
	return out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** Rows matching every whitespace-separated token. Fields: `tag:`, `label:`, `artist:`, `title:`, `id:`, `genre:`, `key:`/`camelot:`, `compat:`, `bpm:`, `duration:`, `has:`, `added:`, `updated:`, `published:` and free text. */
export function filterMarkedRows(rows: MarkedTrackRow[], query: string): MarkedTrackRow[] {
	const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (tokens.length === 0) return rows;
	return rows.filter((row) => tokens.every((token) => rowMatchesToken(row, token)));
}

/** Distinct values for a filter field, for as-you-type suggestions. */
function fieldValues(rows: readonly MarkedTrackRow[], field: string): string[] {
	const seen = new Map<string, string>();
	const add = (value: string | undefined) => {
		const clean = (value ?? "").trim();
		if (clean === "") return;
		const key = clean.toLowerCase();
		if (!seen.has(key)) seen.set(key, clean);
	};
	for (const row of rows) {
		switch (field) {
			case "tag":
				for (const tag of row.tags) add(tag);
				break;
			case "label":
				for (const chip of row.chips) add(chip.label);
				break;
			case "artist":
				add(row.artist);
				break;
			case "title":
				add(row.title);
				break;
			case "genre":
				add(row.genre);
				break;
			case "key":
			case "camelot":
				add(row.camelot);
				add(row.musical);
				break;
			case "bpm":
				if (row.bpm !== undefined) add(String(Math.round(row.bpm)));
				break;
			case "has":
				for (const option of ["cues", "markers", "tags", "label", "key", "bpm", "genre", "published"]) add(option);
				break;
			default:
				break;
		}
	}
	return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** Every filter field name, for as-you-type prefix suggestions before the colon. */
const FILTER_FIELDS = ["tag", "label", "artist", "title", "id", "genre", "key", "camelot", "compat", "bpm", "duration", "has", "added", "updated", "published"] as const;

/** Suggestion values for the token currently being typed (e.g. query "tag:b" -> ["tag:bass", ...], "ta" -> ["tag:"]); full input values for a datalist. */
export function filterSuggestions(rows: readonly MarkedTrackRow[], query: string): string[] {
	const match = /(\S*)$/.exec(query);
	const token = match?.[1] ?? "";
	const colon = token.indexOf(":");
	const prefix = query.slice(0, query.length - token.length);
	if (colon <= 0) {
		const partial = token.toLowerCase();
		if (partial === "") return [];
		// Field names first ("ta" -> "tag:"), then values across the searchable fields ("ba" -> "tag:bass", "label:bass");
		// prefix matches before values that merely contain the letters
		const out: string[] = FILTER_FIELDS.filter((field) => field.startsWith(partial)).map((field) => `${prefix}${field}:`);
		const contains: string[] = [];
		for (const field of ["tag", "label", "artist", "title", "genre", "key", "bpm"]) {
			for (const value of fieldValues(rows, field)) {
				const lower = value.toLowerCase();
				if (lower.startsWith(partial)) out.push(`${prefix}${field}:${value}`);
				else if (lower.includes(partial)) contains.push(`${prefix}${field}:${value}`);
			}
		}
		return [...out, ...contains].slice(0, 40);
	}
	const field = token.slice(0, colon).toLowerCase();
	const partial = token.slice(colon + 1).toLowerCase();
	return fieldValues(rows, field)
		.filter((value) => value.toLowerCase().startsWith(partial) || (partial !== "" && value.toLowerCase().includes(partial)))
		.slice(0, 60)
		.map((value) => `${prefix}${field}:${value}`);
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
