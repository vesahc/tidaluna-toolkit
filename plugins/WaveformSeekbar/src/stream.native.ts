import type { PlaybackInfo } from "@luna/lib";
import { fetchMediaItemStream } from "@luna/lib.native";

import { fetchStreamBytes, streamPlan } from "./tidalStream";

/** Read the audio through Luna's shared audio cache: kept as a fallback for streams we can't read directly. */
const fetchViaCache = async (playbackInfo: PlaybackInfo): Promise<Uint8Array> => {
	const stream = await fetchMediaItemStream(playbackInfo);
	const chunks: Uint8Array[] = [];
	for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
	return new Uint8Array(Buffer.concat(chunks));
};

/**
 * Fetch a track's decrypted audio bytes in the native process. Pass a LOW quality
 * PlaybackInfo: the waveform only needs the shape, and LOW is a few MB rather than tens.
 *
 * Reads straight from TIDAL's CDN (see tidalStream.ts for why not through fetchMediaItemStream).
 */
export const fetchTrackBytes = async (playbackInfo: PlaybackInfo): Promise<Uint8Array> => {
	const plan = streamPlan(playbackInfo);
	if (plan !== undefined) {
		try {
			return await fetchStreamBytes(plan);
		} catch (err) {
			console.warn("[WaveformSeekbar] Direct audio fetch failed, falling back to Luna's audio stream", err);
		}
	}
	return fetchViaCache(playbackInfo);
};
