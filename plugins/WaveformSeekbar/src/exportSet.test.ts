import assert from "node:assert/strict";
import test from "node:test";

import pkg from "../package.json" with { type: "json" };
import {
	buildExportSet,
	buildZip,
	chapterTime,
	exportChapters,
	exportJson,
	exportM3U,
	exportRekordboxXml,
	fileNameDate,
	PRODUCT_VERSION,
	renderExport,
	renderZip,
	rowsForExport,
	xmlEscape,
	type ExportSet,
} from "./exportSet.ts";
import type { MarkedTrackRow, TrackChip } from "./cues.ts";

const chip = (kind: "slot" | "marker", badge: string, time: number, label?: string): TrackChip => {
	const c: TrackChip = { kind, badge, time, timeText: "" };
	if (label !== undefined) c.label = label;
	return c;
};

const row = (over: Partial<MarkedTrackRow> = {}): MarkedTrackRow => ({
	id: "100",
	title: "Funky Drummer",
	artist: "James Brown",
	duration: 300,
	chips: [chip("slot", "1", 0), chip("slot", "10", 240.5), chip("marker", "M1", 65.5, "intro")],
	camelot: "8A",
	musical: "Am",
	bpm: 105,
	genre: "Funk",
	publishedAt: "1970-01-01",
	tags: ["drums", "break"],
	...over,
});

const doc = (rows = [row()]): ExportSet => buildExportSet(rows, new Date("2026-12-16T12:34:56.000Z"));

test("buildExportSet keeps hot cue slots as a sparse map and markers sorted with labels", () => {
	const set = doc();
	assert.equal(set.format, "tidaluna-cue-set");
	assert.equal(set.version, 1);
	assert.equal(set.exportedAt, "2026-12-16T12:34:56.000Z");
	const track = set.tracks[0]!;
	assert.deepEqual(track.hotCues, { "1": 0, "10": 240.5 });
	assert.deepEqual(track.markers, [{ time: 65.5, label: "intro" }]);
	assert.equal(track.key, "8A");
	assert.equal(track.musicalKey, "Am");
	assert.equal(track.bpm, 105);
	assert.equal(track.genre, "Funk");
	assert.deepEqual(track.tags, ["drums", "break"]);
	assert.equal(track.publishedAt, "1970-01-01");
});

test("buildExportSet omits empty optional fields and unlabelled markers keep no label key", () => {
	const bare = row({ artist: "", duration: 0, genre: undefined, publishedAt: undefined, tags: [], camelot: undefined, musical: undefined, bpm: undefined, chips: [chip("marker", "M1", 12.3456)] });
	const track = doc([bare]).tracks[0]!;
	assert.equal("artist" in track, false);
	assert.equal("duration" in track, false);
	assert.equal("genre" in track, false);
	assert.equal("bpm" in track, false);
	assert.equal("tags" in track, false);
	assert.deepEqual(track.markers, [{ time: 12.346 }]);
	assert.equal("label" in track.markers[0]!, false);
	assert.deepEqual(track.hotCues, {});
});

test("rowsForExport keeps list order and filters by ids", () => {
	const a = row({ id: "1", title: "A" });
	const b = row({ id: "2", title: "B" });
	const c = row({ id: "3", title: "C" });
	assert.deepEqual(rowsForExport([a, b, c], ["3", "1"]).map((r) => r.id), ["1", "3"]);
	assert.deepEqual(rowsForExport([a, b, c]).map((r) => r.id), ["1", "2", "3"]);
});

test("hot cue labels are exported as hotCueLabels and used as chapter/Rekordbox names", () => {
	const labelled = row({
		chips: [chip("slot", "1", 10, "drop"), chip("slot", "2", 20), chip("marker", "M1", 30)],
	});
	const set = doc([labelled]);
	const track = set.tracks[0]!;
	assert.deepEqual(track.hotCues, { "1": 10, "2": 20 });
	assert.deepEqual(track.hotCueLabels, { "1": "drop" });
	assert.ok(!("label" in track.markers[0]!));
	assert.ok(exportChapters(set).includes("0:10 drop\n0:20 Cue 2\n0:30 M1"));
	const xml = exportRekordboxXml(set);
	assert.ok(xml.includes(`<POSITION_MARK Name="drop" Type="0" Start="10" Num="0"/>`));
	assert.ok(xml.includes(`<POSITION_MARK Name="Cue 2" Type="0" Start="20" Num="1"/>`));
	// No labels: field is omitted from the canonical doc
	assert.equal("hotCueLabels" in doc().tracks[0]!, false);
});

test("exportJson round-trips the canonical document", () => {
	const set = doc();
	const text = exportJson(set);
	assert.ok(text.endsWith("\n"));
	assert.deepEqual(JSON.parse(text), set);
});

test("exportM3U writes EXTINF lines with TIDAL track URLs and collapses newlines", () => {
	const set = doc([row({ title: "Line\nBreak", artist: "A\tB", duration: 300.4 }), row({ id: "200", title: "No artist", artist: "", duration: 0 })]);
	const lines = exportM3U(set).trimEnd().split("\n");
	assert.deepEqual(lines, [
		"#EXTM3U",
		"#EXTINF:300,A B - Line Break",
		"https://tidal.com/browse/track/100",
		"#EXTINF:-1,No artist",
		"https://tidal.com/browse/track/200",
	]);
});

test("chapterTime formats m:ss and h:mm:ss on whole seconds", () => {
	assert.equal(chapterTime(0), "0:00");
	assert.equal(chapterTime(65.9), "1:05");
	assert.equal(chapterTime(3599), "59:59");
	assert.equal(chapterTime(3661), "1:01:01");
});

test("exportChapters lists marks in time order, cue wins a near-tie, sections per track", () => {
	const set = doc([
		row({
			chips: [chip("marker", "M1", 10.02, "start"), chip("slot", "2", 10.0), chip("marker", "M1", 90), chip("slot", "1", 0)],
		}),
		row({ id: "200", title: "Second", artist: "", chips: [chip("marker", "M1", 5, "")] }),
	]);
	assert.equal(
		exportChapters(set),
		[
			"# Funky Drummer — James Brown",
			"0:00 Cue 1",
			"0:10 Cue 2",
			"1:30 M2",
			"",
			"# Second",
			"0:05 M1",
			"",
		].join("\n"),
	);
});

test("xmlEscape escapes markup and drops control characters", () => {
	assert.equal(xmlEscape(`a & b <c> "d" 'e'\u0000\u0007`), "a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;");
});

test("exportRekordboxXml maps hot cues 1-8 to A-H, 9-10 and markers to memory cues, escapes names", () => {
	const set = doc([
		row({
			title: `Tom & "Jerry" <live>`,
			chips: [chip("slot", "1", 1), chip("slot", "8", 8.25), chip("slot", "9", 9), chip("slot", "10", 10.125), chip("marker", "M1", 20, "beat & drop"), chip("marker", "M1", 30)],
		}),
	]);
	const xml = exportRekordboxXml(set, "Crate & co");
	assert.ok(xml.startsWith(`<?xml version="1.0" encoding="UTF-8"?>\n<DJ_PLAYLISTS Version="1.0.0">`));
	assert.ok(xml.includes(`	<PRODUCT Name="tidaluna-toolkit" Version="${PRODUCT_VERSION}" Company="vesahc"/>`));
	assert.ok(xml.includes(`Name="Tom &amp; &quot;Jerry&quot; &lt;live&gt;"`));
	assert.ok(xml.includes(`Artist="James Brown" Genre="Funk" TotalTime="300" AverageBpm="105" Tonality="Am" Year="1970"`));
	assert.ok(xml.includes(`<POSITION_MARK Name="Cue 1" Type="0" Start="1" Num="0"/>`));
	assert.ok(xml.includes(`<POSITION_MARK Name="Cue 8" Type="0" Start="8.25" Num="7"/>`));
	assert.ok(xml.includes(`<POSITION_MARK Name="Cue 9" Type="0" Start="9" Num="-1"/>`));
	assert.ok(xml.includes(`<POSITION_MARK Name="Cue 10" Type="0" Start="10.125" Num="-1"/>`));
	assert.ok(xml.includes(`<POSITION_MARK Name="beat &amp; drop" Type="0" Start="20" Num="-1"/>`));
	assert.ok(xml.includes(`<POSITION_MARK Name="M2" Type="0" Start="30" Num="-1"/>`));
	assert.ok(xml.includes(`<COLLECTION Entries="1">`));
	assert.ok(xml.includes(`<NODE Name="Crate &amp; co" Type="1" KeyType="0" Entries="1">`));
	assert.ok(xml.includes(`\n				<TRACK Key="100"/>\n			</NODE>`));
	assert.ok(xml.trimEnd().endsWith(`</DJ_PLAYLISTS>`));
});

test("exportRekordboxXml self-closes a track with no marks", () => {
	const set = doc([row({ chips: [] })]);
	const xml = exportRekordboxXml(set);
	assert.ok(xml.includes(`<TRACK TrackID="100" Name="Funky Drummer" Artist="James Brown"`));
	assert.ok(xml.includes(`Year="1970"/>`));
	assert.ok(!xml.includes("POSITION_MARK"));
});

test("renderExport names files per format and track count", () => {
	const date = new Date(2026, 11, 16);
	const one = doc();
	assert.deepEqual(renderExport(one, "json", date), {
		fileName: "cue-set-track-100-2026-12-16.json",
		mimeType: "application/json",
		content: exportJson(one),
	});
	const two = doc([row({ id: "1" }), row({ id: "2" })]);
	assert.equal(renderExport(two, "m3u", date).fileName, "cue-set-2-tracks-2026-12-16.m3u");
	assert.equal(renderExport(two, "m3u", date).mimeType, "audio/x-mpegurl");
	assert.equal(renderExport(one, "chapters", date).fileName, "cue-set-track-100-2026-12-16.txt");
	assert.equal(renderExport(one, "rekordbox", date).fileName, "cue-set-track-100-2026-12-16.xml");
	assert.equal(renderExport(one, "rekordbox", date).content, exportRekordboxXml(one));
	assert.equal(fileNameDate(date), "2026-12-16");
});

test("PRODUCT_VERSION stays in sync with the plugin package.json", () => {
	assert.equal(PRODUCT_VERSION, pkg.version);
});

const u16 = (bytes: Uint8Array, at: number) => bytes[at]! | (bytes[at + 1]! << 8);
const u32 = (bytes: Uint8Array, at: number) => (bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24)) >>> 0;
const ascii = (bytes: Uint8Array, at: number, len: number) => new TextDecoder().decode(bytes.subarray(at, at + len));

test("renderZip writes a readable store-only archive with all four formats", () => {
	const date = new Date(2026, 11, 16, 12, 0, 0);
	const set = doc();
	const zip = renderZip(set, date);
	assert.equal(zip.fileName, "cue-set-track-100-2026-12-16.zip");
	assert.equal(zip.mimeType, "application/zip");

	// Walk the local headers and decode each stored entry.
	const entries: { name: string; crc: number; data: string }[] = [];
	let pos = 0;
	while (u32(zip.bytes, pos) === 0x04034b50) {
		const method = u16(zip.bytes, pos + 8);
		const crc = u32(zip.bytes, pos + 14);
		const size = u32(zip.bytes, pos + 18);
		const nameLen = u16(zip.bytes, pos + 26);
		const extraLen = u16(zip.bytes, pos + 28);
		const name = ascii(zip.bytes, pos + 30, nameLen);
		const start = pos + 30 + nameLen + extraLen;
		entries.push({ name, crc, data: new TextDecoder().decode(zip.bytes.subarray(start, start + size)) });
		assert.equal(method, 0);
		pos = start + size;
	}
	assert.deepEqual(
		entries.map((entry) => entry.name),
		[
			"cue-set-track-100-2026-12-16.json",
			"cue-set-track-100-2026-12-16.m3u",
			"cue-set-track-100-2026-12-16.txt",
			"cue-set-track-100-2026-12-16.xml",
		],
	);
	assert.equal(entries[0]!.data, exportJson(set));
	assert.equal(entries[1]!.data, exportM3U(set));
	assert.equal(entries[2]!.data, exportChapters(set));
	assert.equal(entries[3]!.data, exportRekordboxXml(set));
	// CRC-32 of the bytes "hello" is 0x3610a686 — sanity-check our CRC via buildZip.
	const hello = buildZip([{ name: "a.txt", content: "hello" }], date);
	assert.equal(u32(hello, 14), 0x3610a686);

	// Walk the central directory that follows the local entries, then the EOCD record.
	let central = pos;
	for (let seen = 0; seen < 4; seen++) {
		assert.equal(u32(zip.bytes, central), 0x02014b50);
		central += 46 + u16(zip.bytes, central + 28);
	}
	assert.equal(u32(zip.bytes, central), 0x06054b50);
	assert.equal(u16(zip.bytes, central + 10), 4);
	assert.equal(u32(zip.bytes, central + 16), pos); // central directory offset
	assert.equal(central + 22, zip.bytes.length);
});
