import React from "react";

import type { MarkedTrackRow } from "./cues";
import { buildExportSet, renderExport, renderZip } from "./exportSet";

export interface ExportDialogProps {
	/** Rows to export, in display order. */
	rows: MarkedTrackRow[];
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
		width: "min(480px, calc(100vw - 32px))",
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
	hint: { fontSize: 12, opacity: 0.6 } as React.CSSProperties,
	close: { ...control, cursor: "pointer", flex: "0 0 auto", padding: "3px 8px", fontSize: 12 } as React.CSSProperties,
	list: { display: "flex", flexDirection: "column", borderTop: `1px solid ${border}` } as React.CSSProperties,
	item: {
		display: "flex",
		justifyContent: "space-between",
		alignItems: "center",
		gap: 12,
		padding: "9px 4px",
		borderBottom: `1px solid ${border}`,
	} as React.CSSProperties,
	itemText: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 } as React.CSSProperties,
	itemName: { fontWeight: 600 } as React.CSSProperties,
	itemDesc: { fontSize: 12, opacity: 0.65 } as React.CSSProperties,
	download: { ...control, cursor: "pointer", flex: "0 0 auto", borderColor: accent, color: accent, fontWeight: 600 } as React.CSSProperties,
	status: { fontSize: 12, color: "#8be28b" } as React.CSSProperties,
};

interface FormatOption {
	format: "zip" | "json" | "m3u" | "chapters" | "rekordbox";
	name: string;
	description: string;
}

const FORMATS: FormatOption[] = [
	{
		format: "zip",
		name: "All formats (.zip)",
		description: "One archive with the JSON, M3U, chapter text and Rekordbox XML files.",
	},
	{
		format: "json",
		name: "Cue set JSON",
		description: "Canonical: hot cues, markers, tags, key, BPM and dates for every track.",
	},
	{
		format: "m3u",
		name: "M3U playlist",
		description: "#EXTINF entries linking to the TIDAL track pages, in list order.",
	},
	{
		format: "chapters",
		name: "Chapter markers (text)",
		description: "One m:ss chapter list per track — for chapter-aware players, DAWs and notes.",
	},
	{
		format: "rekordbox",
		name: "Rekordbox XML",
		description: "DJ_PLAYLISTS collection: hot cues 1–8 as hot cues A–H, 9–10 and markers as memory cues.",
	},
];

/** "Interplay · Real Life · Return of Lb + 2 more" — confirms what is being exported before saving. */
function titlesPreview(rows: MarkedTrackRow[]): string {
	const shown = rows.slice(0, 3).map((row) => row.title);
	const rest = rows.length - shown.length;
	return rest > 0 ? `${shown.join(" · ")} + ${rest} more` : shown.join(" · ");
}

function downloadBlob(fileName: string, mimeType: string, parts: BlobPart[]): void {
	const url = URL.createObjectURL(new Blob(parts, { type: mimeType }));
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = fileName;
	anchor.style.display = "none";
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const ExportDialog: React.FC<ExportDialogProps> = ({ rows, onClose }) => {
	const [status, setStatus] = React.useState<string | undefined>(undefined);
	const count = rows.length;

	React.useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	const save = (option: FormatOption) => {
		const doc = buildExportSet(rows);
		if (option.format === "zip") {
			const zip = renderZip(doc);
			downloadBlob(zip.fileName, zip.mimeType, [new Uint8Array(zip.bytes)]);
			setStatus(`Saved ${zip.fileName}`);
			return;
		}
		const file = renderExport(doc, option.format);
		downloadBlob(file.fileName, file.mimeType, [file.content]);
		setStatus(`Saved ${file.fileName}`);
	};

	return (
		<div
			style={styles.overlay}
			onPointerDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div style={styles.dialog} role="dialog" aria-modal="true" aria-label="Export cue set">
				<div style={styles.row}>
					<h3 style={styles.title}>
						Export {count} track{count === 1 ? "" : "s"}
					</h3>
					<div style={{ flex: "1 1 auto" }} />
					<button type="button" style={styles.close} onClick={onClose}>
						Close
					</button>
				</div>
				{status !== undefined && <div style={styles.status}>{status}</div>}
				<div style={styles.hint}>{titlesPreview(rows)}</div>
				<div style={styles.list}>
					{FORMATS.map((option) => (
						<div key={option.format} style={styles.item}>
							<div style={styles.itemText}>
								<span style={styles.itemName}>{option.name}</span>
								<span style={styles.itemDesc}>{option.description}</span>
							</div>
							<button type="button" style={styles.download} onClick={() => save(option)}>
								Download
							</button>
						</div>
					))}
				</div>
				<div style={styles.hint}>Files are saved locally by TIDAL's download folder setting. Import a cue-set JSON from the Marked tracks page (`Import cue set…`).</div>
			</div>
		</div>
	);
};
