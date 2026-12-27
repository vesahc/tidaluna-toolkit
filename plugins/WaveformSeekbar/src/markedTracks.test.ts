import assert from "node:assert/strict";
import { test } from "node:test";

import { addMarker, bpmColor, buildMarkedRows, camelotColor, camelotInRange, camelotOrder, collectMarkerLabels, compatibleCamelot, defaultSortDirection, emptyMarks, filterMarkedRows, filterSuggestions, keyDisplay, normalizeTags, parseCamelot, parseTags, rowSummary, setSlot, setSlotLabel, sortMarkedRows } from "./cues.ts";

test("buildMarkedRows lists only tracks with marks, sorted by title, with sorted chips", () => {
	let b = setSlot(emptyMarks(), 1, 42);
	b = addMarker(b, 10, "intro");
	b = addMarker(b, 30);
	let a = addMarker(emptyMarks(), 5);
	const rows = buildMarkedRows(
		{ "2": b, "1": a, "3": emptyMarks() },
		{ "2": { title: "zeta", artist: "Artist B", duration: 200 }, "1": { title: "Alpha", artist: "Artist A", duration: 100 } },
	);
	assert.deepEqual(
		rows.map((r) => r.title),
		["Alpha", "zeta"],
	);
	assert.equal(rows[0]!.id, "1");
	assert.equal(rows[0]!.duration, 100);
	const zeta = rows[1]!;
	assert.equal(zeta.artist, "Artist B");
	assert.deepEqual(zeta.chips, [
		{ kind: "marker", badge: "M1", time: 10, timeText: "0:10", label: "intro" },
		{ kind: "marker", badge: "M2", time: 30, timeText: "0:30" },
		{ kind: "slot", badge: "1", time: 42, timeText: "0:42" },
	]);
});

test("buildMarkedRows falls back for missing or blank metadata and broken marks", () => {
	const rows = buildMarkedRows(
		{ "99": { slots: [1, null], markers: [{ time: 2 }, { time: 3 }] }, "50": { markers: [{ time: 1 }] } },
		{ "99": { title: "   ", artist: "", duration: 0 }, "50": { title: "Known", duration: -5 } },
	);
	// "Known" sorts before the fallback "Track 99"
	assert.equal(rows[0]!.title, "Known");
	assert.equal(rows[0]!.duration, 0);
	assert.equal(rows[1]!.title, "Track 99");
	assert.equal(rows[1]!.artist, "");
	assert.equal(rows[1]!.duration, 0);
	assert.equal(rows[1]!.chips[0]!.kind, "slot", "cue at 1 s sorts before marker at 2 s");
	assert.equal(buildMarkedRows({}, {}).length, 0);
});

test("filterMarkedRows requires every token to match title, artist or id", () => {
	const rows = buildMarkedRows(
		{ "10": setSlot(emptyMarks(), 1, 1), "20": setSlot(emptyMarks(), 2, 2) },
		{ "10": { title: "Blue Monday" }, "20": { title: "New Dawn", artist: "Blue Sky" } },
	);
	assert.equal(filterMarkedRows(rows, "").length, 2);
	assert.equal(filterMarkedRows(rows, "  ").length, 2);
	assert.deepEqual(
		filterMarkedRows(rows, "blue").map((r) => r.id),
		["10", "20"],
	);
	assert.deepEqual(
		filterMarkedRows(rows, "blue monday").map((r) => r.id),
		["10"],
	);
	assert.deepEqual(
		filterMarkedRows(rows, "sky").map((r) => r.id),
		["20"],
	);
	assert.equal(filterMarkedRows(rows, "zzz").length, 0);
});

test("rowSummary counts cues and markers separately", () => {
	const rows = buildMarkedRows({ "1": { slots: [null, 5], markers: [{ time: 1 }, { time: 2 }] } }, { "1": { title: "T" } });
	assert.equal(rowSummary(rows[0]!), "1 cue · 2 markers");
	const onlyMarkers = buildMarkedRows({ "2": { markers: [{ time: 1 }] } }, { "2": { title: "T" } });
	assert.equal(rowSummary(onlyMarkers[0]!), "1 marker");
	assert.equal(rows[0]!.chips.length, 3);
});

test("keyDisplay converts TIDAL pitch classes to Camelot and musical names", () => {
	assert.deepEqual(keyDisplay("A", "MINOR"), { camelot: "8A", musical: "Am" });
	assert.deepEqual(keyDisplay("C", "MAJOR"), { camelot: "8B", musical: "C" });
	assert.deepEqual(keyDisplay("FSharp", "MAJOR"), { camelot: "2B", musical: "F#" });
	assert.deepEqual(keyDisplay("Eb", "minor"), { camelot: "2A", musical: "Ebm" });
	assert.deepEqual(keyDisplay("G#", "MINOR"), { camelot: "1A", musical: "Abm" });
	assert.deepEqual(keyDisplay("Bb", "MAJOR"), { camelot: "6B", musical: "Bb" });
	assert.deepEqual(keyDisplay("C", "DORIAN"), { camelot: "5A", musical: "Cm" }, "modes map by quality");
	assert.deepEqual(keyDisplay("huh", "MAJOR"), {});
	assert.deepEqual(keyDisplay("UNKNOWN", "MAJOR"), {});
	assert.deepEqual(keyDisplay(undefined, undefined), {});
	assert.equal(camelotOrder("8A"), 8);
	assert.equal(camelotOrder("8B"), 108);
	assert.equal(camelotOrder("nope"), undefined);
});

test("normalizeTags and parseTags clean, dedupe and cap tags", () => {
	assert.deepEqual(normalizeTags([" soul ", "Drums", "drums", "", "x".repeat(40)]), ["soul", "Drums", "x".repeat(24)]);
	assert.deepEqual(parseTags("soul, drums ,,loop"), ["soul", "drums", "loop"]);
	assert.deepEqual(normalizeTags("nope"), []);
	assert.deepEqual(parseTags("   "), []);
});

test("buildMarkedRows carries key, bpm, genre, dates and tags from meta", () => {
	const rows = buildMarkedRows(
		{ "1": setSlot(emptyMarks(), 1, 5) },
		{ "1": { title: "T", key: "A", keyScale: "MINOR", bpm: 124.5, genre: "Funk", publishedAt: "2019-03-01", addedAt: 1000, updatedAt: 2000, tags: ["loop", " loop ", "soul"] } },
	);
	const row = rows[0]!;
	assert.equal(row.key, "8A · Am");
	assert.equal(row.camelot, "8A");
	assert.equal(row.musical, "Am");
	assert.equal(row.bpm, 124.5);
	assert.equal(row.genre, "Funk");
	assert.equal(row.publishedAt, "2019-03-01");
	assert.equal(row.addedAt, 1000);
	assert.equal(row.updatedAt, 2000);
	assert.deepEqual(row.tags, ["loop", "soul"]);
});

test("sortMarkedRows sorts and puts missing values last", () => {
	const rows = buildMarkedRows(
		{
			"1": setSlot(emptyMarks(), 1, 1),
			"2": { slots: [1, 2], markers: [{ time: 3 }] },
			"3": setSlot(emptyMarks(), 1, 1),
			"4": setSlot(emptyMarks(), 1, 1),
		},
		{
			"1": { title: "Beta", artist: "Zed", bpm: 100, key: "A", keyScale: "MINOR", addedAt: 300, updatedAt: 100, publishedAt: "2020-01-01", duration: 200 },
			"2": { title: "Alpha", artist: "Amy", bpm: 140, key: "C", keyScale: "MAJOR", addedAt: 200, updatedAt: 300, publishedAt: "2018-01-01", duration: 100 },
			"3": { title: "Gamma", artist: "Amy", addedAt: 100, updatedAt: 200, duration: 300 },
			"4": { title: "Delta", artist: "Bob", addedAt: 400, updatedAt: 400, publishedAt: "2021-01-01", duration: 150 },
		},
	);
	assert.deepEqual(sortMarkedRows(rows, "title").map((r) => r.title), ["Alpha", "Beta", "Delta", "Gamma"]);
	assert.deepEqual(sortMarkedRows(rows, "artist").map((r) => r.title), ["Alpha", "Gamma", "Delta", "Beta"]);
	assert.deepEqual(sortMarkedRows(rows, "added").map((r) => r.title), ["Delta", "Beta", "Alpha", "Gamma"]);
	assert.deepEqual(sortMarkedRows(rows, "edited").map((r) => r.title), ["Delta", "Alpha", "Gamma", "Beta"]);
	assert.deepEqual(sortMarkedRows(rows, "published").map((r) => r.title), ["Delta", "Beta", "Alpha", "Gamma"]);
	assert.deepEqual(sortMarkedRows(rows, "bpm").map((r) => r.title), ["Beta", "Alpha", "Delta", "Gamma"]);
	assert.deepEqual(sortMarkedRows(rows, "key").map((r) => r.title), ["Beta", "Alpha", "Delta", "Gamma"], "8A before 8B, unknowns last alphabetically");
	assert.deepEqual(sortMarkedRows(rows, "duration").map((r) => r.title), ["Alpha", "Delta", "Beta", "Gamma"]);
	assert.deepEqual(sortMarkedRows(rows, "marks").map((r) => r.title), ["Alpha", "Beta", "Delta", "Gamma"]);
});

test("filterMarkedRows supports field tokens alongside free text", () => {
	const rows = buildMarkedRows(
		{ "1": setSlot(emptyMarks(), 1, 1), "2": addMarker(emptyMarks(), 2), "3": setSlot(emptyMarks(), 1, 1) },
		{
			"1": { title: "Blue Monday", genre: "Synthpop", key: "A", keyScale: "MINOR", bpm: 124, addedAt: new Date(2026, 11, 16, 12).getTime(), tags: ["sample", "loop"] },
			"2": { title: "New Dawn", genre: "Funk", key: "C", keyScale: "MAJOR", bpm: 95, addedAt: new Date(2025, 0, 2, 12).getTime(), publishedAt: "2019-03-01", tags: ["drums"] },
			"3": { title: "Third", genre: "Funk", bpm: 102 },
		},
	);
	assert.deepEqual(filterMarkedRows(rows, "tag:loop").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "genre:funk").map((r) => r.id), ["2", "3"]);
	assert.deepEqual(filterMarkedRows(rows, "key:8a").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "key:am").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "bpm:90-110").map((r) => r.id), ["2", "3"]);
	assert.deepEqual(filterMarkedRows(rows, "bpm:124").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "has:cues").map((r) => r.id), ["1", "3"]);
	assert.deepEqual(filterMarkedRows(rows, "has:markers").map((r) => r.id), ["2"]);
	assert.deepEqual(filterMarkedRows(rows, "has:tags").map((r) => r.id), ["1", "2"]);
	assert.deepEqual(filterMarkedRows(rows, "added:2026-12").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "published:2019").map((r) => r.id), ["2"]);
	assert.deepEqual(filterMarkedRows(rows, "funk drums").map((r) => r.id), ["2"], "free text sees tags and genre");
	assert.deepEqual(filterMarkedRows(rows, "unknown:thing").length, 0);
});

test("filter tokens cover artist, title, tag prefix, ranges and comparators, and suggest values", () => {
	const rows = buildMarkedRows(
		{ "1": setSlot(emptyMarks(), 1, 1), "2": addMarker(emptyMarks(), 2), "3": setSlot(emptyMarks(), 1, 1) },
		{
			"1": { title: "Blue Monday", artist: "New Order", duration: 450, genre: "Synthpop", bpm: 124, addedAt: new Date(2026, 11, 16, 12).getTime(), publishedAt: "2019-03-01", tags: ["sample", "bass"] },
			"2": { title: "New Dawn", artist: "Solar Fields", duration: 200, genre: "Funk", bpm: 95, addedAt: new Date(2025, 0, 2, 12).getTime(), publishedAt: "2021-07-01", tags: ["drums", "bassline"] },
			"3": { title: "Third", artist: "Other", duration: 120, genre: "Funk", bpm: 102, tags: ["breaks"] },
		},
	);
	assert.deepEqual(filterMarkedRows(rows, "artist:solar").map((r) => r.id), ["2"]);
	assert.deepEqual(filterMarkedRows(rows, "title:blue").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "tag:ba").map((r) => r.id), ["1", "2"], "prefix match as you type");
	assert.deepEqual(filterMarkedRows(rows, "tag:bass").map((r) => r.id), ["1", "2"]);
	assert.deepEqual(filterMarkedRows(rows, "tag:breaks").map((r) => r.id), ["3"]);
	assert.deepEqual(filterMarkedRows(rows, "bpm:>=100").map((r) => r.id), ["1", "3"]);
	assert.deepEqual(filterMarkedRows(rows, "bpm:<100").map((r) => r.id), ["2"]);
	assert.deepEqual(filterMarkedRows(rows, "duration:>3:00").map((r) => r.id), ["1", "2"]);
	assert.deepEqual(filterMarkedRows(rows, "duration:100-250").map((r) => r.id), ["2", "3"]);
	assert.deepEqual(filterMarkedRows(rows, "published:2019..2020").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "published:>=2021").map((r) => r.id), ["2"]);
	assert.deepEqual(filterMarkedRows(rows, "has:key").map((r) => r.id), []);
	assert.deepEqual(filterMarkedRows(rows, "124").map((r) => r.id), ["1"], "free text sees a raw BPM");
	assert.deepEqual(filterMarkedRows(rows, "3:20").map((r) => r.id), ["2"], "free text sees a formatted duration");
	assert.deepEqual(filterMarkedRows(rows, "2019").map((r) => r.id), ["1"], "free text sees the release year");
	// Suggestions complete the token being typed, keeping earlier tokens
	assert.deepEqual(filterSuggestions(rows, "tag:ba"), ["tag:bass", "tag:bassline"]);
	assert.deepEqual(filterSuggestions(rows, "genre:funk tag:ba"), ["genre:funk tag:bass", "genre:funk tag:bassline"]);
	assert.deepEqual(filterSuggestions(rows, "ta"), ["tag:"], "bare prefix suggests field names");
	assert.deepEqual(filterSuggestions(rows, "ba"), ["tag:bass", "tag:bassline"], "bare prefix also suggests matching values");
	assert.deepEqual(filterSuggestions(rows, "ss"), ["tag:bass", "tag:bassline"], "values containing the letters also match");
	assert.deepEqual(filterSuggestions(rows, "genre:funk b"), ["genre:funk bpm:", "genre:funk tag:bass", "genre:funk tag:bassline", "genre:funk tag:breaks", "genre:funk title:Blue Monday"]);
	assert.deepEqual(filterSuggestions(rows, "funk"), ["genre:Funk"]);
});

test("filterMarkedRows matches marker labels with label:, has:label and free text", () => {
	const rows = buildMarkedRows(
		{
			"1": addMarker(emptyMarks(), 5, "Drop"),
			"2": addMarker(emptyMarks(), 8, "intro loop"),
			"3": addMarker(emptyMarks(), 9),
		},
		{ "1": { title: "A" }, "2": { title: "B" }, "3": { title: "C" } },
	);
	assert.deepEqual(filterMarkedRows(rows, "label:drop").map((r) => r.id), ["1"]);
	assert.deepEqual(filterMarkedRows(rows, "label:INTRO").map((r) => r.id), ["2"]);
	assert.deepEqual(filterMarkedRows(rows, "label:o").map((r) => r.id), ["1", "2"], "substring match, case-insensitive");
	assert.deepEqual(filterMarkedRows(rows, "has:label").map((r) => r.id), ["1", "2"]);
	assert.deepEqual(filterMarkedRows(rows, "has:labels").map((r) => r.id), ["1", "2"]);
	assert.deepEqual(filterMarkedRows(rows, "drop").map((r) => r.id), ["1"], "free text sees marker labels");
	assert.equal(filterMarkedRows(rows, "has:label has:cues").length, 0);
});

test("filterMarkedRows negates tokens with a - or ! prefix and accepts has:unlabeled", () => {
	const rows = buildMarkedRows(
		{
			"1": addMarker(emptyMarks(), 5, "Drop"),
			"2": addMarker(emptyMarks(), 8, "intro loop"),
			"3": addMarker(emptyMarks(), 9),
		},
		{ "1": { title: "A", tags: ["sample"] }, "2": { title: "B", tags: ["loop"] }, "3": { title: "C" } },
	);
	assert.deepEqual(filterMarkedRows(rows, "-has:label").map((r) => r.id), ["3"]);
	assert.deepEqual(filterMarkedRows(rows, "!has:label").map((r) => r.id), ["3"]);
	assert.deepEqual(filterMarkedRows(rows, "has:markers -has:label").map((r) => r.id), ["3"]);
	assert.deepEqual(filterMarkedRows(rows, "-label:drop").map((r) => r.id), ["2", "3"]);
	assert.deepEqual(filterMarkedRows(rows, "-tag:loop").map((r) => r.id), ["1", "3"]);
	assert.deepEqual(filterMarkedRows(rows, "-drop").map((r) => r.id), ["2", "3"], "free text can be negated too");
	assert.deepEqual(filterMarkedRows(rows, "has:unlabeled").map((r) => r.id), ["3"]);
	assert.deepEqual(filterMarkedRows(rows, "-has:unlabeled").map((r) => r.id), ["1", "2"]);
	assert.deepEqual(filterMarkedRows(rows, "-has:label has:cues").length, 0);
	assert.deepEqual(filterSuggestions(rows, "-ha"), ["-has:"], "suggestions keep the negation prefix");
	assert.deepEqual(filterSuggestions(rows, "-has:un"), ["-has:unlabeled"]);
	assert.deepEqual(filterSuggestions(rows, "-label:dr"), ["-label:Drop"]);
	assert.deepEqual(filterSuggestions(rows, "tag:sample -ha"), ["tag:sample -has:"]);
});

test("buildMarkedRows gives hot cue chips their label from slotLabels", () => {
	let marks = setSlot(emptyMarks(), 1, 42);
	marks = setSlotLabel(marks, 1, "drop");
	marks = addMarker(marks, 10, "intro");
	const rows = buildMarkedRows({ "1": marks }, { "1": { title: "A", duration: 100 } });
	assert.deepEqual(rows[0]!.chips, [
		{ kind: "marker", badge: "M1", time: 10, timeText: "0:10", label: "intro" },
		{ kind: "slot", badge: "1", time: 42, timeText: "0:42", label: "drop" },
	]);
});

test("collectMarkerLabels dedupes case-insensitively and sorts", () => {
	const a = addMarker(addMarker(emptyMarks(), 1, " intro "), 2, "Drop");
	const b = addMarker(emptyMarks(), 3, "INTRO");
	const c = addMarker(emptyMarks(), 4);
	assert.deepEqual(collectMarkerLabels({ "1": a, "2": b, "3": c, "4": { slots: [], markers: [{ time: 1, label: "break" }] } }), ["break", "Drop", "intro"]);
	assert.deepEqual(collectMarkerLabels({}), []);
});

test("camelotColor and bpmColor give stable, distinct colours", () => {
	assert.equal(camelotColor("1A"), "hsl(0 70% 58%)");
	assert.equal(camelotColor("1B"), "hsl(0 90% 72%)");
	assert.equal(camelotColor("8A"), "hsl(210 70% 58%)");
	assert.notEqual(camelotColor("8A"), camelotColor("8B"));
	assert.equal(camelotColor(undefined), undefined);
	assert.equal(camelotColor("nope"), undefined);
	assert.equal(bpmColor(60), "hsl(210 80% 64%)");
	assert.equal(bpmColor(120), "hsl(105 80% 64%)");
	assert.equal(bpmColor(200), "hsl(0 80% 64%)", "clamped at the fast end");
	assert.equal(bpmColor(undefined), undefined);
	assert.notEqual(bpmColor(90), bpmColor(140));
});

test("sort direction flips order; date and mark sorts default to descending", () => {
	const rows = buildMarkedRows(
		{ "1": setSlot(emptyMarks(), 1, 1), "2": setSlot(emptyMarks(), 1, 1), "3": setSlot(emptyMarks(), 1, 1) },
		{ "1": { title: "A", addedAt: 1000, updatedAt: 3000 }, "2": { title: "B", addedAt: 3000, updatedAt: 1000 }, "3": { title: "C" } },
	);
	assert.equal(defaultSortDirection("added"), "desc");
	assert.equal(defaultSortDirection("title"), "asc");
	assert.deepEqual(sortMarkedRows(rows, "added").map((r) => r.title), ["B", "A", "C"]);
	assert.deepEqual(sortMarkedRows(rows, "added", "asc").map((r) => r.title), ["A", "B", "C"], "unknown last either way");
	assert.deepEqual(sortMarkedRows(rows, "title", "desc").map((r) => r.title), ["C", "B", "A"]);
	assert.deepEqual(sortMarkedRows(rows, "edited").map((r) => r.title), ["A", "B", "C"]);
});

test("compatibleCamelot finds harmonic neighbours, wrapping 1 and 12", () => {
	assert.deepEqual(compatibleCamelot("8A"), ["8A", "7A", "9A", "8B"]);
	assert.deepEqual(compatibleCamelot("1B"), ["1B", "12B", "2B", "1A"]);
	assert.deepEqual(compatibleCamelot("12a"), ["12A", "11A", "1A", "12B"]);
	assert.deepEqual(compatibleCamelot("nope"), []);
	assert.equal(parseCamelot("8A")?.n, 8);
	assert.equal(parseCamelot("13A"), undefined);
});

test("camelotInRange supports inclusive and wrap-around ranges with optional letters", () => {
	assert.equal(camelotInRange("7A", "7A-9A"), true);
	assert.equal(camelotInRange("8A", "7A-9A"), true);
	assert.equal(camelotInRange("9A", "7A-9A"), true);
	assert.equal(camelotInRange("8B", "7A-9A"), false);
	assert.equal(camelotInRange("10A", "7A-9A"), false);
	assert.equal(camelotInRange("8B", "7-9"), true, "no letters means either letter");
	assert.equal(camelotInRange("11A", "11A-2A"), true, "wrap-around");
	assert.equal(camelotInRange("1A", "11A-2A"), true);
	assert.equal(camelotInRange("3A", "11A-2A"), false);
	assert.equal(camelotInRange(undefined, "7A-9A"), false);
	assert.equal(camelotInRange("8A", "nope"), false);
});

test("filterMarkedRows supports Camelot ranges and compat:", () => {
	const rows = buildMarkedRows(
		{ "1": setSlot(emptyMarks(), 1, 1), "2": setSlot(emptyMarks(), 1, 1), "3": setSlot(emptyMarks(), 1, 1), "4": setSlot(emptyMarks(), 1, 1) },
		{
			"1": { title: "A", key: "A", keyScale: "MINOR" }, // 8A
			"2": { title: "B", key: "C", keyScale: "MAJOR" }, // 8B
			"3": { title: "C", key: "E", keyScale: "MINOR" }, // 9A
			"4": { title: "D", key: "D", keyScale: "MINOR" }, // 7A
		},
	);
	assert.deepEqual(filterMarkedRows(rows, "key:7A-8A").map((r) => r.id), ["1", "4"]);
	assert.deepEqual(filterMarkedRows(rows, "compat:8A").map((r) => r.id), ["1", "2", "3", "4"]); // all four are neighbours of 8A
});
