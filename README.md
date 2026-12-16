# Waveform Seekbar (TidaLuna plugin)

Replaces TIDAL's plain seek bar with the track's own loudness shape, drawn where TIDAL's
bar sits, and adds **markers** and **cue points** per track.

- **Waveform rail** — 2 px bars, mirrored about the centre, played part in TIDAL's accent
  colour. The loudness is read from a LOW-quality copy of the track in the background and
  cached per track ID, so second plays are instant. Falls back to a hairline when a track
  has no waveform (video, decode failure).
- **Cue slots** — ten per track, one per number key.
- **Markers and cues on the rail** — each cue slot and labelled marker draws a faint 1 px
  hairline through the waveform and a small notch on the top edge; the nearest one
  brightens under the pointer, and while hovering or dragging the rail shows slot numbers
  and labels beside the notches. Right-click a notch (or cue) to remove it.
- **Click/drag to seek** — the rail moves its fill while dragging and fires a single
  `PlayState.seek` on release. Right-click a marker to delete it.

## Keys

| Keys | Action |
|---|---|
| `1`–`9`, `0` (slot 10) | Jump to that slot's cue (no-op when empty) |
| `Cmd`+digit (macOS) / `Ctrl`+digit (Win/Linux) | Set the slot at the playhead |
| `Shift`+`Backspace`+digit | Clear that slot |
| `M` | Add a marker at the playhead |
| `Alt`+`←` / `Alt`+`→`, or `[` / `]` | Jump to the previous / next marker or cue (wraps around) |

Jump, set and prev/next are registered through `@luna/lib`'s `Shortcut`, so they can be
rebound in Luna Settings. The delete chord cannot be expressed there (its normaliser
allows modifiers plus one key only), so it is handled by the plugin's own listener and
will not appear in the rebinding list. The prev/next defaults avoid `Shift`+arrows
because `@foukapik/PlayerKeyScroller` (the skip-10-seconds plugin) owns those; if you use
it, set its `changeBy` to the skip size you want.

## Storage

Two entries in Luna's plugin storage (`@luna/pluginStorage` IndexedDB), keyed by TIDAL
track ID:

- `WaveformSeekbar.marks` — `{ tracks: { [trackId]: { slots: (number|null)[10], markers: { time, label? }[] } } }`
- `WaveformSeekbar.peaks` — `{ tracks: { [trackId]: <base64 of 600 quantised buckets> } }` (LRU-capped at 3000 tracks)

Cues and markers live only on this machine/profile; they survive TIDAL updates and
plugin reinstalls, not clearing TIDAL's site data. Export/import is on the roadmap.

## Development

Requires Node and pnpm. A TidaLuna checkout is pulled in as the `luna` devDependency, which
also provides `luna/buildPlugins`.

```sh
pnpm install
pnpm build        # dist/WaveformSeekbar.mjs + .json
pnpm watch        # rebuilds and serves dist on http://127.0.0.1:3000 for the [DEV] store
pnpm test         # node --test on the pure modules (no dependencies needed)
pnpm typecheck
```

`pnpm test` uses Node's own TypeScript type stripping, so it runs without installing
anything; `pnpm typecheck` needs the devDependencies.

## Status / known caveats

- **Scaffold**: the pure modules (peaks, cues, keys, rail geometry) are covered by tests;
  the TIDAL-side wiring (DOM anchor, IPC, native fetch) has not been exercised inside
  TIDAL yet. The first thing to verify is `#progressBar` and its track ancestor in the
  current TIDAL build's DevTools — if the anchor moved, only `trackRect()`/`layoutRail()`
  need touching, not the rest.
- **No ffmpeg dependency**: the native side only fetches decrypted stream bytes
  (`fetchMediaItemStream` on a `LOW` `PlaybackInfo`); decoding to 8 kHz mono happens in
  the renderer with `OfflineAudioContext`.
- **Network permissions**: newer Luna builds prompt for plugin network hosts; the
  stream fetch goes through `@luna/lib.native`, so the prompt may appear on first play.
- Store-facing: publish under the `vesahc` account as releases with `store.json`; this
  repo's `dist/` layout matches what `luna/buildPlugins` writes for a store.

## Licence

MIT for this repo's code — see `LICENSE`. Design credits in `THIRD_PARTY_NOTICES.md`
(Waves for the analysis/rail design, `@jxnxsdev/audiovisualiser` for the in-player
plugin patterns).
