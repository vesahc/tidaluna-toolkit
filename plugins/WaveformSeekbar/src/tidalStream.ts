import type { PlaybackInfo } from "@luna/lib";
import { createDecipheriv, type Decipheriv } from "crypto";

/**
 * Direct reads of TIDAL's audio CDN for the waveform.
 *
 * Luna's own audio stream (`fetchMediaItemStream`) passes through its shared audio cache, which
 * serves the playing track at the highest priority and breaks any lower-priority fetch off as
 * soon as a higher one wants bytes. A background read of a LOW-quality copy there gets about one
 * chunk per HTTP request — tens of seconds for a track — and it starves playback in turn, so the
 * waveform reads the CDN itself instead.
 */

/** TIDAL's stream key material, the constant every TIDAL client carries (base64). */
export const TIDAL_STREAM_KEY = "UIlTTEMmmLfGowo/UC60x2H45W6MdGgTRfo/umg4754=";

export interface StreamPlan {
	/** URLs to read in order: one BTS stream, or a DASH track's init + media segments */
	urls: string[];
	/** Set when a BTS stream is AES-CTR encrypted */
	key?: { encryptionType: string; keyId: string };
}

const TIDAL_HOST = /(^|\.)tidal\.com$/;

/** Only TIDAL over https: the manifest comes from the renderer, nothing else may be fetched. */
export function assertTidalMediaUrl(url: string): string {
	const parsed = new URL(url);
	if (parsed.protocol !== "https:" || !TIDAL_HOST.test(parsed.hostname)) throw new Error(`Refusing audio url outside TIDAL: ${parsed.origin}`);
	return url;
}

/** Where the audio bytes of a track's playback info live, and how they are encrypted. */
export function streamPlan(info: PlaybackInfo): StreamPlan | undefined {
	if (info.manifestMimeType === "application/vnd.tidal.bts") {
		const { urls, encryptionType, keyId } = info.manifest;
		if (urls.length === 0) return undefined;
		return { urls, key: { encryptionType, keyId } };
	}
	if (info.manifestMimeType === "application/dash+xml") {
		const segments = info.manifest.tracks.audios[0]?.segments;
		if (segments === undefined || segments.length === 0) return undefined;
		return { urls: segments.map((segment) => segment.url) };
	}
	return undefined;
}

/**
 * Decipher for a TIDAL BTS stream, from its manifest's `encryptionType` and `keyId`.
 *
 * TIDAL's `keyId` holds a 16-byte IV followed by an AES-256-CBC-wrapped token; the token's first
 * 16 bytes are the AES-128-CTR key and the next 8 the counter's nonce (padded with 8 zero bytes).
 */
export function streamDecipher(encryptionType: string, keyId: string): Decipheriv | undefined {
	if (encryptionType === "NONE" || encryptionType === "") return undefined;
	if (encryptionType !== "OLD_AES") throw new Error(`Unsupported stream encryption ${encryptionType}`);

	const wrapped = Buffer.from(keyId, "base64");
	if (wrapped.length <= 16) throw new Error("Stream key id is too short");
	const unwrap = createDecipheriv("aes-256-cbc", Buffer.from(TIDAL_STREAM_KEY, "base64"), wrapped.subarray(0, 16));
	const token = Buffer.concat([unwrap.update(wrapped.subarray(16)), unwrap.final()]);
	if (token.length < 24) throw new Error("Stream key token is too short");
	const iv = Buffer.alloc(16);
	iv.set(token.subarray(16, 24), 0);
	return createDecipheriv("aes-128-ctr", token.subarray(0, 16), iv);
}

export interface StreamFetchOptions {
	/** Replaced in tests */
	fetch?: (url: string) => Promise<Response>;
	/** DASH segments fetched at once; the order of the segments is kept */
	concurrency?: number;
}

/** The decrypted audio bytes of a plan: one stream for BTS, the joined segments for DASH. */
export async function fetchStreamBytes(plan: StreamPlan, options: StreamFetchOptions = {}): Promise<Uint8Array> {
	const fetchUrl = options.fetch ?? ((url: string) => fetch(url));
	for (const url of plan.urls) assertTidalMediaUrl(url);

	const decipher = plan.key === undefined ? undefined : streamDecipher(plan.key.encryptionType, plan.key.keyId);
	if (decipher !== undefined) {
		// One continuous AES-CTR stream, so the bytes must pass the decipher in order
		const parts: Uint8Array[] = [];
		for (const url of plan.urls) {
			const out = new Uint8Array(decipher.update(await readUrl(url, fetchUrl)));
			if (out.length > 0) parts.push(out);
		}
		const tail = new Uint8Array(decipher.final());
		if (tail.length > 0) parts.push(tail);
		return concatBytes(parts);
	}

	if (plan.urls.length === 1) return readUrl(plan.urls[0]!, fetchUrl);

	const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, plan.urls.length));
	const parts = new Array<Uint8Array>(plan.urls.length);
	let next = 0;
	const worker = async (): Promise<void> => {
		while (next < plan.urls.length) {
			const index = next++;
			parts[index] = await readUrl(plan.urls[index]!, fetchUrl);
		}
	};
	await Promise.all(Array.from({ length: concurrency }, () => worker()));
	return concatBytes(parts);
}

async function readUrl(url: string, fetchUrl: (url: string) => Promise<Response>): Promise<Uint8Array> {
	let res: Response;
	try {
		res = await fetchUrl(url);
	} catch {
		// One retry for a dropped connection or connect timeout: a CDN blip shouldn't drop the track
		res = await fetchUrl(url);
	}
	if (!res.ok) throw new Error(`Audio fetch failed, HTTP ${res.status}`);
	return new Uint8Array(await res.arrayBuffer());
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
	let total = 0;
	for (const part of parts) total += part.length;
	const out = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}
