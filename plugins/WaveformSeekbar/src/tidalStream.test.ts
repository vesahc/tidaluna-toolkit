import assert from "node:assert/strict";
import { createCipheriv, randomBytes } from "node:crypto";
import { test } from "node:test";

import type { PlaybackInfo } from "@luna/lib";

import { TIDAL_STREAM_KEY, assertTidalMediaUrl, concatBytes, fetchStreamBytes, streamDecipher, streamPlan } from "./tidalStream.ts";

const AUDIO = "https://sp-ad-cf.audio.tidal.com/audio/12345";

/** A TIDAL-style keyId wrapping the given AES-128-CTR key and nonce. */
function wrapKey(key: Buffer, nonce: Buffer): string {
	const iv = randomBytes(16);
	const wrap = createCipheriv("aes-256-cbc", Buffer.from(TIDAL_STREAM_KEY, "base64"), iv);
	const token = Buffer.concat([wrap.update(Buffer.concat([key, nonce])), wrap.final()]);
	return Buffer.concat([iv, token]).toString("base64");
}

function encryptCtr(key: Buffer, nonce: Buffer, plain: Buffer): Buffer {
	const cipher = createCipheriv("aes-128-ctr", key, Buffer.concat([nonce, Buffer.alloc(8)]));
	return Buffer.concat([cipher.update(plain), cipher.final()]);
}

const bts = (manifest: Record<string, unknown>) =>
	({ manifestMimeType: "application/vnd.tidal.bts", manifest }) as unknown as PlaybackInfo;

test("assertTidalMediaUrl: only https TIDAL hosts", () => {
	assert.equal(assertTidalMediaUrl(AUDIO), AUDIO);
	assert.equal(assertTidalMediaUrl("https://tidal.com/x"), "https://tidal.com/x");
	assert.throws(() => assertTidalMediaUrl("http://sp-ad-cf.audio.tidal.com/x"), /outside TIDAL/);
	assert.throws(() => assertTidalMediaUrl("https://example.com/x"), /outside TIDAL/);
	assert.throws(() => assertTidalMediaUrl("https://audio.tidal.com.evil.test/x"), /outside TIDAL/);
});

test("streamPlan: BTS keeps its urls and key material", () => {
	const plan = streamPlan(bts({ urls: [AUDIO], encryptionType: "OLD_AES", keyId: "abc" }));
	assert.deepEqual(plan, { urls: [AUDIO], key: { encryptionType: "OLD_AES", keyId: "abc" } });
});

test("streamPlan: DASH joins the audio track's segments in order, unencrypted", () => {
	const info = {
		manifestMimeType: "application/dash+xml",
		manifest: { tracks: { audios: [{ segments: [{ url: `${AUDIO}/0` }, { url: `${AUDIO}/1` }] }] } },
	} as unknown as PlaybackInfo;
	assert.deepEqual(streamPlan(info), { urls: [`${AUDIO}/0`, `${AUDIO}/1`] });
});

test("streamPlan: unsupported manifests and empty urls fall back", () => {
	assert.equal(streamPlan(bts({ urls: [], encryptionType: "NONE", keyId: "" })), undefined);
	assert.equal(streamPlan({ manifestMimeType: "application/vnd.tidal.emu", manifest: { urls: [AUDIO] } } as unknown as PlaybackInfo), undefined);
});

test("streamDecipher: NONE is clear, unknown types are refused", () => {
	assert.equal(streamDecipher("NONE", ""), undefined);
	assert.throws(() => streamDecipher("WIDEVINE", "abc"), /Unsupported stream encryption/);
});

test("fetchStreamBytes: decrypts an OLD_AES BTS stream", async () => {
	const key = randomBytes(16);
	const nonce = randomBytes(8);
	const plain = randomBytes(4096);
	const ciphertext = encryptCtr(key, nonce, plain);
	const plan = { urls: [AUDIO], key: { encryptionType: "OLD_AES", keyId: wrapKey(key, nonce) } };
	const got = await fetchStreamBytes(plan, { fetch: async () => new Response(ciphertext) });
	assert.deepEqual(Buffer.from(got), plain);
});

test("fetchStreamBytes: a NONE BTS stream is read as is", async () => {
	const plain = randomBytes(1024);
	const plan = { urls: [AUDIO], key: { encryptionType: "NONE", keyId: "" } };
	const got = await fetchStreamBytes(plan, { fetch: async () => new Response(plain) });
	assert.deepEqual(Buffer.from(got), plain);
});

test("fetchStreamBytes: DASH segments keep their order and bound concurrency", async () => {
	const urls = Array.from({ length: 12 }, (_, i) => `${AUDIO}/${i}`);
	let inFlight = 0;
	let peak = 0;
	const fetchFake = async (url: string) => {
		inFlight++;
		peak = Math.max(peak, inFlight);
		const index = Number(url.split("/").pop());
		// Later segments answer first, so completion order is not segment order
		await new Promise((resolve) => setTimeout(resolve, (urls.length - index) * 2));
		inFlight--;
		return new Response(new Uint8Array([index, index + 1]));
	};
	const got = await fetchStreamBytes({ urls }, { fetch: fetchFake });
	assert.equal(got.length, urls.length * 2);
	for (let i = 0; i < urls.length; i++) {
		assert.equal(got[i * 2], i);
		assert.equal(got[i * 2 + 1], i + 1);
	}
	assert.ok(peak > 1, "segments were fetched one at a time");
	assert.ok(peak <= 4, `fetched ${peak} segments at once`);
});

test("fetchStreamBytes: refuses non-TIDAL urls and HTTP errors", async () => {
	await assert.rejects(fetchStreamBytes({ urls: ["https://example.com/a"] }, { fetch: async () => new Response("x") }), /outside TIDAL/);
	await assert.rejects(fetchStreamBytes({ urls: [AUDIO] }, { fetch: async () => new Response(null, { status: 403 }) }), /HTTP 403/);
});

test("fetchStreamBytes: retries once when the request itself fails", async () => {
	let calls = 0;
	const fetchFake = async () => {
		if (++calls === 1) throw new TypeError("fetch failed");
		return new Response(new Uint8Array([7, 8]));
	};
	const got = await fetchStreamBytes({ urls: [AUDIO] }, { fetch: fetchFake });
	assert.deepEqual([...got], [7, 8]);
	assert.equal(calls, 2);
});

test("concatBytes: joins parts", () => {
	assert.deepEqual([...concatBytes([new Uint8Array([1, 2]), new Uint8Array([3]), new Uint8Array([])])], [1, 2, 3]);
	assert.deepEqual([...concatBytes([])], []);
});
