import type { PlaybackInfo } from "@luna/lib";
import { fetchMediaItemStream } from "@luna/lib.native";

/**
 * Fetch a track's decrypted audio bytes in the native process. Pass a LOW quality
 * PlaybackInfo: the waveform only needs the shape, and LOW is a few MB rather than tens.
 */
export const fetchTrackBytes = async (playbackInfo: PlaybackInfo): Promise<Uint8Array> => {
	const stream = await fetchMediaItemStream(playbackInfo);
	const chunks: Uint8Array[] = [];
	for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
	return new Uint8Array(Buffer.concat(chunks));
};
