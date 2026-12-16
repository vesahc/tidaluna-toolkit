/**
 * Which action a digit key press means for the cue slots.
 *
 * Pure: the caller supplies the modifier state and whether the delete chord's Backspace
 * is down. `Shortcut` from @luna/lib handles jump/set (rebindable); the delete chord
 * `Shift+Backspace+<digit>` cannot be expressed there — see the note on Shortcut.register
 * in index.ts — so the plugin resolves it through this same function.
 */

export type DigitAction = "jump" | "set" | "delete";

export interface KeyEventLike {
	key: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	shiftKey?: boolean;
	altKey?: boolean;
}

export const isDigitKey = (key: string) => key.length === 1 && key >= "0" && key <= "9";

/**
 * @param isMac Cmd (Meta) is the "set" modifier on macOS; Ctrl everywhere else.
 * @param deleteChord True while the delete chord's Backspace is being held down.
 * @returns the action, or undefined when the chord is not ours (let TIDAL have the key).
 */
export function resolveDigitChord(event: KeyEventLike, isMac: boolean, deleteChord = false): DigitAction | undefined {
	if (!isDigitKey(event.key)) return undefined;
	if (event.altKey) return undefined; // Alt+digit is punctuation on macOS layouts

	const primary = isMac ? event.metaKey === true : event.ctrlKey === true;
	const foreign = isMac ? event.ctrlKey === true : event.metaKey === true;
	if (foreign) return undefined;

	if (primary) return event.shiftKey ? undefined : "set";
	// Shift+digit is "!", "§" and so on in the event's key, so a shifted digit only ever
	// reaches here as part of the delete chord.
	if (event.shiftKey) return deleteChord ? "delete" : undefined;
	return "jump";
}
