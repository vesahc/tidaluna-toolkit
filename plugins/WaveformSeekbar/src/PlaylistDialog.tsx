import React from "react";

import { addTracksToPlaylist, createPlaylistWithTracks, listUserPlaylists, type UserPlaylist } from "./playlists";

export interface PlaylistDialogProps {
	/** TIDAL track ids to put in the playlist, in display order. */
	ids: string[];
	onClose: () => void;
}

const border = "rgba(128, 128, 128, 0.28)";
const accent = "#31d8ff";

const control: React.CSSProperties = {
	padding: "7px 9px",
	borderRadius: 6,
	border: `1px solid ${border}`,
	background: "transparent",
	color: "inherit",
	font: "inherit",
	outline: "none",
};

const styles = {
	overlay: {
		position: "fixed",
		inset: 0,
		zIndex: 2147483003,
		background: "rgba(0, 0, 0, 0.5)",
		display: "flex",
		alignItems: "flex-start",
		justifyContent: "center",
		paddingTop: "12vh",
	} as React.CSSProperties,
	dialog: {
		width: "min(440px, calc(100vw - 32px))",
		maxHeight: "70vh",
		overflowY: "auto",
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
	} as React.CSSProperties,
	title: { margin: 0, fontSize: 16, fontWeight: 700 } as React.CSSProperties,
	row: { display: "flex", gap: 8, alignItems: "center" } as React.CSSProperties,
	label: { fontSize: 12, opacity: 0.65 } as React.CSSProperties,
	input: { ...control, flex: "1 1 auto", minWidth: 0 },
	button: { ...control, cursor: "pointer", flex: "0 0 auto" },
	primary: { ...control, cursor: "pointer", flex: "0 0 auto", borderColor: accent, color: accent, fontWeight: 600 } as React.CSSProperties,
	close: { ...control, cursor: "pointer", flex: "0 0 auto", padding: "3px 8px", fontSize: 12 } as React.CSSProperties,
	list: { display: "flex", flexDirection: "column", borderTop: `1px solid ${border}`, maxHeight: "34vh", overflowY: "auto" } as React.CSSProperties,
	item: {
		display: "flex",
		justifyContent: "space-between",
		alignItems: "center",
		gap: 10,
		padding: "7px 4px",
		borderBottom: `1px solid ${border}`,
		background: "none",
		borderLeft: "none",
		borderRight: "none",
		borderTop: "none",
		color: "inherit",
		font: "inherit",
		textAlign: "left",
		cursor: "pointer",
	} as React.CSSProperties,
	success: { fontSize: 12, color: "#8be28b" } as React.CSSProperties,
	error: { fontSize: 12, color: "#ff8a8a" } as React.CSSProperties,
	hint: { fontSize: 12, opacity: 0.6 } as React.CSSProperties,
};

const errorText = (err: unknown): string => (err instanceof Error && err.message !== "" ? err.message : "Something went wrong");

export const PlaylistDialog: React.FC<PlaylistDialogProps> = ({ ids, onClose }) => {
	const count = ids.length;
	const [playlists, setPlaylists] = React.useState<UserPlaylist[] | undefined>(undefined);
	const [name, setName] = React.useState("");
	const [filter, setFilter] = React.useState("");
	const [status, setStatus] = React.useState<string | undefined>(undefined);
	const [error, setError] = React.useState<string | undefined>(undefined);
	const [busy, setBusy] = React.useState(false);

	React.useEffect(() => {
		let cancelled = false;
		void listUserPlaylists()
			.then((list) => {
				if (!cancelled) setPlaylists(list);
			})
			.catch(() => {
				if (!cancelled) setPlaylists([]);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !busy) onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [busy, onClose]);

	const create = async () => {
		if (busy) return;
		const title = name.trim();
		if (title === "") {
			setError("Give the playlist a name first.");
			return;
		}
		setBusy(true);
		setError(undefined);
		setStatus(`Creating “${title}”…`);
		try {
			await createPlaylistWithTracks(title, ids);
			setStatus(`Created “${title}” with ${count} track${count === 1 ? "" : "s"}.`);
			setName("");
			void listUserPlaylists().then(setPlaylists).catch(() => {});
		} catch (err) {
			setStatus(undefined);
			setError(errorText(err));
		} finally {
			setBusy(false);
		}
	};

	const add = async (playlist: UserPlaylist) => {
		if (busy) return;
		setBusy(true);
		setError(undefined);
		setStatus(`Adding ${count} track${count === 1 ? "" : "s"} to “${playlist.title}”…`);
		try {
			await addTracksToPlaylist(playlist.uuid, ids);
			setStatus(`Added ${count} track${count === 1 ? "" : "s"} to “${playlist.title}”.`);
		} catch (err) {
			setStatus(undefined);
			setError(errorText(err));
		} finally {
			setBusy(false);
		}
	};

	const tokens = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const shown = (playlists ?? []).filter((playlist) => {
		const hay = playlist.title.toLowerCase();
		return tokens.every((token) => hay.includes(token));
	});

	return (
		<div
			style={styles.overlay}
			onPointerDown={(event) => {
				if (event.target === event.currentTarget && !busy) onClose();
			}}
		>
			<div style={styles.dialog} role="dialog" aria-modal="true" aria-label="Add tracks to a playlist">
				<div style={styles.row}>
					<h3 style={styles.title}>
						{count} track{count === 1 ? "" : "s"} to a playlist
					</h3>
					<div style={{ flex: "1 1 auto" }} />
					<button type="button" style={styles.close} disabled={busy} onClick={onClose}>
						Close
					</button>
				</div>
				{status !== undefined && <div style={{ ...styles.success, color: busy ? "inherit" : "#8be28b", opacity: busy ? 0.75 : 1 }}>{status}</div>}
				{error !== undefined && <div style={styles.error}>{error}</div>}
				<div style={styles.label}>New playlist</div>
				<div style={styles.row}>
					<input
						type="text"
						autoFocus
						value={name}
						placeholder="Playlist name"
						aria-label="New playlist name"
						style={styles.input}
						onChange={(event) => setName(event.target.value)}
						onKeyDown={(event) => {
							event.stopPropagation();
							if (event.key === "Enter") {
								event.preventDefault();
								void create();
							}
						}}
					/>
					<button type="button" style={styles.primary} disabled={busy || name.trim() === ""} onClick={() => void create()}>
						Create
					</button>
				</div>
				<div style={styles.label}>Or add to an existing playlist</div>
				<input
					type="search"
					value={filter}
					placeholder="Filter playlists"
					aria-label="Filter playlists"
					style={{ ...control, width: "100%", boxSizing: "border-box" }}
					onChange={(event) => setFilter(event.target.value)}
				/>
				{playlists === undefined ? (
					<div style={styles.hint}>Loading playlists…</div>
				) : shown.length === 0 ? (
					<div style={styles.hint}>{playlists.length === 0 ? "No playlists found on this account." : "No playlist matches that filter."}</div>
				) : (
					<div style={styles.list}>
						{shown.map((playlist) => (
							<button key={playlist.uuid} type="button" style={styles.item} disabled={busy} onClick={() => void add(playlist)}>
								<span>{playlist.title}</span>
								<span style={{ fontSize: 11, opacity: 0.55, flex: "0 0 auto" }}>
									{playlist.trackCount !== undefined ? `${playlist.trackCount} tracks` : ""}
								</span>
							</button>
						))}
					</div>
				)}
			</div>
		</div>
	);
};
