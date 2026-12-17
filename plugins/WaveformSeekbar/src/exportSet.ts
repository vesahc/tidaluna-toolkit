/**
 * Cue-set export (issue #6): canonical JSON plus interchange formats for DJ apps, DAWs and
 * chapter-aware players. Pure and dependency-free at runtime (type-only imports) so
 * `node --test` can import this module directly.
 */
import type { MarkedTrackRow, TrackChip } from "./cues";

export const EXPORT_FORMAT = "tidaluna-cue-set";
export const EXPORT_VERSION = 1;

/** Must match `plugins/WaveformSeekbar/package.json` — a test enforces it. */
export const PRODUCT_NAME = "tidaluna-toolkit";
export const PRODUCT_VERSION = "0.5.0";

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
	/** Labels for hot cues that have one, keyed by slot number (same keys as `hotCues`); omitted when none. */
	hotCueLabels?: Record<string, string>;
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
	const hotCueLabels: Record<string, string> = {};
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
	for (const chip of slots) {
		hotCues[chip.badge] = roundMs(chip.time);
		if (chip.label !== undefined && chip.label !== "") hotCueLabels[chip.badge] = chip.label;
	}
	markers.sort((a, b) => a.time - b.time);

	const track: ExportTrack = { id: row.id, title: row.title, hotCues, markers };
	if (Object.keys(hotCueLabels).length > 0) track.hotCueLabels = hotCueLabels;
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
		for (const [slot, time] of Object.entries(track.hotCues)) {
			const label = track.hotCueLabels?.[slot];
			marks.push({ time, label: label !== undefined && label !== "" ? label : `Cue ${slot}`, slot: Number(slot) });
		}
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
			const label = track.hotCueLabels?.[String(slot)];
			const name = label !== undefined && label !== "" ? label : `Cue ${slot}`;
			marks.push(`			<POSITION_MARK Name="${xmlEscape(oneLine(name))}" Type="0" Start="${roundMs(track.hotCues[String(slot)]!)}" Num="${num}"/>`);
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
		`	<PRODUCT Name="${PRODUCT_NAME}" Version="${PRODUCT_VERSION}" Company="vesahc"/>`,
		`	<COLLECTION Entries="${doc.tracks.length}">`,
		...trackXml,
		`	</COLLECTION>`,
		`	<PLAYLISTS>`,
		`		<NODE Type="0" Name="ROOT" Count="1">`,
		`			<NODE Name="${xmlEscape(oneLine(playlistName))}" Type="1" KeyType="0" Entries="${doc.tracks.length}">`,
		...playlistEntries.map((entry) => `	${entry}`),
		`			</NODE>`,
		`		</NODE>`,
		`	</PLAYLISTS>`,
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
function baseName(doc: ExportSet, date: Date): string {
	const what = doc.tracks.length === 1 ? `track-${doc.tracks[0]!.id}` : `${doc.tracks.length}-tracks`;
	return `cue-set-${what}-${fileNameDate(date)}`;
}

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
	return {
		fileName: `${baseName(doc, date)}.${FORMAT_EXTENSIONS[format]}`,
		mimeType: FORMAT_MIME[format],
		content,
	};
}

// #region ZIP bundle (stored entries, no compression; CRC-32 + local headers + central directory)

let crcTable: Uint32Array | undefined;

function crc32(data: Uint8Array): number {
	if (crcTable === undefined) {
		crcTable = new Uint32Array(256);
		for (let n = 0; n < 256; n++) {
			let c = n;
			for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
			crcTable[n] = c >>> 0;
		}
	}
	let crc = 0xffffffff;
	for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
	const year = Math.max(1980, date.getFullYear());
	return {
		time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
		date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
	};
}

export interface ZipEntry {
	name: string;
	content: string;
}

/** Minimal ZIP archive of stored (uncompressed) UTF-8 text entries — what every unzip tool reads. */
export function buildZip(entries: ZipEntry[], date: Date = new Date()): Uint8Array {
	const encoder = new TextEncoder();
	const stamp = dosDateTime(date);
	const locals: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;
	for (const entry of entries) {
		const name = encoder.encode(entry.name);
		const data = encoder.encode(entry.content);
		const crc = crc32(data);

		const local = new Uint8Array(30 + name.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true); // local file header signature
		lv.setUint16(4, 20, true); // version needed to extract
		lv.setUint16(6, 0x0800, true); // UTF-8 names
		lv.setUint16(8, 0, true); // method: stored
		lv.setUint16(10, stamp.time, true);
		lv.setUint16(12, stamp.date, true);
		lv.setUint32(14, crc, true);
		lv.setUint32(18, data.length, true); // compressed size
		lv.setUint32(22, data.length, true); // uncompressed size
		lv.setUint16(26, name.length, true);
		lv.setUint16(28, 0, true); // extra length
		local.set(name, 30);

		const central = new Uint8Array(46 + name.length);
		const cv = new DataView(central.buffer);
		cv.setUint32(0, 0x02014b50, true); // central directory signature
		cv.setUint16(4, 20, true); // version made by
		cv.setUint16(6, 20, true); // version needed
		cv.setUint16(8, 0x0800, true);
		cv.setUint16(10, 0, true);
		cv.setUint16(12, stamp.time, true);
		cv.setUint16(14, stamp.date, true);
		cv.setUint32(16, crc, true);
		cv.setUint32(20, data.length, true);
		cv.setUint32(24, data.length, true);
		cv.setUint16(28, name.length, true);
		cv.setUint32(42, offset, true); // local header offset
		central.set(name, 46);

		locals.push(local, data);
		centrals.push(central);
		offset += local.length + data.length;
	}

	const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
	const eocd = new Uint8Array(22);
	const ev = new DataView(eocd.buffer);
	ev.setUint32(0, 0x06054b50, true); // end of central directory
	ev.setUint16(8, entries.length, true); // entries on this disk
	ev.setUint16(10, entries.length, true); // entries total
	ev.setUint32(12, centralSize, true);
	ev.setUint32(16, offset, true);

	const out = new Uint8Array(offset + centralSize + eocd.length);
	let pos = 0;
	for (const part of [...locals, ...centrals, eocd]) {
		out.set(part, pos);
		pos += part.length;
	}
	return out;
}

export interface ExportZipFile {
	fileName: string;
	mimeType: string;
	bytes: Uint8Array;
}

/** Every export format for `doc` in one stored ZIP archive. */
export function renderZip(doc: ExportSet, date: Date = new Date()): ExportZipFile {
	const base = baseName(doc, date);
	const entries: ZipEntry[] = [
		{ name: `${base}.json`, content: exportJson(doc) },
		{ name: `${base}.m3u`, content: exportM3U(doc) },
		{ name: `${base}.txt`, content: exportChapters(doc) },
		{ name: `${base}.xml`, content: exportRekordboxXml(doc) },
	];
	return { fileName: `${base}.zip`, mimeType: "application/zip", bytes: buildZip(entries, date) };
}

// #endregion
