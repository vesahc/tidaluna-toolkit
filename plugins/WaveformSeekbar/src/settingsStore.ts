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
}

export const defaultSettings: PluginSettings = { enabled: true, hotkeys: true, colorMode: "power", liftControls: true };

export const settings = await ReactiveStore.getPluginStorage<PluginSettings>("WaveformSeekbar.settings", defaultSettings);
if (settings.colorMode !== "power" && settings.colorMode !== "flat" && settings.colorMode !== "mono") settings.colorMode = "power";
