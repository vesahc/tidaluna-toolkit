import { ReactiveStore } from "@luna/core";

import { LIFT_BREATHING_OPTIONS, type LiftBreathing } from "./layout";
import type { BandPosition, TimePlacement } from "./paint";

export type ColorMode = "power" | "flat" | "mono";

export interface PluginSettings {
	/** Draw the waveform rail (off = TIDAL's own seekbar). */
	enabled: boolean;
	/** Cue/marker keyboard shortcuts. */
	hotkeys: boolean;
	colorMode: ColorMode;
	/** Where the elapsed / remaining times sit: below or above the waveform, or beside it. */
	timePlacement: TimePlacement;
	/** Where cue numbers and marker labels sit: below or above the waveform. */
	markerBand: BandPosition;
	/** Lift TIDAL's playback controls row to clear the rail. */
	liftControls: boolean;
	/** Extra breathing room (px) left above the rail when the controls are lifted. */
	liftBreathing: LiftBreathing;
	/** Lift the footer's right-side controls level with the playback row and extend the rail into the freed space. */
	liftRightControls: boolean;
	/** Start the rail further left, at the right edge of the track info block, to fill the gap before the playback row. */
	extendLeft: boolean;
	/** Show the Marked tracks tab in Luna Settings and its profile-menu entry. */
	showMarkedTracks: boolean;
	/** Wheel / trackpad scroll over the rail zooms it. */
	zoom: boolean;
}

export const defaultSettings: PluginSettings = { enabled: true, hotkeys: true, colorMode: "power", timePlacement: "below", markerBand: "below", liftControls: true, liftBreathing: 4, liftRightControls: true, extendLeft: true, showMarkedTracks: true, zoom: true };

export const settings = await ReactiveStore.getPluginStorage<PluginSettings>("WaveformSeekbar.settings", defaultSettings);
if (settings.colorMode !== "power" && settings.colorMode !== "flat" && settings.colorMode !== "mono") settings.colorMode = "power";
if (settings.timePlacement !== "below" && settings.timePlacement !== "above" && settings.timePlacement !== "beside") settings.timePlacement = "below";
if (settings.markerBand !== "below" && settings.markerBand !== "above") settings.markerBand = "below";
if (!(LIFT_BREATHING_OPTIONS as readonly number[]).includes(settings.liftBreathing)) settings.liftBreathing = 4;
if (typeof settings.liftRightControls !== "boolean") settings.liftRightControls = true;
if (typeof settings.extendLeft !== "boolean") settings.extendLeft = true;
if (typeof settings.showMarkedTracks !== "boolean") settings.showMarkedTracks = true;
if (typeof settings.zoom !== "boolean") settings.zoom = true;
