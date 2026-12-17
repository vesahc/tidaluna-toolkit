/**
 * Cue-set export (issue #6): canonical JSON plus interchange formats for DJ apps, DAWs and
 * chapter-aware players. Pure and dependency-free at runtime (type-only imports) so
 * `node --test` can import this module directly.
 */
import type { MarkedTrackRow, TrackChip } from "./cues";

export const EXPORT_FORMAT = "tidaluna-cue-set";
export const EXPORT_VERSION = 1;

/** Hot cues as a sparse `{ "1": 42.5, "10": 180 }` map, keyed by slot number. */
export type ExportHotCues = Record<string, number>;

export interface ExportMarker {
	time: number;
	label?: string;
}

export interface ExportTrack {
	id: string;
	title: string;
	artist?: string;
	duration?: number;
	bpm?: number;
	/** Camelot code, e.g. "8A". */
	key?: string;
	/** Musical key, e.g. "Am". */
	musicalKey?: string;
	genre?: string;
	tags?: string[];
	publishedAt?: string;
	hotCues: ExportHotCues;
	markers: ExportMarker[];
}

export interface ExportSet {
	format: typeof EXPORT_FORMAT;
	version: typeof EXPORT_VERSION;
	exportedAt: string;
	tracks: ExportTrack[];
}

export type ExportFormat = "json" | "m3u" | "chapters" | "rekordbox";

const roundMs = (time: number) => Math.round(Math.max(0, time) * 1000) / 1000;

/** Which of `rows` go into the export, preserving order. */
export function rowsForExport(rows: MarkedTrackRow[], ids?: Iterable<string>): MarkedTrackRow[] {
	if (ids === undefined) return rows;
	const wanted = new Set(ids);
	return rows.filter((row) => wanted.has(row.id));
}

/**
 * Build the canonical cue-set document from marked-track rows (the same rows the Marked
 * tracks page shows). Hot cues keep their slot numbers; markers keep time order and labels.
 */
export function buildExportSet(rows: MarkedTrackRow[], exportedAt: Date | string = new Date()): ExportSet {
	const tracks = rows.map((row) => exportTrack(row));
	return {
		format: EXPORT_FORMAT,
		version: EXPORT_VERSION,
		exportedAt: typeof exportedAt === "string" ? exportedAt : exportedAt.toISOString(),
		tracks,
	};
}

function exportTrack(row: MarkedTrackRow): ExportTrack {
	const hotCues: ExportHotCues = {};
	const markers: ExportMarker[] = [];
	const slots: TrackChip[] = [];
	for (const chip of row.chips) {
		if (chip.kind === "slot") slots.push(chip);
		else {
			const marker: ExportMarker = { time: roundMs(chip.time) };
			if (chip.label !== undefined && chip.label !== "") marker.label = chip.label;
			markers.push(marker);
		}
	}
	slots.sort((a, b) => Number(a.badge) - Number(b.badge));
	for (const chip of slots) hotCues[chip.badge] = roundMs(chip.time);
	markers.sort((a, b) => a.time - b.time);

	const track: ExportTrack = { id: row.id, title: row.title, hotCues, markers };
	if (row.artist !== "") track.artist = row.artist;
	if (row.duration > 0) track.duration = roundMs(row.duration);
	if (row.bpm !== undefined && Number.isFinite(row.bpm) && row.bpm > 0) track.bpm = row.bpm;
	if (row.camelot !== undefined) track.key = row.camelot;
	if (row.musical !== undefined) track.musicalKey = row.musical;
	if (row.genre !== undefined && row.genre !== "") track.genre = row.genre;
	if (row.tags.length > 0) track.tags = [...row.tags];
	if (row.publishedAt !== undefined && row.publishedAt !== "") track.publishedAt = row.publishedAt;
	return track;
}

/** Pretty-printed canonical JSON document. */
export function exportJson(doc: ExportSet): string {
	return `${JSON.stringify(doc, null, 2)}\n`;
}

/** One-line-safe text: collapse newlines/tabs and trim control whitespace. */
const oneLine = (value: string) => value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();

/** `#EXTM3U` playlist with `#EXTINF` entries pointing at the TIDAL track pages, in list order. */
export function exportM3U(doc: ExportSet): string {
	const lines = ["#EXTM3U"];
	for (const track of doc.tracks) {
		const name = oneLine(track.artist !== undefined ? `${track.artist} - ${track.title}` : track.title);
		const duration = track.duration !== undefined && track.duration > 0 ? Math.round(track.duration) : -1;
		lines.push(`#EXTINF:${duration},${name}`);
		lines.push(`https://tidal.com/browse/track/${encodeURIComponent(track.id)}`);
	}
	return `${lines.join("\n")}\n`;
}

/** "m:ss" or "h:mm:ss" (chapter timestamps are whole seconds, as players expect). */
export function chapterTime(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const s = total % 60;
	const m = Math.floor(total / 60) % 60;
	const h = Math.floor(total / 3600);
	const ss = String(s).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** One chapter list per track (a header line, then `m:ss Label` lines sorted by time). */
export function exportChapters(doc: ExportSet): string {
	const sections: string[] = [];
	for (const track of doc.tracks) {
		const marks: { time: number; label: string; slot?: number }[] = [];
		for (const [slot, time] of Object.entries(track.hotCues)) marks.push({ time, label: `Cue ${slot}`, slot: Number(slot) });
		track.markers.forEach((marker, i) => {
			marks.push({ time: marker.time, label: marker.label !== undefined && marker.label !== "" ? marker.label : `M${i + 1}` });
		});
		marks.sort((a, b) => a.time - b.time || (a.slot === undefined ? 1 : 0) - (b.slot === undefined ? 1 : 0));
		const lines: string[] = [];
		// header: Title — Artist (kept as a comment so players that read the file ignore it)
		const heading = oneLine(track.artist !== undefined ? `${track.title} — ${track.artist}` : track.title);
		lines.push(`# ${heading}`);
		const seen: { time: number; slot?: number }[] = [];
		for (const mark of marks) {
			const last = seen[seen.length - 1];
			if (last !== undefined && Math.abs(mark.time - last.time) < 0.1) {
				if (mark.slot !== undefined && last.slot === undefined) seen[seen.length - 1] = mark;
				continue;
			}
			seen.push(mark);
			lines.push(`${chapterTime(mark.time)} ${oneLine(mark.label)}`);
		}
		sections.push(lines.join("\n"));
	}
	return `${sections.join("\n\n")}\n`;
}

/** XML text escape for attribute values. */
export function xmlEscape(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;")
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

/**
 * Rekordbox collection XML (`DJ_PLAYLISTS` 1.0.0): tracks with `POSITION_MARK` cues plus a
 * playlist holding them in list order. Hot cue slots 1–8 map to Rekordbox hot cues A–H
 * (`Num` 0–7); slots 9–10 and labelled markers become memory cues (`Num="-1"`). The XML
 * carries cue positions only — there is no local audio `Location` because the audio lives
 * on TIDAL.
 */
export function exportRekordboxXml(doc: ExportSet, playlistName = "Waveform Seekbar cue set"): string {
	const trackXml: string[] = [];
	const playlistEntries: string[] = [];
	for (const track of doc.tracks) {
		const attrs: string[] = [
			`TrackID="${xmlEscape(track.id)}"`,
			`Name="${xmlEscape(oneLine(track.title))}"`,
			`Artist="${xmlEscape(oneLine(track.artist ?? ""))}"`,
		];
		if (track.genre !== undefined) attrs.push(`Genre="${xmlEscape(oneLine(track.genre))}"`);
		if (track.duration !== undefined) attrs.push(`TotalTime="${Math.round(track.duration)}"`);
		if (track.bpm !== undefined) attrs.push(`AverageBpm="${track.bpm}"`);
		if (track.musicalKey !== undefined) attrs.push(`Tonality="${xmlEscape(track.musicalKey)}"`);
		if (track.publishedAt !== undefined) attrs.push(`Year="${xmlEscape(track.publishedAt.slice(0, 4))}"`);

		const marks: string[] = [];
		const slots = Object.keys(track.hotCues)
			.map(Number)
			.sort((a, b) => a - b);
		for (const slot of slots) {
			const num = slot >= 1 && slot <= 8 ? slot - 1 : -1;
			marks.push(
				`\t\t\t<POSITION_MARK Name="Cue ${slot}" Type="0" Start="${roundMs(track.hotCues[String(slot)]!)}" Num="${num}"/>`,
			);
		}
		track.markers.forEach((marker, i) => {
			const name = marker.label !== undefined && marker.label !== "" ? marker.label : `M${i + 1}`;
			marks.push(`\t\t\t<POSITION_MARK Name="${xmlEscape(oneLine(name))}" Type="0" Start="${roundMs(marker.time)}" Num="-1"/>`);
		});

		if (marks.length === 0) trackXml.push(`\t\t<TRACK ${attrs.join(" ")}/>`);
		else trackXml.push(`\t\t<TRACK ${attrs.join(" ")}>\n${marks.join("\n")}\n\t\t</TRACK>`);
		playlistEntries.push(`\t\t\t<TRACK Key="${xmlEscape(track.id)}"/>`);
	}

	const lines = [
		`<?xml version="1.0" encoding="UTF-8"?>`,
		`<DJ_PLAYLISTS Version="1.0.0">`,
		`\t<PRODUCT Name="tidaluna-toolkit" Version="0.5.0" Company="vesahc"/>`,
		`\t<COLLECTION Entries="${doc.tracks.length}">`,
		...trackXml,
		`\t</COLLECTION>`,
		`\t<PLAYLISTS>`,
		`\t\t<NODE Type="0" Name="ROOT" Count="1">`,
		`\t\t\t<NODE Name="${xmlEscape(oneLine(playlistName))}" Type="1" KeyType="0" Entries="${doc.tracks.length}">`,
		...playlistEntries,
		`\t\t\t</NODE>`,
		`\t\t</NODE>`,
		`\t</PLAYLISTS>`,
		`</DJ_PLAYLISTS>`,
	];
	return `${lines.join("\n")}\n`;
}

export interface ExportFile {
	fileName: string;
	mimeType: string;
	content: string;
}

/** Local date as YYYY-MM-DD for file names. */
export function fileNameDate(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

const FORMAT_EXTENSIONS: Record<ExportFormat, string> = { json: "json", m3u: "m3u", chapters: "txt", rekordbox: "xml" };
const FORMAT_MIME: Record<ExportFormat, string> = {
	json: "application/json",
	m3u: "audio/x-mpegurl",
	chapters: "text/plain",
	rekordbox: "application/xml",
};

/** Render `doc` in `format` with a stable file name (tracks a single track by id when there is one). */
export function renderExport(doc: ExportSet, format: ExportFormat, date: Date = new Date()): ExportFile {
	let content: string;
	switch (format) {
		case "json":
			content = exportJson(doc);
			break;
		case "m3u":
			content = exportM3U(doc);
			break;
		case "chapters":
			content = exportChapters(doc);
			break;
		case "rekordbox":
			content = exportRekordboxXml(doc);
			break;
	}
	const what = doc.tracks.length === 1 ? `track-${doc.tracks[0]!.id}` : `${doc.tracks.length}-tracks`;
	return {
		fileName: `cue-set-${what}-${fileNameDate(date)}.${FORMAT_EXTENSIONS[format]}`,
		mimeType: FORMAT_MIME[format],
		content,
	};
}
