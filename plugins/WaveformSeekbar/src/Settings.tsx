import { LunaSelectItem, LunaSelectSetting, LunaSettings, LunaSwitchSetting } from "@luna/ui";

import React from "react";

import { LIFT_BREATHING_OPTIONS, type LiftBreathing } from "./layout";
import { setMarkedTracksPageVisible } from "./markedTracksPage";
import type { BandPosition, TimePlacement } from "./paint";
import { notifySettingsChanged } from "./runtime";
import { settings, type ColorMode } from "./settingsStore";

export const Settings = () => {
	const [enabled, setEnabled] = React.useState(settings.enabled);
	const [hotkeys, setHotkeys] = React.useState(settings.hotkeys);
	const [colorMode, setColorMode] = React.useState<ColorMode>(settings.colorMode);
	const [timePlacement, setTimePlacement] = React.useState<TimePlacement>(settings.timePlacement);
	const [markerBand, setMarkerBand] = React.useState<BandPosition>(settings.markerBand);
	const [liftControls, setLiftControls] = React.useState(settings.liftControls);
	const [liftBreathing, setLiftBreathing] = React.useState(settings.liftBreathing);
	const [liftRightControls, setLiftRightControls] = React.useState(settings.liftRightControls);
	const [extendLeft, setExtendLeft] = React.useState(settings.extendLeft);
	const [showMarkedTracks, setShowMarkedTracks] = React.useState(settings.showMarkedTracks);
	const [zoom, setZoom] = React.useState(settings.zoom);

	return (
		<LunaSettings>
			<LunaSwitchSetting
				title="Show waveform"
				desc="Draw the waveform rail in place of TIDAL's seekbar. Turning it off also stops background waveform reads and decoding."
				checked={enabled}
				onChange={(_, checked) => {
					setEnabled((settings.enabled = checked));
					notifySettingsChanged();
				}}
			/>
			<LunaSwitchSetting
				title="Cue and marker hotkeys"
				desc={
					<>
						<ul style={{ margin: "4px 0", paddingLeft: 0, listStyle: "none" }}>
							<li>
								<b>M</b> — add marker
							</li>
							<li>
								<b>W</b> — reset waveform zoom (whole track)
							</li>
							<li>
								<b>L</b> — drop the loop start marker; press again to drop the end marker and loop
							</li>
							<li>
								<b>Shift+L</b> — stop the loop (its markers stay)
							</li>
							<li>
								<b>Alt/Option+L</b> — cycle the track's saved loops
							</li>
							<li>
								<b>Alt/Option + ← / →</b> — previous / next marker or hot cue
							</li>
							<li>
								<b>Alt/Option + Shift + ← / →</b> — nudge nearest mark 10 ms
							</li>
							<li>
								<b>Cmd/Ctrl + Alt/Option + Shift + ← / →</b> — nudge nearest mark 100 ms
							</li>
							<li>
								<b>1–9, 0</b> — jump to hot cue 1–10
							</li>
							<li>
								<b>Cmd/Ctrl + digit</b> — set hot cue at playhead
							</li>
							<li>
								<b>Cmd/Ctrl + Shift + digit</b> — clear that hot cue
							</li>
							<li>
								<b>Cmd/Ctrl + Shift + M</b> — delete the nearest marker
							</li>
							<li>
								<b>Cmd/Ctrl + Shift + Backspace / C / A</b> — clear markers / hot cues / all
							</li>
							<li>
								<b>Cmd/Ctrl + Shift + R</b> — recompute the current track's waveform
							</li>
							<li>
								<b>Cmd/Ctrl + Z</b> — undo last edit
							</li>
						</ul>
						All except clearing one hot cue are rebindable in Luna Settings.
						<br />
						Drag a notch to move a marker or hot cue. Double-click a hot cue or marker to rename its label.
					</>
				}
				checked={hotkeys}
				onChange={(_, checked) => {
					setHotkeys((settings.hotkeys = checked));
					notifySettingsChanged();
				}}
			/>
			<LunaSelectSetting
				title="Colours"
				value={colorMode}
				onChange={(e) => {
					setColorMode((settings.colorMode = e.target.value as ColorMode));
					notifySettingsChanged();
				}}
			>
				<LunaSelectItem value="power" children="Power ramp (light cyan to dark teal)" />
				<LunaSelectItem value="flat" children="TidaLuna accent (#31d8ff)" />
				<LunaSelectItem value="mono" children="Monochrome" />
			</LunaSelectSetting>
			<LunaSelectSetting
				title="Time labels"
				desc="Where the elapsed and remaining times sit. Marker numbers are laid out so they never overlap each other or the times. Beside uses the 48 px gutters at the waveform's ends; rails narrower than 480 px (the mini player) keep the times below instead."
				value={timePlacement}
				onChange={(e) => {
					setTimePlacement((settings.timePlacement = e.target.value as TimePlacement));
					notifySettingsChanged();
				}}
			>
				<LunaSelectItem value="below" children="Below the waveform" />
				<LunaSelectItem value="above" children="Above the waveform" />
				<LunaSelectItem value="beside" children="Beside the waveform (left and right)" />
			</LunaSelectSetting>
			<LunaSelectSetting
				title="Marker numbers"
				desc="Where cue numbers and marker labels are drawn. Labels shift sideways when marks are close so they stay readable."
				value={markerBand}
				onChange={(e) => {
					setMarkerBand((settings.markerBand = e.target.value as BandPosition));
					notifySettingsChanged();
				}}
			>
				<LunaSelectItem value="below" children="Below the waveform" />
				<LunaSelectItem value="above" children="Above the waveform" />
			</LunaSelectSetting>
			<LunaSwitchSetting
				title="Lift playback controls"
				desc="Move TIDAL's playback buttons up to clear the rail with a little extra breathing room. Turn off to keep TIDAL's layout untouched."
				checked={liftControls}
				onChange={(_, checked) => {
					setLiftControls((settings.liftControls = checked));
					notifySettingsChanged();
				}}
			/>
			<LunaSelectSetting
				title="Extra lift above the rail"
				value={String(liftBreathing)}
				onChange={(e) => {
					setLiftBreathing((settings.liftBreathing = Number(e.target.value) as LiftBreathing));
					notifySettingsChanged();
				}}
			>
				{LIFT_BREATHING_OPTIONS.map((px) => (
					<LunaSelectItem key={px} value={String(px)} children={px === 0 ? "None — just clear the rail" : `${px} px${px === 4 ? " (default)" : ""}`} />
				))}
			</LunaSelectSetting>
			<LunaSwitchSetting
				title="Lift right-side controls"
				desc="In the Now Playing view, lift the right-side controls (thumb feedback, queue, sound output, volume, compact mode, quality badge) level with the playback buttons and extend the waveform rail into the freed space. Turn off to keep TIDAL's own placement and seekbar width."
				checked={liftRightControls}
				onChange={(_, checked) => {
					setLiftRightControls((settings.liftRightControls = checked));
					notifySettingsChanged();
				}}
			/>
			<LunaSwitchSetting
				title="Extend seekbar left"
				desc="In the Now Playing view, start the waveform rail at the right edge of the track info block so it fills the empty space left of the playback controls. Turn off to keep TIDAL's seekbar width on the left."
				checked={extendLeft}
				onChange={(_, checked) => {
					setExtendLeft((settings.extendLeft = checked));
					notifySettingsChanged();
				}}
			/>
			<LunaSwitchSetting
				title="Marked tracks page"
				desc="Show the Marked tracks tab in Luna Settings and its profile-menu entry. Turning it off hides both and pauses background metadata lookups for the page; marks, tags and saved views stay stored and return when you turn it back on."
				checked={showMarkedTracks}
				onChange={(_, checked) => {
					setShowMarkedTracks((settings.showMarkedTracks = checked));
					setMarkedTracksPageVisible(checked);
					notifySettingsChanged();
				}}
			/>
			<LunaSwitchSetting
				title="Wheel zoom"
				desc="Scroll the wheel over the waveform to zoom around the pointer; horizontal scroll or Shift+wheel pans, Esc returns to the whole track. Turn off to keep the full track and ignore scrolling over the rail."
				checked={zoom}
				onChange={(_, checked) => {
					setZoom((settings.zoom = checked));
					notifySettingsChanged();
				}}
			/>
		</LunaSettings>
	);
};
