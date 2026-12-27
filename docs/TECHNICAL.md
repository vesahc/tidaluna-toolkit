# Technical details

Internals for Waveform Seekbar. The user-facing feature list is in the [README](../README.md).

## Share links

- `Copy share link` builds `https://vesahc.github.io/tidaluna-toolkit/share/?d=<base64url JSON>`.
  The payload carries the track id, the first cue or marker time, the track's hot cues,
  markers and labels, and optional title, artist and TIDAL album cover id (UUID). One track
  fits in the URL with no server. The decoder accepts this HTTPS form and the direct
  `tidaLuna://waveform-seekbar/share?d=...` deep link.
- The static page in `docs/share/` (GitHub Pages, branch `main`, folder `/docs`) decodes the
  payload, shows cover/title/artist and the cue and marker list, then hands
  `tidaLuna://waveform-seekbar/share?d=...` to the OS. Each mark row links with an extra
  `&at=<seconds>` parameter, which overrides the start point.
- The plugin listens with `ipcRenderer.onOpenUrl` (`@luna/lib`'s `ipc.ts`; there is no
  top-level `onOpenUrl` export) and ignores routes other than host `waveform-seekbar`, path
  `/share`. On a valid link it plays the track at the start point and stores the shared marks
  only when the track has no marks on this machine; existing local marks are kept.
- Decoder guard rails: scheme/host/path check, `v === 1`, track id `[A-Za-z0-9]+`, slots
  1..10, non-negative finite times, labels trimmed to 32 characters, title/artist capped at
  120, cover id must be a 36-char UUID, link length capped at 4096.
- In TIDAL's own track menu the item is a clone of the `Copy link` row (icon span and label
  span are separate), with the icon swapped for a waveform SVG and the row inserted between
  `Copy link` and `Copy embed code`. The menu's z-index is lifted to `2147483001` above the
  rail canvas (`2147483000`) so it is neither drawn under the rail nor blocked from clicks.
- Known gaps (tracked in #82): per-track `og:` previews in chats need a dynamic endpoint
  (GitHub Pages is static); a short-link worker could also shorten the URL; embedding
  other-services links needs an Odesli API key or TIDAL's own share resolution
  (`song.link` has coverage gaps and its public API now requires a key).

## Waveform rail and layout

- The rail is a 40 px band with a 14 px label strip (below the waveform by default, or above
  via **Marker numbers**; cue numbers and marker labels shift sideways when marks cluster or
  sit near a time label, so they never overlap), centred on TIDAL's seekbar row: TIDAL's own
  elapsed/remaining labels stay at the ends of the row and the waveform is drawn between
  them. Bars are 1 px with 1 px gaps, mirrored about the centre; the loudness shape is 1200
  RMS buckets (~0.2 s each) so drum hits show. Colour is anchored on TidaLuna's accent
  `#31d8ff`: quiet bars are light pastel cyan, loud bars deep saturated teal-cyan; unplayed
  bars use the same colour at 45% alpha so playback visibly fills the rail in. TIDAL's track
  line and fill are hidden while the rail shows, the playback controls row is lifted just
  enough to clear the rail, and everything is restored when the plugin unloads. Falls back to
  a hairline when a track has no waveform (video, decode failure).
- In the Now Playing view **Lift right-side controls** lifts the right-side controls (thumb
  feedback, queue, sound output, volume, compact mode, quality badge) level with the playback
  buttons and extends the waveform rail into the freed space; **Extend seekbar left** starts
  the rail at the right edge of the track info block. The widened rail draws its own times
  at the ends.
- In the compact / now-playing view (and the responsive Now Playing page TIDAL switches to at
  narrow widths) the rail sits between the track title row (and its heart button) and the
  playback buttons, nudging the playback row down a few pixels when **Lift playback
  controls** is on; there the rail draws its own elapsed/remaining times at the band ends in
  place of TIDAL's stock progress row.
- **Time labels**: below the waveform (default), above it, or beside it on the left and
  right (reserving 48 px gutters, so an extended rail narrows to make room; rails narrower
  than 480 px such as the compact mini player fall back to below so the waveform doesn't
  shrink). Marker numbers in the same band move aside around them.
- **Marker numbers**: labels are laid out without colliding: a label whose mark sits on a
  time label, the band edge or another mark takes the nearest free slot instead of stacking;
  the hovered mark's label is placed first.
- **Extra lift above the rail**: TIDAL's stock 88 px footer cannot fit the 40 px playback row
  and a 54 px rail (40 + 54 > 88), so for any non-zero setting the plugin grows the footer
  into its own stack: 2 px, buttons, 6 px, waveform + label band, 2 px, with the waveform
  44 / 48 / 52 / 56 px tall (stock footer 108 / 112 / 116 / 120 px), the rail sitting 6 px
  under the lifted buttons and the buttons 2 px under the footer top. The same inset is
  added to the bottom of the main content, and everything is restored on unload or when
  lifting is turned off. A footer already made tall enough by other plugins (e.g.
  genre/date rows) is left at its natural height; the same tight stack applies inside it and
  its spare height is split evenly between the top and bottom margins. With **Lift playback
  controls** on and **Extra lift** at "just clear the rail", TIDAL's footer is left completely
  untouched.
- DOM anchors are TIDAL internal ids: `#footerPlayer` and `#progressBar` (plus its wider
  parent when the element is just the fill, in `trackRect()`). If a TIDAL update moves them,
  only that function needs touching.

## Keys and shortcuts

Jump, set and prev/next are registered through `@luna/lib`'s `Shortcut`, so they can be
rebound in Luna Settings. Clearing a single hot cue slot (`Cmd`/`Ctrl`+`Shift`+digit) is
matched on `event.code` by the plugin's own listener because Shift+digit changes `event.key`
on many layouts, so it does not appear in the rebinding list. The prev/next defaults avoid
`Shift`+arrows because `@foukapik/PlayerKeyScroller` (the skip-10-seconds plugin) owns those;
if you use it, set its `changeBy` to the skip size you want. `[`/`]` were dropped as defaults
because on Latin American layouts the brackets are AltGr combinations and land in TIDAL's
search field instead.

## Export, import and backup formats

- **Cue set JSON**: track id, title/artist, duration, BPM, Camelot and musical key, genre,
  tags, release date, hot cues as a slot to seconds map (plus `hotCueLabels` for labelled
  cues, omitted when none), and markers as `{ time, label? }` in time order
  (`format: "tidaluna-cue-set"`, `version: 1`).
- **M3U playlist**: `#EXTM3U` + `#EXTINF:<seconds>,<artist> - <title>` entries linking to
  `https://tidal.com/browse/track/<id>`, in list order.
- **Chapter markers (text)**: one `# Title — Artist` section per track followed by
  `m:ss Label` lines sorted by time (`Cue 3` for hot cues, the label or `M2` for markers; a
  hot cue wins when a marker sits on the same spot).
- **Rekordbox XML**: `DJ_PLAYLISTS` 1.0.0 collection with `POSITION_MARK` cues and a playlist
  in list order: hot cue slots 1-8 map to hot cues A-H (`Num` 0-7), slots 9-10 and markers
  become memory cues (`Num="-1"`). Cue positions only, no audio `Location`.
- **All formats (.zip)**: one stored archive holding the four files above.
- Files are named `cue-set-track-<id>-<date>.<ext>` for one track or
  `cue-set-<n>-tracks-<date>.<ext>` for a list.
- **Import**: for every track in a cue-set JSON file its hot cues and markers replace the
  local ones (labels included); metadata only fills fields that are missing locally and tags
  are unioned (existing tags survive). Unknown format/version is refused; invalid tracks are
  skipped and reported; status shows `N new, M updated, K unchanged, J skipped`; imported
  edits are not pushed onto the undo stack.
- **Backup**: `waveform-seekbar-backup-YYYY-MM-DD.json` holds every track's marks (`slots`,
  `markers`, `slotLabels`), cached metadata/tags, saved views and plugin settings (waveform
  peaks are excluded). Restore replaces marks/metadata for the backed-up track ids, merges
  views by id (same id replaced, new ones appended), re-applies settings, and keeps
  local-only tracks and views.

## Waveform cache maintenance

In the `Data` menu, `Clear waveform cache…` shows how many waveforms are cached (unmarked vs
marked) and clears either the unmarked entries or all of them after confirmation.
`Regenerate waveforms…` offers `Regenerate missing`, `Regenerate marked` and `Regenerate all
cached`, one track at a time with a `processed / total` counter and a `Cancel` button. The
cache holds up to 3000 tracks and evicts the oldest unmarked entries first; a track with hot
cues or markers is never evicted to make room.

## Zoom

Wheel/trackpad scroll over the rail zooms around the pointer (up to 50x the whole track);
horizontal trackpad scroll or Shift+wheel pans while zoomed; `Esc` or `W` returns to the
whole track. While zoomed and playing the playhead is followed until you zoom or pan by
hand. Cues placed while zoomed land at the stored 1200-bucket resolution (~0.2 s per bucket
on a four-minute track), so the zoom helps placement, not the underlying analysis detail.

## Storage

Four entries in Luna's plugin storage (`@luna/pluginStorage` IndexedDB); marks, meta and
peaks are keyed by TIDAL track ID, views are a list:

- `WaveformSeekbar.marks`: `{ tracks: { [trackId]: { slots: (number|null)[10], markers: { time, label? }[], slotLabels?: (string|null)[10], cover? } } }` (`slotLabels` only present while some hot cue has a label)
- `WaveformSeekbar.meta`: `{ tracks: { [trackId]: { title?, artist?, duration?, key?, keyScale?, bpm?, genre?, publishedAt?, cover?, addedAt?, updatedAt?, resolvedAt?, tags? } } }`, cached for the Marked tracks list when marks are saved; key/BPM from TIDAL's track payload, genre from TIDAL's OpenAPI v2 `genres` relationship (falling back to the album genre), cover from the track's `album.cover`. Entries without `resolvedAt` are resolved lazily from TIDAL.
- `WaveformSeekbar.views`: `{ views: { id, name, query, sort, direction, pinned? }[] }` (saved dynamic views; `pinned` holds track ids pinned into a view)
- `WaveformSeekbar.peaks.v2`: `{ tracks: { [trackId]: <base64 of 1200 quantised buckets> }, order: string[] }` (capped at 3000 tracks; `order` is oldest-first and the trimmer skips tracks that have marks)

Cues and markers live only on this machine/profile; they survive TIDAL updates and plugin
reinstalls, not clearing TIDAL's site data.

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
  covered by tests; the TIDAL-side layout is verified in the client but the DOM anchors are
  still TIDAL internal ids (see above).
- **No ffmpeg dependency**: the native side reads the `LOW` copy straight from TIDAL's CDN
  (the manifest's BTS url, decrypting `OLD_AES` with Node's crypto, or a DASH track's
  segments fetched a few at a time), and decoding to 8 kHz mono happens in the renderer with
  `OfflineAudioContext`. It does not go through `fetchMediaItemStream`/Luna's shared audio
  cache: that cache serves the playing track at top priority and cuts off lower-priority
  fetches at every chunk, which made a track's background read take ~30 s and starved
  playback. `fetchMediaItemStream` stays as a fallback for manifests the direct reader does
  not handle.
- **Network permissions**: newer Luna builds prompt for plugin network hosts; the stream
  fetch goes through `@luna/lib.native`, so the prompt may appear on first play.
- Store-facing: publish under the `vesahc` account as releases with `store.json`; this
  repo's `dist/` layout matches what `luna/buildPlugins` writes for a store.

## Credits

Design credits in `THIRD_PARTY_NOTICES.md` (Waves for the analysis/rail design,
`@jxnxsdev/audiovisualiser` for the in-player plugin patterns).
