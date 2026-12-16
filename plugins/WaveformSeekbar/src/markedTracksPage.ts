import type { LunaUnload } from "@luna/core";
import { ContextMenu } from "@luna/lib";
import { settingsPage, SettingsTabs } from "@luna/ui";
import React from "react";

import { MarkedTracks, type MarkedTracksProps } from "./MarkedTracks";
import { settings } from "./settingsStore";

const MARKED_TRACKS_TAB = "Marked tracks";

/** Tag icon for the Luna Settings tab (MUI `local_offer` path), inherits the tab's icon colour. */
const MARKED_TRACKS_ICON = React.createElement(
	"svg",
	{ viewBox: "0 0 24 24", width: 24, height: 24, fill: "currentColor", style: { display: "block" }, "aria-hidden": true },
	React.createElement("path", {
		d: "M21.41 11.58l-9-9C12.05 2.22 11.55 2 11 2H4c-1.1 0-2 .9-2 2v7c0 .55.22 1.05.59 1.42l9 9c.36.36.86.58 1.41.58s1.05-.22 1.41-.59l7-7c.37-.36.59-.86.59-1.41s-.23-1.06-.59-1.42zM5.5 7C4.67 7 4 6.33 4 5.5S4.67 4 5.5 4 7 4.67 7 5.5 6.33 7 5.5 7z",
	}),
);

let pageUnloads: Set<LunaUnload> | undefined;
let props: MarkedTracksProps | undefined;

/** Add the "Marked tracks" tab and the profile-menu entry that opens it. */
function mountMarkedTracksPage() {
	if (pageUnloads !== undefined || props === undefined) return;
	const unloads = new Set<LunaUnload>();
	pageUnloads = unloads;

	if (typeof SettingsTabs?.register === "function") {
		SettingsTabs.register(unloads, {
			id: MARKED_TRACKS_TAB,
			label: MARKED_TRACKS_TAB,
			order: 150,
			icon: MARKED_TRACKS_ICON,
			content: () => React.createElement(MarkedTracks, props),
		});
	}

	if (typeof ContextMenu?.addButton === "function" && typeof settingsPage?.open === "function" && typeof SettingsTabs?.open === "function") {
		const button = ContextMenu.addButton(unloads);
		button.text = MARKED_TRACKS_TAB;
		button.onClick(() => {
			SettingsTabs.open(MARKED_TRACKS_TAB);
			settingsPage.open();
		});
		ContextMenu.onOpen(unloads, async ({ event, contextMenu }) => {
			if (event.type !== "USER_PROFILE") return;
			const elem = await button.show(contextMenu);
			if (elem !== undefined) elem.style.color = "#31d8ff";
		});
	}
}

/** Remove the tab and profile-menu entry again, leaving their storage untouched. */
function unmountMarkedTracksPage() {
	const unloads = pageUnloads;
	pageUnloads = undefined;
	if (unloads === undefined) return;
	for (const unload of [...unloads]) unload();
	unloads.clear();
	if (SettingsTabs?.current === MARKED_TRACKS_TAB) SettingsTabs.open("Plugins");
}

/** Register the page (or not) according to the current `showMarkedTracks` setting. */
export function initMarkedTracksPage(unloads: Set<LunaUnload>, handlers: MarkedTracksProps) {
	props = handlers;
	unloads.add(() => {
		unmountMarkedTracksPage();
		props = undefined;
	});
	if (settings.showMarkedTracks !== false) mountMarkedTracksPage();
}

/** Call when the "Marked tracks page" setting changes; applies without a reload. */
export function setMarkedTracksPageVisible(visible: boolean) {
	if (visible) mountMarkedTracksPage();
	else unmountMarkedTracksPage();
}
