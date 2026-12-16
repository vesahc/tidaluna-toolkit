/** Tiny fan-out for settings changes, so modules other than Settings.tsx can react without circular imports. */

type Listener = () => void;

const listeners = new Set<Listener>();

/** Subscribe to settings changes; returns an unsubscriber. */
export function onSettingsChanged(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Call after mutating the settings store so runtime state (rAF loop, prefetches) follows. */
export function notifySettingsChanged(): void {
	for (const listener of [...listeners]) listener();
}
