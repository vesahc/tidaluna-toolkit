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
						M add marker · Alt/Option+←/→ prev/next · 1–0 jump to cue · Cmd/Ctrl+digit set cue · Shift+Backspace+digit clear.
						<br />
						Rebindable in Luna Settings; the delete chord is fixed.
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
