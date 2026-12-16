/**
 * Geometry and painting for the rail.
 *
 * Layout follows Waves' now-playing rail: 2 px bars with 1 px gaps, mirrored about the
 * centre line, the played fraction in the accent colour. Markers are meant to be
 * recognisable without dominating the bar: a faint hairline through the waveform and a
 * small notch on the top edge, with slot numbers and labels appearing only while the
 * rail is hovered or dragged.
 * Geometry is separated out so it can be tested without a canvas.
 */

export const BAR_WIDTH = 2;
export const BAR_GAP = 1;
export const MIN_BAR_HEIGHT = 2;
export const RAIL_HEIGHT = 20;

/** How close (px) a pointer must be to a marker for hover/right-click to mean it. */
export const MARKER_HIT_PX = 5;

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
	/** Index into the track's `markers` array, for right-click deletion. */
	markerIndex?: number;
	/** Position on the rail, 0..1. */
	frac: number;
}

export interface RailColors {
	rest: string;
	played: string;
	marker: string;
	text: string;
}

export const DEFAULT_COLORS: RailColors = { rest: "rgba(255,255,255,0.28)", played: "#31d8ff", marker: "#ffd166", text: "#ffffff" };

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
	/** Show slot numbers and labels (the rail is hovered or dragged). */
	revealLabels?: boolean;
}

/**
 * Paint the rail. Cheap enough to call per frame: bars are plain fillRects.
 *
 * Markers: a 1 px hairline at 30% alpha spanning the waveform, and a small 5x4 px notch
 * on the top edge at full marker colour. On hover the nearest marker brightens and its
 * slot number or label is drawn beside the notch.
 */
export function paintRail(ctx: CanvasRenderingContext2D, options: PaintOptions): void {
	const { width, height, columns, playedFrac, markers, hoverFrac = null, hoverMarker, revealLabels = false } = options;
	const colors = { ...DEFAULT_COLORS, ...options.colors };
	const midY = Math.round(height / 2);

	ctx.clearRect(0, 0, width, height);

	if (columns === undefined || columns.length === 0) {
		// Plain hairline fallback: no waveform (decode failed, video, or not read yet).
		ctx.fillStyle = colors.rest;
		ctx.fillRect(0, midY, width, 1);
		ctx.fillStyle = colors.played;
		ctx.fillRect(0, midY, width * playedFrac, 1);
	} else {
		for (const bar of barsFor(columns, width, height)) {
			ctx.fillStyle = bar.x + bar.width / 2 <= width * playedFrac ? colors.played : colors.rest;
			ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
		}
	}

	if (markers !== undefined) {
		markers.forEach((marker, index) => {
			const x = markerX(marker.frac, width);
			const hot = hoverMarker === index;

			// Hairline through the waveform, faint so it doesn't fight the bars
			ctx.fillStyle = colors.marker;
			ctx.globalAlpha = hot ? 0.9 : 0.3;
			ctx.fillRect(x - 0.5, 2, 1, height - 4);

			// Notch on the top edge: a small downward-pointing tab, recognisable at a glance
			ctx.globalAlpha = hot ? 1 : 0.85;
			ctx.beginPath();
			ctx.moveTo(x - 2.5, 0);
			ctx.lineTo(x + 2.5, 0);
			ctx.lineTo(x, 4);
			ctx.closePath();
			ctx.fill();

			if (revealLabels || hot) {
				const label = marker.slot !== undefined ? String(marker.slot) : (marker.label ?? "").slice(0, 24);
				if (label !== "") {
					ctx.globalAlpha = 1;
					ctx.fillStyle = colors.marker;
					ctx.font = "9px JetBrains Mono, ui-monospace, monospace";
					ctx.textBaseline = "top";
					const labelWidth = ctx.measureText(label).width;
					const lx = Math.min(width - labelWidth - 4, Math.max(4, x + 5));
					ctx.fillText(label, lx, 1);
				}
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

	// Playhead: one hairline at the played edge.
	if (playedFrac > 0 && playedFrac < 1) {
		ctx.fillStyle = colors.played;
		ctx.fillRect(Math.round(width * playedFrac), 0, 1, height);
	}
}
