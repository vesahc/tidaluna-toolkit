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
					<>
						Turn the keyboard cue and marker shortcuts on or off. With them on:
						<br />
						<b>M</b> adds a marker at the playhead; <b>Alt (Option) + ← / →</b> jumps to the previous or next marker or cue; <b>1–9, 0</b> jump to cue slot 1–10; <b>Cmd (mac) / Ctrl (Win, Linux) + digit</b> set that slot at the playhead (clear it first with Shift+Backspace+digit to move it);
						<b>Shift+Backspace+digit</b> clear that slot.
						<br />
						M, Alt+arrows, jump and set are rebindable under this plugin's shortcuts in Luna Settings; the delete chord is built in and cannot be rebound.
					</>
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
