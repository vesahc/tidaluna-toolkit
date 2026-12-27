import assert from "node:assert/strict";
import { test } from "node:test";

import { emptyMarks, setSlot, setSlotLabel, addMarker } from "./cues.ts";
import { decodeShareLink, deepShareLink, earliestMarkTime, encodeShareLink, shareLinkText, tidalTrackUrl, SHARE_LINK_MAX_LENGTH, SHARE_PAGE_ORIGIN, SHARE_PAGE_PATH } from "./shareLink.ts";

const payloadOf = (link: string) => new URL(link).searchParams.get("d")!;

test("encodeShareLink and decodeShareLink round-trip a track's cues, labels and markers", () => {
	let marks = setSlot(emptyMarks(), 1, 12.5);
	marks = setSlot(marks, 4, 62.25);
	marks = setSlotLabel(marks, 1, "drop");
	marks = setSlotLabel(marks, 4, "vocal chop");
	marks = addMarker(marks, 5, "intro");
	marks = addMarker(marks, 90.3333);
	const link = encodeShareLink("1234567", marks, 12.5);
	assert.ok(link !== undefined && link.startsWith(`${SHARE_PAGE_ORIGIN}${SHARE_PAGE_PATH}?d=`), "link is the HTTPS bounce-page form so chat apps linkify it");
	const shared = decodeShareLink(link!);
	assert.ok(shared !== undefined);
	assert.equal(shared!.id, "1234567");
	assert.equal(shared!.at, 12.5);
	assert.deepEqual(shared!.marks.slots, [12.5, null, null, 62.25, null, null, null, null, null, null]);
	assert.deepEqual(shared!.marks.slotLabels, ["drop", null, null, "vocal chop", null, null, null, null, null, null]);
	assert.deepEqual(shared!.marks.markers, [
		{ time: 5, label: "intro" },
		{ time: 90.333 },
	]);
});

test("decodeShareLink accepts the bounce page and the direct deep link, and rejects other URLs", () => {
	let marks = addMarker(emptyMarks(), 7, "break");
	const link = encodeShareLink("99", marks)!;
	const deep = deepShareLink(payloadOf(link));
	assert.equal(deep, `tidaLuna://waveform-seekbar/share?d=${payloadOf(link)}`);
	assert.ok(decodeShareLink(deep) !== undefined, "direct deep link (what the bounce page redirects to)");
	assert.ok(decodeShareLink(deep.replace("tidaLuna://", "tidaluna://")) !== undefined, "lowercased protocol");
	assert.equal(decodeShareLink("https://tidal.com/track/99"), undefined);
	assert.equal(decodeShareLink("https://vesahc.github.io/tidaluna-toolkit/other/?d=abc"), undefined);
	assert.equal(decodeShareLink("https://evil.example/tidaluna-toolkit/share/?d=abc"), undefined);
	assert.equal(decodeShareLink("tidaLuna://waveform-seekbar/other?d=abc"), undefined);
	assert.equal(decodeShareLink("tidaLuna://elsewhere/share?d=abc"), undefined);
	assert.equal(decodeShareLink("tidaLuna://waveform-seekbar/share?d=***"), undefined);
	assert.equal(decodeShareLink("tidaLuna://waveform-seekbar/share"), undefined);
	assert.equal(decodeShareLink(`${SHARE_PAGE_ORIGIN}${SHARE_PAGE_PATH}`), undefined);
	assert.equal(decodeShareLink("not a url"), undefined);
	assert.equal(decodeShareLink(""), undefined);
});

test("decodeShareLink rejects bad payloads and clamps oversized fields", () => {
	const bad = (doc: unknown) => `tidaLuna://waveform-seekbar/share?d=${Buffer.from(JSON.stringify(doc)).toString("base64url")}`;
	assert.equal(decodeShareLink(bad({ v: 2, id: "1" })), undefined, "wrong version");
	assert.equal(decodeShareLink(bad({ v: 1, id: "../evil" })), undefined, "bad track id");
	assert.equal(decodeShareLink(bad({ v: 1 })), undefined, "missing id");
	assert.equal(decodeShareLink(bad([1, 2])), undefined, "not an object");
	const partial = decodeShareLink(bad({ v: 1, id: "1", cues: { 99: { t: 5 }, 1: { t: -2 }, 2: { t: 8, l: "  long label  " } } }));
	assert.ok(partial !== undefined);
	assert.deepEqual(partial.marks.slots, [null, 8, null, null, null, null, null, null, null, null], "bad slots and negative times drop, invalid slot 99 is ignored");
	assert.equal(partial.marks.slotLabels![1], "long label", "label on a valid cue is trimmed");
	const shared = decodeShareLink(bad({ v: 1, id: "1", at: -4, cues: { 1: { t: 10, l: "x".repeat(40) } }, markers: [{ t: 9, l: "b" }, { t: 2, l: "a" }, { t: "nope" }] }))!;
	assert.equal(shared.at, undefined, "negative start time is dropped");
	assert.equal(shared.marks.slotLabels![0], "x".repeat(32), "labels are capped at 32 characters");
	assert.deepEqual(shared.marks.markers.map((m) => m.label), ["a", "b"], "markers come back sorted and invalid ones drop");
	assert.equal(decodeShareLink(`tidaLuna://waveform-seekbar/share?d=${"a".repeat(SHARE_LINK_MAX_LENGTH)}`), undefined, "oversized links are refused");
});

test("encodeShareLink and shareLinkText handle ids, empty marks and the single-line clipboard text", () => {
	assert.equal(encodeShareLink("", emptyMarks()), undefined);
	assert.equal(encodeShareLink("12 34", emptyMarks()), undefined);
	const bare = decodeShareLink(encodeShareLink("42", emptyMarks())!)!;
	assert.deepEqual(bare.marks, { slots: new Array(10).fill(null), markers: [] });
	assert.equal(bare.at, undefined);
	assert.equal(tidalTrackUrl("42"), "https://tidal.com/track/42");
	const text = shareLinkText("42", addMarker(emptyMarks(), 3, "intro"), 3)!;
	assert.equal(text.split("\n").length, 1, "one line: the share link only, no plain TIDAL link");
	assert.ok(text.startsWith(`${SHARE_PAGE_ORIGIN}${SHARE_PAGE_PATH}?d=`));
	assert.equal(decodeShareLink(text)!.marks.markers[0]!.label, "intro");
});

test("share links carry optional title, artist and cover details for the page card", () => {
	const cover = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
	const marks = addMarker(emptyMarks(), 8, "loop");
	const link = encodeShareLink("555", marks, 8, { title: "  Lil Mama Bad As Hell  ", artist: "DJ Nate", cover })!;
	const shared = decodeShareLink(link)!;
	assert.deepEqual(shared.info, { title: "Lil Mama Bad As Hell", artist: "DJ Nate", cover });
	assert.equal(decodeShareLink(encodeShareLink("555", marks)!)!.info, undefined, "no details block when none were given");
	const bad = decodeShareLink(encodeShareLink("555", marks, 8, { title: "x".repeat(200), cover: "../evil" })!)!;
	assert.equal(bad.info!.title!.length, 120, "titles are capped");
	assert.equal(bad.info!.cover, undefined, "bad cover ids drop");
});

test("a top-level at param points the share link at one specific mark", () => {
	const marks = addMarker(addMarker(emptyMarks(), 5, "intro"), 30, "drop");
	const link = encodeShareLink("77", marks, 5)!;
	const deep = deepShareLink(payloadOf(link), 30);
	assert.ok(deep.endsWith("&at=30"));
	assert.equal(decodeShareLink(deep)!.at, 30);
	assert.equal(decodeShareLink(link)!.at, 5, "no at param keeps the payload start");
	assert.equal(decodeShareLink(`${link}&at=nope`)!.at, 5, "invalid at keeps the payload start");
	assert.equal(decodeShareLink(`${link}&at=-3`)!.at, 5, "negative at keeps the payload start");
});

test("earliestMarkTime picks the earliest hot cue or marker", () => {
	assert.equal(earliestMarkTime(undefined), undefined);
	assert.equal(earliestMarkTime(emptyMarks()), undefined);
	let marks = setSlot(emptyMarks(), 3, 40);
	marks = setSlot(marks, 1, 12.5);
	marks = addMarker(marks, 5, "intro");
	assert.equal(earliestMarkTime(marks), 5);
	marks = addMarker(marks, 2, "intro");
	assert.equal(earliestMarkTime(marks), 2);
});
