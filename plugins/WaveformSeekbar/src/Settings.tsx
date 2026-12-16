import { LunaSelectItem, LunaSelectSetting, LunaSettings, LunaSwitchSetting } from "@luna/ui";

import React from "react";

import { settings, type ColorMode } from "./settingsStore";

export const Settings = () => {
	const [enabled, setEnabled] = React.useState(settings.enabled);
	const [hotkeys, setHotkeys] = React.useState(settings.hotkeys);
	const [colorMode, setColorMode] = React.useState<ColorMode>(settings.colorMode);
	const [liftControls, setLiftControls] = React.useState(settings.liftControls);

	return (
		<LunaSettings>
			<LunaSwitchSetting title="Show waveform" desc="Draw the waveform rail in place of TIDAL's seekbar." checked={enabled} onChange={(_, checked) => setEnabled((settings.enabled = checked))} />
			<LunaSwitchSetting
				title="Cue and marker hotkeys"
				desc={
					<ul style={{ margin: "4px 0", paddingLeft: 0, listStyle: "none" }}>
						<li>
							<b>M</b> — add a marker at the playhead
						</li>
						<li>
							<b>Alt/Option + ← / →</b> — previous / next marker or hot cue
						</li>
						<li>
							<b>1–9, 0</b> — jump to hot cue 1–10
						</li>
						<li>
							<b>Cmd/Ctrl + digit</b> — set that hot cue at the playhead
						</li>
						<li>
							<b>Cmd/Ctrl + Shift + digit</b> — clear that hot cue
						</li>
						<li>
							<b>Cmd/Ctrl + Shift + D</b> — delete the marker nearest the playhead
						</li>
						<li>
							<b>Cmd/Ctrl + Shift + M</b> — clear all markers on the track
						</li>
						<li>
							<b>Cmd/Ctrl + Shift + C</b> — clear all hot cues on the track
						</li>
						<li>
							<b>Cmd/Ctrl + Shift + A</b> — clear all hot cues and markers on the track
						</li>
						<li>
							<b>Cmd/Ctrl + Z</b> — undo the last marker or hot cue edit
						</li>
					</ul>
				}
				checked={hotkeys}
				onChange={(_, checked) => setHotkeys((settings.hotkeys = checked))}
			/>
			<LunaSelectSetting title="Colours" value={colorMode} onChange={(e) => setColorMode((settings.colorMode = e.target.value as ColorMode))}>
				<LunaSelectItem value="power" children="Power ramp (light cyan to dark teal)" />
				<LunaSelectItem value="flat" children="TidaLuna accent (#31d8ff)" />
				<LunaSelectItem value="mono" children="Monochrome" />
			</LunaSelectSetting>
			<LunaSwitchSetting title="Lift playback controls" desc="Move TIDAL's playback buttons up a few pixels so the rail clears them. Turn off to keep TIDAL's layout untouched." checked={liftControls} onChange={(_, checked) => setLiftControls((settings.liftControls = checked))} />
		</LunaSettings>
	);
};
