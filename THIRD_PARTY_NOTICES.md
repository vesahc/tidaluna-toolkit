# Third-party notices

This plugin borrows its design from other projects. No source code was copied from
them; the behaviour was reimplemented in TypeScript from their published descriptions
and interfaces, and their authors are credited here.

## Waves

- **Project:** Waves — a native desktop TIDAL download client with a waveform seekbar
  (<https://github.com/iamprivacy/Waves>, <https://getwaves.dev>), AGPL-3.0.
- **What it inspired:** the loudness analysis and the rail's look. Decode to 8 kHz mono,
  RMS per bucket, 600 buckets normalised to the loudest (loudness, not peak, because a
  loud master is a brickwall block); column shaping on a dB scale with a 10th-percentile
  floor and a rank blend; 2 px bars with 1 px gaps mirrored about the centre; drag with
  one seek on release; hairline fallback when there is no waveform.

## @jxnxsdev/luna-plugins — @jxnxsdev/audiovisualiser

- **Project:** <https://github.com/jxnxsdev/luna-plugins>, Apache-2.0.
- **What it inspired:** the TidaLuna plugin-side pattern for an in-player custom UI —
  mounting into `#footerPlayer`, taking live playback position from the
  `client.playback.playersignal` IPC event (`signal === "media.currenttime"`), caching
  analysis per track ID, and pre-analysing on `MediaItem.onMediaTransition`. The decode
  path is different: this plugin decodes in the renderer with WebAudio instead of
  shelling out to ffmpeg.

## TidaLuna

- **Project:** <https://github.com/Inrixia/TidaLuna>, MS-PL — the plugin API used here
  (`@luna/core`, `@luna/lib`, `@luna/lib.native`).

## TIDAL

TIDAL is a trademark of its owner. This project is independent and not affiliated with,
endorsed by or sponsored by TIDAL.
