import { DECODE_RATE, PEAK_BUCKETS, peakBuckets } from "./peaks";

/**
 * Decode a track's audio (any Chromium-supported container/codec) to 8 kHz mono and
 * return its loudness buckets. Decoding happens in the renderer's WebAudio, so there is
 * no ffmpeg dependency: the native side only hands over the bytes.
 */
export async function peaksFromAudio(audio: ArrayBuffer, n: number = PEAK_BUCKETS): Promise<number[]> {
	if (typeof OfflineAudioContext === "undefined") throw new Error("OfflineAudioContext unavailable");
	// The context's sampleRate is the resample target of decodeAudioData; one output
	// channel downmixes stereo to mono for us.
	const ctx = new OfflineAudioContext(1, 1, DECODE_RATE);
	const buffer = await ctx.decodeAudioData(audio);
	return peakBuckets(buffer.getChannelData(0), n);
}
