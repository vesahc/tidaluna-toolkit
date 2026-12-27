/**
 * Share links for one track's hot cues, markers and labels.
 *
 * TIDAL's own track URLs carry no start time or marks, so the link is a TidaLuna deep link
 * (`tidaLuna://waveform-seekbar/share?d=...`) with a compact JSON payload in the query, base64url
 * encoded so one track's marks fit in the URL with no server. The plugin on the receiving machine
 * plays the track at the given point and stores the marks when the track has none locally.
 * `tidalTrackUrl` is the plain fallback for machines without the plugin.
 */
import type { TrackMarks } from "./cues";

export const SHARE_LINK_SCHEME = "tidaluna";
export const SHARE_LINK_HOST = "waveform-seekbar";
export const SHARE_LINK_PATH = "/share";
export const SHARE_FORMAT_VERSION = 1;
/** Longest link accepted, so a hostile or runaway payload cannot be parsed. */
export const SHARE_LINK_MAX_LENGTH = 4096;

const SLOTS = 10;
const MAX_LABEL_LENGTH = 32;
const TRACK_ID = /^[A-Za-z0-9]+$/;

export interface SharedTrack {
	id: string;
	/** Seconds to start playback at, when the link points at a cue or marker. */
	at?: number;
	marks: TrackMarks;
}

interface CompactMark {
	t: number;
	l?: string;
}

interface CompactShare {
	v: number;
	id: string;
	at?: number;
	cues?: Record<string, CompactMark>;
	markers?: CompactMark[];
}

function cleanTime(raw: unknown): number | undefined {
	if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return undefined;
	return Math.round(raw * 1000) / 1000;
}

function cleanLabel(raw: unknown): string | undefined {
	if (typeof raw !== "string") return undefined;
	const clean = raw.trim().slice(0, MAX_LABEL_LENGTH);
	return clean === "" ? undefined : clean;
}

/** Earliest hot cue or marker time on a track, for the share link's start point when no time is given. */
export function earliestMarkTime(marks: TrackMarks | undefined): number | undefined {
	if (marks === undefined || marks === null) return undefined;
	let earliest: number | undefined;
	for (const slot of marks.slots ?? []) {
		const time = cleanTime(slot);
		if (time !== undefined && (earliest === undefined || time < earliest)) earliest = time;
	}
	for (const marker of marks.markers ?? []) {
		const time = cleanTime(marker?.time);
		if (time !== undefined && (earliest === undefined || time < earliest)) earliest = time;
	}
	return earliest;
}

/** Plain TIDAL link for the same track, for recipients without TIDAL + TidaLuna + this plugin. */
export function tidalTrackUrl(id: string): string {
	return `https://tidal.com/track/${encodeURIComponent(id)}`;
}

function toBase64Url(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): string | undefined {
	if (!/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
	const pad = "=".repeat((4 - (value.length % 4)) % 4);
	try {
		const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + pad);
		const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
		return new TextDecoder().decode(bytes);
	} catch {
		return undefined;
	}
}

/**
 * Build the TidaLuna share link for one track's marks. Returns undefined for an invalid track id
 * or when the encoded link would exceed {@link SHARE_LINK_MAX_LENGTH}.
 */
export function encodeShareLink(id: string, marks: TrackMarks | undefined, at?: number): string | undefined {
	if (!TRACK_ID.test(id)) return undefined;
	const doc: CompactShare = { v: SHARE_FORMAT_VERSION, id };
	const start = cleanTime(at);
	if (start !== undefined) doc.at = start;
	const cues: Record<string, CompactMark> = {};
	for (let slot = 1; slot <= SLOTS; slot++) {
		const time = cleanTime(marks?.slots?.[slot - 1]);
		if (time === undefined) continue;
		const cue: CompactMark = { t: time };
		const label = cleanLabel(marks?.slotLabels?.[slot - 1]);
		if (label !== undefined) cue.l = label;
		cues[String(slot)] = cue;
	}
	if (Object.keys(cues).length > 0) doc.cues = cues;
	const markers: CompactMark[] = [];
	for (const marker of marks?.markers ?? []) {
		const time = cleanTime(marker?.time);
		if (time === undefined) continue;
		const item: CompactMark = { t: time };
		const label = cleanLabel(marker?.label);
		if (label !== undefined) item.l = label;
		markers.push(item);
	}
	if (markers.length > 0) doc.markers = markers;
	const link = `tidaLuna://${SHARE_LINK_HOST}${SHARE_LINK_PATH}?d=${toBase64Url(JSON.stringify(doc))}`;
	return link.length <= SHARE_LINK_MAX_LENGTH ? link : undefined;
}

/** Parse a TidaLuna share link back into a track id, optional start time and marks; undefined when it is not one. */
export function decodeShareLink(url: string): SharedTrack | undefined {
	if (typeof url !== "string" || url.length > SHARE_LINK_MAX_LENGTH) return undefined;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return undefined;
	}
	if (parsed.protocol !== `${SHARE_LINK_SCHEME}:`) return undefined;
	if (parsed.hostname.toLowerCase() !== SHARE_LINK_HOST || parsed.pathname !== SHARE_LINK_PATH) return undefined;
	const data = parsed.searchParams.get("d");
	if (data === null) return undefined;
	const text = fromBase64Url(data);
	if (text === undefined) return undefined;
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const doc = raw as Partial<CompactShare>;
	if (doc.v !== SHARE_FORMAT_VERSION || typeof doc.id !== "string" || !TRACK_ID.test(doc.id)) return undefined;
	const slots = new Array<number | null>(SLOTS).fill(null);
	const labels = new Array<string | null>(SLOTS).fill(null);
	let anyLabel = false;
	if (doc.cues !== undefined && doc.cues !== null && typeof doc.cues === "object" && !Array.isArray(doc.cues)) {
		for (const [key, value] of Object.entries(doc.cues)) {
			const slot = Number(key);
			const index = Number.isInteger(slot) && slot >= 1 && slot <= SLOTS ? slot - 1 : -1;
			if (index < 0) continue;
			const entry = value as Partial<CompactMark> | null;
			const time = cleanTime(entry?.t);
			if (time === undefined) continue;
			slots[index] = time;
			const label = cleanLabel(entry?.l);
			if (label !== undefined) {
				labels[index] = label;
				anyLabel = true;
			}
		}
	}
	const markers: { time: number; label?: string }[] = [];
	if (Array.isArray(doc.markers)) {
		for (const value of doc.markers) {
			const entry = value as Partial<CompactMark> | null;
			const time = cleanTime(entry?.t);
			if (time === undefined) continue;
			const label = cleanLabel(entry?.l);
			markers.push(label !== undefined ? { time, label } : { time });
		}
	}
	markers.sort((a, b) => a.time - b.time);
	const marks: TrackMarks = { slots, markers };
	if (anyLabel) marks.slotLabels = labels;
	const at = cleanTime(doc.at);
	return at !== undefined ? { id: doc.id, at, marks } : { id: doc.id, marks };
}

/** What `Copy share link` puts on the clipboard: the deep link, then the plain TIDAL link a recipient without the plugin can use. */
export function shareLinkText(id: string, marks: TrackMarks | undefined, at?: number): string | undefined {
	const link = encodeShareLink(id, marks, at);
	if (link === undefined) return undefined;
	return `${link}\n${tidalTrackUrl(id)}`;
}
