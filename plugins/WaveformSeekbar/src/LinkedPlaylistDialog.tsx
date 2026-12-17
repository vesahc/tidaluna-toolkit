import React from "react";

import { getLinks, linkOrCreatePlaylist, linkPlaylist, subscribeLinkedPlaylists, syncLinkedPlaylists, unlinkPlaylist, updateLinkOptions } from "./linkedPlaylists";
import { listUserPlaylists, type UserPlaylist } from "./playlists";
import { findLink, scopeKey, suggestedPlaylistTitle, type PlaylistLink } from "./playlistLinks";

export interface LinkedPlaylistDialogProps {
	/** Saved view the link follows; omitted = the whole Marked tracks crate. */
	viewId?: string;
	/** View name, used as the default playlist name when linking a view. */
	viewName?: string;
	onClose: () => void;
	/** Called after the link changes so the page can re-render its button/badges. */
	onChanged?: () => void;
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
		width: "min(460px, calc(100vw - 32px))",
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
	input: { ...control, flex: "1 1 auto", minWidth: 0 } as React.CSSProperties,
	button: { ...control, cursor: "pointer", flex: "0 0 auto" } as React.CSSProperties,
	primary: { ...control, cursor: "pointer", flex: "0 0 auto", borderColor: accent, color: accent, fontWeight: 600 } as React.CSSProperties,
	close: { ...control, cursor: "pointer", flex: "0 0 auto", padding: "3px 8px", fontSize: 12 } as React.CSSProperties,
	list: { display: "flex", flexDirection: "column", borderTop: `1px solid ${border}`, maxHeight: "30vh", overflowY: "auto" } as React.CSSProperties,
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
	itemDisabled: { opacity: 0.45, cursor: "default" } as React.CSSProperties,
	note: { fontSize: 11, opacity: 0.55 } as React.CSSProperties,
	current: { padding: "8px 10px", border: `1px solid ${border}`, borderRadius: 8, display: "flex", flexDirection: "column", gap: 8 } as React.CSSProperties,
	checkboxRow: { display: "flex", gap: 8, alignItems: "center", fontSize: 12, cursor: "pointer" } as React.CSSProperties,
	success: { fontSize: 12, color: "#8be28b" } as React.CSSProperties,
	error: { fontSize: 12, color: "#ff8a8a" } as React.CSSProperties,
	hint: { fontSize: 12, opacity: 0.6 } as React.CSSProperties,
};

const errorText = (err: unknown): string => (err instanceof Error && err.message !== "" ? err.message : "Something went wrong");

export const LinkedPlaylistDialog: React.FC<LinkedPlaylistDialogProps> = ({ viewId, viewName, onClose, onChanged }) => {
	const [tick, setTick] = React.useState(0);
	const [playlists, setPlaylists] = React.useState<UserPlaylist[] | undefined>(undefined);
	const [name, setName] = React.useState(() => suggestedPlaylistTitle(viewName));
	const [filter, setFilter] = React.useState("");
	const [status, setStatus] = React.useState<string | undefined>(undefined);
	const [error, setError] = React.useState<string | undefined>(undefined);
	const [busy, setBusy] = React.useState(false);
	const [unlinking, setUnlinking] = React.useState(false);
	void tick;

	React.useEffect(() => subscribeLinkedPlaylists(() => setTick((value) => value + 1)), []);

	const loadPlaylists = React.useCallback(() => {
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
	React.useEffect(() => loadPlaylists(), [loadPlaylists]);

	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !busy) onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [busy, onClose]);

	const links = getLinks();
	const current: PlaylistLink | undefined = findLink(links, viewId);

	const pick = (playlist: UserPlaylist) => {
		if (busy) return;
		setError(undefined);
		linkPlaylist(viewId, { uuid: playlist.uuid, title: playlist.title });
		setStatus(`Linked to “${playlist.title}”. Syncing marked tracks…`);
		onChanged?.();
	};

	const create = async () => {
		if (busy) return;
		setBusy(true);
		setError(undefined);
		setStatus(`Linking “${name.trim()}”…`);
		try {
			const result = await linkOrCreatePlaylist(viewId, name);
			setStatus(result.created ? `Created “${result.title}” and linked it. Syncing marked tracks…` : `“${result.title}” already exists — linked it instead of creating a duplicate. Syncing marked tracks…`);
			onChanged?.();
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
			<div style={styles.dialog} role="dialog" aria-modal="true" aria-label="Linked playlist">
				<div style={styles.row}>
					<h3 style={styles.title}>Linked playlist</h3>
					<div style={{ flex: "1 1 auto" }} />
					<button type="button" style={styles.close} disabled={busy} onClick={onClose}>
						Close
					</button>
				</div>
				<div style={styles.note}>Scope: {viewId === undefined ? "all marked tracks" : `view “${viewName ?? viewId}”`}. New markers, hot cues and loops add their track; tracks already in the playlist are never re-added.</div>
				{status !== undefined && <div style={styles.success}>{status}</div>}
				{error !== undefined && <div style={styles.error}>{error}</div>}
				{current !== undefined && (
					<div style={styles.current} data-linked-current>
						<div>
							Currently linked to <b>{current.title}</b>
						</div>
						<label style={styles.checkboxRow}>
							<input type="checkbox" checked={current.removeUnmarked} onChange={(event) => { updateLinkOptions(viewId, { removeUnmarked: event.target.checked }); onChanged?.(); }} />
							Remove tracks from the playlist when they leave this scope (unmarked)
						</label>
						<label style={styles.checkboxRow}>
							<input type="checkbox" checked={current.appendTop} onChange={(event) => { updateLinkOptions(viewId, { appendTop: event.target.checked }); onChanged?.(); }} />
							Add new tracks to the top of the playlist (off = at the end)
						</label>
						<label style={styles.checkboxRow}>
							<input type="checkbox" checked={current.bumpOnMark} onChange={(event) => { updateLinkOptions(viewId, { bumpOnMark: event.target.checked }); onChanged?.(); }} />
							When a track already in the playlist is marked, move it to the {current.appendTop ? "top" : "end"} so its date added updates
						</label>
						{unlinking ? (
							<div style={styles.current} data-linked-unlink-options>
								<div>Unlink — what should happen to “{current.title}”?</div>
								<div style={styles.row}>
									<button
										type="button"
										style={styles.button}
										disabled={busy}
										title="Leave the playlist and its tracks exactly as they are on TIDAL"
										onClick={() => {
											void unlinkPlaylist(viewId, "keep");
											setUnlinking(false);
											setStatus("Unlinked — the playlist stays as it is on TIDAL.");
											onChanged?.();
										}}
									>
										Keep playlist
									</button>
									<button
										type="button"
										style={{ ...styles.button, borderColor: "#ff8a8a", color: "#ff8a8a" }}
										disabled={busy}
										title="Unlink and remove the tracks that belong to this scope from the playlist"
										onClick={() => {
											setBusy(true);
											setError(undefined);
											setStatus("Removing linked tracks…");
											void unlinkPlaylist(viewId, "removeTracks")
												.then(() => {
													setUnlinking(false);
													setStatus(`Unlinked — removed the linked tracks from “${current.title}”.`);
												})
												.catch((err: unknown) => {
													setStatus(undefined);
													setError(errorText(err));
												})
												.finally(() => {
													setBusy(false);
													onChanged?.();
												});
										}}
									>
										Remove linked tracks
									</button>
									<button
										type="button"
										style={{ ...styles.button, borderColor: "#ff8a8a", color: "#ff8a8a" }}
										disabled={busy}
										title="Unlink and delete the playlist on TIDAL"
										onClick={() => {
											setBusy(true);
											setError(undefined);
											setStatus("Deleting playlist…");
											void unlinkPlaylist(viewId, "deletePlaylist")
												.then(() => {
													setUnlinking(false);
													setStatus(`Unlinked — deleted “${current.title}” on TIDAL.`);
												})
												.catch((err: unknown) => {
													setStatus(undefined);
													setError(errorText(err));
												})
												.finally(() => {
													setBusy(false);
													onChanged?.();
												});
										}}
									>
										Delete playlist
									</button>
									<button type="button" style={styles.close} disabled={busy} onClick={() => setUnlinking(false)}>
										Cancel
									</button>
								</div>
							</div>
						) : null}
						<div style={styles.row}>
							<button
								type="button"
								style={styles.button}
								disabled={busy}
								title="Stop syncing and choose what happens to the playlist"
								onClick={() => setUnlinking(true)}
							>
								Unlink…
							</button>
							<button
								type="button"
								style={styles.primary}
								disabled={busy}
								title="Reconcile the playlist with the crate now: add missing tracks, remove tracks that left the scope"
								onClick={() => {
									setError(undefined);
									setStatus("Checking playlist…");
									void syncLinkedPlaylists().then(() => setStatus(undefined));
									onChanged?.();
								}}
							>
								Sync now
							</button>
						</div>
					</div>
				)}
				<div style={styles.label}>New playlist</div>
				<div style={styles.row}>
					<input
						type="text"
						value={name}
						placeholder={suggestedPlaylistTitle(viewName)}
						aria-label="New linked playlist name"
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
					<button type="button" style={styles.primary} disabled={busy} onClick={() => void create()}>
						Create &amp; link
					</button>
				</div>
				<div style={styles.note}>An existing playlist with the same name is reused instead of creating a duplicate.</div>
				<div style={styles.label}>Or link an existing playlist</div>
				<input
					type="search"
					value={filter}
					placeholder="Filter playlists"
					aria-label="Filter playlists"
					style={styles.input}
					onChange={(event) => setFilter(event.target.value)}
				/>
				{playlists === undefined ? (
					<div style={styles.hint}>Loading playlists…</div>
				) : playlists.length === 0 ? (
					<div style={styles.hint}>No playlists found on this account.</div>
				) : shown.length === 0 ? (
					<div style={styles.hint}>No playlist matches that filter.</div>
				) : (
					<div style={styles.list}>
						{shown.map((playlist) => {
							const other = links.find((link) => link.uuid === playlist.uuid && scopeKey(link.viewId) !== scopeKey(viewId));
							const disabled = busy || other !== undefined;
							return (
								<button
									key={playlist.uuid}
									type="button"
									style={{ ...styles.item, ...(disabled ? styles.itemDisabled : {}) }}
									disabled={disabled}
									title={other !== undefined ? `Already linked to ${other.viewId === undefined ? "all marked tracks" : `view ${other.viewId}`}` : `Link “${playlist.title}”`}
									onClick={() => pick(playlist)}
								>
									<span>{playlist.title}</span>
									<span style={styles.note}>
										{other !== undefined ? `linked to ${other.viewId === undefined ? "all marked tracks" : "another view"}` : playlist.trackCount !== undefined ? `${playlist.trackCount} track${playlist.trackCount === 1 ? "" : "s"}` : ""}
										{playlist.uuid === current?.uuid ? " · current" : ""}
									</span>
								</button>
							);
						})}
					</div>
				)}
				<div style={styles.note}>Track ids already in the playlist are skipped, so an old playlist can be linked without duplicates.</div>
			</div>
		</div>
	);
};
