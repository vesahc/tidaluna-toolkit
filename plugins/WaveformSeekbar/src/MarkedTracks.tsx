import { MediaItem } from "@luna/lib";
import React from "react";

import {
	MARKED_SORTS,
	buildMarkedRows,
	dayStamp,
	filterMarkedRows,
	formatTime,
	parseTags,
	rowSummary,
	sortMarkedRows,
	type MarkedSort,
	type MarkedTrackRow,
	type TrackChip,
	type TrackMeta,
} from "./cues";
import { marksStore, metaStore, notifyMarksChanged, subscribeMarks } from "./marksStore";

export interface MarkedTracksProps {
	/** Play a track, optionally jumping to `time` (seconds) once it starts. */
	onPlay: (id: string, time?: number) => void;
	/** Clear a track's markers, hot cues or both. */
	onClear: (id: string, what: "markers" | "cues" | "all") => void;
	/** Replace a track's manual tags. */
	onSetTags: (id: string, tags: string[]) => void;
}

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
	sort: { ...controlStyle, flex: "0 0 auto" },
	filter: { ...controlStyle, flex: "1 1 180px", minWidth: 140, maxWidth: 340 },
	list: { display: "flex", flexDirection: "column", borderTop: `1px solid ${border}` } as React.CSSProperties,
	row: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) auto",
		gap: "8px 16px",
		alignItems: "center",
		padding: "10px 4px",
		borderBottom: `1px solid ${border}`,
	} as React.CSSProperties,
	main: { minWidth: 0, display: "flex", flexDirection: "column", gap: 2 } as React.CSSProperties,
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
	side: { display: "flex", alignItems: "center", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" } as React.CSSProperties,
	chips: { display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" } as React.CSSProperties,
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
	duration: { fontFamily: mono, fontSize: 12, opacity: 0.6, minWidth: 40, textAlign: "right" } as React.CSSProperties,
	empty: { opacity: 0.7, padding: "16px 4px" } as React.CSSProperties,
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

function chipText(chip: TrackChip): string {
	return chip.label !== undefined ? `${chip.badge} ${chip.label} · ${chip.timeText}` : `${chip.badge} · ${chip.timeText}`;
}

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
	if (genre === "") {
		const album = await item.album().catch(() => undefined);
		genre = album?.genre?.trim() ?? "";
	}
	if (genre !== "") meta.genre = genre;
	return meta;
}

/** Metadata line: genre · key · BPM · release date · date added. */
function metaLine(row: MarkedTrackRow): string {
	const parts: string[] = [];
	if (row.genre !== undefined) parts.push(row.genre);
	if (row.key !== undefined) parts.push(row.key);
	if (row.bpm !== undefined) parts.push(`${Number.isInteger(row.bpm) ? row.bpm : Math.round(row.bpm * 10) / 10} BPM`);
	if (row.publishedAt !== undefined) parts.push(`released ${row.publishedAt}`);
	if (row.addedAt !== undefined) parts.push(`added ${dayStamp(row.addedAt)}`);
	return parts.join(" · ");
}

export const MarkedTracks: React.FC<MarkedTracksProps> = ({ onPlay, onClear, onSetTags }) => {
	const [, setTick] = React.useState(0);
	const [query, setQuery] = React.useState("");
	const [sort, setSort] = React.useState<MarkedSort>("title");
	// Clearance for the footer player (plugins can grow it taller); keeps the last row reachable
	const [footerPad, setFooterPad] = React.useState(0);
	const [menu, setMenu] = React.useState<{ x: number; y: number; row: MarkedTrackRow } | undefined>(undefined);
	React.useEffect(() => subscribeMarks(() => setTick((tick) => tick + 1)), []);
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
	const rows = sortMarkedRows(filterMarkedRows(allRows, query), sort);

	// Tracks marked before metadata caching existed (or with empty meta) resolve their title/artist lazily
	const missing = allRows
		.filter((row) => metaStore.tracks[row.id] === undefined)
		.map((row) => row.id)
		.join("\n");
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
					if (item !== undefined) meta = await metaFromItem(item);
				} catch {
					// Leave the fallback meta so a deleted or unavailable track isn't refetched forever
				}
				if (cancelled) return;
				metaStore.tracks[id] = meta;
			}
			notifyMarksChanged();
		})();
		return () => {
			cancelled = true;
		};
	}, [missing]);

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
					<select style={styles.sort} value={sort} aria-label="Sort marked tracks" onChange={(event) => setSort(event.target.value as MarkedSort)}>
						{MARKED_SORTS.map((option) => (
							<option key={option.id} value={option.id}>
								{option.label}
							</option>
						))}
					</select>
					<input
						type="search"
						value={query}
						placeholder="Filter: text, tag:, genre:, key:, bpm:, has:cues"
						aria-label="Filter marked tracks"
						title={"Filter tokens: tag:drums, genre:funk, key:8A, bpm:85-110, has:cues, has:markers, added:2026-12, published:2019, plus free text"}
						onChange={(event) => setQuery(event.target.value)}
						style={styles.filter}
					/>
				</div>
			</div>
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
							onPlay={onPlay}
							onSetTags={onSetTags}
							onContextMenu={(event) => {
								event.preventDefault();
								setMenu({ x: event.clientX, y: event.clientY, row });
							}}
						/>
					))}
				</div>
			)}
			{menu !== undefined && (
				<div
					style={{ ...styles.menu, left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 170) }}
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
				</div>
			)}
		</div>
	);
};

interface MarkedTrackItemProps {
	row: MarkedTrackRow;
	onPlay: MarkedTracksProps["onPlay"];
	onSetTags: MarkedTracksProps["onSetTags"];
	onContextMenu: (event: React.MouseEvent) => void;
}

const MarkedTrackItem: React.FC<MarkedTrackItemProps> = ({ row, onPlay, onSetTags, onContextMenu }) => {
	const [editingTags, setEditingTags] = React.useState(false);
	const [tagInput, setTagInput] = React.useState("");
	const meta = metaLine(row);
	const summary = rowSummary(row);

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

	return (
		<div style={styles.row} data-marked-track={row.id} onContextMenu={onContextMenu}>
			<div style={styles.main}>
				<button type="button" style={styles.name} title={`Play ${row.title}`} onClick={() => onPlay(row.id)}>
					{row.title}
				</button>
				<span style={styles.artist}>{row.artist !== "" ? row.artist : "Unknown artist"}</span>
				<span style={styles.meta}>{[summary, meta].filter((part) => part !== "").join(" · ")}</span>
				<div style={styles.tags}>
					{row.tags.map((tag) => (
						<span key={tag} style={styles.tag}>
							{tag}
							<button
								type="button"
								style={styles.tagRemove}
								title={`Remove tag "${tag}"`}
								onClick={() =>
									onSetTags(
										row.id,
										row.tags.filter((existing) => existing !== tag),
									)
								}
							>
								×
							</button>
						</span>
					))}
					{editingTags ? (
						<input
							type="text"
							autoFocus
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
			<div style={styles.side}>
				<div style={styles.chips}>
					{row.chips.map((chip) => (
						<button
							key={`${chip.kind}-${chip.badge}-${chip.time}`}
							type="button"
							style={styles.chip}
							title={chip.label !== undefined ? `${chip.label} at ${chip.timeText} — click to jump here` : `Jump to ${chip.timeText}`}
							onClick={() => onPlay(row.id, chip.time)}
						>
							{chipText(chip)}
						</button>
					))}
				</div>
				<span style={styles.duration}>{row.duration > 0 ? formatTime(row.duration) : ""}</span>
			</div>
		</div>
	);
};
