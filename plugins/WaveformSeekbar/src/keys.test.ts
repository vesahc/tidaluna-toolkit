import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveDigitChord } from "./keys.ts";

test("plain digit jumps", () => {
	assert.equal(resolveDigitChord({ key: "4" }, false), "jump");
	assert.equal(resolveDigitChord({ key: "0" }, true), "jump");
});

test("Cmd+digit sets on macOS, Ctrl+digit elsewhere", () => {
	assert.equal(resolveDigitChord({ key: "2", metaKey: true }, true), "set");
	assert.equal(resolveDigitChord({ key: "2", ctrlKey: true }, false), "set");
});

test("the other platform's modifier is left to TIDAL", () => {
	assert.equal(resolveDigitChord({ key: "2", ctrlKey: true }, true), undefined);
	assert.equal(resolveDigitChord({ key: "2", metaKey: true }, false), undefined);
});

test("Shift+Backspace+digit deletes only while Backspace is held", () => {
	assert.equal(resolveDigitChord({ key: "3", shiftKey: true }, false, true), "delete");
	assert.equal(resolveDigitChord({ key: "3", shiftKey: true }, true, true), "delete");
	// Shift+digit without Backspace is punctuation, not a shortcut
	assert.equal(resolveDigitChord({ key: "3", shiftKey: true }, false, false), undefined);
});

test("modifiers that change the key or belong to others are ignored", () => {
	assert.equal(resolveDigitChord({ key: "3", altKey: true }, true), undefined);
	assert.equal(resolveDigitChord({ key: "3", metaKey: true, shiftKey: true }, true), undefined);
	assert.equal(resolveDigitChord({ key: "3", ctrlKey: true, altKey: true }, false), undefined);
});

test("non-digit keys are never ours", () => {
	assert.equal(resolveDigitChord({ key: "Backspace", shiftKey: true }, false, true), undefined);
	assert.equal(resolveDigitChord({ key: "a" }, false), undefined);
	assert.equal(resolveDigitChord({ key: "F2" }, false), undefined);
});
