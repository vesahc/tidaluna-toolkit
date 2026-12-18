/**
 * Geometry and painting for the rail.
 *
 * Layout follows Waves' now-playing rail: bars with 1 px gaps, mirrored about the centre
 * line, the played fraction coloured, the rest muted. Each bar's colour carries the track's
 * loudness at that moment, in TidaLuna's greens: deeper teal where it is quiet through to
 * bright lime at the peaks.
 *
 * Markers are recognisable without dominating the bar: a faint hairline through the
 * waveform, a small notch on the top edge, and for cue slots a number beside the notch so
 * slots stay identifiable even when they were placed out of order.
 * Geometry is separated out so it can be tested without a canvas.
 */

export const BAR_WIDTH = 1;
export const BAR_GAP = 1;
export const MIN_BAR_HEIGHT = 2;
/** Height of the waveform itself; the canvas adds {@link LABEL_BAND} below it for numbers. */
export const RAIL_HEIGHT = 40;
/** Strip under the waveform where marker numbers and labels are drawn. */
export const LABEL_BAND = 14;
/** Width reserved on each side of the waveform for the times when they are placed beside it. */
export const TIME_GUTTER_PX = 48;

/** Which side of the waveform a text band sits on. */
export type BandPosition = "above" | "below";
/** Where the elapsed / remaining times are drawn. */
export type TimePlacement = BandPosition | "beside";

export interface RailBands {
	/** Band height above the waveform. */
	top: number;
	/** Band height below the waveform. */
	bottom: number;
}

/** Band heights above and below the waveform for the chosen marker-label and time placements. */
export function railBands(labelBand: number, markerBand: BandPosition = "below", timePlacement: TimePlacement = "below"): RailBands {
	const band = Math.max(0, labelBand);
	return {
		top: markerBand === "above" || timePlacement === "above" ? band : 0,
		bottom: markerBand === "below" || timePlacement === "below" ? band : 0,
	};
}

export interface BandRect {
	x: number;
	width: number;
}

export interface BandLabelRequest {
	/** Where the label would like to be centred, px. */
	center: number;
	width: number;
}

/**
 * Left edge for each label along a single text band, or undefined when it cannot fit.
 * Labels are laid out left to right, never overlapping each other or the `avoid` rects
 * (time labels in the same band): when the mark's own spot is taken the label takes the
 * free slot nearest to it (just past a neighbour, a time label, or the band edge).
 * `priority` (e.g. the hovered marker) is placed first.
 */
export function placeBandLabels(
	requests: readonly BandLabelRequest[],
	bandWidth: number,
	avoid: readonly BandRect[] = [],
	pad = 4,
	gap = 3,
	priority?: number,
): (number | undefined)[] {
	const placed: BandRect[] = avoid.map((rect) => ({ ...rect }));
	const out: (number | undefined)[] = new Array<number | undefined>(requests.length).fill(undefined);
	const order = requests
		.map((_, i) => i)
		.sort((a, b) => (a === priority ? -1 : b === priority ? 1 : requests[a]!.center - requests[b]!.center));
	for (const i of order) {
		const { center, width } = requests[i]!;
		if (width > bandWidth - pad * 2) continue;
		const minX = pad;
		const maxX = Math.max(minX, bandWidth - pad - width);
		const desired = Math.min(maxX, Math.max(minX, center - width / 2));
		// Candidate slots: the mark's own spot, just past either side of every occupied rect,
		// and the band edges; take the free one nearest to the mark
		const candidates: number[] = [desired, minX, maxX];
		for (const rect of placed) {
			candidates.push(rect.x + rect.width + gap, rect.x - gap - width);
		}
		const fits = (x: number) => x >= minX - 1e-9 && x <= maxX + 1e-9 && !placed.some((rect) => x < rect.x + rect.width + gap && x + width + gap > rect.x);
		const free = [...new Set(candidates)]
			.sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired) || a - b)
			.find(fits);
		if (free !== undefined) {
			out[i] = free;
			placed.push({ x: free, width });
		}
	}
	return out;
}

/** How close (px) a pointer must be to a marker for hover/right-click to mean it. */
export const MARKER_HIT_PX = 6;

export interface Bar {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface MarkerGlyph {
	/** 1..10 for a cue slot, undefined for a labelled marker. */
	slot?: number;
	/** Label of a slot-less marker. */
	label?: string;
	/** Short identifier drawn beside the notch at all times (cue slot number, or the marker's M badge). */
	badge?: string;
	/** Index into the track's `markers` array, for right-click deletion/editing. */
	markerIndex?: number;
	/** Text shown instead of the badge while dragging, e.g. "M2 1:23". */
	timeLabel?: string;
	/** Position on the rail, 0..1. */
	frac: number;
}

export interface RailColors {
	marker: string;
	text: string;
}

export const DEFAULT_COLORS: RailColors = { marker: "#ffd166", text: "#ffffff" };

/**
 * Bar colour for a loudness level 0..1, anchored on TidaLuna's own accent #31d8ff
 * (hsl(191, 100%, 60%)): quiet bars are a light pastel cyan, loud bars a deep, saturated
 * teal-cyan — lighter for low power, darker for high power as in DJ waveform displays.
 * Unplayed bars use the same colour with alpha so playback visibly fills the rail in.
 */
export function powerColor(level: number, played: boolean): string {
	const v = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
	const hue = Math.round(188 + 16 * v); // 188 -> 204
	const saturation = Math.round(55 + 45 * v); // 55 -> 100
	const lightness = Math.round(84 - 46 * v); // 84% (quiet, light) -> 38% (loud, dark)
	if (!played) return `hsla(${hue}, ${saturation}%, ${lightness}%, 0.7)`;
	return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

export type RailColorMode = "power" | "flat" | "mono";

/** Bar colour for the chosen colour mode. */
export function barColor(level: number, played: boolean, mode: RailColorMode = "power"): string {
	if (mode === "flat") return played ? "hsl(191, 100%, 60%)" : "hsla(191, 100%, 60%, 0.6)";
	if (mode === "mono") {
		const v = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
		const l = Math.round(55 + 30 * v);
		return played ? `hsl(0, 0%, ${l}%)` : `hsla(0, 0%, ${l}%, 0.65)`;
	}
	return powerColor(level, played);
}

/** How many bars fit in `width` px. */
export function columnCount(width: number, barWidth = BAR_WIDTH, gap = BAR_GAP): number {
	return Math.max(0, Math.floor((width + gap) / (barWidth + gap)));
}

/**
 * Bars for `columns` heights (0..1), mirrored about the vertical centre of a rail `height` px tall.
 * Heights are even so the mirrored shape stays on whole pixels.
 */
export function barsFor(columns: readonly number[], width: number, height: number, barWidth = BAR_WIDTH, gap = BAR_GAP): Bar[] {
	const pitch = barWidth + gap;
	const count = Math.min(columns.length, columnCount(width, barWidth, gap));
	const bars: Bar[] = [];
	for (let c = 0; c < count; c++) {
		const v = Math.min(1, Math.max(0, columns[c] ?? 0));
		let h = Math.max(MIN_BAR_HEIGHT, Math.round(v * height));
		if (h % 2 === 1) h += 1;
		h = Math.min(h, height);
		bars.push({ x: c * pitch, y: (height - h) / 2, width: barWidth, height: h });
	}
	return bars;
}

/** 0..1 position for an x offset in px. */
export function fractionAtX(x: number, width: number): number {
	if (width <= 0) return 0;
	return Math.min(1, Math.max(0, x / width));
}

/** X position in px of a marker's notch, centre-aligned on a pixel. */
export function markerX(frac: number, width: number): number {
	return Math.round(Math.min(1, Math.max(0, frac)) * width) + 0.5;
}

/** Index of the marker closest to `x` px, within `tolerance` px; undefined when none is near. */
export function markIndexAtX(markers: readonly { frac: number }[], x: number, width: number, tolerance = MARKER_HIT_PX): number | undefined {
	if (width <= 0) return undefined;
	let best: number | undefined;
	let bestDistance = Infinity;
	for (let i = 0; i < markers.length; i++) {
		const distance = Math.abs(markers[i]!.frac * width - x);
		if (distance <= tolerance && distance < bestDistance) {
			best = i;
			bestDistance = distance;
		}
	}
	return best;
}

export interface PaintOptions {
	width: number;
	height: number;
	/** Shaped column heights 0..1, or undefined while the loudness is still being read. */
	columns?: readonly number[];
	playedFrac: number;
	colors?: Partial<RailColors>;
	markers?: readonly MarkerGlyph[];
	/** 0..1 aim line while hovering or dragging. */
	hoverFrac?: number | null;
	/** Marker to draw brighter (the one under the pointer). */
	hoverMarker?: number;
	/** Show labels of slot-less markers (cue slot numbers are always drawn). */
	revealLabels?: boolean;
	/** Height of the text bands for numbers/labels and times (default 0 = none). */
	labelBand?: number;
	/** Where marker numbers / labels sit relative to the waveform (default "below"). */
	markerBand?: BandPosition;
	/** Where the elapsed / remaining times sit: in a band above/below the waveform, or beside it. */
	timePlacement?: TimePlacement;
	/** Elapsed time, e.g. "1:23". */
	elapsed?: string;
	/** Remaining time, e.g. "-3:18". */
	remaining?: string;
	colorMode?: RailColorMode;
	/** Active A-B loop region in view space (0..1 fractions of the waveform width). */
	loopRange?: { startFrac: number; endFrac: number } | null;
}

/** Paint the rail. Cheap enough to call per frame: bars are plain fillRects. */
export function paintRail(ctx: CanvasRenderingContext2D, options: PaintOptions): void {
	const {
		width,
		height,
		columns,
		playedFrac,
		markers,
		hoverFrac = null,
		hoverMarker,
		revealLabels = false,
		labelBand = 0,
		markerBand = "below",
		timePlacement = "below",
		elapsed,
		remaining,
		colorMode = "power",
	} = options;
	const colors = { ...DEFAULT_COLORS, ...options.colors };
	const bands = railBands(labelBand, markerBand, timePlacement);
	const waveTop = bands.top;
	const waveH = Math.max(1, height - bands.top - bands.bottom);
	const midY = waveTop + Math.round(waveH / 2);

	// Fully transparent: no backing plate, the waveform floats over TIDAL's footer as is
	ctx.clearRect(0, 0, width, height);

	// Active A-B loop: a faint tinted band behind the bars, with edge lines at its bounds
	const loop = options.loopRange;
	if (loop !== undefined && loop !== null) {
		const x1 = Math.min(1, Math.max(0, Math.min(loop.startFrac, loop.endFrac))) * width;
		const x2 = Math.min(1, Math.max(0, Math.max(loop.startFrac, loop.endFrac))) * width;
		if (x2 > x1) {
			ctx.fillStyle = "rgba(49, 216, 255, 0.10)";
			ctx.fillRect(x1, 0, x2 - x1, waveH);
			ctx.fillStyle = "rgba(49, 216, 255, 0.55)";
			ctx.fillRect(Math.round(x1), 0, 1, waveH);
			ctx.fillRect(Math.max(Math.round(x1), Math.round(x2) - 1), 0, 1, waveH);
		}
	}

	if (columns === undefined || columns.length === 0) {
		// Plain hairline fallback: no waveform (decode failed, video, or not read yet).
		ctx.fillStyle = barColor(0.2, false, colorMode);
		ctx.fillRect(0, midY, width, 1);
		ctx.fillStyle = barColor(0.6, true, colorMode);
		ctx.fillRect(0, midY, width * playedFrac, 1);
	} else {
		const bars = barsFor(columns, width, waveH);
		for (let c = 0; c < bars.length; c++) {
			const bar = bars[c]!;
			const played = bar.x + bar.width / 2 <= width * playedFrac;
			ctx.fillStyle = barColor(columns[c] ?? 0, played, colorMode);
			ctx.fillRect(bar.x, waveTop + bar.y, bar.width, bar.height);
		}
	}

	const bandBaseline = (position: BandPosition) => (position === "above" ? ("top" as const) : ("bottom" as const));
	const bandY = (position: BandPosition) => (position === "above" ? 2 : height - 2);

	if (markers !== undefined) {
		// Hairlines and notches first, then the texts placed without overlapping each other
		markers.forEach((marker, index) => {
			const x = markerX(marker.frac, width);
			const hot = hoverMarker === index;

			// Hairline through the waveform, faint so it doesn't fight the bars
			ctx.fillStyle = colors.marker;
			ctx.globalAlpha = hot ? 0.95 : 0.35;
			ctx.fillRect(x - 0.5, waveTop, 1, waveH);

			// Notch on the top edge: a small downward-pointing tab, recognisable at a glance
			ctx.globalAlpha = hot ? 1 : 0.9;
			ctx.beginPath();
			ctx.moveTo(x - 3, waveTop);
			ctx.lineTo(x + 3, waveTop);
			ctx.lineTo(x, waveTop + 5);
			ctx.closePath();
			ctx.fill();
		});
		ctx.globalAlpha = 1;

		// Identifiers: the slot number for a cue, the M badge for a marker; labels on hover.
		// Drawn in the marker band so numbers sit clear of the bars, laid out by
		// placeBandLabels so neighbouring marks and the time labels never overlap.
		const labelFont = "bold 10px JetBrains Mono, ui-monospace, monospace";
		ctx.font = labelFont;
		const labels: { markerIndex: number; label: string; center: number; width: number }[] = [];
		markers.forEach((marker, index) => {
			const hot = hoverMarker === index;
			const badge = marker.slot !== undefined ? String(marker.slot) : marker.badge ?? "";
			const label =
				marker.timeLabel !== undefined && marker.timeLabel !== ""
					? marker.timeLabel
					: hot && marker.label !== undefined
						? marker.label.slice(0, 24)
						: badge !== ""
							? badge
							: revealLabels || hot
								? (marker.label ?? "").slice(0, 24)
								: "";
			if (label === "") return;
			labels.push({ markerIndex: index, label, center: markerX(marker.frac, width), width: ctx.measureText(label).width });
		});

		// Times in the same band are obstacles the labels must avoid
		const avoid: BandRect[] = [];
		if (labelBand > 0 && timePlacement !== "beside" && timePlacement === markerBand) {
			ctx.font = "10px JetBrains Mono, ui-monospace, monospace";
			if (elapsed !== undefined) avoid.push({ x: 4, width: ctx.measureText(elapsed).width });
			if (remaining !== undefined) {
				const w = ctx.measureText(remaining).width;
				avoid.push({ x: width - w - 4, width: w });
			}
			ctx.font = labelFont;
		}

		const hotLabel = labels.findIndex((entry) => entry.markerIndex === hoverMarker);
		const placed = placeBandLabels(
			labels.map((entry) => ({ center: entry.center, width: entry.width })),
			width,
			avoid,
			4,
			2,
			hotLabel === -1 ? undefined : hotLabel,
		);
		ctx.fillStyle = colors.marker;
		ctx.textBaseline = bandBaseline(markerBand);
		const labelY = bandY(markerBand);
		labels.forEach((entry, i) => {
			const x = placed[i];
			if (x === undefined) return;
			ctx.fillText(entry.label, x, labelY);
		});
		ctx.globalAlpha = 1;
	}

	if (hoverFrac !== null) {
		const x = Math.round(width * hoverFrac) + 0.5;
		ctx.fillStyle = colors.text;
		ctx.globalAlpha = 0.6;
		ctx.fillRect(x - 0.5, waveTop, 1, waveH);
		ctx.globalAlpha = 1;
	}

	// Playhead: one bright hairline at the played edge, including the very start and end of the track
	if (width > 0 && playedFrac >= 0 && playedFrac <= 1) {
		const x = Math.min(width - 1, Math.max(0, Math.round(width * playedFrac)));
		ctx.fillStyle = colors.text;
		ctx.fillRect(x, waveTop, 1, waveH);
	}

	// Elapsed and remaining times: beside the waveform (left and right), or at the ends of their band
	if (elapsed !== undefined || remaining !== undefined) {
		ctx.font = "10px JetBrains Mono, ui-monospace, monospace";
		ctx.globalAlpha = 0.85;
		ctx.fillStyle = colors.text;
		if (timePlacement === "beside") {
			ctx.textBaseline = "middle";
			const y = waveTop + waveH / 2;
			if (elapsed !== undefined) {
				ctx.textAlign = "right";
				ctx.fillText(elapsed, -6, y);
			}
			if (remaining !== undefined) {
				ctx.textAlign = "left";
				ctx.fillText(remaining, width + 6, y);
			}
			ctx.textAlign = "left";
		} else if (labelBand > 0) {
			ctx.textBaseline = bandBaseline(timePlacement);
			const y = bandY(timePlacement);
			if (elapsed !== undefined) ctx.fillText(elapsed, 4, y);
			if (remaining !== undefined) {
				const w = ctx.measureText(remaining).width;
				ctx.fillText(remaining, width - w - 4, y);
			}
		}
		ctx.globalAlpha = 1;
	}
}
