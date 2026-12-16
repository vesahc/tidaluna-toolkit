import { MediaItem } from "@luna/lib";
import React from "react";

import { buildMarkedRows, filterMarkedRows, formatTime, rowSummary, type MarkedTrackRow, type TrackChip, type TrackMeta } from "./cues";
import { marksStore, metaStore, notifyMarksChanged, subscribeMarks } from "./marksStore";

export interface MarkedTracksProps {
	/** Play a track, optionally jumping to `time` (seconds) once it starts. */
	onPlay: (id: string, time?: number) => void;
}

const mono = "JetBrains Mono, ui-monospace, monospace";
const border = "rgba(128, 128, 128, 0.25)";
const accent = "#31d8ff";

const styles = {
	root: { display: "flex", flexDirection: "column", gap: 12, color: "inherit", fontSize: 14 } as React.CSSProperties,
	header: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } as React.CSSProperties,
	title: { fontSize: 20, fontWeight: 700, margin: 0 } as React.CSSProperties,
	subtitle: { opacity: 0.65, fontSize: 12 } as React.CSSProperties,
	filter: {
		flex: "1 1 200px",
		minWidth: 160,
		maxWidth: 320,
		padding: "6px 8px",
		borderRadius: 6,
		border: `1px solid ${border}`,
		background: "transparent",
		color: "inherit",
		font: "inherit",
		outline: "none",
	} as React.CSSProperties,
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
};

function chipText(chip: TrackChip): string {
	return chip.label !== undefined ? `${chip.badge} ${chip.label} · ${chip.timeText}` : `${chip.badge} · ${chip.timeText}`;
}

function metaFromItem(item: MediaItem): TrackMeta {
	const tidal = item.tidalItem;
	const artists = tidal?.artists
		?.map((artist) => artist?.name)
		.filter((name): name is string => typeof name === "string" && name.trim() !== "")
		.join(", ");
	const title = typeof tidal?.title === "string" && tidal.title.trim() !== "" ? tidal.title.trim() : undefined;
	const duration = typeof item.duration === "number" && item.duration > 0 ? item.duration : undefined;
	return { title, artist: artists || undefined, duration };
}

export const MarkedTracks: React.FC<MarkedTracksProps> = ({ onPlay }) => {
	const [, setTick] = React.useState(0);
	const [query, setQuery] = React.useState("");
	// Clearance for the footer player (plugins can grow it taller); keeps the last row reachable
	const [footerPad, setFooterPad] = React.useState(0);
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

	const allRows = buildMarkedRows(marksStore.tracks, metaStore.tracks);
	const rows = filterMarkedRows(allRows, query);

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
					if (item !== undefined) meta = metaFromItem(item);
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
				<div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
					<h2 style={styles.title}>Marked tracks</h2>
					<span style={styles.subtitle}>
						{allRows.length === 0 ? "No tracks with markers or hot cues yet." : `${allRows.length} track${allRows.length === 1 ? "" : "s"} with markers or hot cues on this machine`}
					</span>
				</div>
				<input
					type="search"
					value={query}
					placeholder="Filter by title or artist"
					aria-label="Filter marked tracks"
					onChange={(event) => setQuery(event.target.value)}
					style={styles.filter}
				/>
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
						<MarkedTrackItem key={row.id} row={row} onPlay={onPlay} />
					))}
				</div>
			)}
		</div>
	);
};

const MarkedTrackItem: React.FC<{ row: MarkedTrackRow; onPlay: MarkedTracksProps["onPlay"] }> = ({ row, onPlay }) => (
	<div style={styles.row} data-marked-track={row.id}>
		<div style={styles.main}>
			<button type="button" style={styles.name} title={`Play ${row.title}`} onClick={() => onPlay(row.id)}>
				{row.title}
			</button>
			<span style={styles.artist}>{row.artist !== "" ? row.artist : "Unknown artist"}</span>
			<span style={styles.meta}>{rowSummary(row)}</span>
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
