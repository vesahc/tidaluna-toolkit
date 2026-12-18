import { Tracer, type LunaUnload } from "@luna/core";
import { getPlaybackInfo, ipcRenderer, MediaItem, PlayState, Shortcut } from "@luna/lib";
import React from "react";

import {
	addLoop,
	addMarker,
	checkpoints,
	clearSlot,
	emptyMarks,
	formatTime,
	getSlot,
	getSlotLabel,
	hasMarks,
	moveMarker,
	nearestMark,
	nearestMarkerIndex,
	collectMarkerLabels,
	nextCheckpoint,
	normalizeMarks,
	normalizeTags,
	promoteMarkers,
	removeLoop,
	removeMarkerAt,
	setMarkerLabel,
	setSlot,
	setSlotLabel,
	slotForKey,
	keyForSlot,
	type MarkTarget,
	type LoopRegion,
	type TrackMarks,
	type TrackMeta,
} from "./cues";
import { peaksFromAudio } from "./decode";
import { fetchTrackGenresV2 } from "./genres";
import { resolveDigitChord } from "./keys";
import { alignLift, effectiveTimePlacement, extendLeftEdge, MAX_FOOTER_GROWTH, STACK_MIDDLE_MARGIN, stackTopOffset, stackedFooterHeight } from "./layout";
import { scheduleLinkedSync } from "./linkedPlaylists";
import { checkpointTimeAt, leavesLoopRange, loopBoundsExist, loopShouldRestart, LOOP_MIN_SPAN_S, LOOP_POSITION_TOLERANCE, LOOP_RESTART_GUARD_MS, nextLoop, roundMarkerTime, type LoopAnchor, type LoopState } from "./loop";
import { marksStore, metaStore, notifyMarksChanged } from "./marksStore";
import { initMarkedTracksPage, setMarkedTracksPageVisible } from "./markedTracksPage";
import { LABEL_BAND, MARKER_HIT_PX, RAIL_HEIGHT, TIME_GUTTER_PX, columnCount, fractionAtX, markIndexAtX, paintRail, railBands, type MarkerGlyph, type RailColors, type TimePlacement } from "./paint";
import { PEAK_BUCKETS, packPeaks, shapeColumns, unpackPeaks } from "./peaks";
import { MAX_EXTRAPOLATION_MS, positionAt } from "./playbackPosition";
import { dropCachedPeaks, peaksStore, storePackedPeaks } from "./peaksStore";
import { settings } from "./settingsStore";
import { fetchTrackBytes } from "./stream.native";
import { onSettingsChanged } from "./runtime";
import { followViewport, FULL_VIEWPORT, isZoomed, markerAtTrackFrac, panViewport, trackFrac, viewFrac, visibleBuckets, zoomViewport, type Viewport } from "./viewport";

export { Settings } from "./Settings";

export const { trace, errSignal } = Tracer("[WaveformSeekbar]");
export const unloads = new Set<LunaUnload>();

const PEAKS_N = PEAK_BUCKETS;
/** When the rail can't find the footer/progress bar it retries this often (ms). */
const LOOKUP_INTERVAL_MS = 500;
/** Gap (px) between the track info block and a rail extended left of its row. */
const EXTEND_LEFT_GAP_PX = 8;

/** Effective time placement for the current layout pass: "beside" falls back to "below" on narrow rails. */
let railTimePlacement: TimePlacement = "below";

/** Height of the text bands above and below the waveform for the current placement settings. */
function railBandExtra(timePlacement: TimePlacement = settings.timePlacement): number {
	const b = railBands(LABEL_BAND, settings.markerBand, timePlacement);
	return b.top + b.bottom;
}

// #region Track state

let trackId: string | undefined;
let currentItem: MediaItem | undefined;
let duration = 0;
/** Track to seek in once the player transitions to it (clicked from the Marked tracks page). */
let pendingJump: { id: string; time: number } | undefined;
/** Saved loop to activate once the player transitions to its track (clicked loop chip). */
let pendingLoop: (LoopRegion & { id: string }) | undefined;

function setTrack(item: MediaItem | undefined) {
	closeLabelEditor(false);
	currentItem = item;
	trackId = item === undefined ? undefined : String(item.id);
	duration = item?.duration ?? 0;
	scrubFrac = null;
	scrubbed = false;
	hoverFrac = null;
	viewport = FULL_VIEWPORT;
	viewportPinned = false;
	loop = undefined;
	loopAnchor = undefined;
	// The new track starts at 0: don't carry the previous track's position (or jump target) over
	// until the player's first media.currenttime signal for it arrives
	lastPosition = 0;
	lastSignalAt = performance.now();
	lastJump = undefined;
	cancelPrefetch();
	if (item === undefined) return void requestDraw();
	const id = trackId!;
	// Seed metadata for tracks that got their marks before metadata caching existed
	if (metaStore.tracks[id] === undefined && marksStore.tracks[id] !== undefined && hasMarks(normalizeMarks(marksStore.tracks[id]))) cacheMeta(id);
	if (pendingLoop !== undefined) {
		if (pendingLoop.id === id) {
			loop = { trackId: id, start: pendingLoop.start, end: pendingLoop.end, restartAt: 0 };
		}
		pendingLoop = undefined;
	}
	if (pendingJump !== undefined && pendingJump.id === id) {
		const jump = pendingJump;
		pendingJump = undefined;
		// The player can still be settling right after the transition; retry once
		const apply = () => {
			if (trackId === id) seekTo(Math.min(jump.time, duration));
		};
		setTimeout(apply, 200);
		setTimeout(apply, 600);
	}
	void ensurePeaks(item);
	schedulePrefetch();
	requestDraw();
}

// #endregion

// #region Playback position

// `client.playback.playersignal` with signal "media.currenttime" carries the live player
// position in seconds; between signals extrapolate from when it arrived.
let lastPosition = 0;
let lastSignalAt = 0;
/** Active A-B loop on the current track (between the two markers dropped with L), if any. */
let loop: LoopState | undefined;
/** First `L` pressed and its start marker placed; the next `L` places the end and starts the loop. */
let loopAnchor: LoopAnchor | undefined;
/** Drag-to-seek fraction (0..1) while the pointer is scrubbing the rail, otherwise null. */
let scrubFrac: number | null = null;

ipcRenderer.on(unloads, "client.playback.playersignal", (data: { signal?: string; time?: string | number }) => {
	if (data.signal !== "media.currenttime") return;
	const t = Number(data.time);
	if (!Number.isFinite(t)) return;
	const now = performance.now();
	// A signal carrying a pre-jump position can arrive just after the loop restarted; ignore
	// it so the extrapolated playhead stays at the loop start instead of jumping back past the end
	if (loop !== undefined && loop.trackId === trackId && t >= loop.end && now - loop.restartAt < LOOP_RESTART_GUARD_MS) return;
	lastPosition = t;
	lastSignalAt = now;
	maybeRestartLoop(t);
});

function livePosition(): number {
	const elapsed = lastSignalAt === 0 ? Infinity : performance.now() - lastSignalAt;
	const playerTime = PlayState.currentTime;
	const playerPlausible = Number.isFinite(playerTime) && playerTime > 0 && (duration <= 0 || playerTime <= duration);
	// Player signals can go quiet (pause, seek, a dropped signal). Past the cap the anchor is
	// stale: use the player's own live position while it is plausible instead of extrapolating
	// across the gap (which used to throw the playhead to the end of the track)
	if (elapsed > MAX_EXTRAPOLATION_MS && playerPlausible) return playerTime;
	if (!PlayState.playing) return lastPosition || (Number.isFinite(playerTime) ? playerTime : 0);
	return positionAt(lastPosition, elapsed, true, duration);
}

/** Jump from the loop end back to its start, holding the playhead there until the next signal. */
function restartLoop() {
	if (loop === undefined) return;
	const now = performance.now();
	PlayState.seek(loop.start);
	lastPosition = loop.start;
	lastSignalAt = now;
	loop.restartAt = now;
	requestDraw();
}

/** Called with the latest playhead time: restarts the active A-B loop once it reaches its end. */
function maybeRestartLoop(position: number) {
	if (loop === undefined || trackId === undefined || loop.trackId !== trackId) return;
	if (!PlayState.playing || scrubFrac !== null) return;
	if (!loopShouldRestart(position, loop, loop.restartAt, performance.now())) return;
	restartLoop();
}

/**
 * `L` starts a loop by dropping a marker at the playhead; the second `L` drops the end
 * marker and loops between the two. A mark already under the playhead is reused instead of
 * duplicated. Pressing `L` while a loop is running starts a new loop (its start mark is
 * dropped and the old loop ends). Returns false only when there is no track to mark.
 */
function loopKey(): boolean {
	if (trackId === undefined || duration <= 0) return false;
	const position = Math.min(duration, Math.max(0, livePosition()));
	const marks = marksFor(trackId);
	const points = checkpoints(marks).map((cp) => cp.time);
	if (loopAnchor === undefined || loopAnchor.trackId !== trackId) {
		// First L: place the start mark and wait for the end
		loop = undefined;
		const existing = checkpointTimeAt(points, position);
		const start = existing ?? roundMarkerTime(position);
		if (existing === undefined) saveMarks(trackId, addMarker(marks, start));
		loopAnchor = { trackId, start };
		requestDraw();
		trace.log(`loop start ${formatTime(start)}`);
		return true;
	}
	// Second L: place the end mark and start looping between the two
	const start = loopAnchor.start;
	if (position - start < LOOP_MIN_SPAN_S) {
		if (position < start - LOOP_POSITION_TOLERANCE) {
			// Playhead moved back before the pending start: this L becomes the new start
			const existing = checkpointTimeAt(points, position);
			const freshStart = existing ?? roundMarkerTime(position);
			if (existing === undefined) saveMarks(trackId, addMarker(marks, freshStart));
			loopAnchor = { trackId, start: freshStart };
			requestDraw();
			trace.log(`loop start ${formatTime(freshStart)}`);
			return true;
		}
		trace.log(`loop end ignored: playhead must be ${LOOP_MIN_SPAN_S}s past the start`);
		return true;
	}
	const existing = checkpointTimeAt(points, position);
	const end = existing ?? roundMarkerTime(position);
	if (end - start < LOOP_MIN_SPAN_S) return true;
	let next = marks;
	if (existing === undefined) next = addMarker(next, end);
	// Save the loop on the track so it can be re-activated later (loop chips / Alt+L)
	next = addLoop(next, start, end);
	if (next !== marks) saveMarks(trackId, next);
	loop = { trackId, start, end, restartAt: 0 };
	loopAnchor = undefined;
	requestDraw();
	trace.log(`loop ${formatTime(start)}–${formatTime(end)}`);
	return true;
}

/** Stop the active loop or pending start without removing the markers it placed. */
function stopLoopKey(): boolean {
	if (loop === undefined && loopAnchor === undefined) return false;
	loop = undefined;
	loopAnchor = undefined;
	requestDraw();
	trace.log("loop stopped (markers kept)");
	return true;
}

/** Activate the next saved loop on the current track (wraps around), seeking to its start. */
function cycleLoop(): boolean {
	if (trackId === undefined || duration <= 0) return false;
	const saved = marksFor(trackId).loops ?? [];
	const next = nextLoop(saved, loop !== undefined && loop.trackId === trackId ? loop : undefined);
	if (next === undefined) return false;
	loop = { trackId, start: next.start, end: next.end, restartAt: 0 };
	loopAnchor = undefined;
	seekTo(next.start);
	requestDraw();
	trace.log(`loop ${formatTime(next.start)}–${formatTime(next.end)} (saved)`);
	return true;
}

/** Delete a saved loop region from a track; its markers stay. */
function removeTrackLoop(id: string, region: LoopRegion) {
	const marks = marksFor(id);
	const next = removeLoop(marks, region.start, region.end);
	if (next === marks) return;
	if (
		loop !== undefined &&
		loop.trackId === id &&
		Math.abs(loop.start - region.start) <= LOOP_POSITION_TOLERANCE &&
		Math.abs(loop.end - region.end) <= LOOP_POSITION_TOLERANCE
	)
		loop = undefined;
	saveMarks(id, next);
}

/** Play a track straight into a saved loop region (Marked tracks loop chip). */
function playMarkedLoop(id: string, region: LoopRegion) {
	if (String(currentItem?.id) === id) {
		loopAnchor = undefined;
		loop = { trackId: id, start: region.start, end: region.end, restartAt: 0 };
		seekTo(region.start);
		if (!PlayState.playing) PlayState.play();
		requestDraw();
		return;
	}
	pendingLoop = { id, start: region.start, end: region.end };
	playMarkedTrack(id, region.start);
}

// #endregion

// #region Marks storage

function marksFor(id: string): TrackMarks {
	const stored = marksStore.tracks[id];
	// Normalise on read so short or hand-edited storage can't crash the rail; saveMarks writes back on mutation
	return stored === undefined ? emptyMarks() : normalizeMarks(stored);
}

// Undo history for marker and hot cue edits (per edit, newest last)
const undoStack: { trackId: string; marks: TrackMarks }[] = [];
const UNDO_LIMIT = 50;

/** TIDAL track fields we cache for the Marked tracks page; key/keyScale are in TIDAL's track payload but untyped in @luna/lib. */
interface TidalMetaFields {
	title?: string;
	artists?: { name?: string }[];
	key?: string | null;
	keyScale?: string | null;
	bpm?: number | null;
	releaseDate?: string | null;
	streamStartDate?: string | null;
	album?: { genre?: string | null } | null;
}

/** Title/artist/duration plus key, BPM, genre and release date; empty fields are omitted. */
function metaFromMediaItem(item: MediaItem): TrackMeta {
	const tidal = item.tidalItem as unknown as TidalMetaFields | undefined;
	const title = typeof tidal?.title === "string" ? tidal.title.trim() : "";
	const artist =
		tidal?.artists
			?.map((a) => a?.name)
			.filter((name): name is string => typeof name === "string" && name.trim() !== "")
			.join(", ") ?? "";
	const meta: TrackMeta = {};
	if (title !== "") meta.title = title;
	if (artist !== "") meta.artist = artist;
	if (typeof item.duration === "number" && item.duration > 0) meta.duration = item.duration;
	const key = typeof tidal?.key === "string" ? tidal.key.trim() : "";
	if (key !== "" && key.toUpperCase() !== "UNKNOWN") meta.key = key;
	const scale = typeof tidal?.keyScale === "string" ? tidal.keyScale.trim() : "";
	if (scale !== "") meta.keyScale = scale;
	if (typeof tidal?.bpm === "number" && Number.isFinite(tidal.bpm) && tidal.bpm > 0) meta.bpm = tidal.bpm;
	const genre = typeof tidal?.album?.genre === "string" ? tidal.album.genre.trim() : "";
	if (genre !== "") meta.genre = genre;
	const published = (typeof tidal?.releaseDate === "string" && tidal.releaseDate !== "" ? tidal.releaseDate : typeof tidal?.streamStartDate === "string" ? tidal.streamStartDate : "").slice(0, 10);
	if (/^\d{4}-\d{2}-\d{2}$/.test(published)) meta.publishedAt = published;
	return meta;
}

/** Title/artist/duration of the current track, for the Marked tracks list; empty fields are omitted. */
function currentMeta(): TrackMeta {
	return currentItem === undefined ? {} : metaFromMediaItem(currentItem);
}

/** Refresh the cached metadata for `id` (only when it is the track currently loaded). */
function cacheMeta(id: string, touch = false) {
	if (currentItem === undefined || id !== trackId) return;
	const prev = metaStore.tracks[id] ?? {};
	const patch: TrackMeta = { ...currentMeta() };
	if (touch) {
		const now = Date.now();
		patch.updatedAt = now;
		if (prev.addedAt === undefined) patch.addedAt = now;
	}
	if (Object.keys(patch).length === 0) return;
	metaStore.tracks[id] = { ...prev, ...patch };
}

// Tracks already looked up for key/BPM/genre this session, so a missing field doesn't refetch on every edit
const enrichedTracks = new Set<string>();

/** Fill missing key/BPM/genre/publishedAt from TIDAL (track lookup, then album lookup for genre). */
async function enrichMeta(id: string, item: MediaItem | undefined) {
	if (item === undefined || String(item.id) !== id || enrichedTracks.has(id)) return;
	const prev = metaStore.tracks[id] ?? {};
	enrichedTracks.add(id);
	try {
		if (prev.key === undefined || prev.bpm === undefined || prev.genre === undefined) {
			const patch: TrackMeta = {};
			if (prev.key === undefined || prev.bpm === undefined) {
				await item.fetchTidalMediaItem().catch(() => {});
				const refreshed = metaFromMediaItem(item);
				if (prev.key === undefined && refreshed.key !== undefined) {
					patch.key = refreshed.key;
					if (refreshed.keyScale !== undefined) patch.keyScale = refreshed.keyScale;
				}
				if (prev.bpm === undefined && refreshed.bpm !== undefined) patch.bpm = refreshed.bpm;
				if (prev.publishedAt === undefined && refreshed.publishedAt !== undefined) patch.publishedAt = refreshed.publishedAt;
			}
			if (prev.genre === undefined) {
				// Prefer TIDAL v2's curated genres list; fall back to the v1 album's single genre
				const v2 = await fetchTrackGenresV2(id);
				if (v2.length > 0) patch.genre = v2.join(", ");
				else {
					const album = await item.album().catch(() => undefined);
					const genre = album?.genre?.trim();
					if (genre !== undefined && genre !== "") patch.genre = genre;
				}
			}
			if (Object.keys(patch).length > 0) metaStore.tracks[id] = { ...metaStore.tracks[id], ...patch };
		}
	} catch (err) {
		trace.warn.withContext("enrichMeta")(err);
	} finally {
		// Mark the lookup as done so the Marked tracks page doesn't retry it on every render
		const cur = metaStore.tracks[id] ?? {};
		if (cur.resolvedAt === undefined) metaStore.tracks[id] = { ...cur, resolvedAt: Date.now() };
		notifyMarksChanged();
		scheduleLinkedSync();
	}
}

function saveMarks(id: string, next: TrackMarks, pushUndo = true) {
	// Editing other marks keeps the loop; moving or deleting one of its bounds ends it
	const points = checkpoints(next).map((cp) => cp.time);
	if (loop !== undefined && loop.trackId === id && !loopBoundsExist(points, loop)) loop = undefined;
	if (loopAnchor !== undefined && loopAnchor.trackId === id && checkpointTimeAt(points, loopAnchor.start) === undefined) loopAnchor = undefined;
	if (pushUndo) {
		undoStack.push({ trackId: id, marks: marksFor(id) });
		if (undoStack.length > UNDO_LIMIT) undoStack.shift();
	}
	marksStore.tracks[id] = next;
	// Every save stamps the edit time (and first-seen time on a new entry) and refreshes the current track's fields
	const now = Date.now();
	const prev = metaStore.tracks[id] ?? {};
	const patch: TrackMeta = { updatedAt: now };
	if (prev.addedAt === undefined) patch.addedAt = now;
	if (id === trackId && currentItem !== undefined) Object.assign(patch, currentMeta());
	metaStore.tracks[id] = { ...prev, ...patch };
	if (id === trackId && settings.showMarkedTracks !== false) void enrichMeta(id, currentItem);
	notifyMarksChanged();
	scheduleLinkedSync(600, [id]);
	requestDraw();
}

/** Clear marks on a track from the Marked tracks page; goes through saveMarks so undo covers it. */
function clearTrackMarks(id: string, what: "markers" | "cues" | "all"): void {
	const marks = marksFor(id);
	// Saved loops are separate from cues/markers and stay until removed from a loop chip
	const keepLoops = marks.loops === undefined ? {} : { loops: marks.loops.map((loop) => ({ ...loop })) };
	if (what === "all") {
		if (hasMarks(marks)) saveMarks(id, { ...emptyMarks(), ...keepLoops });
		return;
	}
	if (what === "markers") {
		if (marks.markers.length > 0) saveMarks(id, { slots: [...marks.slots], markers: [], ...keepLoops });
		return;
	}
	if (marks.slots.some((slot) => slot !== null)) saveMarks(id, { slots: emptyMarks().slots, markers: [...marks.markers], ...keepLoops });
}

/** Promote markers to hot cues from the Marked tracks page; goes through saveMarks so undo covers it. */
function promoteTrackMarkers(id: string): void {
	const marks = marksFor(id);
	const next = promoteMarkers(marks);
	if (next !== marks) saveMarks(id, next);
}

/** Replace a track's manual tags from the Marked tracks page. */
function setTrackTags(id: string, tags: string[]): void {
	const prev = metaStore.tracks[id] ?? {};
	const clean = normalizeTags(tags);
	if (JSON.stringify(prev.tags ?? []) === JSON.stringify(clean)) return;
	const now = Date.now();
	metaStore.tracks[id] = { ...prev, tags: clean, updatedAt: now, ...(prev.addedAt === undefined ? { addedAt: now } : {}) };
	notifyMarksChanged();
	scheduleLinkedSync();
}

/** Rename a hot cue's label from the Marked tracks page; goes through saveMarks so undo covers it. */
function setTrackCueLabel(id: string, slot: number, label: string | undefined): void {
	const marks = marksFor(id);
	const next = setSlotLabel(marks, slot, label);
	if (next !== marks) saveMarks(id, next);
}

/** Rename a marker's label from the Marked tracks page; goes through saveMarks so undo covers it. */
function setTrackMarkerLabel(id: string, markerIndex: number, label: string | undefined): void {
	const marks = marksFor(id);
	const next = setMarkerLabel(marks, markerIndex, label);
	if (next !== marks) saveMarks(id, next);
}

function undoMarks(): boolean {
	const entry = undoStack.pop();
	if (entry === undefined) return false;
	marksStore.tracks[entry.trackId] = entry.marks;
	notifyMarksChanged();
	scheduleLinkedSync(600, [entry.trackId]);
	requestDraw();
	return true;
}

function cueAtSlot(slot: number): number | undefined {
	if (trackId === undefined) return undefined;
	return getSlot(marksFor(trackId), slot);
}

function setCue(slot: number) {
	if (trackId === undefined || duration <= 0) return false;
	const marks = marksFor(trackId);
	// Never overwrite an occupied slot silently: clear it first (Cmd/Ctrl+Shift+digit) to move it
	if (getSlot(marks, slot) !== undefined) return true;
	saveMarks(trackId, setSlot(marks, slot, livePosition()));
	return true;
}

function clearCue(slot: number) {
	if (trackId === undefined) return false;
	const marks = marksFor(trackId);
	const next = clearSlot(marks, slot);
	if (next === marks) return false;
	saveMarks(trackId, next);
	return true;
}

function addMarkerAtPlayhead() {
	if (trackId === undefined || duration <= 0) return false;
	saveMarks(trackId, addMarker(marksFor(trackId), livePosition()));
	return true;
}

/** Seek to an absolute time and hold the position there until the next player signal. */
function seekTo(time: number) {
	PlayState.seek(time);
	lastPosition = time;
	lastSignalAt = performance.now();
	// An explicit jump brings the playhead back into the zoomed window
	viewportPinned = false;
	// Leaving the looped region by hand ends the loop; seeking inside it keeps it going
	if (loop !== undefined && leavesLoopRange(time, loop)) loop = undefined;
	requestDraw();
}

/** Play a track from the Marked tracks page, optionally jumping to `time` once it is the current track. */
function playMarkedTrack(id: string, time?: number) {
	if (String(currentItem?.id) === id) {
		if (time !== undefined) seekTo(Math.min(time, duration));
		if (!PlayState.playing) PlayState.play();
		return;
	}
	pendingJump = time === undefined ? undefined : { id, time };
	void MediaItem.fromId(id)
		.then((item) => {
			if (item === undefined) {
				if (pendingJump?.id === id) pendingJump = undefined;
				return;
			}
			item.play();
		})
		.catch((err) => {
			if (pendingJump?.id === id) pendingJump = undefined;
			trace.err.withContext("playMarkedTrack")(err);
		});
}

// After jumping to a mark, the player can report a position a moment behind it (seek latency),
// which would make the next press find the same mark again. Remember the last jump target so
// repeated presses in the same direction step on from it.
let lastJump: { direction: 1 | -1; time: number; at: number } | undefined;

/** Jump to the next (1) or previous (-1) cue slot or labelled marker; wraps around the track. */
function jumpCheckpoint(direction: 1 | -1): boolean {
	if (trackId === undefined || duration <= 0) return false;
	const marks = marksFor(trackId);
	const position = livePosition();
	let from = position;
	if (lastJump !== undefined && lastJump.direction === direction && performance.now() - lastJump.at < 4000 && Math.abs(position - lastJump.time) < 4) {
		// Stepping from the last target skips what we are already on
		from = direction === 1 ? Math.max(position, lastJump.time) : Math.min(position, lastJump.time);
	}
	const time = nextCheckpoint(marks, from, direction);
	if (time === undefined) return false;
	lastJump = { direction, time, at: performance.now() };
	seekTo(time);
	return true;
}

/** Every marker the rail draws for the current track: cue slots and labelled markers. */
function glyphsFor(): MarkerGlyph[] {
	if (trackId === undefined || duration <= 0) return [];
	const marks = marksFor(trackId);
	const glyphs: MarkerGlyph[] = [];
	marks.slots.forEach((time, i) => {
		if (time !== null) {
			const glyph: MarkerGlyph = { slot: i + 1, frac: time / duration };
			const label = getSlotLabel(marks, i + 1);
			if (label !== undefined) glyph.label = label;
			glyphs.push(glyph);
		}
	});
	// Every M marker gets a running badge (M1, M2, ... in time order) so it reads as a
	// marker at a glance, distinct from the numbered hot cue slots; its own label shows on
	// hover instead of the badge
	marks.markers.forEach((marker, index) => {
		glyphs.push({ frac: marker.time / duration, label: marker.label, markerIndex: index, badge: `M${index + 1}` });
	});
	return glyphs;
}

// #endregion

// #region Peaks

/** In-flight waveform computes, so a second request for the same track awaits the first instead of refetching. */
const pendingPeaks = new Map<string, Promise<void>>();
/** Wait before computing the next queue track's shape, so the current track's own compute finishes first. */
const PREFETCH_DELAY_MS = 1500;
let prefetchTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Compute the next track in the play queue ahead of time, so its waveform is ready at once when it
 * starts. One uncached LOW fetch takes several seconds, and the queue's next track is known while
 * the current one plays.
 */
function schedulePrefetch(delay = PREFETCH_DELAY_MS) {
	if (prefetchTimer !== undefined) clearTimeout(prefetchTimer);
	prefetchTimer = undefined;
	if (!settings.enabled) return;
	prefetchTimer = setTimeout(() => {
		prefetchTimer = undefined;
		if (!settings.enabled) return;
		// Read the queue again now: it may have changed while the timer waited
		const queue = PlayState.playQueue;
		const id = queue?.elements[queue.currentIndex + 1]?.mediaItemId;
		if (id === undefined) return;
		const key = String(id);
		if (key === trackId || peaksStore.tracks[key] !== undefined || pendingPeaks.has(key)) return;
		// Never compete with the current track's own fetch for bandwidth: check again shortly
		if (trackId !== undefined && pendingPeaks.has(trackId)) {
			schedulePrefetch(1000);
			return;
		}
		void MediaItem.fromId(id)
			.then((item) => (item === undefined ? undefined : ensurePeaks(item)))
			.catch(trace.warn.withContext("prefetch"));
	}, delay);
}

/** Stop a pending prefetch (track change, unload). */
function cancelPrefetch() {
	if (prefetchTimer !== undefined) clearTimeout(prefetchTimer);
	prefetchTimer = undefined;
}

// Unpacking and shaping the stored peaks is per-track work, not per-frame: memoise the last
// (packed peaks, column count, viewport) tuple so the 60 fps redraw only re-shapes when one changes.
let columnsMemo: { packed: string; cols: number; view: string; columns: number[] } | undefined;
function columnsFor(id: string, cols: number, view: Viewport): number[] | undefined {
	const packed = peaksStore.tracks[id];
	if (packed === undefined) return undefined;
	const viewKey = `${view.start}|${view.end}`;
	if (columnsMemo?.packed !== packed || columnsMemo.cols !== cols || columnsMemo.view !== viewKey) {
		const peaks = unpackPeaks(packed);
		columnsMemo = { packed, cols, view: viewKey, columns: shapeColumns(visibleBuckets(peaks, view), cols) };
	}
	return columnsMemo.columns;
}

function storePeaks(id: string, peaks: number[]) {
	storePackedPeaks(id, packPeaks(peaks));
	requestDraw();
}

/**
 * Read a track's loudness shape: LOW-quality stream bytes from native, decoded with WebAudio.
 * Resolves true when the track's peaks are cached afterwards (newly computed or already stored).
 */
async function ensurePeaks(item: MediaItem, announce = false): Promise<boolean> {
	if (!settings.enabled) return false;
	const id = String(item.id);
	if (peaksStore.tracks[id] !== undefined) return true;
	const inFlight = pendingPeaks.get(id);
	if (inFlight !== undefined) {
		await inFlight;
		return peaksStore.tracks[id] !== undefined;
	}
	// Videos and some unavailable tracks have no audio stream shape to draw
	if ((item.duration ?? 0) <= 0 || item.contentType !== "track") return false;
	const job = (async () => {
		try {
			const started = performance.now();
			const info = await getPlaybackInfo(item.id, "LOW");
			if (info === undefined || !settings.enabled) return;
			const infoAt = performance.now();
			const bytes = await fetchTrackBytes(info);
			// Toggled off while the read was in flight: stop before decoding and writing storage
			if (!settings.enabled) return;
			const fetchAt = performance.now();
			const audio = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
			const peaks = await peaksFromAudio(audio, PEAKS_N);
			if (!settings.enabled) return;
			const decodeAt = performance.now();
			// The user may have skipped on while this was decoding: still cache, but only this
			// track's own shape, never paint another track's
			storePeaks(id, peaks);
			const summary = `peaks ${id}: info ${Math.round(infoAt - started)}ms, audio ${Math.round(fetchAt - infoAt)}ms (${Math.round(bytes.byteLength / 1024)} KB), decode ${Math.round(decodeAt - fetchAt)}ms`;
			// trace.msg pops a toast in the client: only for an explicit recompute, automatic computes just log
			if (announce) trace.msg.log(summary);
			else trace.log(summary);
		} catch (err) {
			errSignal(err);
		}
	})();
	pendingPeaks.set(id, job);
	try {
		await job;
	} finally {
		pendingPeaks.delete(id);
	}
	return peaksStore.tracks[id] !== undefined;
}

export interface PeaksProgress {
	/** Tracks finished so far (computed or skipped). */
	processed: number;
	total: number;
}

export interface PeaksRegenerateResult {
	processed: number;
	failed: number;
	cancelled: boolean;
}

/**
 * Drop (when `drop` is on) and recompute the cached waveform of every given track, one at a
 * time. Stops between tracks when `signal` aborts or the Show waveform setting goes off.
 */
async function regeneratePeakCache(
	ids: string[],
	options: { signal: AbortSignal; drop?: boolean; onProgress: (progress: PeaksProgress) => void },
): Promise<PeaksRegenerateResult> {
	const { signal, onProgress, drop = true } = options;
	let processed = 0;
	let failed = 0;
	let cancelled = false;
	onProgress({ processed, total: ids.length });
	for (const id of ids) {
		if (signal.aborted || !settings.enabled) {
			cancelled = true;
			break;
		}
		if (drop) {
			dropCachedPeaks(id);
			columnsMemo = undefined;
			requestDraw();
		}
		try {
			const item = await MediaItem.fromId(id);
			if (item === undefined) failed++;
			else if (!(await ensurePeaks(item))) {
				if (signal.aborted || !settings.enabled) {
					cancelled = true;
					break;
				}
				failed++;
			}
		} catch (err) {
			trace.warn.withContext("regenerate")(err);
			failed++;
		}
		processed++;
		onProgress({ processed, total: ids.length });
	}
	return { processed, failed, cancelled };
}

// #endregion

// #region UI

let rail: HTMLCanvasElement | undefined;
let lastLookup = 0;
let rafHandle = 0;
let hoverFrac: number | null = null;
let scrubbed = false;
// Waveform span inside the canvas: the canvas spans the whole seekbar row so TIDAL's time
// labels at its ends stay visible, and the waveform is drawn between them
let waveLeft = 0;
let waveWidth = 0;
/** True when TIDAL's own time labels are hidden/absent for the current layout, so the rail draws them. */
let showOwnTimes = false;
/** Waveform height for the current layout: the stock 40 px, or taller in the tight 2 px stack. */
let railHeight = RAIL_HEIGHT;
/** Slice of the track shown on the rail; the whole track until zoomed with the wheel. */
let viewport: Viewport = FULL_VIEWPORT;
/**
 * True once the user has panned or zoomed by hand: the playing playhead stops pulling the
 * viewport along until an explicit seek, a track change, or a reset zoom.
 */
let viewportPinned = false;

const isMac = /Mac/.test(navigator.platform || navigator.userAgent);

/** The seekbar's track: #progressBar, or its wider parent when the element is just the fill. */
function trackRect(bar: HTMLElement): { left: number; top: number; bottom: number; width: number; height: number; els: HTMLElement[] } {
	const br = bar.getBoundingClientRect();
	const els = [bar];
	const parent = bar.parentElement;
	if (parent !== null) {
		const pr = parent.getBoundingClientRect();
		// The track wrapper behind the fill is the same size as the fill: hide it too
		if (pr.width <= br.width * 1.5 && pr.height <= 8) els.push(parent);
		if (pr.width > br.width * 1.5 && pr.height >= 2 && pr.height <= 40) {
			els.push(parent);
			return { left: pr.left, top: pr.top, bottom: pr.bottom, width: pr.width, height: pr.height, els };
		}
	}
	return { left: br.left, top: br.top, bottom: br.bottom, width: br.width, height: br.height, els };
}

/**
 * The seekbar row (`_scrubberRow_...`): the ancestor of #progressBar that holds the bar and
 * its time labels.
 */
function seekbarRow(footer: HTMLElement, bar: HTMLElement): HTMLElement | undefined {
	const br = bar.getBoundingClientRect();
	for (let el: HTMLElement | null = bar.parentElement; el !== null && el !== footer; el = el.parentElement) {
		const rect = el.getBoundingClientRect();
		if (rect.height >= 12 && rect.height <= 30 && rect.width >= br.width * 1.15 && footer.contains(el)) return el;
	}
	return undefined;
}

// TIDAL's own seekbar visuals (the grey track and the white fill it grows) are hidden while
// the rail is showing, so the played waveform replaces them instead of sitting on top of it.
const hiddenStock = new Map<HTMLElement, string>();
/** TIDAL's time labels hidden while the extended rail draws its own at the ends. */
let hiddenTimes: HTMLElement[] = [];
function hideStock(els: HTMLElement[]) {
	for (const el of els) {
		if (hiddenStock.has(el)) continue;
		hiddenStock.set(el, el.style.visibility);
		el.style.visibility = "hidden";
	}
}
/** Restore only these elements (back to stock) and forget them, leaving the rest hidden. */
function unhideStock(els: HTMLElement[]) {
	for (const el of els) {
		const visibility = hiddenStock.get(el);
		if (visibility === undefined) continue;
		el.style.visibility = visibility;
		hiddenStock.delete(el);
	}
}
/** Lowest on-screen edge of an element and its visible descendants (children can overflow the box). */
function lowestBottom(el: HTMLElement): number {
	let bottom = el.getBoundingClientRect().bottom;
	for (const kid of el.querySelectorAll<HTMLElement>("*")) {
		const r = kid.getBoundingClientRect();
		if (r.width > 0 && r.height > 0 && r.bottom > bottom) bottom = r.bottom;
	}
	return bottom;
}
function restoreStock() {
	for (const [el, visibility] of hiddenStock) el.style.visibility = visibility;
	hiddenStock.clear();
}

const TIME_TEXT = /^-?\d{1,2}:\d{2}$/;
/**
 * Inside the seekbar row, hide everything that is not a time label (track line, fill, thumb),
 * keeping the row and the leaves whose text is a time. Returns true if this element holds a time.
 */
function hideNonTimes(el: HTMLElement, bar: HTMLElement, times: HTMLElement[]): boolean {
	if (el === bar) {
		hideStock([el]);
		return false;
	}
	const kids = Array.from(el.children) as HTMLElement[];
	if (kids.length === 0) {
		if (TIME_TEXT.test((el.textContent ?? "").trim())) {
			times.push(el);
			return true;
		}
		hideStock([el]);
		return false;
	}
	let hasTime = false;
	for (const kid of kids) if (hideNonTimes(kid, bar, times)) hasTime = true;
	if (!hasTime) hideStock([el]);
	return hasTime;
}

// Lifting the playback controls row a few px keeps it clear of the rail, which is centred on
// the seekbar row. The shift composes with any transform already on the element and is only
// written when it changes; unload restores TIDAL's own layout.
interface ShiftState {
	el: HTMLElement;
	shift: number;
	suffix: string;
}
let controlsShift: ShiftState | undefined;
/** Separate shift for the compact (now-playing) layout, which moves its playback row down. */
let compactShift: ShiftState | undefined;
/** Shift on the right-side utility row (thumbs, queue, sound output, volume, compact mode). */
let utilityShift: ShiftState | undefined;
function applyShift(state: ShiftState | undefined, el: HTMLElement, extra: number, down = false): ShiftState {
	if (state !== undefined && state.el !== el) restoreShift(state);
	if (state === undefined || state.el !== el) state = { el, shift: 0, suffix: "" };
	const next = Math.max(0, Math.round(state.shift + extra));
	if (next === state.shift) return state;
	const current = el.style.transform;
	let external = current;
	if (state.suffix !== "" && current.endsWith(state.suffix)) external = current.slice(0, -state.suffix.length).trim();
	state.suffix = next === 0 ? "" : `translateY(${down ? next : -next}px)`;
	state.shift = next;
	el.style.transform = [external, state.suffix].filter((part) => part !== "").join(" ");
	return state;
}
function restoreShift(state: ShiftState | undefined) {
	if (state === undefined) return undefined;
	const current = state.el.style.transform;
	if (state.suffix !== "" && current.endsWith(state.suffix)) state.el.style.transform = current.slice(0, -state.suffix.length).trim();
	return undefined;
}

// TIDAL's footer is position: fixed, bottom-anchored, and its rows are centred vertically.
// A stock footer is only 88 px tall — not enough for the controls row plus the 54 px rail
// (40 + 54 > 88, with no headroom above the controls) — so the plugin grows the footer by the
// shortfall and adds the same inset to the main container's bottom so the list still scrolls
// clear of it. Restored on unload and whenever the full-footer layout is not in use.
let footerGrowth = 0;
let footerGrowthState: { footer: HTMLElement; main: HTMLElement | null; height: string; padBottom: string; applied: number } | undefined;
function applyFooterGrowth(footer: HTMLElement, growth: number): void {
	const main = document.querySelector<HTMLElement>('[class*="mainContainer"]');
	if (footerGrowthState !== undefined && (footerGrowthState.footer !== footer || footerGrowthState.main !== main)) restoreFooterGrowth();
	if (growth <= 0) {
		restoreFooterGrowth();
		return;
	}
	if (footerGrowthState === undefined) {
		footerGrowthState = { footer, main, height: footer.style.height, padBottom: main?.style.paddingBottom ?? "", applied: 0 };
	}
	const state = footerGrowthState;
	if (state.applied === growth) return;
	// Natural height = live height (border-box, fixed) minus what we already added; likewise padding
	const naturalHeight = Math.round(footer.getBoundingClientRect().height - state.applied);
	footer.style.height = `${naturalHeight + growth}px`;
	if (main !== null) {
		const basePad = parseFloat(getComputedStyle(main).paddingBottom) - state.applied;
		main.style.paddingBottom = `${Math.max(0, basePad) + growth}px`;
	}
	state.applied = growth;
	footerGrowth = growth;
}
function restoreFooterGrowth(): void {
	const state = footerGrowthState;
	if (state === undefined) return;
	state.footer.style.height = state.height;
	if (state.main !== null) state.main.style.paddingBottom = state.padBottom;
	footerGrowthState = undefined;
	footerGrowth = 0;
}

function railColors(): RailColors {
	const s = getComputedStyle(document.getElementById("footerPlayer") ?? document.body);
	const text = s.getPropertyValue("--wave-color-text-main").trim() || "#ffffff";
	return { marker: "#ffd166", text };
}

function ensureRail(): HTMLCanvasElement {
	if (rail !== undefined) return rail;
	const canvas = document.createElement("canvas");
	canvas.id = "waveform-seekbar-rail";
	canvas.style.position = "fixed";
	canvas.style.zIndex = "2147483000"; // above the player bar, below dialogs/menus
	canvas.style.pointerEvents = "auto";
	canvas.style.cursor = "pointer";
	canvas.style.touchAction = "none";
	document.body.appendChild(canvas);

	canvas.addEventListener("pointerdown", onPointerDown);
	canvas.addEventListener("pointermove", onPointerMove);
	canvas.addEventListener("pointerup", onPointerUp);
	canvas.addEventListener("pointercancel", onPointerUp);
	canvas.addEventListener("pointerleave", onPointerLeave);
	canvas.addEventListener("contextmenu", onContextMenu);
	canvas.addEventListener("wheel", onWheel, { passive: false });
	unloads.add(() => {
		canvas.removeEventListener("pointerdown", onPointerDown);
		canvas.removeEventListener("pointermove", onPointerMove);
		canvas.removeEventListener("pointerup", onPointerUp);
		canvas.removeEventListener("pointercancel", onPointerUp);
		canvas.removeEventListener("pointerleave", onPointerLeave);
		canvas.removeEventListener("contextmenu", onContextMenu);
		canvas.removeEventListener("wheel", onWheel);
		canvas.remove();
		restoreStock();
		controlsShift = restoreShift(controlsShift);
		compactShift = restoreShift(compactShift);
		utilityShift = restoreShift(utilityShift);
		restoreFooterGrowth();
	});
	rail = canvas;
	return canvas;
}

// Other plugins loading/unloading changes the footer (genre/date rows, artwork) without a window
// resize; observe it so a paused rail re-measures instead of waiting for the next hover or reload.
let footerObserver: ResizeObserver | undefined;
let watchedFooter: HTMLElement | undefined;
function watchFooter(footer: HTMLElement): void {
	if (watchedFooter === footer) return;
	footerObserver?.disconnect();
	watchedFooter = footer;
	footerObserver = new ResizeObserver(() => requestDraw());
	footerObserver.observe(footer);
}

function layoutRail(): boolean {
	const now = performance.now();
	if (rail === undefined && now - lastLookup < LOOKUP_INTERVAL_MS) return false;
	lastLookup = now;
	const footer = document.getElementById("footerPlayer");
	// TIDAL can have two #progressBar nodes at once (hidden footer copy + the Now Playing page's
	// visible one); use the visible one.
	const bars = Array.from(document.querySelectorAll<HTMLElement>("#progressBar"));
	// Pick by layout rect only: we hide TIDAL's stock bar with `visibility: hidden` (which keeps
	// its rect), while a hidden footer copy sits inside a display:none parent and has no rect.
	const bar =
		bars.find((el) => {
			const r = el.getBoundingClientRect();
			return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
		}) ??
		bars[0] ??
		null;
	// no footer/bar/duration: hide the rail and put the footer and its content back
	if (footer === null || bar === null || duration <= 0) {
		if (rail !== undefined) rail.style.display = "none";
		restoreFooterGrowth();
		return false;
	}
	watchFooter(footer);
	let rect = trackRect(bar);
	if (rect.width < 40 || rect.height <= 0 || rect.bottom < 0 || rect.top > innerHeight) {
		if (rail !== undefined) rail.style.display = "none";
		restoreFooterGrowth();
		return false;
	}
	if (!settings.enabled) {
		if (rail !== undefined) rail.style.display = "none";
		restoreStock();
		controlsShift = restoreShift(controlsShift);
		compactShift = restoreShift(compactShift);
		utilityShift = restoreShift(utilityShift);
		restoreFooterGrowth();
		return false;
	}
	hideStock(rect.els);

	railHeight = RAIL_HEIGHT;
	let timePlacement: TimePlacement = settings.timePlacement;
	let totalHeight = railHeight + railBandExtra(timePlacement);
	let canvasLeft = rect.left;
	let canvasWidth = rect.width;
	let canvasTop = rect.top - 2 - totalHeight;
	waveLeft = 0;
	waveWidth = rect.width;
	showOwnTimes = false;

	// The compact / now-playing views render their player outside #footerPlayer (which stays
	// empty at 0x0), with their own meta row, progress bar and playback row. Two variants:
	//  - compactControls: the small compact overlay window
	//  - mobileControls: the responsive "Now Playing" page TIDAL switches to at narrow widths
	// In both the rail goes in the gap between the title row and the playback buttons.
	const mobileControls = bar.closest('[class*="mobileControls"]') as HTMLElement | null;
	const compact = mobileControls === null && !footer.contains(bar);
	const row = mobileControls !== null || compact ? undefined : seekbarRow(footer, bar);
	const section = row?.parentElement ?? null;
	if (mobileControls !== null) {
		controlsShift = restoreShift(controlsShift);
		compactShift = restoreShift(compactShift);
		utilityShift = restoreShift(utilityShift);
		restoreFooterGrowth();
		const progressSection = mobileControls.querySelector('[class*="progressSection"]') as HTMLElement | null;
		const progressInfo = mobileControls.querySelector('[class*="progressInfo"]') as HTMLElement | null;
		const infoRow = mobileControls.querySelector('[class*="trackInfoRow"]') as HTMLElement | null;
		const playback = mobileControls.parentElement?.querySelector('[class*="playbackControlsBar"]') as HTMLElement | null;
		// The stock times sit under the bar here; the rail draws its own at the band ends
		if (progressInfo !== null) hideStock([progressInfo]);
		showOwnTimes = true;
		const box = progressSection ?? bar;
		const boxRect = box.getBoundingClientRect();
		const top = infoRow !== null ? infoRow.getBoundingClientRect().bottom + 4 : boxRect.top - 8;
		const bottom = playback !== null ? playback.getBoundingClientRect().top - 4 : Math.min(innerHeight, mobileControls.getBoundingClientRect().bottom);
		canvasLeft = boxRect.left;
		canvasWidth = boxRect.width;
		waveLeft = 0;
		waveWidth = boxRect.width;
		// A narrow Now Playing page doesn't have room for side gutters: keep the times in the band
		timePlacement = effectiveTimePlacement(settings.timePlacement, canvasWidth);
		totalHeight = railHeight + railBandExtra(timePlacement);
		const gap = Math.max(1, bottom - top);
		canvasTop = top + Math.max(0, (gap - totalHeight) / 2);
		if (canvasTop + totalHeight > innerHeight - 2) canvasTop = innerHeight - 2 - totalHeight;
		if (canvasTop < 2) canvasTop = 2;
	} else if (compact) {
		controlsShift = restoreShift(controlsShift);
		utilityShift = restoreShift(utilityShift);
		restoreFooterGrowth();
		showOwnTimes = true;
		const controls = bar.closest('[class*="compactControls"]') as HTMLElement | null;
		const container = controls ?? (bar.parentElement?.parentElement ?? footer);
		const containerRect = container.getBoundingClientRect();
		const meta = controls?.querySelector('[class*="compactTrackMeta"]') as HTMLElement | null;
		const playback = controls?.querySelector('[class*="compactPlaybackControls"]') as HTMLElement | null;
		// The compact mini player is too narrow for side gutters: keep its times in the band below
		timePlacement = effectiveTimePlacement(settings.timePlacement, rect.width);
		totalHeight = railHeight + railBandExtra(timePlacement);
		let gapTop = meta !== null ? meta.getBoundingClientRect().bottom + 2 : rect.top - 8;
		let gapBottom = playback !== null ? playback.getBoundingClientRect().top - 2 : containerRect.bottom - 2;
		if (settings.liftControls && playback !== null) {
			const deficit = totalHeight - (gapBottom - gapTop);
			if (deficit > 0) {
				const pr = playback.getBoundingClientRect();
				const room = Math.max(0, Math.floor(containerRect.bottom - pr.bottom));
				compactShift = applyShift(compactShift, playback, Math.min(Math.ceil(deficit), room), true);
				gapBottom = playback.getBoundingClientRect().top - 2;
			}
		}
		canvasLeft = rect.left;
		canvasWidth = rect.width;
		waveLeft = 0;
		waveWidth = rect.width;
		const gap = Math.max(1, gapBottom - gapTop);
		canvasTop = gapTop + Math.max(0, (gap - totalHeight) / 2);
		if (canvasTop + totalHeight > containerRect.bottom - 2) canvasTop = containerRect.bottom - 2 - totalHeight;
		if (canvasTop < containerRect.top + 2) canvasTop = containerRect.top + 2;
	} else if (row !== undefined && section !== null && section !== footer) {
		compactShift = restoreShift(compactShift);
		const times: HTMLElement[] = [];
		hideNonTimes(row, bar, times);
		let footerRect = footer.getBoundingClientRect();
		let rowRect = row.getBoundingClientRect();
		// Centre the waveform on TIDAL's own time labels when they are found, so the times
		// sit level with the waveform whatever the row's own box measures
		const timeCentre = () => {
			let centre = rowRect.top + rowRect.height / 2;
			if (times.length > 0) {
				let top = Infinity;
				let bottom = -Infinity;
				for (const t of times) {
					const r = t.getBoundingClientRect();
					if (r.height <= 0) continue;
					top = Math.min(top, r.top);
					bottom = Math.max(bottom, r.bottom);
				}
				if (bottom > top) centre = (top + bottom) / 2;
			}
			return centre;
		};
		let centreY = timeCentre();
		// Canvas spans the whole row (times at its ends stay visible); waveform uses the bar span
		const placeRail = () => {
			canvasLeft = rowRect.left;
			canvasWidth = rowRect.width;
			waveLeft = Math.max(0, rect.left - rowRect.left);
			waveWidth = rect.width;
			// Waveform centred on the time labels / seekbar row
			canvasTop = centreY - railHeight / 2;
		};
		placeRail();
		// Lift the playback controls row: always enough to clear the rail by a little, and never
		// past the footer top — growing a stock footer first when it has no room for either.
		const controlsEl = (Array.from(section.children) as HTMLElement[]).find(
			(child) => child !== row && !child.contains(bar) && child.getBoundingClientRect().height >= 24,
		);
		/** True when the plugin grew the footer into the tight 2 px stack (rail under the buttons). */
		let stacked = false;
		if (settings.liftControls && controlsEl !== undefined) {
			const naturalFooterHeight = Math.round(footerRect.height - footerGrowth);
			const wantedRail = RAIL_HEIGHT + settings.liftBreathing;
			const wantedFooter = stackedFooterHeight(Math.round(controlsEl.getBoundingClientRect().height), wantedRail + railBandExtra(timePlacement));
			const growth = settings.liftBreathing > 0 ? Math.max(0, Math.min(MAX_FOOTER_GROWTH, wantedFooter - naturalFooterHeight)) : 0;
			if (growth !== footerGrowth) {
				applyFooterGrowth(footer, growth);
				// Growing the fixed footer moved its rows up by growth/2 and its top by growth;
				// re-measure everything placed from live rects
				footerRect = footer.getBoundingClientRect();
				rowRect = row.getBoundingClientRect();
				rect = trackRect(bar);
				centreY = timeCentre();
			}
			const shiftOf = () => (controlsShift !== undefined && controlsShift.el === controlsEl ? controlsShift.shift : 0);
			const cr = controlsEl.getBoundingClientRect();
			const headroom = Math.floor(cr.top + shiftOf() - footerRect.top - 2);
			if (settings.liftBreathing > 0) {
				// Tight stack on any footer (stock, or one already made tall by other plugins):
				// buttons 2 px under the footer top, rail STACK_MIDDLE_MARGIN px under the buttons,
				// waveform height = 40 + setting. A taller natural footer keeps its extra height as
				// bottom margin; a too-short one is grown to the stack. The rail no longer sits on
				// TIDAL's seekbar row, so it hides TIDAL's times and draws its own at the band ends.
				stacked = true;
				railHeight = wantedRail;
				totalHeight = railHeight + railBandExtra(timePlacement);
				// A footer naturally taller than the stack (genre/date rows) splits its spare height
				// between the top and bottom margins instead of leaving it all at the bottom.
				const topOffset = stackTopOffset(naturalFooterHeight, wantedFooter);
				controlsShift = applyShift(controlsShift, controlsEl, Math.max(0, headroom - topOffset) - shiftOf());
				canvasTop = controlsEl.getBoundingClientRect().bottom + STACK_MIDDLE_MARGIN;
				canvasLeft = rowRect.left;
				canvasWidth = rowRect.width;
				waveLeft = Math.max(0, rect.left - rowRect.left);
				waveWidth = rect.width;
			} else {
				// Just clear the rail: keep the rail on the seekbar row and lift the controls as far
				// as the rail needs within whatever room the footer has
				placeRail();
				const clearance = Math.max(0, Math.ceil(cr.bottom + shiftOf() + 2 - canvasTop));
				controlsShift = applyShift(controlsShift, controlsEl, Math.min(clearance + settings.liftBreathing, headroom) - shiftOf());
			}
		} else {
			// Lifting turned off: put TIDAL's playback controls (and any footer growth) back
			restoreFooterGrowth();
			controlsShift = restoreShift(controlsShift);
		}
		// Line the right-side utility row (thumbs, queue, sound output, volume, compact mode,
		// quality badge) up with the playback row and let the rail run under it in the freed
		// space. Only lifts, never above the footer top; restored with the other shifts.
		const utility = settings.liftRightControls ? (footer.querySelector('[class*="utilityContainer"]') as HTMLElement | null) : null;
		let rightEdge = rowRect.right;
		if (utility !== null && controlsEl !== undefined) {
			const ur = utility.getBoundingClientRect();
			if (ur.width > 0 && ur.height > 0) {
				utilityShift = applyShift(utilityShift, utility, alignLift(ur, controlsEl.getBoundingClientRect(), footerRect.top + 2));
				// Only widen past the row when everything in the utility row sits clear above the
				// rail after the lift and there is real room on the right of the scrubber row
				const after = utility.getBoundingClientRect();
				const edge = Math.min(after.right, footerRect.right);
				if (lowestBottom(utility) <= canvasTop - 2 && edge > rowRect.right + 24) rightEdge = edge;
			} else {
				utilityShift = restoreShift(utilityShift);
			}
		} else {
			utilityShift = restoreShift(utilityShift);
		}
		// Optionally start the rail at the right edge of the track info block, filling the gap
		// between the info block and the playback row (the widest info block left of the row wins)
		let leftEdge = rowRect.left;
		if (settings.extendLeft) {
			let infoRight = -Infinity;
			for (const info of Array.from(footer.querySelectorAll<HTMLElement>('[class*="trackInfo"]'))) {
				const ir = info.getBoundingClientRect();
				if (ir.width > 0 && ir.height > 0 && ir.right <= rowRect.left + 1 && ir.right > infoRight) infoRight = ir.right;
			}
			if (infoRight > -Infinity) leftEdge = extendLeftEdge(rowRect.left, infoRight, EXTEND_LEFT_GAP_PX);
		}
		if (stacked || rightEdge > rowRect.right + 24 || leftEdge < rowRect.left - 16) {
			// TIDAL's time labels sit inside the old scrubber row; a widened or stacked rail draws its own at its ends
			showOwnTimes = true;
			if (rightEdge > rowRect.right + 24 || leftEdge < rowRect.left - 16) {
				canvasLeft = leftEdge;
				canvasWidth = rightEdge - leftEdge;
				waveLeft = 0;
				waveWidth = canvasWidth;
			}
			for (const t of times) hideStock([t]);
			hiddenTimes = times;
		} else {
			unhideStock(hiddenTimes);
			hiddenTimes = [];
		}
		// Never spill past the footer bottom
		const maxTop = footerRect.bottom - 2 - totalHeight;
		if (canvasTop > maxTop) canvasTop = maxTop;
		if (canvasTop < footerRect.top + 2) canvasTop = footerRect.top + 2;
	} else {
		// Fallback: above the bar
		compactShift = restoreShift(compactShift);
		utilityShift = restoreShift(utilityShift);
		restoreFooterGrowth();
		waveWidth = rect.width;
	}

	// Times beside the waveform: keep a gutter at both ends of the canvas for them, shrinking
	// the waveform when the rail was extended to the canvas edges
	railTimePlacement = timePlacement;
	if (showOwnTimes && railTimePlacement === "beside" && canvasWidth >= TIME_GUTTER_PX * 2 + 40) {
		waveLeft = Math.max(waveLeft, TIME_GUTTER_PX);
		waveWidth = Math.max(1, Math.min(waveWidth, canvasWidth - waveLeft - TIME_GUTTER_PX));
	}

	const canvas = ensureRail();
	canvas.style.display = "block";
	canvas.style.left = `${canvasLeft}px`;
	canvas.style.width = `${canvasWidth}px`;
	canvas.style.height = `${totalHeight}px`;
	canvas.style.top = `${canvasTop}px`;
	const dpr = Math.max(1, window.devicePixelRatio || 1);
	const pw = Math.round(canvasWidth * dpr);
	const ph = Math.round(totalHeight * dpr);
	if (canvas.width !== pw || canvas.height !== ph) {
		canvas.width = pw;
		canvas.height = ph;
	}
	return true;
}

function drawRail() {
	if (!layoutRail() || rail === undefined) return;
	const ctx = rail.getContext("2d");
	if (ctx === null) return;
	const dpr = Math.max(1, window.devicePixelRatio || 1);
	const width = waveWidth;
	const height = railHeight + railBandExtra(railTimePlacement);
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.clearRect(0, 0, rail.clientWidth, rail.clientHeight);
	ctx.save();
	ctx.translate(waveLeft, 0);

	const position = scrubFrac !== null && duration > 0 ? scrubFrac * duration : livePosition();
	const playedTrackFrac = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
	// While zoomed and playing, page the window along with the playhead — unless the user
	// panned or zoomed by hand, in which case the view stays where they put it
	if (PlayState.playing && scrubFrac === null && isZoomed(viewport) && !viewportPinned) viewport = followViewport(viewport, playedTrackFrac);
	const playedFrac = viewFrac(viewport, playedTrackFrac);

	const columns = trackId === undefined ? undefined : columnsFor(trackId, columnCount(width), viewport);

	const activeLoop = loop !== undefined && trackId !== undefined && loop.trackId === trackId && duration > 0 ? loop : undefined;
	const loopRange = activeLoop === undefined ? null : { startFrac: viewFrac(viewport, activeLoop.start / duration), endFrac: viewFrac(viewport, activeLoop.end / duration) };

	// Glyphs in view space; markers outside the zoom window are not drawn
	const glyphs = draggedGlyphs()
		.map((glyph) => ({ ...glyph, frac: viewFrac(viewport, glyph.frac) }))
		.filter((glyph) => glyph.frac >= 0 && glyph.frac <= 1);
	const dragging = draggingMark !== undefined;
	const hoverView = hoverFrac === null ? null : viewFrac(viewport, hoverFrac);
	const hoverInView = hoverView !== null && hoverView >= 0 && hoverView <= 1;
	const hoverMarker = dragging ? glyphs.findIndex((g) => matchesRef(g, draggingMark!.ref)) : hoverView === null || !hoverInView ? undefined : markIndexAtX(glyphs, hoverView * width, width);

	paintRail(ctx, {
		width,
		height,
		columns,
		playedFrac,
		colors: railColors(),
		markers: glyphs,
		hoverFrac: dragging || !hoverInView ? null : hoverView,
		hoverMarker: hoverMarker === -1 ? undefined : hoverMarker,
		revealLabels: !dragging && hoverInView,
		labelBand: LABEL_BAND,
		markerBand: settings.markerBand,
		timePlacement: railTimePlacement,
		colorMode: settings.colorMode,
		loopRange,
		...(showOwnTimes
			? { elapsed: formatTime(position), remaining: `-${formatTime(Math.max(0, duration - position))}` }
			: {}),
	});
	ctx.restore();
}

/** Marker index under a track fraction, in the current zoom window; undefined when none is near. */
function hitMark(glyphs: readonly MarkerGlyph[], frac: number): number | undefined {
	return markerAtTrackFrac(glyphs, frac, viewport, waveWidth, MARKER_HIT_PX);
}

/** Wheel over the rail: zoom around the pointer, pan while zoomed with horizontal scroll / Shift. */
function onWheel(event: WheelEvent) {
	if (trackId === undefined || duration <= 0 || !settings.enabled || !settings.zoom) return;
	event.preventDefault();
	event.stopPropagation();
	const span = viewport.end - viewport.start;
	const panDelta = event.shiftKey ? event.deltaY : event.deltaX;
	const zooming = !event.shiftKey && Math.abs(event.deltaY) >= Math.abs(event.deltaX);
	if (!zooming) {
		if (!isZoomed(viewport)) return;
		const length = Math.max(1, waveWidth);
		viewport = panViewport(viewport, (panDelta / length) * span);
		viewportPinned = true;
		requestDraw();
		return;
	}
	const rect = rail?.getBoundingClientRect();
	if (rect === undefined) return;
	const focus = trackFrac(viewport, fractionAtX(event.clientX - rect.left - waveLeft, waveWidth));
	const delta = Math.max(-240, Math.min(240, event.deltaY));
	viewport = zoomViewport(viewport, focus, Math.exp(-delta * 0.002));
	viewportPinned = true;
	requestDraw();
}

function requestDraw() {
	// rAF loop runs continuously while the rail is visible; this just nudges a paused one
	// by letting the loop's dirty check see a change next frame
	needsDraw = true;
}

let needsDraw = true;

let lastSettingsKey = "";

let wasPlaying = false;

function frame() {
	rafHandle = 0;
	if (!settings.enabled) {
		// One pass to hide the rail and restore TIDAL's seekbar/controls, then the loop idles
		layoutRail();
		return;
	}
	rafHandle = requestAnimationFrame(frame);
	const playingNow = PlayState.playing;
	if (playingNow !== wasPlaying) {
		wasPlaying = playingNow;
		if (playingNow) {
			// Resuming: restart the extrapolation anchor at the player's position so the paused
			// stretch isn't added to it
			const playerTime = PlayState.currentTime;
			if (Number.isFinite(playerTime) && playerTime >= 0) lastPosition = playerTime;
			lastSignalAt = performance.now();
		}
		needsDraw = true;
	}
	// React to settings toggles even while paused
	const settingsKey = `${settings.enabled}|${settings.colorMode}|${settings.timePlacement}|${settings.markerBand}|${settings.liftControls}|${settings.liftBreathing}|${settings.liftRightControls}|${settings.extendLeft}`;
	if (settingsKey !== lastSettingsKey) {
		lastSettingsKey = settingsKey;
		needsDraw = true;
	}
	const playing = PlayState.playing && scrubFrac === null;
	if (playing) maybeRestartLoop(livePosition());
	const active = needsDraw || playing || hoverFrac !== null;
	if (!active) return;
	needsDraw = false;
	drawRail();
}

function startLoop() {
	if (rafHandle !== 0) return;
	rafHandle = requestAnimationFrame(frame);
}

function stopLoop() {
	if (rafHandle === 0) return;
	cancelAnimationFrame(rafHandle);
	rafHandle = 0;
}

// #endregion

// #region Pointer handling

/** Identifies one marker or hot cue between pointer events (glyph array indices shift). */
interface MarkRef {
	slot?: number;
	markerIndex?: number;
}
/** A marker or hot cue being dragged along the rail, before the drop saves it. */
let draggingMark: { ref: MarkRef; startTime: number; time: number } | undefined;
/** Last notch that was pressed, to recognise a double-click without relying on `dblclick`. */
let lastMarkClick: { key: string; at: number } | undefined;
const DOUBLE_CLICK_MS = 400;

const refKey = (slot: number | undefined, markerIndex: number | undefined) => (slot !== undefined ? `s${slot}` : `m${markerIndex}`);
function matchesRef(glyph: MarkerGlyph, ref: MarkRef): boolean {
	if (ref.slot !== undefined) return glyph.slot === ref.slot;
	return glyph.markerIndex !== undefined && glyph.markerIndex === ref.markerIndex;
}

/** Glyphs for drawing: while dragging, the dragged mark follows the pointer and shows its time. */
function draggedGlyphs(): MarkerGlyph[] {
	const glyphs = glyphsFor();
	if (draggingMark === undefined || duration <= 0) return glyphs;
	const frac = Math.min(1, Math.max(0, draggingMark.time / duration));
	for (const glyph of glyphs) {
		if (!matchesRef(glyph, draggingMark.ref)) continue;
		glyph.frac = frac;
		const name = glyph.slot !== undefined ? String(glyph.slot) : glyph.badge ?? "";
		glyph.timeLabel = `${name} ${formatTime(draggingMark.time)}`.trim();
		break;
	}
	return glyphs;
}

/** Open label editor for a hot cue or marker: a small input over the rail. */
let labelEditor: HTMLInputElement | undefined;
let labelEditorTarget: { slot?: number; markerIndex?: number } | undefined;
/** Shared datalist of existing marker labels, so renaming reuses earlier spellings. */
let labelPool: HTMLDataListElement | undefined;
const LABEL_POOL_ID = "waveform-seekbar-marker-label-pool";

/** Close the label editor; `commit` saves the typed label, otherwise it is discarded. */
function closeLabelEditor(commit: boolean) {
	const input = labelEditor;
	const target = labelEditorTarget;
	const id = trackId;
	labelEditor = undefined;
	labelEditorTarget = undefined;
	labelPool?.remove();
	labelPool = undefined;
	if (input === undefined) return;
	const value = input.value;
	input.remove();
	if (commit && target !== undefined && id !== undefined) {
		const marks = marksFor(id);
		const next =
			target.slot !== undefined
				? setSlotLabel(marks, target.slot, value)
				: target.markerIndex !== undefined && target.markerIndex >= 0 && target.markerIndex < marks.markers.length
					? setMarkerLabel(marks, target.markerIndex, value)
					: marks;
		if (next !== marks) saveMarks(id, next);
	}
	requestDraw();
}

function openLabelEditor(glyph: MarkerGlyph) {
	if ((glyph.markerIndex === undefined && glyph.slot === undefined) || rail === undefined) return;
	closeLabelEditor(false);
	const rect = rail.getBoundingClientRect();
	const x = rect.left + waveLeft + viewFrac(viewport, glyph.frac) * waveWidth;
	const width = 160;
	const input = document.createElement("input");
	input.type = "text";
	input.maxLength = 32;
	input.value = glyph.label ?? "";
	input.placeholder = "Cue or marker label";
	input.spellcheck = false;
	const left = Math.min(Math.max(8, x - width / 2), Math.max(8, innerWidth - width - 8));
	const above = rect.top - 26;
	const top = above >= 8 ? above : Math.min(innerHeight - 26, rect.bottom + 4);
	Object.assign(input.style, {
		position: "fixed",
		left: `${left}px`,
		top: `${top}px`,
		width: `${width}px`,
		height: "22px",
		boxSizing: "border-box",
		padding: "0 6px",
		zIndex: "2147483001",
		font: "12px JetBrains Mono, ui-monospace, monospace",
		color: "#ffffff",
		background: "rgba(16, 20, 24, 0.96)",
		border: "1px solid #ffd166",
		borderRadius: "4px",
		outline: "none",
	} as Partial<CSSStyleDeclaration>);
	document.body.appendChild(input);
	labelEditor = input;
	labelEditorTarget = glyph.slot !== undefined ? { slot: glyph.slot } : { markerIndex: glyph.markerIndex };
	// Suggest labels already used on other markers (autocomplete while typing)
	const pool = document.createElement("datalist");
	pool.id = LABEL_POOL_ID;
	for (const label of collectMarkerLabels(marksStore.tracks)) {
		const option = document.createElement("option");
		option.value = label;
		pool.appendChild(option);
	}
	document.body.appendChild(pool);
	labelPool = pool;
	input.setAttribute("list", LABEL_POOL_ID);
	input.focus();
	input.select();
	let finished = false;
	const finish = (commit: boolean) => {
		if (finished) return;
		finished = true;
		closeLabelEditor(commit);
	};
	input.addEventListener("keydown", (event) => {
		event.stopPropagation();
		if (event.key === "Enter") {
			event.preventDefault();
			finish(true);
		} else if (event.key === "Escape") {
			event.preventDefault();
			finish(false);
		}
	});
	input.addEventListener("blur", () => finish(true));
	input.addEventListener("pointerdown", (event) => event.stopPropagation());
}

function localFrac(event: PointerEvent): number {
	if (rail === undefined) return 0;
	const rect = rail.getBoundingClientRect();
	return trackFrac(viewport, fractionAtX(event.clientX - rect.left - waveLeft, waveWidth));
}

function onPointerDown(event: PointerEvent) {
	if (event.button !== 0 || duration <= 0) return;
	const frac = localFrac(event);
	// Pressing a notch grabs the mark instead of scrubbing the waveform
	const glyphs = glyphsFor();
	const hit = hitMark(glyphs, frac);
	if (hit !== undefined) {
		const glyph = glyphs[hit]!;
		const key = refKey(glyph.slot, glyph.markerIndex);
		const now = performance.now();
		const doubleClick = lastMarkClick?.key === key && now - lastMarkClick.at < DOUBLE_CLICK_MS;
		lastMarkClick = doubleClick ? undefined : { key, at: now };
		event.preventDefault();
		event.stopPropagation();
		if (doubleClick) {
			// Double-clicking a hot cue or marker opens its label editor
			openLabelEditor(glyph);
			return;
		}
		rail?.setPointerCapture(event.pointerId);
		const time = frac * duration;
		draggingMark = { ref: glyph.slot !== undefined ? { slot: glyph.slot } : { markerIndex: glyph.markerIndex }, startTime: time, time };
		if (rail !== undefined) rail.style.cursor = "grabbing";
		requestDraw();
		return;
	}
	lastMarkClick = undefined;
	event.preventDefault();
	event.stopPropagation();
	rail?.setPointerCapture(event.pointerId);
	scrubbed = true;
	scrubFrac = frac;
	hoverFrac = scrubFrac;
	requestDraw();
}

function onPointerMove(event: PointerEvent) {
	const frac = localFrac(event);
	if (draggingMark !== undefined) {
		draggingMark.time = frac * duration;
		requestDraw();
		return;
	}
	hoverFrac = frac;
	if (scrubbed) scrubFrac = hoverFrac;
	else if (rail !== undefined) {
		const glyphs = glyphsFor();
		rail.style.cursor = hitMark(glyphs, frac) === undefined ? "pointer" : "grab";
	}
	requestDraw();
}

/** Save a dragged mark at its drop time; an unmoved mark writes nothing (no undo entry). */
function dropDraggedMark() {
	const drag = draggingMark;
	draggingMark = undefined;
	if (rail !== undefined) rail.style.cursor = "pointer";
	if (drag === undefined || trackId === undefined) return;
	const time = Math.min(duration, Math.max(0, drag.time));
	// Ignore sub-pixel jitter on what was a plain click (opening the editor, not a drag)
	if (Math.abs(time - drag.startTime) < 0.005) return;
	const marks = marksFor(trackId);
	const next = drag.ref.slot !== undefined ? setSlot(marks, drag.ref.slot, time) : drag.ref.markerIndex !== undefined ? moveMarker(marks, drag.ref.markerIndex, time) : marks;
	if (next !== marks) saveMarks(trackId, next);
}

function onPointerUp(event: PointerEvent) {
	if (event.type === "pointercancel") {
		draggingMark = undefined;
		scrubbed = false;
		scrubFrac = null;
		if (rail !== undefined) rail.style.cursor = "pointer";
		requestDraw();
		return;
	}
	if (draggingMark !== undefined) {
		event.preventDefault();
		event.stopPropagation();
		draggingMark.time = localFrac(event) * duration;
		dropDraggedMark();
		requestDraw();
		return;
	}
	if (!scrubbed) return;
	scrubbed = false;
	const frac = localFrac(event);
	scrubFrac = null;
	event.preventDefault();
	event.stopPropagation();
	if (duration > 0) seekTo(frac * duration);
	requestDraw();
}

function onPointerLeave() {
	if (!scrubbed && draggingMark === undefined) hoverFrac = null;
	requestDraw();
}

function onContextMenu(event: MouseEvent) {
	if (trackId === undefined || rail === undefined || duration <= 0) return;
	const rect = rail.getBoundingClientRect();
	const glyphs = glyphsFor();
	const index = hitMark(glyphs, trackFrac(viewport, fractionAtX(event.clientX - rect.left - waveLeft, waveWidth)));
	if (index === undefined) return;
	const glyph = glyphs[index]!;
	event.preventDefault();
	if (glyph.slot !== undefined) {
		clearCue(glyph.slot);
	} else if (glyph.markerIndex !== undefined) {
		saveMarks(trackId, removeMarkerAt(marksFor(trackId), glyph.markerIndex));
	}
}

// #endregion

// #region Hotkeys

// Hot keys. Jump/set/undo/markers and the clear family are all Shortcut registrations, so
// every one of them can be rebound in Luna Settings. The one exception is clearing a single
// hot cue slot: Shift + digit produces a symbol in `event.key` on most layouts, so that
// chord is matched on `event.code` by a listener of its own.
function deleteNearestMarker(): boolean {
	if (trackId === undefined) return false;
	const marks = marksFor(trackId);
	const index = nearestMarkerIndex(marks, livePosition());
	if (index === undefined) return false;
	saveMarks(trackId, removeMarkerAt(marks, index));
	return true;
}

function clearMarkers(): boolean {
	if (trackId === undefined) return false;
	const marks = marksFor(trackId);
	if (marks.markers.length === 0) return false;
	saveMarks(trackId, { slots: [...marks.slots], markers: [], ...(marks.loops === undefined ? {} : { loops: marks.loops.map((loop) => ({ ...loop })) }) });
	return true;
}

function clearHotCues(): boolean {
	if (trackId === undefined) return false;
	const marks = marksFor(trackId);
	if (!marks.slots.some((slot) => slot !== null)) return false;
	saveMarks(trackId, { slots: emptyMarks().slots, markers: [...marks.markers], ...(marks.loops === undefined ? {} : { loops: marks.loops.map((loop) => ({ ...loop })) }) });
	return true;
}

function clearAllMarks(): boolean {
	if (trackId === undefined) return false;
	const marks = marksFor(trackId);
	if (marks.markers.length === 0 && !marks.slots.some((slot) => slot !== null)) return false;
	saveMarks(trackId, { ...emptyMarks(), ...(marks.loops === undefined ? {} : { loops: marks.loops.map((loop) => ({ ...loop })) }) });
	return true;
}

/** How close the playhead has to be to a mark for the nudge keys to move it. */
const NUDGE_RADIUS_S = 2;

/**
 * Move the marker or hot cue nearest the playhead by `deltaMs` milliseconds, clamped to the
 * track. Only acts when the playhead is within {@link NUDGE_RADIUS_S} seconds of it, so the
 * keys never reach across the track and move something the user cannot see.
 */
function nudgeNearest(deltaMs: number): boolean {
	if (trackId === undefined || duration <= 0) return false;
	const marks = marksFor(trackId);
	const target: MarkTarget | undefined = nearestMark(marks, livePosition(), NUDGE_RADIUS_S);
	if (target === undefined) return false;
	const time = Math.min(duration, Math.max(0, Math.round((target.time + deltaMs / 1000) * 1000) / 1000));
	if (time === target.time) return false;
	const next =
		target.slot !== undefined ? setSlot(marks, target.slot, time) : target.markerIndex !== undefined ? moveMarker(marks, target.markerIndex, time) : marks;
	if (next === marks) return false;
	saveMarks(trackId, next);
	return true;
}

/** Drop the current track's cached waveform and compute it again (e.g. to pick up a reader fix). */
function recomputePeaks(): boolean {
	if (currentItem === undefined || !settings.enabled) return false;
	const id = String(currentItem.id);
	// A compute already in flight stores fresh peaks when it finishes, so don't start a second fetch
	dropCachedPeaks(id);
	columnsMemo = undefined;
	requestDraw();
	void ensurePeaks(currentItem, true);
	return true;
}

function registerShortcuts() {
	const mod = isMac ? "Meta" : "Ctrl";
	const clearKeys = (key: string) => `${mod}+Shift+${key}`;
	Shortcut.register(unloads, {
		id: "waveform-seekbar.marker.add",
		keys: "M",
		label: "Add a marker at the playhead",
		action: () => (settings.hotkeys ? addMarkerAtPlayhead() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.zoom.reset",
		keys: "W",
		label: "Reset waveform zoom (show the whole track)",
		action: () => {
			if (!settings.hotkeys || !isZoomed(viewport)) return false;
			viewport = FULL_VIEWPORT;
			viewportPinned = false;
			requestDraw();
			return true;
		},
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.undo",
		keys: ["Meta+Z", "Ctrl+Z"],
		label: "Undo the last marker or hot cue edit",
		action: () => (settings.hotkeys ? undoMarks() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.loop.toggle",
		keys: "L",
		label: "Start/finish the A-B loop: drop the start marker, then the end marker",
		action: () => (settings.hotkeys ? loopKey() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.loop.stop",
		keys: "Shift+L",
		label: "Stop the A-B loop (keeps its markers)",
		action: () => (settings.hotkeys ? stopLoopKey() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.loop.next",
		keys: "Alt+L",
		label: "Cycle saved loops on the current track",
		action: () => (settings.hotkeys ? cycleLoop() : false),
	});
	// Jump between every marker and hot cue on the track. Alt+Arrow is the default because
	// PlayerKeyScroller (the shift+arrow skip plugin) owns Shift+ArrowLeft/Right.
	Shortcut.register(unloads, {
		id: "waveform-seekbar.mark.prev",
		keys: "Alt+ArrowLeft",
		label: "Jump to previous marker or hot cue",
		action: () => (settings.hotkeys ? jumpCheckpoint(-1) : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.mark.next",
		keys: "Alt+ArrowRight",
		label: "Jump to next marker or hot cue",
		action: () => (settings.hotkeys ? jumpCheckpoint(1) : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.nudge.back.10",
		keys: "Alt+Shift+ArrowLeft",
		label: "Nudge the nearest marker or hot cue 10 ms earlier",
		action: () => (settings.hotkeys ? nudgeNearest(-10) : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.nudge.fwd.10",
		keys: "Alt+Shift+ArrowRight",
		label: "Nudge the nearest marker or hot cue 10 ms later",
		action: () => (settings.hotkeys ? nudgeNearest(10) : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.nudge.back.100",
		keys: `${mod}+Alt+Shift+ArrowLeft`,
		label: "Nudge the nearest marker or hot cue 100 ms earlier",
		action: () => (settings.hotkeys ? nudgeNearest(-100) : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.nudge.fwd.100",
		keys: `${mod}+Alt+Shift+ArrowRight`,
		label: "Nudge the nearest marker or hot cue 100 ms later",
		action: () => (settings.hotkeys ? nudgeNearest(100) : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.marker.delete",
		keys: clearKeys("M"),
		label: "Delete the marker nearest the playhead",
		action: () => (settings.hotkeys ? deleteNearestMarker() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.markers.clear",
		keys: clearKeys("Backspace"),
		label: "Clear all markers on the track",
		action: () => (settings.hotkeys ? clearMarkers() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.cues.clear",
		keys: clearKeys("C"),
		label: "Clear all hot cues on the track",
		action: () => (settings.hotkeys ? clearHotCues() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.marks.clear",
		keys: clearKeys("A"),
		label: "Clear all hot cues and markers on the track",
		action: () => (settings.hotkeys ? clearAllMarks() : false),
	});
	Shortcut.register(unloads, {
		id: "waveform-seekbar.peaks.recompute",
		keys: clearKeys("R"),
		label: "Recompute the current track's waveform",
		action: () => (settings.hotkeys ? recomputePeaks() : false),
	});
	for (let slot = 1; slot <= 10; slot++) {
		const key = keyForSlot(slot)!;
		Shortcut.register(unloads, {
			id: `waveform-seekbar.jump.${slot}`,
			keys: key,
			label: `Jump to hot cue ${slot}`,
			action: () => {
				if (!settings.hotkeys) return false;
				const time = cueAtSlot(slot);
				if (time === undefined) return false;
				seekTo(time);
				return true;
			},
		});
		Shortcut.register(unloads, {
			id: `waveform-seekbar.set.${slot}`,
			keys: isMac ? `Meta+${key}` : `Ctrl+${key}`,
			label: `Set hot cue ${slot} at the playhead`,
			action: () => (settings.hotkeys ? setCue(slot) : false),
		});
	}
}

/** Shift + Cmd/Ctrl + digit clears that hot cue slot. Matched on event.code because Shift+digit
 *  changes event.key to a symbol ("!", "@", ...) on many layouts. */
function onKeyDown(event: KeyboardEvent) {
	if (event.key === "Escape" && isZoomed(viewport) && !Shortcut.isTyping(event) && !Shortcut.isInPopup(event)) {
		event.preventDefault();
		event.stopPropagation();
		viewport = FULL_VIEWPORT;
		viewportPinned = false;
		requestDraw();
		return;
	}
	if (!settings.hotkeys || !event.shiftKey) return;
	const primary = isMac ? event.metaKey : event.ctrlKey;
	const foreign = isMac ? event.ctrlKey : event.metaKey;
	if (!primary || foreign || event.altKey) return;
	const match = /^Digit([0-9])$/.exec(event.code);
	if (match === null) return;
	if (Shortcut.isTyping(event) || Shortcut.isInPopup(event)) return;
	const slot = slotForKey(match[1]!);
	if (slot === undefined) return;
	clearCue(slot);
	event.preventDefault();
	event.stopPropagation();
}

// #endregion

// #region Wiring

registerShortcuts();

// #region Marked tracks page

initMarkedTracksPage(unloads, {
	onPlay: playMarkedTrack,
	onClear: clearTrackMarks,
	onSetTags: setTrackTags,
	onSetLabel: setTrackMarkerLabel,
	onSetCueLabel: setTrackCueLabel,
	onPromote: promoteTrackMarkers,
	onRegeneratePeaks: regeneratePeakCache,
	onPlayLoop: playMarkedLoop,
	onRemoveLoop: removeTrackLoop,
});

// #endregion

window.addEventListener("keydown", onKeyDown, true);
window.addEventListener("resize", requestDraw);
unloads.add(() => {
	cancelPrefetch();
	closeLabelEditor(false);
	footerObserver?.disconnect();
	footerObserver = undefined;
	watchedFooter = undefined;
	window.removeEventListener("keydown", onKeyDown, true);
	window.removeEventListener("resize", requestDraw);
});

MediaItem.onMediaTransition(unloads, (item) => setTrack(item));

const initial = await MediaItem.fromPlaybackContext().catch((err) => {
	trace.err.withContext("fromPlaybackContext")(err);
	return undefined;
});
if (initial !== undefined) setTrack(initial);

const offSettings = onSettingsChanged(() => {
	// Restoring a backup or Settings changes can toggle the Marked tracks page
	setMarkedTracksPageVisible(settings.showMarkedTracks !== false);
	if (!settings.zoom) viewport = FULL_VIEWPORT;
	if (!settings.enabled) {
		cancelPrefetch();
		stopLoop();
		loop = undefined;
		loopAnchor = undefined;
		// Hide the rail and restore TIDAL's own bar/controls right away, even while paused
		layoutRail();
	} else {
		startLoop();
	}
	requestDraw();
});
unloads.add(offSettings);
startLoop();
unloads.add(() => stopLoop());

// Catch up linked playlists with edits made while the plugin wasn't running
scheduleLinkedSync(2000);

trace.msg.log("Waveform seekbar loaded");

// #endregion
