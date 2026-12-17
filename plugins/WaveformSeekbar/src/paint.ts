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
	/** Height of the strip below the waveform reserved for numbers/labels (default 0). */
	labelBand?: number;
	/** Elapsed time shown at the left of the label band, e.g. "1:23". */
	elapsed?: string;
	/** Remaining time shown at the right of the label band, e.g. "-3:18". */
	remaining?: string;
	colorMode?: RailColorMode;
}

/** Paint the rail. Cheap enough to call per frame: bars are plain fillRects. */
export function paintRail(ctx: CanvasRenderingContext2D, options: PaintOptions): void {
	const { width, height, columns, playedFrac, markers, hoverFrac = null, hoverMarker, revealLabels = false, labelBand = 0, elapsed, remaining, colorMode = "power" } = options;
	const colors = { ...DEFAULT_COLORS, ...options.colors };
	const waveH = Math.max(1, height - labelBand);
	const midY = Math.round(waveH / 2);

	// Fully transparent: no backing plate, the waveform floats over TIDAL's footer as is
	ctx.clearRect(0, 0, width, height);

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
			ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
		}
	}

	if (markers !== undefined) {
		markers.forEach((marker, index) => {
			const x = markerX(marker.frac, width);
			const hot = hoverMarker === index;

			// Hairline through the waveform, faint so it doesn't fight the bars
			ctx.fillStyle = colors.marker;
			ctx.globalAlpha = hot ? 0.95 : 0.35;
			ctx.fillRect(x - 0.5, 0, 1, waveH);

			// Notch on the top edge: a small downward-pointing tab, recognisable at a glance
			ctx.globalAlpha = hot ? 1 : 0.9;
			ctx.beginPath();
			ctx.moveTo(x - 3, 0);
			ctx.lineTo(x + 3, 0);
			ctx.lineTo(x, 5);
			ctx.closePath();
			ctx.fill();

			// Identifiers: the slot number for a cue, the M badge for a marker; labels on hover.
			// Drawn in the band below the waveform so numbers sit clear of the bars.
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
			if (label !== "") {
				ctx.globalAlpha = 1;
				ctx.fillStyle = colors.marker;
				ctx.font = "bold 10px JetBrains Mono, ui-monospace, monospace";
				ctx.textBaseline = "bottom";
				const labelWidth = ctx.measureText(label).width;
				// Centred under the notch, along the bottom of the label band, kept clear of the times
				const margin = elapsed !== undefined || remaining !== undefined ? 40 : 4;
				// If a long label cannot fit between the times, the times win and it is skipped
				if (labelWidth <= width - margin * 2) {
					const lx = Math.min(width - labelWidth - margin, Math.max(margin, x - labelWidth / 2));
					ctx.fillText(label, lx, height - 2);
				}
			}
			ctx.globalAlpha = 1;
		});
	}

	if (hoverFrac !== null) {
		const x = Math.round(width * hoverFrac) + 0.5;
		ctx.fillStyle = colors.text;
		ctx.globalAlpha = 0.6;
		ctx.fillRect(x - 0.5, 0, 1, waveH);
		ctx.globalAlpha = 1;
	}

	// Playhead: one bright hairline at the played edge, including the very start and end of the track
	if (width > 0 && playedFrac >= 0 && playedFrac <= 1) {
		const x = Math.min(width - 1, Math.max(0, Math.round(width * playedFrac)));
		ctx.fillStyle = colors.text;
		ctx.fillRect(x, 0, 1, waveH);
	}

	// Elapsed and remaining times, at the ends of the label band
	if (labelBand > 0 && (elapsed !== undefined || remaining !== undefined)) {
		ctx.font = "10px JetBrains Mono, ui-monospace, monospace";
		ctx.textBaseline = "bottom";
		ctx.globalAlpha = 0.85;
		ctx.fillStyle = colors.text;
		if (elapsed !== undefined) ctx.fillText(elapsed, 4, height - 2);
		if (remaining !== undefined) {
			const w = ctx.measureText(remaining).width;
			ctx.fillText(remaining, width - w - 4, height - 2);
		}
		ctx.globalAlpha = 1;
	}
}
