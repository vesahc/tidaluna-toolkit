/**
 * Full plugin-data backup (issue #31): marks/meta/views in one JSON file, restore to merge back.
 * Pure and dependency-free at runtime (type-only imports) so `node --test` can import it directly.
 * Waveform peaks are derived data and are deliberately left out.
 */
import type { TrackMarks, TrackMeta } from "./cues";
import type { PlaylistLink } from "./playlistLinks";
import type { PluginSettings } from "./settingsStore";
import type { LiftBreathing } from "./layout";
import type { SavedView } from "./views";

export const BACKUP_FORMAT = "tidaluna-backup";
export const BACKUP_VERSION = 1;

export interface BackupStores {
	marks: Record<string, TrackMarks>;
	meta: Record<string, TrackMeta>;
	views: SavedView[];
	settings?: Partial<PluginSettings>;
	links?: PlaylistLink[];
}

/** Keep only known settings keys with valid values (older/hand-edited backups stay safe). */
export function cleanSettings(raw: unknown): Partial<PluginSettings> | undefined {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
	const input = raw as Record<string, unknown>;
	const out: Partial<PluginSettings> = {};
	for (const key of ["enabled", "hotkeys", "liftControls", "liftRightControls", "extendLeft", "showMarkedTracks", "zoom"] as const) {
		if (typeof input[key] === "boolean") out[key] = input[key] as boolean;
	}
	if (input.colorMode === "power" || input.colorMode === "flat" || input.colorMode === "mono") out.colorMode = input.colorMode;
	if (input.timePlacement === "below" || input.timePlacement === "above" || input.timePlacement === "beside") out.timePlacement = input.timePlacement;
	if (input.markerBand === "below" || input.markerBand === "above") out.markerBand = input.markerBand;
	// Keep in step with LIFT_BREATHING_OPTIONS in layout.ts (type-only import keeps this module test-friendly)
	if (typeof input.liftBreathing === "number" && [0, 4, 8, 12, 16].includes(input.liftBreathing)) out.liftBreathing = input.liftBreathing as LiftBreathing;
	return Object.keys(out).length > 0 ? out : undefined;
}

export interface BackupDoc {
	format: typeof BACKUP_FORMAT;
	version: typeof BACKUP_VERSION;
	exportedAt: string;
	data: BackupStores;
}

/** Deep copy through JSON so reactive proxies and undefined fields become plain data. */
const plainCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Build the backup document from the current stores (peaks excluded). */
export function buildBackup(stores: BackupStores, exportedAt: Date | string = new Date()): BackupDoc {
	const data: BackupStores = {
		marks: plainCopy(stores.marks ?? {}),
		meta: plainCopy(stores.meta ?? {}),
		views: plainCopy(stores.views ?? []),
	};
	const settings = cleanSettings(stores.settings);
	if (settings !== undefined) data.settings = plainCopy(settings);
	if (Array.isArray(stores.links)) data.links = plainCopy(stores.links);
	return {
		format: BACKUP_FORMAT,
		version: BACKUP_VERSION,
		exportedAt: typeof exportedAt === "string" ? exportedAt : exportedAt.toISOString(),
		data,
	};
}

export function exportBackupJson(doc: BackupDoc): string {
	return `${JSON.stringify(doc, null, 2)}\n`;
}

export type ParseBackupResult = { ok: true; doc: BackupDoc } | { ok: false; error: string };

/** Validate a backup file written by {@link exportBackupJson}. */
export function parseBackup(text: string): ParseBackupResult {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return { ok: false, error: "That file is not valid JSON." };
	}
	if (raw === null || typeof raw !== "object") return { ok: false, error: "That file is not a backup." };
	const input = raw as Partial<BackupDoc>;
	if (input.format !== BACKUP_FORMAT) return { ok: false, error: `Not a ${BACKUP_FORMAT} file.` };
	if (input.version !== BACKUP_VERSION) return { ok: false, error: `Unsupported backup version ${String(input.version)} (expected ${BACKUP_VERSION}).` };
	const data = input.data as Partial<BackupStores> | undefined;
	if (data === null || typeof data !== "object") return { ok: false, error: "Backup has no data section." };
	const isPlainObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
	const marks = isPlainObject(data!.marks) ? (data!.marks as Record<string, TrackMarks>) : {};
	const meta = isPlainObject(data!.meta) ? (data!.meta as Record<string, TrackMeta>) : {};
	const views = Array.isArray(data!.views) ? (data!.views as SavedView[]) : [];
	const links = Array.isArray(data!.links)
		? (data!.links as unknown[]).filter((entry): entry is PlaylistLink => {
				if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return false;
				const rec = entry as Record<string, unknown>;
				return typeof rec.uuid === "string" && rec.uuid.trim() !== "";
			})
		: [];
	const settings = cleanSettings((data as Partial<BackupStores>).settings);
	if (Object.keys(marks).length === 0 && Object.keys(meta).length === 0 && views.length === 0 && links.length === 0 && settings === undefined) {
		return { ok: false, error: "Backup contains no marks, metadata, views, links or settings." };
	}
	const cleanData: BackupStores = { marks, meta, views };
	if (data!.links !== undefined) cleanData.links = links;
	if (settings !== undefined) cleanData.settings = settings;
	return {
		ok: true,
		doc: {
			format: BACKUP_FORMAT,
			version: BACKUP_VERSION,
			exportedAt: typeof input.exportedAt === "string" ? input.exportedAt : new Date().toISOString(),
			data: cleanData,
		},
	};
}

export interface BackupUpdates {
	/** Mark entries from the backup to write over local ones (tracks not in the backup are kept). */
	marks: Record<string, TrackMarks>;
	meta: Record<string, TrackMeta>;
	/** Local views merged with backup views (same id replaced, others appended). */
	views: SavedView[];
	/** Plugin settings from the backup, when present (apply with Object.assign on settings). */
	settings?: Partial<PluginSettings>;
	/** Linked-playlist targets from the backup, when present (replaces the local links). */
	links?: PlaylistLink[];
	tracks: number;
	// counts for the status line
	replacedMarks: number;
	addedMarks: number;
	viewsCount: number;
}

/** Merge a backup over the local stores: backup entries replace local ones by track id / view id. */
export function applyBackup(doc: BackupDoc, current: BackupStores): BackupUpdates {
	const marks: Record<string, TrackMarks> = {};
	const meta: Record<string, TrackMeta> = {};
	let replacedMarks = 0;
	let addedMarks = 0;
	for (const [id, marksEntry] of Object.entries(doc.data.marks)) {
		const entry = plainCopy(marksEntry);
		marks[id] = entry;
		if (current.marks?.[id] !== undefined) replacedMarks++;
		else addedMarks++;
	}
	for (const [id, metaEntry] of Object.entries(doc.data.meta)) meta[id] = plainCopy(metaEntry);
	const views: SavedView[] = [...(current.views ?? [])];
	for (const view of doc.data.views) {
		const copy = plainCopy(view);
		if (copy === null || typeof copy !== "object" || typeof copy.id !== "string" || copy.id === "") continue;
		const index = views.findIndex((existing) => existing.id === copy.id);
		if (index >= 0) views[index] = copy;
		else views.push(copy);
	}
	const settings = cleanSettings(doc.data.settings);
	const upd: BackupUpdates = {
		marks,
		meta,
		views,
		tracks: Object.keys(marks).length,
		replacedMarks,
		addedMarks,
		viewsCount: doc.data.views.length,
	};
	if (settings !== undefined) upd.settings = settings;
	if (doc.data.links !== undefined) upd.links = plainCopy(doc.data.links);
	return upd;
}

/** Local date as YYYY-MM-DD for the backup file name. */
export function backupFileName(date: Date): string {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `waveform-seekbar-backup-${y}-${m}-${d}.json`;
}
