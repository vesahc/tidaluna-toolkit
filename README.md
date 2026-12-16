# Waveform Seekbar (TidaLuna plugin)

Replaces TIDAL's plain seek bar with the track's own loudness shape, and adds **markers**
and **cue points** per track.

- **Waveform rail** — a backdrop across the centre controls cluster (seek bar and playback
  buttons), drawn behind TIDAL's controls so they stay clickable. Bars are 2 px with 1 px
  gaps, mirrored about the centre, and coloured by the track's loudness at that point:
  played bars run cyan → violet → hot magenta and brighten as they get louder, unplayed
  bars carry the same hue muted. The loudness is read from a LOW-quality copy of the track
  in the background and cached per track ID, so second plays are instant. Falls back to a
  hairline when a track has no waveform (video, decode failure).
- **Cue slots** — ten per track, one per number key. Setting a cue never overwrites an
  occupied slot: clear it first (`Shift`+`Backspace`+digit) to move it.
- **Markers and cues on the rail** — each cue slot and labelled marker draws a faint 1 px
  hairline through the waveform and a small notch on the top edge; slot numbers are always
  drawn beside the notch, marker labels on hover. The nearest notch brightens under the
  pointer. Right-click a notch (or cue) to remove it.
- **Click/drag to seek** — drag across the rail (or the gaps between controls) to scrubs
  the fill and fires a single `PlayState.seek` on release.

## Keys

| Keys | Action |
|---|---|
| `1`–`9`, `0` (slot 10) | Jump to that slot's cue (no-op when empty) |
| `Cmd`+digit (macOS) / `Ctrl`+digit (Win/Linux) | Set the slot at the playhead |
| `Shift`+`Backspace`+digit | Clear that slot |
| `M` | Add a marker at the playhead |
| `Alt`+`←` / `Alt`+`→` | Jump to the previous / next marker or cue (wraps around) |

Jump, set and prev/next are registered through `@luna/lib`'s `Shortcut`, so they can be
rebound in Luna Settings. The delete chord cannot be expressed there (its normaliser
allows modifiers plus one key only), so it is handled by the plugin's own listener and
will not appear in the rebinding list. The prev/next defaults avoid `Shift`+arrows
because `@foukapik/PlayerKeyScroller` (the skip-10-seconds plugin) owns those; if you use
it, set its `changeBy` to the skip size you want. `[`/`]` were dropped as defaults because
on Latin American layouts the brackets are AltGr combinations and land in TIDAL's search
field instead.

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

- **Scaffold**: the pure modules (peaks, cues, keys, rail geometry, power colours) are
  covered by tests; the TIDAL-side layout is verified in the client but the DOM anchors
  are still TIDAL internal ids: `#footerPlayer`, `#progressBar`, and the widest ancestor
  of `#progressBar` narrower than the footer (`controlsHost()`). If a TIDAL update moves
  them, only that function needs touching.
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
