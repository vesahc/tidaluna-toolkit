import assert from "node:assert/strict";
import test from "node:test";

import { applyBackup, backupFileName, buildBackup, exportBackupJson, parseBackup, type BackupStores } from "./backupSet.ts";

const stores = (): BackupStores => ({
	marks: {
		"1": { slots: [10, null, null, null, null, null, null, null, null, null], markers: [{ time: 5, label: "intro" }] },
		"2": { slots: [null, null, null, null, null, null, null, null, null, null], markers: [{ time: 7 }], slotLabels: [null, "drop", null, null, null, null, null, null, null, null] },
	},
	meta: { "1": { title: "One", tags: ["a"] }, "2": { title: "Two", bpm: 120 } },
	views: [{ id: "view-1", name: "Funk", query: "genre:funk", sort: "bpm", direction: "asc", pinned: ["1"] }],
});

test("buildBackup round-trips through parseBackup and drops peaks", () => {
	const doc = buildBackup(stores(), new Date("2026-12-17T00:00:00.000Z"));
	assert.equal(doc.format, "tidaluna-backup");
	assert.equal(doc.version, 1);
	assert.equal(doc.exportedAt, "2026-12-17T00:00:00.000Z");
	const text = exportBackupJson(doc);
	assert.ok(text.endsWith("\n"));
	const parsed = parseBackup(text);
	assert.ok(parsed.ok);
	if (!parsed.ok) return;
	assert.deepEqual(parsed.doc, doc);
	assert.equal("peaks" in parsed.doc.data, false);
});

test("parseBackup rejects bad JSON, wrong format/version and empty data", () => {
	assert.deepEqual(parseBackup("{"), { ok: false, error: "That file is not valid JSON." });
	assert.equal(parseBackup("[]").ok, false);
	assert.equal(parseBackup(JSON.stringify({ format: "nope", version: 1, data: {} })).ok, false);
	assert.equal(parseBackup(JSON.stringify({ format: "tidaluna-backup", version: 2, data: {} })).ok, false);
	assert.equal(parseBackup(JSON.stringify({ format: "tidaluna-backup", version: 1 })).ok, false);
	assert.equal(parseBackup(JSON.stringify({ format: "tidaluna-backup", version: 1, data: { marks: {}, meta: {}, views: [] } })).ok, false);
	assert.ok(parseBackup(JSON.stringify({ format: "tidaluna-backup", version: 1, data: { marks: { "9": { slots: [], markers: [] } } } })).ok, "marks only is fine");
});

test("applyBackup replaces backup tracks, keeps local-only ones, merges views by id", () => {
	const backup = buildBackup(stores());
	const local: BackupStores = {
		marks: {
			"1": { slots: [99, null, null, null, null, null, null, null, null, null], markers: [] },
			"3": { slots: [null, null, null, null, null, null, null, null, null, null], markers: [{ time: 1 }] },
		},
		meta: { "1": { title: "Local one", tags: ["kept"] }, "3": { title: "Local three" } },
		views: [
			{ id: "view-1", name: "Old Funk", query: "", sort: "title", direction: "asc" },
			{ id: "view-9", name: "Local view", query: "", sort: "title", direction: "asc" },
		],
	};
	const upd = applyBackup(backup, local);
	assert.equal(upd.tracks, 2);
	assert.equal(upd.replacedMarks, 1);
	assert.equal(upd.addedMarks, 1);
	assert.deepEqual(upd.marks["1"]!.slots[0], 10, "backup overwrote local cue");
	assert.deepEqual(upd.marks["2"]!.slotLabels?.[1], "drop");
	assert.deepEqual(upd.meta["1"], { title: "One", tags: ["a"] });
	assert.equal("3" in upd.marks, false, "local-only track untouched");
	// Views: same id replaced, local-only view preserved
	assert.deepEqual(upd.views.map((v) => `${v.id}:${v.name}`), ["view-1:Funk", "view-9:Local view"]);
	// Applying over the backup itself is idempotent
	const merged: BackupStores = { marks: { ...local.marks, ...upd.marks }, meta: { ...local.meta, ...upd.meta }, views: upd.views };
	const again = applyBackup(backup, merged);
	assert.equal(again.replacedMarks, 2);
	assert.equal(again.addedMarks, 0);
	assert.deepEqual(again.views, upd.views);
});

test("backup includes settings, sanitises them and applies them on restore", () => {
	const withSettings = buildBackup({ ...stores(), settings: { enabled: true, hotkeys: false, colorMode: "mono", timePlacement: "beside", markerBand: "above", liftControls: true, liftBreathing: 12, liftRightControls: false, extendLeft: false, showMarkedTracks: false, zoom: true } });
	assert.deepEqual(withSettings.data.settings, { enabled: true, hotkeys: false, colorMode: "mono", timePlacement: "beside", markerBand: "above", liftControls: true, liftBreathing: 12, liftRightControls: false, extendLeft: false, showMarkedTracks: false, zoom: true });
	const parsed = parseBackup(JSON.stringify({ format: "tidaluna-backup", version: 1, data: { marks: {}, meta: {}, views: [], settings: { hotkeys: false, colorMode: "bogus", timePlacement: "sideways", markerBand: "middle", zoom: "yes", liftBreathing: 7, extra: 1 } } }));
	assert.ok(parsed.ok);
	if (!parsed.ok) return;
	assert.deepEqual(parsed.doc.data.settings, { hotkeys: false }, "bad values/unknown keys dropped; settings-only backup accepted");
	const upd = applyBackup(parsed.doc, stores());
	assert.deepEqual(upd.settings, { hotkeys: false });
	// Settings-only backup round-trips with no track entries
	assert.deepEqual(applyBackup(withSettings, stores()).settings, withSettings.data.settings);
	assert.equal("settings" in buildBackup(stores()).data, false, "no settings passed -> field omitted");
});

test("backup includes linked playlist targets and restores them in place of local links", () => {
	const links = [{ uuid: "pl-1", title: "Marked Tracks", removeUnmarked: true, appendTop: false }];
	const doc = buildBackup({ ...stores(), links });
	const parsed = parseBackup(exportBackupJson(doc));
	assert.ok(parsed.ok);
	if (!parsed.ok) return;
	assert.deepEqual(parsed.doc.data.links, links);
	const upd = applyBackup(parsed.doc, stores());
	assert.deepEqual(upd.links, links);
	// Old backups without links leave the field out
	assert.equal("links" in applyBackup(buildBackup(stores()), stores()), false);
	// Junk link entries are dropped and links-only backups are accepted
	const junk = parseBackup(JSON.stringify({ format: "tidaluna-backup", version: 1, data: { marks: {}, meta: {}, views: [], links: [{ uuid: "ok" }, { uuid: "" }, null] } }));
	assert.ok(junk.ok);
	if (!junk.ok) return;
	assert.deepEqual(junk.doc.data.links, [{ uuid: "ok" }]);
});

test("backupFileName uses the local date", () => {
	assert.equal(backupFileName(new Date(2026, 11, 17)), "waveform-seekbar-backup-2026-12-17.json");
});
