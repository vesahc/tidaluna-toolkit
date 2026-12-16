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

export const BAR_WIDTH = 2;
export const BAR_GAP = 1;
export const MIN_BAR_HEIGHT = 2;
export const RAIL_HEIGHT = 40;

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
	/** Index into the track's `markers` array, for right-click deletion. */
	markerIndex?: number;
	/** Position on the rail, 0..1. */
	frac: number;
}

export interface RailColors {
	marker: string;
	text: string;
}

export const DEFAULT_COLORS: RailColors = { marker: "#ffd166", text: "#ffffff" };

/**
 * Bar colour for a loudness level 0..1. Played bars run from a deep teal-green (quiet)
 * to a bright lime-green (loud), getting brighter as they get louder; unplayed bars share
 * the hue at low saturation and alpha so the shape stays readable without competing with
 * the played half.
 */
export function powerColor(level: number, played: boolean): string {
	const v = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
	const hue = Math.round(165 - 45 * v); // teal-green -> lime
	if (!played) return `hsla(${hue}, 45%, 62%, ${(0.22 + 0.3 * v).toFixed(2)})`;
	const saturation = Math.round(62 + 20 * v);
	const lightness = Math.round(42 + 20 * v);
	return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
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
}

/** Paint the rail. Cheap enough to call per frame: bars are plain fillRects. */
export function paintRail(ctx: CanvasRenderingContext2D, options: PaintOptions): void {
	const { width, height, columns, playedFrac, markers, hoverFrac = null, hoverMarker, revealLabels = false } = options;
	const colors = { ...DEFAULT_COLORS, ...options.colors };
	const midY = Math.round(height / 2);

	ctx.clearRect(0, 0, width, height);

	if (columns === undefined || columns.length === 0) {
		// Plain hairline fallback: no waveform (decode failed, video, or not read yet).
		ctx.fillStyle = powerColor(0, false);
		ctx.fillRect(0, midY, width, 1);
		ctx.fillStyle = powerColor(0.6, true);
		ctx.fillRect(0, midY, width * playedFrac, 1);
	} else {
		const bars = barsFor(columns, width, height);
		for (let c = 0; c < bars.length; c++) {
			const bar = bars[c]!;
			const played = bar.x + bar.width / 2 <= width * playedFrac;
			ctx.fillStyle = powerColor(columns[c] ?? 0, played);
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
			ctx.fillRect(x - 0.5, 0, 1, height);

			// Notch on the top edge: a small downward-pointing tab, recognisable at a glance
			ctx.globalAlpha = hot ? 1 : 0.9;
			ctx.beginPath();
			ctx.moveTo(x - 3, 0);
			ctx.lineTo(x + 3, 0);
			ctx.lineTo(x, 5);
			ctx.closePath();
			ctx.fill();

			// Identifiers always show: the slot number for a cue, the M badge for a marker. A marker's
			// own label appears only on hover, or in place of the badge when it has one.
			const badge = marker.slot !== undefined ? String(marker.slot) : marker.badge ?? "";
			const label = badge !== "" ? badge : revealLabels || hot ? (marker.label ?? "").slice(0, 24) : "";
			if (label !== "") {
				ctx.globalAlpha = 1;
				ctx.fillStyle = colors.marker;
				ctx.font = "bold 10px JetBrains Mono, ui-monospace, monospace";
				ctx.textBaseline = "bottom";
				const labelWidth = ctx.measureText(label).width;
				// Centred under the notch, along the bottom edge of the rail
				const lx = Math.min(width - labelWidth - 4, Math.max(4, x - labelWidth / 2));
				ctx.fillText(label, lx, height - 3);
			}
			ctx.globalAlpha = 1;
		});
	}

	if (hoverFrac !== null) {
		const x = Math.round(width * hoverFrac) + 0.5;
		ctx.fillStyle = colors.text;
		ctx.globalAlpha = 0.6;
		ctx.fillRect(x - 0.5, 0, 1, height);
		ctx.globalAlpha = 1;
	}

	// Playhead: one bright hairline at the played edge.
	if (playedFrac > 0 && playedFrac < 1) {
		ctx.fillStyle = colors.text;
		ctx.fillRect(Math.round(width * playedFrac), 0, 1, height);
	}
}
