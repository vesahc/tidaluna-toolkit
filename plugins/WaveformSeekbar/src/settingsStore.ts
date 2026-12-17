import { ReactiveStore } from "@luna/core";

export type ColorMode = "power" | "flat" | "mono";

export interface PluginSettings {
	/** Draw the waveform rail (off = TIDAL's own seekbar). */
	enabled: boolean;
	/** Cue/marker keyboard shortcuts. */
	hotkeys: boolean;
	colorMode: ColorMode;
	/** Lift TIDAL's playback controls row to clear the rail. */
	liftControls: boolean;
	/** Lift the footer's right-side controls level with the playback row and extend the rail into the freed space. */
	liftRightControls: boolean;
	/** Show the Marked tracks tab in Luna Settings and its profile-menu entry. */
	showMarkedTracks: boolean;
	/** Wheel / trackpad scroll over the rail zooms it. */
	zoom: boolean;
}

export const defaultSettings: PluginSettings = { enabled: true, hotkeys: true, colorMode: "power", liftControls: true, liftRightControls: true, showMarkedTracks: true, zoom: true };

export const settings = await ReactiveStore.getPluginStorage<PluginSettings>("WaveformSeekbar.settings", defaultSettings);
if (settings.colorMode !== "power" && settings.colorMode !== "flat" && settings.colorMode !== "mono") settings.colorMode = "power";
if (typeof settings.liftRightControls !== "boolean") settings.liftRightControls = true;
if (typeof settings.showMarkedTracks !== "boolean") settings.showMarkedTracks = true;
if (typeof settings.zoom !== "boolean") settings.zoom = true;
