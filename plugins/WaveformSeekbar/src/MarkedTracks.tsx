import { MediaItem } from "@luna/lib";
import React from "react";

import {
	MARKED_SORTS,
	bpmColor,
	buildMarkedRows,
	camelotColor,
	dayStamp,
	defaultSortDirection,
	filterMarkedRows,
	formatTime,
	parseTags,
	sortMarkedRows,
	filterSuggestions,
	type MarkedSort,
	type MarkedTrackRow,
	type SortDirection,
	type TrackChip,
	type TrackMeta,
} from "./cues";
import { applyBackup, backupFileName, buildBackup, exportBackupJson, parseBackup } from "./backupSet";
import { copyText } from "./clipboard";
import { ExportDialog } from "./ExportDialog";
import { buildExportSet, exportChapters, mergeCueSet, parseExportSet, rowsForExport } from "./exportSet";
import { fetchTrackGenresV2 } from "./genres";
import { LinkedPlaylistDialog } from "./LinkedPlaylistDialog";
import { getLinks, getLinkedStatus, linkedMembership, scheduleLinkedSync, scopeIdsFor, subscribeLinkedPlaylists, unlinkPlaylist } from "./linkedPlaylists";
import { linksStore } from "./linksStore";
import { marksStore, metaStore, notifyMarksChanged, subscribeMarks, viewsStore } from "./marksStore";
import type { PeakCacheScope, PeakCacheStats } from "./peakCache";
import { cachedPeakIds, clearCachedPeaks, missingPeakIds, peakStats } from "./peaksStore";
import { findLink, normalizeLinks } from "./playlistLinks";
import { settings } from "./settingsStore";
import { notifySettingsChanged } from "./runtime";
import { PlaylistDialog } from "./PlaylistDialog";
import { shareLinkText } from "./shareLink";
import { addView, isPinned, newViewId, normalizeViews, pinTrack, removeView, viewName, type SavedView } from "./views";

export interface MarkedTracksProps {
	/** Play a track, optionally jumping to `time` (seconds) once it starts. */
	onPlay: (id: string, time?: number) => void;
	/** Clear a track's markers, hot cues or both. */
	onClear: (id: string, what: "markers" | "cues" | "all") => void;
	/** Replace a track's manual tags. */
	onSetTags: (id: string, tags: string[]) => void;
	/** Rename a marker's label (undefined or empty clears it); markerIndex is the marker's position in time order. */
	onSetLabel: (id: string, markerIndex: number, label: string | undefined) => void;
	/** Rename a hot cue's label (undefined or empty clears it); slot is 1..10. */
	onSetCueLabel: (id: string, slot: number, label: string | undefined) => void;
	/** Turn a track's markers into hot cues, earliest first, filling the lowest free slots. */
	onPromote: (id: string) => void;
	/**
	 * Drop (unless `drop` is false) and recompute cached waveforms for the given tracks, one at
	 * a time. `signal` stops between tracks; `onProgress` reports finished/total.
	 */
	onRegeneratePeaks: (
		ids: string[],
		options: { signal: AbortSignal; drop?: boolean; onProgress: (progress: { processed: number; total: number }) => void },
	) => Promise<{ processed: number; failed: number; cancelled: boolean }>;
}

/** Fetch the TIDAL cover id for a track missing from cached metadata (used when building a share link). */
function ensureCover(id: string) {
	if (metaStore.tracks[id]?.cover !== undefined) return;
	void MediaItem.fromId(id)
		.then((item) => {
			const tidal = item?.tidalItem as unknown as { album?: { cover?: string | null } } | undefined;
			const cover = typeof tidal?.album?.cover === "string" ? tidal.album.cover.trim() : "";
			if (/^[0-9a-fA-F-]{36}$/.test(cover)) metaStore.tracks[id] = { ...(metaStore.tracks[id] ?? {}), cover };
		})
		.catch(() => {});
}

/** Which tracks a "Regenerate waveforms…" run covers: missing marked, all marked, or all cached. */
type PeakRegenScope = "missing" | "marked" | "cached";

const mono = "JetBrains Mono, ui-monospace, monospace";
const border = "rgba(128, 128, 128, 0.25)";
const accent = "#31d8ff";

const controlStyle: React.CSSProperties = {
	padding: "6px 8px",
	borderRadius: 6,
	border: `1px solid ${border}`,
	background: "transparent",
	color: "inherit",
	font: "inherit",
	outline: "none",
};

const styles = {
	root: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		color: "inherit",
		fontSize: 14,
	} as React.CSSProperties,
	header: { display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" } as React.CSSProperties,
	titleBlock: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: "1 1 220px" } as React.CSSProperties,
	title: { fontSize: 20, fontWeight: 700, margin: 0 } as React.CSSProperties,
	subtitle: { opacity: 0.65, fontSize: 12 } as React.CSSProperties,
	controls: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", flex: "1 1 280px", justifyContent: "flex-end" } as React.CSSProperties,
	actionBar: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } as React.CSSProperties,
	actionMenu: { position: "absolute", top: "calc(100% + 4px)", left: 0, minWidth: 190, padding: 4, display: "flex", flexDirection: "column", gap: 2, borderRadius: 8, border: `1px solid ${border}`, background: "var(--wave-color-solid-base-bright, #18181b)", boxShadow: "0 10px 28px rgba(0, 0, 0, 0.45)", zIndex: 2147483002 } as React.CSSProperties,
	actionMenuSep: { height: 1, background: border, margin: "3px 4px" } as React.CSSProperties,
	action: { ...controlStyle, cursor: "pointer", padding: "5px 9px", fontSize: 12, borderRadius: 999 } as React.CSSProperties,
	divider: { width: 1, height: 16, background: border, flex: "0 0 auto" } as React.CSSProperties,
	sort: { ...controlStyle, flex: "0 0 auto" },
	sortDir: { ...controlStyle, flex: "0 0 auto", cursor: "pointer", padding: "6px 9px", minWidth: 32, textAlign: "center" } as React.CSSProperties,
	filter: { ...controlStyle, flex: "1 1 180px", minWidth: 140, maxWidth: 340 },
	list: { display: "flex", flexDirection: "column", borderTop: `1px solid ${border}` } as React.CSSProperties,
	row: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		padding: "10px 4px",
		borderBottom: `1px solid ${border}`,
	} as React.CSSProperties,
	rowTop: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 } as React.CSSProperties,
	main: { minWidth: 0, flex: "1 1 auto", display: "flex", flexDirection: "column", gap: 3 } as React.CSSProperties,
	headline: { display: "flex", alignItems: "baseline", gap: "3px 10px", flexWrap: "wrap", minWidth: 0 } as React.CSSProperties,
	trackTitle: { opacity: 0.82, fontSize: 13 } as React.CSSProperties,
	genre: {
		display: "inline-block",
		fontSize: 11,
		padding: "0px 6px",
		borderRadius: 999,
		border: `1px solid ${border}`,
		background: "rgba(128, 128, 128, 0.12)",
		opacity: 0.85,
		alignSelf: "center",
	} as React.CSSProperties,
	name: {
		fontWeight: 600,
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
		background: "none",
		border: "none",
		padding: 0,
		color: "inherit",
		font: "inherit",
		textAlign: "left",
		cursor: "pointer",
	} as React.CSSProperties,
	artist: { opacity: 0.7, fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as React.CSSProperties,
	meta: { opacity: 0.55, fontSize: 11 } as React.CSSProperties,
	tags: { display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", marginTop: 2 } as React.CSSProperties,
	tag: {
		display: "inline-flex",
		alignItems: "center",
		gap: 3,
		fontSize: 11,
		padding: "1px 6px",
		borderRadius: 999,
		border: "1px solid rgba(255, 209, 102, 0.55)",
		background: "rgba(255, 209, 102, 0.10)",
	} as React.CSSProperties,
	tagRemove: {
		background: "none",
		border: "none",
		padding: 0,
		margin: 0,
		color: "inherit",
		opacity: 0.65,
		cursor: "pointer",
		font: "inherit",
		lineHeight: 1,
	} as React.CSSProperties,
	tagAdd: {
		background: "none",
		border: `1px dashed ${border}`,
		borderRadius: 999,
		padding: "1px 7px",
		color: "inherit",
		opacity: 0.55,
		cursor: "pointer",
		fontSize: 11,
		font: "inherit",
	} as React.CSSProperties,
	tagInput: { ...controlStyle, fontSize: 11, padding: "2px 6px", width: 120 } as React.CSSProperties,
	chipGroups: { display: "flex", flexDirection: "column", gap: 5 } as React.CSSProperties,
	chipRow: { display: "flex", gap: 6, flexWrap: "wrap" } as React.CSSProperties,
	chip: {
		fontFamily: mono,
		fontSize: 11,
		padding: "2px 7px",
		borderRadius: 999,
		border: `1px solid ${accent}`,
		background: "transparent",
		color: "inherit",
		cursor: "pointer",
		whiteSpace: "nowrap",
	} as React.CSSProperties,
	markerChip: {
		display: "inline-flex",
		alignItems: "center",
		borderRadius: 999,
		border: `1px solid ${accent}`,
		overflow: "hidden",
		fontFamily: mono,
		fontSize: 11,
		maxWidth: "100%",
	} as React.CSSProperties,
	markerChipJump: {
		background: "none",
		border: "none",
		padding: "2px 6px",
		color: "inherit",
		font: "inherit",
		cursor: "pointer",
		whiteSpace: "nowrap",
	} as React.CSSProperties,
	markerChipLabel: {
		background: "none",
		border: "none",
		borderLeft: `1px solid ${border}`,
		padding: "2px 7px",
		color: "inherit",
		font: "inherit",
		cursor: "pointer",
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
		maxWidth: 140,
	} as React.CSSProperties,
	chipLabelInput: { ...controlStyle, fontFamily: mono, fontSize: 11, padding: "1px 7px", width: 130, borderRadius: 999 } as React.CSSProperties,
	rowMeta: { display: "inline-flex", alignItems: "baseline", gap: 2, flex: "0 0 auto", fontFamily: mono } as React.CSSProperties,
	sep: { fontSize: 9, opacity: 0.5, margin: "0 3px", fontWeight: 400, lineHeight: 1 } as React.CSSProperties,
	duration: { fontFamily: mono, fontSize: 12, opacity: 0.6, minWidth: 40, textAlign: "right", flex: "0 0 auto" } as React.CSSProperties,
	empty: { opacity: 0.7, padding: "16px 4px" } as React.CSSProperties,
	check: { margin: "3px 0 0", accentColor: accent, cursor: "pointer", flex: "0 0 auto" } as React.CSSProperties,
	viewsBar: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" } as React.CSSProperties,
	viewsLabel: { fontSize: 11, opacity: 0.55, textTransform: "uppercase", letterSpacing: 0.5, marginRight: 2 } as React.CSSProperties,
	viewsSummary: { marginLeft: "auto", fontSize: 11, opacity: 0.6, whiteSpace: "nowrap", paddingLeft: 8 } as React.CSSProperties,
	viewChip: {
		display: "inline-flex",
		alignItems: "center",
		border: `1px solid ${border}`,
		borderRadius: 999,
		background: "rgba(128, 128, 128, 0.10)",
		overflow: "hidden",
	} as React.CSSProperties,
	viewChipActive: { borderColor: accent, background: "rgba(49, 216, 255, 0.12)" } as React.CSSProperties,
	viewChipButton: {
		background: "none",
		border: "none",
		padding: "3px 5px 3px 10px",
		color: "inherit",
		font: "inherit",
		fontSize: 12,
		cursor: "pointer",
		whiteSpace: "nowrap",
	} as React.CSSProperties,
	viewChipRemove: {
		background: "none",
		border: "none",
		padding: "3px 8px 3px 2px",
		color: "inherit",
		opacity: 0.55,
		cursor: "pointer",
		font: "inherit",
		fontSize: 12,
		lineHeight: 1,
	} as React.CSSProperties,
	viewInput: { ...controlStyle, fontSize: 12, padding: "3px 7px", width: 150 } as React.CSSProperties,
	viewButton: {
		background: "none",
		border: `1px dashed ${border}`,
		borderRadius: 999,
		padding: "3px 10px",
		color: "inherit",
		opacity: 0.7,
		cursor: "pointer",
		font: "inherit",
		fontSize: 12,
	} as React.CSSProperties,
	pinnedBadge: {
		display: "inline-block",
		fontSize: 10,
		padding: "0 5px",
		borderRadius: 999,
		border: "1px solid rgba(255, 209, 102, 0.55)",
		color: "#ffd166",
		opacity: 0.9,
		alignSelf: "center",
	} as React.CSSProperties,
	viewLinkMark: {
		fontSize: 8,
		color: accent,
		lineHeight: 1,
		opacity: 0.9,
	} as React.CSSProperties,
	driftBadge: {
		display: "inline-block",
		fontSize: 10,
		padding: "0 5px",
		borderRadius: 999,
		border: "1px dashed rgba(128, 128, 128, 0.7)",
		color: "inherit",
		opacity: 0.7,
		alignSelf: "center",
	} as React.CSSProperties,
	linkedBadge: {
		display: "inline-block",
		fontSize: 10,
		padding: "0 5px",
		borderRadius: 999,
		border: `1px solid ${accent}`,
		color: accent,
		opacity: 0.9,
		alignSelf: "center",
	} as React.CSSProperties,
	selectionBar: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		padding: "6px 10px",
		border: `1px solid ${accent}`,
		borderRadius: 8,
		background: "rgba(49, 216, 255, 0.08)",
		fontSize: 12,
	} as React.CSSProperties,
	barButton: { ...controlStyle, fontSize: 12, padding: "3px 8px", cursor: "pointer" } as React.CSSProperties,
	menu: {
		position: "fixed",
		zIndex: 2147483002,
		minWidth: 180,
		padding: 4,
		borderRadius: 8,
		border: `1px solid ${border}`,
		background: "var(--wave-color-solid-base-bright, #18181b)",
		boxShadow: "0 10px 26px rgba(0, 0, 0, 0.4)",
		display: "flex",
		flexDirection: "column",
		gap: 2,
	} as React.CSSProperties,
	menuItem: {
		background: "none",
		border: "none",
		borderRadius: 5,
		padding: "6px 10px",
		color: "inherit",
		font: "inherit",
		fontSize: 13,
		textAlign: "left",
		cursor: "pointer",
	} as React.CSSProperties,
};

interface TidalExtraFields {
	title?: string;
	artists?: { name?: string }[];
	key?: string | null;
	keyScale?: string | null;
	bpm?: number | null;
	releaseDate?: string | null;
	streamStartDate?: string | null;
	album?: { genre?: string | null } | null;
}

/** Build cached metadata from a MediaItem, including key/BPM/genre/date when TIDAL has them. */
async function metaFromItem(item: MediaItem): Promise<TrackMeta> {
	const tidal = item.tidalItem as unknown as TidalExtraFields | undefined;
	const artists = tidal?.artists
		?.map((artist) => artist?.name)
		.filter((name): name is string => typeof name === "string" && name.trim() !== "")
		.join(", ");
	const title = typeof tidal?.title === "string" && tidal.title.trim() !== "" ? tidal.title.trim() : undefined;
	const duration = typeof item.duration === "number" && item.duration > 0 ? item.duration : undefined;
	const meta: TrackMeta = { title, artist: artists || undefined, duration };
	const key = typeof tidal?.key === "string" ? tidal.key.trim() : "";
	if (key !== "" && key.toUpperCase() !== "UNKNOWN") meta.key = key;
	const scale = typeof tidal?.keyScale === "string" ? tidal.keyScale.trim() : "";
	if (scale !== "") meta.keyScale = scale;
	if (typeof tidal?.bpm === "number" && Number.isFinite(tidal.bpm) && tidal.bpm > 0) meta.bpm = tidal.bpm;
	const published = (typeof tidal?.releaseDate === "string" && tidal.releaseDate !== "" ? tidal.releaseDate : typeof tidal?.streamStartDate === "string" ? tidal.streamStartDate : "").slice(0, 10);
	if (/^\d{4}-\d{2}-\d{2}$/.test(published)) meta.publishedAt = published;
	let genre = typeof tidal?.album?.genre === "string" ? tidal.album.genre.trim() : "";
	const v2Genres = await fetchTrackGenresV2(String(item.id));
	if (v2Genres.length > 0) genre = v2Genres.join(", ");
	else if (genre === "") {
		const album = await item.album().catch(() => undefined);
		genre = album?.genre?.trim() ?? "";
	}
	if (genre !== "") meta.genre = genre;
	return meta;
}

/** Genres inline beside the artist and title; key and BPM carry their colours. */
function headlineParts(row: MarkedTrackRow): { genre?: string; key?: string; camelot?: string; bpm?: string; bpmColorValue?: string } {
	return {
		genre: row.genre,
		key: row.key,
		camelot: row.camelot,
		bpm: row.bpm !== undefined ? `${Number.isInteger(row.bpm) ? row.bpm : Math.round(row.bpm * 10) / 10} BPM` : undefined,
		bpmColorValue: bpmColor(row.bpm),
	};
}

function datesLine(row: MarkedTrackRow): string {
	const parts: string[] = [];
	if (row.publishedAt !== undefined) parts.push(`released ${row.publishedAt}`);
	if (row.addedAt !== undefined) parts.push(`added ${dayStamp(row.addedAt)}`);
	return parts.join(" · ");
}

const TAG_POOL_ID = "waveform-seekbar-tag-pool";
const MARKER_LABEL_POOL_ID = "waveform-seekbar-marker-label-pool-marked";
const FILTER_POOL_ID = "waveform-seekbar-filter-pool";

export const MarkedTracks: React.FC<MarkedTracksProps> = ({ onPlay, onClear, onSetTags, onSetLabel, onSetCueLabel, onPromote, onRegeneratePeaks }) => {
	const [, setTick] = React.useState(0);
	const [query, setQuery] = React.useState("");
	const [sort, setSort] = React.useState<MarkedSort>("title");
	const [sortDir, setSortDir] = React.useState<SortDirection>(() => defaultSortDirection("title"));
	// Clearance for the footer player (plugins can grow it taller); keeps the last row reachable
	const [footerPad, setFooterPad] = React.useState(0);
	const [menu, setMenu] = React.useState<{ x: number; y: number; row: MarkedTrackRow; submenu?: boolean } | undefined>(undefined);
	const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
	const [activeView, setActiveView] = React.useState<string | undefined>(undefined);
	const [namingView, setNamingView] = React.useState(false);
	const [viewDraft, setViewDraft] = React.useState("");
	const [playlistIds, setPlaylistIds] = React.useState<string[] | undefined>(undefined);
	const [exportRows, setExportRows] = React.useState<MarkedTrackRow[] | undefined>(undefined);
	const [removeIds, setRemoveIds] = React.useState<string[] | undefined>(undefined);
	const [notice, setNotice] = React.useState<string | undefined>(undefined);
	const [importStatus, setImportStatus] = React.useState<{ text: string; error?: boolean } | undefined>(undefined);
	const fileInputRef = React.useRef<HTMLInputElement | null>(null);
	const [backupStatus, setBackupStatus] = React.useState<{ text: string; error?: boolean } | undefined>(undefined);
	const backupInputRef = React.useRef<HTMLInputElement | null>(null);
	const [dataMenuOpen, setDataMenuOpen] = React.useState(false);
	const dataMenuRef = React.useRef<HTMLDivElement | null>(null);
	const [peakDialogOpen, setPeakDialogOpen] = React.useState(false);
	const [regenDialogOpen, setRegenDialogOpen] = React.useState(false);
	const [cacheStatus, setCacheStatus] = React.useState<{ text: string; error?: boolean } | undefined>(undefined);
	const [regen, setRegen] = React.useState<{ processed: number; total: number } | undefined>(undefined);
	const [linkedDialogOpen, setLinkedDialogOpen] = React.useState(false);
	const regenController = React.useRef<AbortController | undefined>(undefined);
	React.useEffect(() => subscribeMarks(() => setTick((tick) => tick + 1)), []);
	React.useEffect(() => subscribeLinkedPlaylists(() => setTick((tick) => tick + 1)), []);
	React.useEffect(() => {
		// Hydrate playlist membership badges when the page opens with links already configured
		if (getLinks().length > 0) scheduleLinkedSync(400);
	}, []);
	React.useEffect(
		() => () => {
			regenController.current?.abort();
		},
		[],
	);
	React.useEffect(() => {
		if (!dataMenuOpen) return;
		const onDown = (event: PointerEvent) => {
			if (dataMenuRef.current !== null && event.target instanceof Node && !dataMenuRef.current.contains(event.target)) setDataMenuOpen(false);
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setDataMenuOpen(false);
		};
		document.addEventListener("pointerdown", onDown, true);
		window.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("pointerdown", onDown, true);
			window.removeEventListener("keydown", onKey, true);
		};
	}, [dataMenuOpen]);
	React.useEffect(() => {
		const update = () => {
			const footer = document.getElementById("footerPlayer");
			if (footer === null) return setFooterPad(0);
			const rect = footer.getBoundingClientRect();
			const covered = rect.height > 0 ? Math.max(0, window.innerHeight - rect.top) : 0;
			setFooterPad(covered > 0 ? Math.ceil(covered) + 24 : 0);
		};
		update();
		const footer = document.getElementById("footerPlayer");
		const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(update);
		if (observer !== undefined && footer !== null) observer.observe(footer);
		window.addEventListener("resize", update);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", update);
		};
	}, []);
	React.useEffect(() => {
		if (menu === undefined) return;
		const close = () => setMenu(undefined);
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setMenu(undefined);
		};
		window.addEventListener("pointerdown", close);
		window.addEventListener("keydown", onKey);
		window.addEventListener("scroll", close, true);
		return () => {
			window.removeEventListener("pointerdown", close);
			window.removeEventListener("keydown", onKey);
			window.removeEventListener("scroll", close, true);
		};
	}, [menu]);

	const allRows = buildMarkedRows(marksStore.tracks, metaStore.tracks);
	const views = normalizeViews(viewsStore.views);
	const activeViewObj = activeView === undefined ? undefined : views.find((view) => view.id === activeView);
	const links = getLinks();
	const linkedPlaylist = findLink(links, activeViewObj?.id);
	// Per-link scope ids once per render, for the "not in playlist" drift badges
	const linkScopes = new Map<string, ReadonlySet<string> | undefined>();
	for (const link of links) linkScopes.set(link.uuid, scopeIdsFor(link.viewId));
	const linkedTitlesFor = (id: string): string[] => links.filter((link) => linkedMembership(link.uuid)?.has(id) === true).map((link) => link.title);
	const driftTitlesFor = (id: string): string[] =>
		links
			.filter((link) => {
				const member = linkedMembership(link.uuid);
				const scope = linkScopes.get(link.uuid);
				return member !== undefined && scope !== undefined && scope.has(id) && !member.has(id);
			})
			.map((link) => link.title);
	const linkedStatus = getLinkedStatus();
	const pinnedIds = new Set(activeViewObj?.pinned ?? []);
	let visibleRows = filterMarkedRows(allRows, query);
	if (pinnedIds.size > 0) {
		const shown = new Set(visibleRows.map((row) => row.id));
		for (const row of allRows) if (pinnedIds.has(row.id) && !shown.has(row.id)) visibleRows = [...visibleRows, row];
	}
	const rows = sortMarkedRows(visibleRows, sort, sortDir);
	const filterOptions = filterSuggestions(allRows, query);

	// Tracks marked before metadata caching existed (or whose key/BPM/genre lookup never ran) resolve lazily
	const missing = allRows
		.filter((row) => !metaStore.tracks[row.id]?.resolvedAt)
		.map((row) => row.id)
		.join("\n");
	const pendingMeta = missing !== "";
	const tagPool = Array.from(new Set(allRows.flatMap((row) => row.tags))).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
	const labelPool = Array.from(new Set(allRows.flatMap((row) => row.chips.flatMap((chip) => (chip.label !== undefined && chip.label !== "" ? [chip.label] : []))))).sort((a, b) =>
		a.localeCompare(b, undefined, { sensitivity: "base" }),
	);
	React.useEffect(() => {
		if (missing === "") return;
		const ids = missing.split("\n");
		let cancelled = false;
		void (async () => {
			for (const id of ids) {
				if (cancelled) return;
				let meta: TrackMeta = { title: "", artist: "", duration: 0 };
				try {
					const item = await MediaItem.fromId(id);
					if (item !== undefined) {
						meta = await metaFromItem(item);
						// Track lookup can fill key/BPM when the store only had the basic fields
						if (meta.key === undefined || meta.bpm === undefined) {
							await item.fetchTidalMediaItem().catch(() => {});
							meta = await metaFromItem(item);
						}
					}
				} catch {
					// Leave the fallback meta so a deleted or unavailable track isn't refetched forever
				}
				if (cancelled) return;
				// Merge so tags, timestamps and other cached fields survive a metadata refresh
				metaStore.tracks[id] = { ...metaStore.tracks[id], ...meta, resolvedAt: Date.now() };
			}
			notifyMarksChanged();
			scheduleLinkedSync();
		})();
		return () => {
			cancelled = true;
		};
	}, [missing]);

	/** Drop the resolved marker so every row re-reads key/BPM/genre/dates from TIDAL on the next pass. */
	const refreshMetadata = () => {
		for (const row of allRows) {
			const prev = metaStore.tracks[row.id] ?? {};
			metaStore.tracks[row.id] = { ...prev, resolvedAt: 0 };
		}
		notifyMarksChanged();
		scheduleLinkedSync();
	};

	const clearPeaks = (scope: PeakCacheScope) => {
		const removed = clearCachedPeaks(scope);
		setPeakDialogOpen(false);
		setCacheStatus({ text: removed === 0 ? "No cached waveforms to clear." : `Cleared ${removed} cached waveform${removed === 1 ? "" : "s"}.` });
	};

	const regeneratePeaks = async (scope: PeakRegenScope) => {
		setRegenDialogOpen(false);
		if (regen !== undefined) return;
		if (!settings.enabled) {
			setCacheStatus({ text: 'Turn on "Show waveform" in the plugin settings to regenerate waveforms.', error: true });
			return;
		}
		const markedIds = allRows.map((row) => row.id);
		const ids = scope === "missing" ? missingPeakIds(markedIds) : scope === "marked" ? markedIds : cachedPeakIds();
		if (ids.length === 0) {
			setCacheStatus({ text: scope === "missing" ? "No missing marked waveforms to compute." : "No cached waveforms to regenerate." });
			return;
		}
		const controller = new AbortController();
		regenController.current = controller;
		setDataMenuOpen(false);
		setCacheStatus(undefined);
		setRegen({ processed: 0, total: ids.length });
		try {
			const result = await onRegeneratePeaks(ids, {
				signal: controller.signal,
				drop: scope !== "missing",
				onProgress: (progress) => setRegen(progress),
			});
			const failed = result.failed > 0 ? `, ${result.failed} skipped or failed` : "";
			const verb = scope === "missing" ? "Computed" : "Recomputed";
			setCacheStatus({
				text: result.cancelled
					? `Stopped after ${result.processed} of ${ids.length} waveform${ids.length === 1 ? "" : "s"}${failed}.`
					: `${verb} ${result.processed - result.failed} waveform${result.processed - result.failed === 1 ? "" : "s"}${failed}.`,
				error: result.failed > 0 && result.processed === result.failed,
			});
		} catch (err) {
			setCacheStatus({ text: err instanceof Error && err.message !== "" ? err.message : "Waveform regeneration failed.", error: true });
		} finally {
			regenController.current = undefined;
			setRegen(undefined);
		}
	};

	const cancelRegen = () => regenController.current?.abort();

	const applyView = (view: SavedView) => {
		setQuery(view.query);
		setSort(view.sort);
		setSortDir(view.direction);
		setActiveView(view.id);
	};
	const saveCurrentView = () => {
		const view: SavedView = { id: newViewId(views), name: viewName(viewDraft, query), query, sort, direction: sortDir };
		viewsStore.views = addView(views, view);
		setActiveView(view.id);
		setNamingView(false);
		setViewDraft("");
		notifyMarksChanged();
		scheduleLinkedSync();
	};
	const deleteView = (id: string) => {
		viewsStore.views = removeView(views, id);
		if (activeView === id) setActiveView(undefined);
		if (findLink(getLinks(), id) !== undefined) unlinkPlaylist(id);
		notifyMarksChanged();
	};
	const toggleSelected = (id: string) => {
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};
	const onImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (file === undefined) return;
		try {
			const parsed = parseExportSet(await file.text());
			if (!parsed.ok) {
				setImportStatus({ text: parsed.error, error: true });
				return;
			}
			const merged = mergeCueSet(marksStore.tracks, metaStore.tracks, parsed.doc);
			const changedMarks = Object.keys(merged.marks).length > 0;
			const changedMeta = Object.keys(merged.meta).length > 0;
			if (changedMarks) {
				marksStore.tracks = { ...marksStore.tracks, ...merged.marks };
				scheduleLinkedSync(600, Object.keys(merged.marks));
			}
			if (changedMeta) {
				metaStore.tracks = { ...metaStore.tracks, ...merged.meta };
				scheduleLinkedSync();
			}
			if (changedMarks || changedMeta) notifyMarksChanged();
			const parts = [`${merged.added} new`, `${merged.updated} updated`];
			if (merged.unchanged > 0) parts.push(`${merged.unchanged} unchanged`);
			if (parsed.skipped > 0) parts.push(`${parsed.skipped} skipped`);
			setImportStatus({ text: `Imported ${parsed.doc.tracks.length} track${parsed.doc.tracks.length === 1 ? "" : "s"} from ${file.name}: ${parts.join(", ")}.` });
		} catch (err) {
			setImportStatus({ text: err instanceof Error && err.message !== "" ? err.message : "Import failed.", error: true });
		}
	};

	const removeTracks = (ids: string[]) => {
		const drop = new Set(ids);
		const marksNext = { ...marksStore.tracks };
		const metaNext = { ...metaStore.tracks };
		for (const id of drop) {
			delete marksNext[id];
			delete metaNext[id];
		}
		marksStore.tracks = marksNext;
		metaStore.tracks = metaNext;
		// Pin ids of removed tracks disappear from saved views; views themselves stay
		let viewsChanged = false;
		const viewsNext = viewsStore.views.map((view) => {
			if (view.pinned === undefined || !view.pinned.some((id) => drop.has(id))) return view;
			viewsChanged = true;
			const pinned = view.pinned.filter((id) => !drop.has(id));
			const copy: SavedView = { ...view };
			if (pinned.length > 0) copy.pinned = pinned;
			else delete copy.pinned;
			return copy;
		});
		if (viewsChanged) viewsStore.views = viewsNext;
		setSelected(new Set());
		setRemoveIds(undefined);
		scheduleLinkedSync();
		notifyMarksChanged();
		setNotice(`Removed ${drop.size} track${drop.size === 1 ? "" : "s"} from the marked tracks list.`);
	};

	const saveBackup = () => {
		const doc = buildBackup({ marks: marksStore.tracks, meta: metaStore.tracks, views: viewsStore.views, settings, links: linksStore.links });
		const blob = new Blob([exportBackupJson(doc)], { type: "application/json" });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement("a");
		const name = backupFileName(new Date());
		anchor.href = url;
		anchor.download = name;
		anchor.style.display = "none";
		document.body.appendChild(anchor);
		anchor.click();
		anchor.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
		setBackupStatus({ text: `Saved ${name}: ${Object.keys(doc.data.marks).length} marked tracks, ${doc.data.views.length} views.` });
	};
	const onRestoreBackupFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (file === undefined) return;
		try {
			const parsed = parseBackup(await file.text());
			if (!parsed.ok) {
				setBackupStatus({ text: parsed.error, error: true });
				return;
			}
			const upd = applyBackup(parsed.doc, { marks: marksStore.tracks, meta: metaStore.tracks, views: viewsStore.views });
			marksStore.tracks = { ...marksStore.tracks, ...upd.marks };
			metaStore.tracks = { ...metaStore.tracks, ...upd.meta };
			viewsStore.views = upd.views;
			if (upd.settings !== undefined) {
				Object.assign(settings, upd.settings);
				notifySettingsChanged();
			}
			if (upd.links !== undefined) linksStore.links = normalizeLinks(upd.links);
			notifyMarksChanged();
			scheduleLinkedSync(600, Object.keys(upd.marks));
			setBackupStatus({ text: `Restored ${file.name}: ${upd.replacedMarks} replaced, ${upd.addedMarks} added track${upd.addedMarks === 1 ? "" : "s"}, ${upd.viewsCount} view${upd.viewsCount === 1 ? "" : "s"} merged${upd.links !== undefined ? ", linked playlists applied" : ""}${upd.settings !== undefined ? ", settings applied" : ""}.` });
		} catch (err) {
			setBackupStatus({ text: err instanceof Error && err.message !== "" ? err.message : "Restore failed.", error: true });
		}
	};

	return (
		<div style={{ ...styles.root, paddingBottom: footerPad }} data-marked-tracks-root>
			<div style={styles.header}>
				<div style={styles.titleBlock}>
					<h2 style={styles.title}>Marked tracks</h2>
					<span style={styles.subtitle}>
						{allRows.length === 0 ? "No tracks with markers or hot cues yet." : `${allRows.length} track${allRows.length === 1 ? "" : "s"} with markers or hot cues on this machine`}
					</span>
				</div>
				<div style={styles.controls}>
					<select
						style={styles.sort}
						value={sort}
						aria-label="Sort marked tracks"
						onChange={(event) => {
							const next = event.target.value as MarkedSort;
							setSort(next);
							setSortDir(defaultSortDirection(next));
							setActiveView(undefined);
						}}
					>
						{MARKED_SORTS.map((option) => (
							<option key={option.id} value={option.id}>
								{option.label}
							</option>
						))}
					</select>
					<button
						type="button"
						style={styles.sortDir}
						aria-label={sortDir === "desc" ? "Sorted descending — switch to ascending" : "Sorted ascending — switch to descending"}
						title={sortDir === "desc" ? "Descending (click for ascending)" : "Ascending (click for descending)"}
						onClick={() => {
							setSortDir((direction) => (direction === "asc" ? "desc" : "asc"));
							setActiveView(undefined);
						}}
					>
						{sortDir === "desc" ? "↓" : "↑"}
					</button>
					<input
						type="search"
						list={FILTER_POOL_ID}
						value={query}
						placeholder="Filter: text, tag:, artist:, title:, genre:, key:, label:, bpm:, duration:, added:"
						aria-label="Filter marked tracks"
						title={"Filter tokens: tag:drums (prefix), label:drop, artist:name, title:text, id:, genre:funk, key:8A, key:7A-9A (Camelot range), compat:8A, bpm:85-110 or bpm:>=100, duration:120-300 or duration:>3:00, has:cues|markers|tags|label|key|bpm|genre|published, added:2026-12, updated:>=2026-01, published:2019..2024, plus free text"}
						onChange={(event) => {
							setQuery(event.target.value);
							setActiveView(undefined);
						}}
						style={styles.filter}
					/>
				</div>
			</div>
			<div style={styles.actionBar} data-marked-actions>
				<div ref={dataMenuRef} style={{ position: "relative" }}>
					<button type="button" style={styles.action} aria-haspopup="menu" aria-expanded={dataMenuOpen} title="Export, import, backup and waveform cache maintenance" onClick={() => setDataMenuOpen((open) => !open)}>
						Data ▾
					</button>
					{dataMenuOpen && (
						<div style={styles.actionMenu} role="menu" aria-label="Export, import and backup">
							<button type="button" role="menuitem" style={{ ...styles.menuItem, opacity: rows.length === 0 ? 0.45 : 1 }} disabled={rows.length === 0} title={`Export the ${rows.length} track${rows.length === 1 ? "" : "s"} currently shown`} onClick={() => { setDataMenuOpen(false); setExportRows(rows); }}>
								Export view…
							</button>
							<button type="button" role="menuitem" style={{ ...styles.menuItem, opacity: allRows.length === 0 ? 0.45 : 1 }} disabled={allRows.length === 0} title={`Export every marked track (${allRows.length}) regardless of the filter or saved view`} onClick={() => { setDataMenuOpen(false); setExportRows(sortMarkedRows(allRows, sort, sortDir)); }}>
								Export all…
							</button>
							<button type="button" role="menuitem" style={styles.menuItem} title="Import a cue-set JSON file (replaces that track's cues/markers; fills missing metadata, adds tags)" onClick={() => { setDataMenuOpen(false); fileInputRef.current?.click(); }}>
								Import cue set…
							</button>
							<div style={styles.actionMenuSep} />
							<button type="button" role="menuitem" style={styles.menuItem} title="Save marks, metadata/tags, views and settings as one backup JSON" onClick={() => { setDataMenuOpen(false); saveBackup(); }}>
								Backup data…
							</button>
							<button type="button" role="menuitem" style={styles.menuItem} title="Restore a backup: replaces local entries for its tracks, merges views by id and re-applies settings" onClick={() => { setDataMenuOpen(false); backupInputRef.current?.click(); }}>
								Restore backup…
							</button>
							<div style={styles.actionMenuSep} />
							<button type="button" role="menuitem" style={styles.menuItem} title="Clear cached waveforms for unmarked tracks or everything (marked tracks are counted separately)" onClick={() => { setDataMenuOpen(false); setPeakDialogOpen(true); }}>
								Clear waveform cache…
							</button>
							<button type="button" role="menuitem" style={{ ...styles.menuItem, opacity: regen !== undefined ? 0.45 : 1 }} disabled={regen !== undefined} title="Compute missing waveforms, or drop and recompute marked / all cached waveforms" onClick={() => { setDataMenuOpen(false); setRegenDialogOpen(true); }}>
								Regenerate waveforms…
							</button>
						</div>
					)}
				</div>
				<input ref={fileInputRef} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={(event) => void onImportFile(event)} />
				<input ref={backupInputRef} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={(event) => void onRestoreBackupFile(event)} />
				<button type="button" style={{ ...styles.action, opacity: rows.length === 0 ? 0.45 : 1 }} disabled={rows.length === 0} title={`Create a TIDAL playlist from the ${rows.length} track${rows.length === 1 ? "" : "s"} currently shown`} onClick={() => setPlaylistIds(rows.map((row) => row.id))}>
					Playlist from view…
				</button>
				<button
					type="button"
					style={styles.action}
					data-linked-playlist-button
					title={
						linkedPlaylist !== undefined
							? `Linked to TIDAL playlist “${linkedPlaylist.title}” for ${activeViewObj !== undefined ? `view “${activeViewObj.name}”` : "all marked tracks"} — click to change or unlink`
							: `Keep a TIDAL playlist in sync with ${activeViewObj !== undefined ? `view “${activeViewObj.name}”` : "all marked tracks"} (markers, hot cues and loops)`
					}
					onClick={() => setLinkedDialogOpen(true)}
				>
					{linkedPlaylist !== undefined ? `Linked playlist: ${linkedPlaylist.title}…` : "Linked playlist…"}
				</button>
				<span style={{ flex: "1 1 auto" }} />
				<button type="button" style={{ ...styles.action, opacity: pendingMeta ? 0.45 : 1 }} disabled={pendingMeta} title="Re-read key, BPM, genre and dates from TIDAL for every marked track" onClick={refreshMetadata}>
					{pendingMeta ? "Refreshing metadata…" : "Refresh metadata"}
				</button>
			</div>
			{importStatus !== undefined && (
				<div style={{ fontSize: 12, color: importStatus.error ? "#ff8a8a" : "#8be28b" }} role="status">
					{importStatus.text}
				</div>
			)}
			{backupStatus !== undefined && (
				<div style={{ fontSize: 12, color: backupStatus.error ? "#ff8a8a" : "#8be28b" }} role="status">
					{backupStatus.text}
				</div>
			)}
			{linkedStatus !== undefined && (
				<div style={{ fontSize: 12, color: linkedStatus.error ? "#ff8a8a" : "#8be28b" }} role="status" data-linked-status>
					{linkedStatus.text}
				</div>
			)}
			{regen !== undefined && (
				<div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }} role="status" data-marked-regen>
					<span>
						Regenerating waveforms: {regen.processed} / {regen.total}
					</span>
					<button type="button" style={styles.barButton} onClick={cancelRegen} title="Stop after the current track">
						Cancel
					</button>
				</div>
			)}
			{cacheStatus !== undefined && (
				<div style={{ fontSize: 12, color: cacheStatus.error ? "#ff8a8a" : "#8be28b" }} role="status">
					{cacheStatus.text}
				</div>
			)}
			<div style={styles.viewsBar} data-marked-views>
				<span style={styles.viewsLabel}>Views</span>
				{views.map((view) => {
					const active = view.id === activeView;
					const viewLink = findLink(links, view.id);
					return (
						<span key={view.id} style={{ ...styles.viewChip, ...(active ? styles.viewChipActive : {}) }}>
							<button
								type="button"
								style={styles.viewChipButton}
								title={`Filter: ${view.query === "" ? "(none)" : view.query} · sort ${view.sort} ${view.direction}${view.pinned !== undefined ? ` · ${view.pinned.length} pinned` : ""}${viewLink !== undefined ? ` · linked playlist: ${viewLink.title}` : ""}`}
								onClick={() => applyView(view)}
							>
								{view.name}
							</button>
							{viewLink !== undefined && (
								<span style={styles.viewLinkMark} title={`Linked TIDAL playlist: ${viewLink.title}`} aria-label={`Linked playlist ${viewLink.title}`}>
									●
								</span>
							)}
							<button type="button" style={styles.viewChipRemove} title={`Delete view "${view.name}"`} onClick={() => deleteView(view.id)}>
								×
							</button>
						</span>
					);
				})}
				{namingView ? (
					<>
						<input
							type="text"
							autoFocus
							value={viewDraft}
							placeholder="View name"
							aria-label="View name"
							style={styles.viewInput}
							onChange={(event) => setViewDraft(event.target.value)}
							onKeyDown={(event) => {
								event.stopPropagation();
								if (event.key === "Enter") {
									event.preventDefault();
									saveCurrentView();
								} else if (event.key === "Escape") {
									event.preventDefault();
									setNamingView(false);
									setViewDraft("");
								}
							}}
						/>
						<button type="button" style={styles.viewButton} onClick={saveCurrentView}>
							Save
						</button>
						<button
							type="button"
							style={styles.viewButton}
							onClick={() => {
								setNamingView(false);
								setViewDraft("");
							}}
						>
							Cancel
						</button>
					</>
				) : (
					<button
						type="button"
						style={styles.viewButton}
						title="Save the current filter and sort as a named view"
						onClick={() => {
							setViewDraft(viewName("", query));
							setNamingView(true);
						}}
					>
						+ Save current view
					</button>
				)}
				<span
					style={styles.viewsSummary}
					data-marked-summary
					title={
						query.trim() !== ""
							? "Tracks currently shown by the filter"
							: activeViewObj !== undefined
								? `Tracks in view “${activeViewObj.name}” (filter: ${activeViewObj.query === "" ? "(none)" : activeViewObj.query}${activeViewObj.pinned !== undefined ? `, ${activeViewObj.pinned.length} pinned` : ""})`
								: "All marked tracks on this machine"
					}
				>
					{query.trim() !== ""
						? `Filter contains ${rows.length} track${rows.length === 1 ? "" : "s"}`
						: activeViewObj !== undefined
							? `View contains ${rows.length} track${rows.length === 1 ? "" : "s"}`
							: `All marked tracks: ${rows.length} track${rows.length === 1 ? "" : "s"}`}
				</span>
			</div>
			{selected.size > 0 && (
				<div style={styles.selectionBar} data-marked-selection>
					<span>
						<b>{selected.size}</b> selected
					</span>
					<button type="button" style={styles.barButton} onClick={() => setPlaylistIds(Array.from(selected))}>
						Playlist from selection…
					</button>
					<button type="button" style={styles.barButton} onClick={() => setExportRows(rowsForExport(rows, selected))}>
						Export selection…
					</button>
					<button type="button" style={{ ...styles.barButton, borderColor: "#ff8a8a", color: "#ff8a8a" }} title="Remove the selected tracks from the marked tracks list (marks, labels, tags and cached metadata)" onClick={() => setRemoveIds(Array.from(selected))}>
						Remove tracks…
					</button>
					<button type="button" style={styles.barButton} onClick={() => setSelected(new Set())}>
						Clear selection
					</button>
				</div>
			)}
			<datalist id={TAG_POOL_ID}>
				{tagPool.map((tag) => (
					<option key={tag} value={tag} />
				))}
			</datalist>
			<datalist id={FILTER_POOL_ID}>
				{filterOptions.map((option) => (
					<option key={option} value={option} />
				))}
			</datalist>
			<datalist id={MARKER_LABEL_POOL_ID}>
				{labelPool.map((label) => (
					<option key={label} value={label} />
				))}
			</datalist>
			{rows.length === 0 ? (
				<div style={styles.empty}>
					{allRows.length === 0
						? "While a track plays, press M to drop a marker or Cmd/Ctrl + a digit to set a hot cue; they show up here."
						: "No marked track matches that filter."}
				</div>
			) : (
				<div style={styles.list}>
					{rows.map((row) => (
						<MarkedTrackItem
							key={row.id}
							row={row}
							selected={selected.has(row.id)}
							pinned={pinnedIds.has(row.id)}
							linkedTitles={linkedTitlesFor(row.id)}
							driftTitles={driftTitlesFor(row.id)}
							onToggleSelect={() => toggleSelected(row.id)}
							onPlay={onPlay}
							onSetTags={onSetTags}
							onSetLabel={onSetLabel}
							onSetCueLabel={onSetCueLabel}
							onContextMenu={(event) => {
								event.preventDefault();
								ensureCover(row.id);
								setMenu({ x: event.clientX, y: event.clientY, row });
							}}
						/>
					))}
				</div>
			)}
			{menu !== undefined && (
				<div
					style={{ ...styles.menu, left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 220) }}
					role="menu"
					onPointerDown={(event) => event.stopPropagation()}
				>
					<button
						type="button"
						role="menuitem"
						style={styles.menuItem}
						onClick={() => {
							onPlay(menu.row.id);
							setMenu(undefined);
						}}
					>
						Play
					</button>
					<button
						type="button"
						role="menuitem"
						style={styles.menuItem}
						onClick={() => {
							setPlaylistIds([menu.row.id]);
							setMenu(undefined);
						}}
					>
						Add to playlist…
					</button>
					<button
						type="button"
						role="menuitem"
						style={styles.menuItem}
						onClick={() => {
							setExportRows([menu.row]);
							setMenu(undefined);
						}}
					>
						Export cue set…
					</button>
					<button
						type="button"
						role="menuitem"
						style={styles.menuItem}
						title="Copy a Waveform Seekbar share link that opens the track at its first cue or marker with its marks"
						onClick={() => {
							const row = menu.row;
							setMenu(undefined);
							const meta = metaStore.tracks[row.id];
							const text = shareLinkText(row.id, marksStore.tracks[row.id], row.chips[0]?.time, { title: meta?.title, artist: meta?.artist, cover: meta?.cover });
							if (text === undefined) {
								setNotice("Could not build a share link for this track.");
								return;
							}
							void copyText(text).then((ok) => {
								if (!ok) console.log(`[WaveformSeekbar] share link: ${text}`);
								setNotice(ok ? "Copied share link." : "Could not copy; the link was written to the console.");
							});
						}}
					>
						Copy share link
					</button>
					<button
						type="button"
						role="menuitem"
						style={styles.menuItem}
						title="Copy this track's cues and markers as plain chapter text"
						onClick={() => {
							const row = menu.row;
							setMenu(undefined);
							const text = exportChapters(buildExportSet([row]));
							void copyText(text).then((ok) => {
								if (!ok) console.log(`[WaveformSeekbar] cue text:\n${text}`);
								setNotice(ok ? "Copied cue text." : "Could not copy; the cue text was written to the console.");
							});
						}}
					>
						Copy cue text
					</button>
					{menu.row.camelot !== undefined && (
						<button
							type="button"
							role="menuitem"
							style={styles.menuItem}
							onClick={() => {
								setQuery(`compat:${menu.row.camelot}`);
								setSort("key");
								setSortDir("asc");
								setActiveView(undefined);
								setMenu(undefined);
							}}
						>
							Find compatible keys ({menu.row.camelot})
						</button>
					)}
					<div
						style={{ position: "relative" }}
						onMouseEnter={() => setMenu((prev) => (prev === undefined ? prev : { ...prev, submenu: true }))}
						onMouseLeave={() => setMenu((prev) => (prev === undefined ? prev : { ...prev, submenu: false }))}
					>
						<button
							type="button"
							role="menuitem"
							style={{ ...styles.menuItem, width: "100%", opacity: views.length === 0 ? 0.45 : 1 }}
							disabled={views.length === 0}
							title={views.length === 0 ? "Save a view first" : "Pin or unpin this track in a saved view"}
							onClick={() => setMenu((prev) => (prev === undefined ? prev : { ...prev, submenu: !prev.submenu }))}
						>
							Add to view ▸
						</button>
						{menu.submenu === true && views.length > 0 && (
							<div
								style={{
									...styles.menu,
									position: "absolute",
									...(menu.x > window.innerWidth - 420 ? { right: "100%", left: "auto", marginRight: 2 } : { left: "100%", right: "auto", marginLeft: 2 }),
									top: -4,
								}}
								role="menu"
							>
								{views.map((view) => {
									const pinned = isPinned(view, menu.row.id);
									return (
										<button
											key={`pin-${view.id}`}
											type="button"
											role="menuitem"
											style={styles.menuItem}
											onClick={() => {
												viewsStore.views = pinTrack(views, view.id, menu.row.id, !pinned);
												notifyMarksChanged();
												scheduleLinkedSync();
												setMenu(undefined);
											}}
										>
											{pinned ? "✓ " : "　"}
											{view.name}
										</button>
									);
								})}
							</div>
						)}
					</div>
					{(() => {
						const markerCount = menu.row.chips.filter((chip) => chip.kind === "marker").length;
						const freeSlots = Math.max(0, 10 - menu.row.chips.filter((chip) => chip.kind === "slot").length);
						const promote = Math.min(markerCount, freeSlots);
						if (promote === 0) return null;
						return (
							<button
								type="button"
								role="menuitem"
								style={styles.menuItem}
								title={`Turn the earliest ${promote} marker${promote === 1 ? "" : "s"} into hot cue${promote === 1 ? "" : "s"} in the lowest free slot${freeSlots === 1 ? "" : "s"}; any remaining markers stay markers`}
								onClick={() => {
									onPromote(menu.row.id);
									setMenu(undefined);
								}}
							>
								Promote {promote} marker{promote === 1 ? "" : "s"} to hot cue{promote === 1 ? "" : "s"}
							</button>
						);
					})()}
					{menu.row.chips.some((chip) => chip.kind === "slot") && (
						<button
							type="button"
							role="menuitem"
							style={styles.menuItem}
							onClick={() => {
								onClear(menu.row.id, "cues");
								setMenu(undefined);
							}}
						>
							Clear hot cues
						</button>
					)}
					{menu.row.chips.some((chip) => chip.kind === "marker") && (
						<button
							type="button"
							role="menuitem"
							style={styles.menuItem}
							onClick={() => {
								onClear(menu.row.id, "markers");
								setMenu(undefined);
							}}
						>
							Clear markers
						</button>
					)}
					<button
						type="button"
						role="menuitem"
						style={styles.menuItem}
						onClick={() => {
							onClear(menu.row.id, "all");
							setMenu(undefined);
						}}
					>
						Clear all marks
					</button>
					<button
						type="button"
						role="menuitem"
						style={{ ...styles.menuItem, color: "#ff8a8a" }}
						title="Remove this track from the marked tracks list (its marks, labels, tags and cached metadata)"
						onClick={() => {
							setRemoveIds([menu.row.id]);
							setMenu(undefined);
						}}
					>
						Remove track…
					</button>
				</div>
			)}
			{notice !== undefined && (
				<div style={{ fontSize: 12, color: "#8be28b" }} role="status">
					{notice}
				</div>
			)}
			{removeIds !== undefined && (
				<RemoveTracksDialog
					titles={removeIds.map((id) => rows.find((row) => row.id === id)?.title ?? metaStore.tracks[id]?.title ?? `Track ${id}`)}
					onCancel={() => setRemoveIds(undefined)}
					onConfirm={() => removeTracks(removeIds)}
				/>
			)}
			{peakDialogOpen && <ClearPeaksDialog counts={peakStats()} onCancel={() => setPeakDialogOpen(false)} onClear={clearPeaks} />}
			{regenDialogOpen && (
				<RegeneratePeaksDialog
					counts={{
						markedTotal: allRows.length,
						markedMissing: missingPeakIds(allRows.map((row) => row.id)).length,
						cachedTotal: peakStats().total,
					}}
					onCancel={() => setRegenDialogOpen(false)}
					onRegenerate={(scope) => void regeneratePeaks(scope)}
				/>
			)}
			{linkedDialogOpen && (
				<LinkedPlaylistDialog
					viewId={activeViewObj?.id}
					viewName={activeViewObj?.name}
					onClose={() => setLinkedDialogOpen(false)}
					onChanged={() => setTick((tick) => tick + 1)}
				/>
			)}
			{playlistIds !== undefined && <PlaylistDialog ids={playlistIds} onClose={() => setPlaylistIds(undefined)} />}
			{exportRows !== undefined && <ExportDialog rows={exportRows} onClose={() => setExportRows(undefined)} />}
		</div>
	);
};

interface MarkedTrackItemProps {
	row: MarkedTrackRow;
	selected: boolean;
	pinned: boolean;
	linkedTitles: string[];
	driftTitles: string[];
	onToggleSelect: () => void;
	onPlay: MarkedTracksProps["onPlay"];
	onSetTags: MarkedTracksProps["onSetTags"];
	onSetLabel: MarkedTracksProps["onSetLabel"];
	onSetCueLabel: MarkedTracksProps["onSetCueLabel"];
	onContextMenu: (event: React.MouseEvent) => void;
}

const MarkedTrackItem: React.FC<MarkedTrackItemProps> = ({ row, selected, pinned, linkedTitles, driftTitles, onToggleSelect, onPlay, onSetTags, onSetLabel, onSetCueLabel, onContextMenu }) => {
	const [editingTags, setEditingTags] = React.useState(false);
	const [tagInput, setTagInput] = React.useState("");
	const headline = headlineParts(row);
	const dates = datesLine(row);

	const commitTags = () => {
		const added = parseTags(tagInput);
		if (added.length > 0) {
			const merged = [...row.tags];
			for (const tag of added) if (!merged.some((existing) => existing.toLowerCase() === tag.toLowerCase())) merged.push(tag);
			onSetTags(row.id, merged);
		}
		setTagInput("");
		setEditingTags(false);
	};

	const cueChips = row.chips.filter((chip) => chip.kind === "slot");
	const markerChips = row.chips.filter((chip) => chip.kind === "marker");

	return (
		<div style={styles.row} data-marked-track={row.id} onContextMenu={onContextMenu}>
			<div style={styles.rowTop}>
				<div style={styles.main}>
					<div style={styles.headline}>
						<button type="button" style={styles.name} title={`Play ${row.title}`} onClick={() => onPlay(row.id)}>
							{row.artist !== "" ? row.artist : "Unknown artist"}
						</button>
						<span style={styles.trackTitle}>{row.title}</span>
						{headline.genre !== undefined && <span style={styles.genre}>{headline.genre}</span>}
						{pinned && (
							<span style={styles.pinnedBadge} title="Pinned into this view — shows even when it doesn't match the view's filter">
								pinned
							</span>
						)}
						{linkedTitles.map((title) => (
							<span key={`in-${title}`} style={styles.linkedBadge} title={`In the linked TIDAL playlist “${title}”`}>
								{title}
							</span>
						))}
						{driftTitles.map((title) => (
							<span key={`missing-${title}`} style={styles.driftBadge} title={`Not in the linked TIDAL playlist “${title}” yet — Sync now in Linked playlist… adds it`}>
								not in {title}
							</span>
						))}
					</div>
					{dates !== "" && <span style={styles.meta}>{dates}</span>}
					<div style={styles.tags}>
						{row.tags.map((tag) => (
							<span key={tag} style={styles.tag}>
								{tag}
								<button
									type="button"
									style={styles.tagRemove}
									title={`Remove tag "${tag}"`}
									onClick={() => onSetTags(row.id, row.tags.filter((existing) => existing !== tag))}
								>
									×
								</button>
							</span>
						))}
						{editingTags ? (
							<input
								type="text"
								autoFocus
								list={TAG_POOL_ID}
								value={tagInput}
								placeholder="tag, another"
								aria-label={`Add tags to ${row.title}`}
								style={styles.tagInput}
								onChange={(event) => setTagInput(event.target.value)}
								onKeyDown={(event) => {
									event.stopPropagation();
									if (event.key === "Enter") {
										event.preventDefault();
										commitTags();
									} else if (event.key === "Escape") {
										event.preventDefault();
										setTagInput("");
										setEditingTags(false);
									}
								}}
								onBlur={commitTags}
							/>
						) : (
							<button type="button" style={styles.tagAdd} title="Add tags (comma separated)" onClick={() => setEditingTags(true)}>
								+ tag
							</button>
						)}
					</div>
				</div>
				{(headline.key !== undefined || headline.bpm !== undefined) && (
					<span style={styles.rowMeta}>
						{headline.key !== undefined && (
							<span style={{ color: camelotColor(headline.camelot), fontWeight: 600, fontSize: 12 }} title={headline.camelot !== undefined ? `Camelot ${headline.camelot}` : "Musical key"}>
								{headline.key.split(" · ").map((part, i) => (
									<React.Fragment key={part}>
										{i > 0 && <span style={styles.sep}>·</span>}
										{part}
									</React.Fragment>
								))}
							</span>
						)}
						{headline.key !== undefined && headline.bpm !== undefined && <span style={styles.sep}>·</span>}
						{headline.bpm !== undefined && (
							<span style={{ color: headline.bpmColorValue, fontWeight: 600, fontSize: 12 }} title="Tempo">
								{headline.bpm}
							</span>
						)}
					</span>
				)}
				<span style={styles.duration}>{row.duration > 0 ? formatTime(row.duration) : ""}</span>
				<input
					type="checkbox"
					checked={selected}
					onChange={onToggleSelect}
					style={styles.check}
					title="Select for a playlist"
					aria-label={`Select ${row.artist} — ${row.title}`}
				/>
			</div>
			{cueChips.length > 0 && (
				<div style={styles.chipGroups} data-marked-cues>
					<div style={styles.chipRow}>
						{cueChips.map((chip) => (
							<LabelChip
								key={`${chip.kind}-${chip.badge}-${chip.time}`}
								chip={chip}
								onJump={() => onPlay(row.id, chip.time)}
								onRename={(label) => onSetCueLabel(row.id, Number(chip.badge), label)}
							/>
						))}
					</div>
				</div>
			)}
			{markerChips.length > 0 && (
				<div style={styles.chipGroups} data-marked-markers>
					<div style={styles.chipRow}>
						{markerChips.map((chip) => (
							<LabelChip
								key={`${chip.kind}-${chip.badge}-${chip.time}`}
								chip={chip}
								onJump={() => onPlay(row.id, chip.time)}
								onRename={(label) => onSetLabel(row.id, Number(chip.badge.slice(1)) - 1, label)}
							/>
						))}
					</div>
				</div>
			)}
		</div>
	);
};

/**
 * Chip on the Marked tracks page for a hot cue or marker: one part jumps to it, the label part
 * opens an inline editor (Enter/blur saves, Escape cancels, empty clears). Unlabelled chips stay
 * compact — hover reveals a small pencil to add a label; labelled chips show the label always.
 * Labels autocomplete from every label used across tracks.
 */
const LabelChip: React.FC<{ chip: TrackChip; onJump: () => void; onRename: (label: string | undefined) => void }> = ({ chip, onJump, onRename }) => {
	const [editing, setEditing] = React.useState(false);
	const [draft, setDraft] = React.useState("");
	const [hover, setHover] = React.useState(false);
	const label = chip.label;
	const startEdit = () => {
		setDraft(label ?? "");
		setEditing(true);
	};
	const commit = () => {
		const clean = draft.trim();
		if (clean !== (label ?? "")) onRename(clean === "" ? undefined : clean);
		setEditing(false);
	};
	if (editing) {
		return (
			<input
				type="text"
				autoFocus
				list={MARKER_LABEL_POOL_ID}
				maxLength={32}
				value={draft}
				placeholder="label"
				aria-label={`Label for marker ${chip.badge}`}
				style={styles.chipLabelInput}
				onChange={(event) => setDraft(event.target.value)}
				onKeyDown={(event) => {
					event.stopPropagation();
					if (event.key === "Enter") {
						event.preventDefault();
						commit();
					} else if (event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						setEditing(false);
					}
				}}
				onBlur={commit}
			/>
		);
	}
	return (
		<span style={styles.markerChip} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
			<button type="button" style={styles.markerChipJump} title={`Jump to ${chip.badge} at ${chip.timeText}`} onClick={onJump}>
				{chip.badge}
				<span style={styles.sep}>·</span>
				{chip.timeText}
			</button>
			{label !== undefined ? (
				<button
					type="button"
					style={{ ...styles.markerChipLabel, opacity: 0.9 }}
					title={`Label “${label}” — click to rename`}
					onClick={startEdit}
				>
					{label}
				</button>
			) : (
				hover && (
					<button type="button" style={{ ...styles.markerChipLabel, opacity: 0.65 }} title="Add a label to this marker" onClick={startEdit}>
						✎
					</button>
				)
			)}
		</span>
	);
};

/** Confirmation before removing marked tracks: lists what disappears and asks once. */
const RemoveTracksDialog: React.FC<{ titles: string[]; onCancel: () => void; onConfirm: () => void }> = ({ titles, onCancel, onConfirm }) => {
	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				onCancel();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [onCancel]);
	const shown = titles.slice(0, 6);
	const rest = titles.length - shown.length;
	const count = titles.length;
	return (
		<div
			style={{ position: "fixed", inset: 0, zIndex: 2147483003, background: "rgba(0, 0, 0, 0.5)", display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: "12vh" }}
			onPointerDown={(event) => {
				if (event.target === event.currentTarget) onCancel();
			}}
		>
			<div
				role="alertdialog"
				aria-modal="true"
				aria-label="Remove tracks"
				style={{
					width: "min(440px, calc(100vw - 32px))",
					display: "flex",
					flexDirection: "column",
					gap: 10,
					padding: 16,
					borderRadius: 10,
					border: `1px solid ${border}`,
					background: "var(--wave-color-solid-base-bright, #18181b)",
					color: "inherit",
					boxShadow: "0 18px 48px rgba(0, 0, 0, 0.5)",
					fontSize: 14,
				}}
			>
				<h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
					Remove {count} track{count === 1 ? "" : "s"}?
				</h3>
				<div style={{ fontSize: 12, opacity: 0.75 }}>
					{shown.map((title) => (
						<div key={title} style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
							· {title}
						</div>
					))}
					{rest > 0 && <div style={{ opacity: 0.7 }}>+ {rest} more</div>}
				</div>
				<div style={{ fontSize: 12, opacity: 0.75 }}>
					This removes the tracks' hot cues, markers, labels, tags and cached metadata from this machine. Saved views keep their filters; pins to these tracks are dropped. This cannot be undone.
				</div>
				<div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
					<button type="button" style={styles.barButton} onClick={onCancel}>
						Cancel
					</button>
					<button type="button" autoFocus style={{ ...styles.barButton, borderColor: "#ff8a8a", color: "#ff8a8a", fontWeight: 600 }} onClick={onConfirm}>
						Remove {count} track{count === 1 ? "" : "s"}
					</button>
				</div>
			</div>
		</div>
	);
};

/** Confirmation for clearing cached waveforms, with counts for unmarked vs all entries. */
const ClearPeaksDialog: React.FC<{ counts: PeakCacheStats; onCancel: () => void; onClear: (scope: PeakCacheScope) => void }> = ({ counts, onCancel, onClear }) => {
	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				onCancel();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [onCancel]);
	const clearButton = (scope: PeakCacheScope, label: string, count: number, danger = false): React.ReactElement => (
		<button
			type="button"
			style={{ ...styles.barButton, ...(danger ? { borderColor: "#ff8a8a", color: "#ff8a8a" } : {}), opacity: count === 0 ? 0.45 : 1 }}
			disabled={count === 0}
			onClick={() => onClear(scope)}
		>
			{label} ({count})
		</button>
	);
	return (
		<div
			style={{ position: "fixed", inset: 0, zIndex: 2147483003, background: "rgba(0, 0, 0, 0.5)", display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: "12vh" }}
			onPointerDown={(event) => {
				if (event.target === event.currentTarget) onCancel();
			}}
		>
			<div
				role="alertdialog"
				aria-modal="true"
				aria-label="Clear waveform cache"
				style={{
					width: "min(440px, calc(100vw - 32px))",
					display: "flex",
					flexDirection: "column",
					gap: 10,
					padding: 16,
					borderRadius: 10,
					border: `1px solid ${border}`,
					background: "var(--wave-color-solid-base-bright, #18181b)",
					color: "inherit",
					boxShadow: "0 18px 48px rgba(0, 0, 0, 0.5)",
					fontSize: 14,
				}}
			>
				<h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
					Clear cached waveforms?
				</h3>
				<div style={{ fontSize: 12, opacity: 0.75 }}>
					{counts.total} waveform{counts.total === 1 ? "" : "s"} cached: {counts.unmarked} unmarked, {counts.marked} marked. Cached shapes are derived data and are fetched and decoded again the next time a track plays;
					marks, labels, tags, views and TIDAL playlists are untouched. Marked tracks are never evicted automatically.
				</div>
				<div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
					<button type="button" autoFocus style={styles.barButton} onClick={onCancel}>
						Cancel
					</button>
					{clearButton("unmarked", "Clear unmarked", counts.unmarked)}
					{clearButton("all", "Clear all", counts.total, true)}
				</div>
			</div>
		</div>
	);
};

interface RegenCounts {
	/** Marked tracks on this machine (cached or not). */
	markedTotal: number;
	/** Marked tracks with no cached waveform. */
	markedMissing: number;
	/** Cached waveforms across all tracks, marked and unmarked. */
	cachedTotal: number;
}

/** Choose what "Regenerate waveforms" covers, with the counts for each scope. */
const RegeneratePeaksDialog: React.FC<{ counts: RegenCounts; onCancel: () => void; onRegenerate: (scope: PeakRegenScope) => void }> = ({ counts, onCancel, onRegenerate }) => {
	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				onCancel();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [onCancel]);
	const option = (scope: PeakRegenScope, label: string, count: number, hint: string): React.ReactElement => (
		<button
			type="button"
			style={{ ...styles.barButton, opacity: count === 0 ? 0.45 : 1 }}
			disabled={count === 0}
			title={hint}
			onClick={() => onRegenerate(scope)}
		>
			{label} ({count})
		</button>
	);
	return (
		<div
			style={{ position: "fixed", inset: 0, zIndex: 2147483003, background: "rgba(0, 0, 0, 0.5)", display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: "12vh" }}
			onPointerDown={(event) => {
				if (event.target === event.currentTarget) onCancel();
			}}
		>
			<div
				role="alertdialog"
				aria-modal="true"
				aria-label="Regenerate waveforms"
				style={{
					width: "min(480px, calc(100vw - 32px))",
					display: "flex",
					flexDirection: "column",
					gap: 10,
					padding: 16,
					borderRadius: 10,
					border: `1px solid ${border}`,
					background: "var(--wave-color-solid-base-bright, #18181b)",
					color: "inherit",
					boxShadow: "0 18px 48px rgba(0, 0, 0, 0.5)",
					fontSize: 14,
				}}
			>
				<h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
					Regenerate waveforms?
				</h3>
				<div style={{ fontSize: 12, opacity: 0.75 }}>
					{counts.markedTotal} marked track{counts.markedTotal === 1 ? "" : "s"}, {counts.markedMissing} missing a waveform; {counts.cachedTotal} waveform{counts.cachedTotal === 1 ? "" : "s"} cached.
					Regenerating downloads the LOW stream again and decodes it, one track at a time (cancellable). Marks, labels, tags, views and playlists are untouched.
				</div>
				<div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
					<button type="button" style={styles.barButton} onClick={onCancel}>
						Cancel
					</button>
					{option("missing", "Regenerate missing", counts.markedMissing, "Compute waveforms for marked tracks that have no cached waveform yet")}
					{option("marked", "Regenerate marked", counts.markedTotal, "Drop and recompute cached waveforms for every marked track")}
					{option("cached", "Regenerate all cached", counts.cachedTotal, "Drop and recompute every cached waveform, marked and unmarked")}
				</div>
			</div>
		</div>
	);
};
