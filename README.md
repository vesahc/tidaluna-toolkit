# Waveform Seekbar (TidaLuna plugin)

Replaces TIDAL's plain seek bar with the track's own loudness shape, and adds **markers**
and **hot cues** per track.

- **Waveform rail** — a 40 px band with a 14 px label strip (below the waveform by default,
  or above via **Marker numbers**; cue numbers and marker labels shift sideways when marks
  cluster or sit near a time label, so they never overlap), centred on TIDAL's
  seekbar row: TIDAL's own elapsed/remaining labels stay at the ends of the row and the
  waveform is drawn between them. Bars are 1 px with 1 px gaps, mirrored about the centre;
  the loudness shape is 1200 RMS buckets (~0.2 s each) so drum hits show. Colour is
  anchored on TidaLuna's accent `#31d8ff`: quiet bars are light pastel cyan, loud bars deep
  saturated teal-cyan (lighter for low power, darker for high power, as in DJ displays);
  unplayed bars use the same colour at 45% alpha so playback visibly fills the rail in.
  The loudness is read from a LOW-quality copy of the track in the background and cached
  per track ID, so second plays are instant. Falls back to a hairline when a track has no
  waveform (video, decode failure). TIDAL's track line and fill are hidden while the rail
  shows, the playback controls row is lifted just enough to clear the rail, and everything
  is restored when the plugin unloads. In the Now Playing view **Lift right-side controls**
  additionally lifts the right-side controls (thumb feedback, queue, sound output, volume,
  compact mode, quality badge) level with the playback buttons and extends the waveform
  rail into the freed space, and **Extend seekbar left** starts the rail at the right edge of
  the track info block to fill the gap left of the playback row; the widened rail draws its own
  times at the ends. In the compact / now-playing
  view (and the responsive
  Now Playing page TIDAL switches to at narrow widths) the rail sits between the track title
  row (and its heart button) and the playback buttons, nudging the playback
  row down a few pixels when **Lift playback controls** is on; there the rail draws its own
  elapsed/remaining times at the band ends in place of TIDAL's stock progress row.
- **Hot cues** — ten per track, one per number key. Setting a cue never overwrites an
  occupied slot: clear it first (`Cmd`/`Ctrl`+`Shift`+digit) to move it. Hot cues can carry a
  label too (double-click the cue's notch on the rail, or edit it on the Marked tracks page);
  labels show on hover on the rail, ride along through export, and survive promoting markers.
- **Markers and cues on the rail** — each hot cue and marker draws a faint 1 px hairline
  through the waveform and a small notch on the top edge. Hot cues show their slot number
  in the label strip below the waveform; markers dropped with `M` show a running badge
  `M1`, `M2`, … in time order; a marker's own label shows on hover. The nearest notch
  brightens under the pointer. Right-click a notch (or cue) to remove it.
- **Edit marks** — drag a notch to move its marker or hot cue (the label strip shows the
  time while dragging; nothing is saved until you drop it). Double-click a hot cue or marker to
  rename its label (Enter saves, Escape cancels, empty clears it; existing labels are suggested
  via autocomplete). Marker and cue labels are searchable on the Marked tracks page with `label:` (and
  plain text). `Cmd`/`Ctrl` + `Z`
  undoes a move, rename or nudge like any other edit.
- **Marked tracks page** — Luna Settings has a **Marked tracks** tab (also reachable from the
  profile menu, which opens straight to it) listing every track with markers or hot cues on
  this machine: artist above track title, genre pill inline with the title, key (Camelot + musical
  name, e.g. `8A · Am`) and BPM beside the duration on the right, release date and date added, plus the cue/marker times as
  chips (`1 · 0:42`, `M1 · 1:05`). Click a track to play it, or a chip to play and jump to
  that mark. Hot cue and marker chips have a label half (or show a small `✎` on hover when
  unlabelled): click it to rename inline on the page (Enter/blur saves, Escape cancels, empty
  clears; existing labels autocomplete) — no need to hit the notch on the rail; rename on the
  rail still works too.
  Right-click a row → `Promote N markers to hot cues` turns the earliest markers
  into hot cues in the lowest free slots (never overwriting an occupied slot; a marker's label
  moves to its new hot cue; markers that
  don't fit stay markers; undoable with `Cmd`/`Ctrl`+`Z`). Sort by title, artist, recently edited, date added, date published, BPM, key,
  duration or most marks, with an arrow button to flip ascending/descending. Filter with free text or tokens (`tag:drums` prefix as you type, `label:drop` on cue or marker labels, `artist:name`, `title:text`, `id:`, `genre:funk`,
  `key:8A`, `key:7A-9A` Camelot range, `compat:8A` harmonic neighbours, `bpm:85-110` or `bpm:>=100`, `duration:120-300` or `duration:>3:00`, `has:cues|markers|tags|label|key|bpm|genre|published`, `added:2026-12`, `updated:>=2026-01`, `published:2019..2024`); typing a field token shows as-you-type value suggestions from the marked tracks (`tag:ba` → `tag:bass`).
  Right-click a row to play it, find compatible keys, pin it to a view, or clear its hot
  cues, markers or both (undoable with `Cmd`/`Ctrl`+`Z`). Key is colour-coded per Camelot wheel position (B brighter than A) and
  BPM runs blue → green → orange as tempo rises. Add comma-separated manual tags per track
  with the `+ tag` button (typing suggests existing tags); tags are filterable with `tag:`.
  The **Refresh metadata** button re-reads key, BPM, genre and dates for every marked
  track. The list updates as marks change.
- **Saved views** — filter/sort the list, then `+ Save current view` (name it) to store the
  filter + sort + direction as a chip in the Views bar. Clicking a chip re-applies it live,
  so a view is dynamic: tracks matching its filter appear as they are marked or edited;
  `×` on a chip deletes it. Right-click a row → `Add to view ▸` submenu to pin/unpin a track
  in a saved view even when it doesn't match that view's filter (pinned rows show a small
  `pinned` badge). Views live in `WaveformSeekbar.views` on this machine.
- **Remove tracks** — tick rows and click `Remove tracks…` in the selection bar (or
  right-click a row → `Remove track…`) to drop them from the marked tracks list after a
  confirmation dialog: their hot cues, markers, labels, tags and cached metadata are deleted
  from this machine, saved views keep their filters but lose pins to those tracks. Not
  undoable; the waveform cache entry is left for the LRU.
- **TIDAL playlists** — tick rows to select tracks and use `Playlist from selection…`, click
  `Playlist from view…` to take every track currently shown, or right-click a row →
  `Add to playlist…`. The dialog creates a new unlisted playlist with those tracks in list
  order or appends them to one of your existing playlists.
- **Linked playlist** — `Linked playlist…` on the action bar (after `Playlist from view…`)
  keeps a TIDAL playlist in sync with all marked tracks, or with the saved view that is
  active when you open the dialog. Creating one defaults the name to `Marked Tracks` (or the
  view's name) and reuses an existing playlist with that name instead of duplicating it.
  Any track that gets a marker, hot cue or loop is added; the playlist is read fresh before
  every add so tracks already in it are skipped (linking an old playlist never re-adds or
  removes tracks unless you turn on the removal switch). Options per link: remove tracks
  from the playlist when they leave the scope (off for existing playlists, on for playlists
  the link creates), add new tracks to the top instead of the end, and move a track that is
  already in the playlist to the top/end when it is marked so its date added updates (off by
  default). Rows show a badge with each linked playlist that contains them and a dashed
  `not in <playlist>` badge when a track
  in the scope is missing (before the next sync or after a rejected add). The canvas dialog
  has `Sync now` to reconcile immediately and `Unlink…` to stop syncing, with choices to keep the
  playlist, remove the linked (scope) tracks from it, or delete the playlist on TIDAL; the status line reports added/removed tracks and any TIDAL rejected
  (unavailable). Linked views show a small cyan dot next to their chip; deleting a view
  unlinks its playlist, and `Backup data…` / `Restore backup…` include the linked-playlist
  targets.
- **Export cue sets** — `Export view…` (every track currently shown), `Export all…` (every
  marked track on this machine, in the current sort order, ignoring filter and saved view),
  `Export selection…` (ticked rows) or right-click a row → `Export cue set…` opens a dialog
  showing the track titles and the formats it can save:
  - **All formats (.zip)** — a single archive holding the JSON, M3U, chapter text and
    Rekordbox XML files below (stored/uncompressed; opens in Finder, `unzip`, etc.).
  - **Cue set JSON** — the canonical document: track id, title/artist, duration, BPM, Camelot
    and musical key, genre, tags, release date, hot cues as a slot → seconds map (plus
    `hotCueLabels` for labelled cues, omitted when none), and markers as `{ time, label? }` in time order (`format: "tidaluna-cue-set"`, `version: 1`).
  - **M3U playlist** — `#EXTM3U` + `#EXTINF:<seconds>,<artist> - <title>` entries linking to
    `https://tidal.com/browse/track/<id>`, in list order.
  - **Chapter markers (text)** — one `# Title — Artist` section per track followed by
    `m:ss Label` lines sorted by time (`Cue 3` for hot cues, the label or `M2` for markers; a
    hot cue wins when a marker sits on the same spot).
  - **Rekordbox XML** — `DJ_PLAYLISTS` 1.0.0 collection with `POSITION_MARK` cues and a
    playlist in list order: hot cue slots 1–8 map to hot cues A–H (`Num` 0–7), slots 9–10
    and markers become memory cues (`Num="-1"`). Cue positions only — no audio `Location`,
    since the audio lives on TIDAL.
  Files are named `cue-set-track-<id>-<date>.<ext>` for one track or
  `cue-set-<n>-tracks-<date>.<ext>` for a list.
- **Import cue sets** — `Import cue set…` in the Marked tracks action bar reads a cue-set
  JSON file (the canonical format above). For every track in the file its hot cues and
  markers replace the local ones (labels included); metadata only fills fields that are
  missing locally and tags are unioned (existing tags survive). Unknown format/version is
  refused with a message; invalid tracks are skipped and reported. The status line shows
  `N new, M updated, K unchanged, J skipped`; imported edits are not pushed onto the undo stack.
- **Data backup** — `Backup data…` saves one `waveform-seekbar-backup-YYYY-MM-DD.json`
  containing every track's marks (`slots`, `markers`, `slotLabels`), cached metadata/tags,
  saved views and the plugin settings (waveform peaks are derived and excluded).
  `Restore backup…` reads such a file: backup entries replace local marks/metadata for those
  track ids, merge views by id (same id replaced, new ones appended) and re-apply the saved
  settings; tracks and views that only exist locally are kept. Status line reports
  `N replaced, M added tracks, K views merged`.
- **Waveform cache maintenance** — in the `Data ▾` menu, `Clear waveform cache…` shows how
  many waveforms are cached (unmarked vs marked) and lets you clear either the unmarked
  tracks' entries or all of them, with a confirmation dialog. `Regenerate waveforms…` shows
  the counts and offers three scopes: `Regenerate missing` (marked tracks with no cached
  waveform yet — just computes them), `Regenerate marked` (drops and recomputes every
  marked track) and `Regenerate all cached` (drops and recomputes every cached waveform,
  marked and unmarked). Runs go one track at a time with a `processed / total` counter and a
  `Cancel` button (stops after the current track; need **Show waveform** on). The cache
  holds up to 3000 tracks and evicts the oldest unmarked entries first — a track with hot
  cues or markers is never evicted to make room.
- **A-B loop** — press `L` to drop a marker at the playhead as the loop start, then press
  `L` again at the end point: that drops a second marker and loops the stretch between the
  two. A mark already under the playhead is reused instead of duplicated, and the two
  markers stay as ordinary markers (editable, exportable, filtered by `label:`); the looped
  stretch is tinted on the rail. `Shift+L` stops the loop and keeps the markers; moving or
  deleting a boundary mark, jumping outside the stretch, changing track or turning Show
  waveform off also ends it. Pressing `L` while a loop is running starts a new loop (drops a
  new start marker). **Saved loops** — every loop started with `L` is stored on the track
  (in `WaveformSeekbar.marks`, so it rides along in backup/restore). They appear as `↻
  m:ss–m:ss` chips on the Marked tracks page: click one to play the track into that loop,
  `×` removes the saved loop (its markers stay). On the playing track, `Alt/Option+L` cycles
  through its saved loops (wrapping), seeking to each loop's start. The jump is a seek from
  the plugin, so expect a short gap at the loop point rather than a gapless sampler loop.
- **Click/drag to seek** — drag across the rail (or the gaps between controls) to scrubs
  the fill and fires a single `PlayState.seek` on release.
- **Wheel zoom** — scroll the wheel over the rail to zoom around the pointer (up to 50×
  the whole track); horizontal trackpad scroll or Shift+wheel pans while zoomed, and `Esc`
  or `W` returns to the whole track. While zoomed and playing the playhead is followed
  until you zoom or pan by hand — after that the view stays where you put it until you
  seek, jump, or change track. Cues placed while zoomed land at the stored 1200-bucket
  resolution (~0.2 s per bucket on a
  four-minute track), so the zoom helps placement, not the underlying analysis detail.
  Turn **Wheel zoom** off in the settings to ignore scrolling over the rail and keep the full track.

## Install

In TIDAL with TidaLuna installed: Luna Settings → Plugin Store → Install from URL, and paste

```
https://github.com/vesahc/tidaluna-toolkit/releases/latest/download/store.json
```

or add that URL as a store. Luna derives the plugin's update URL from the store URL, so the
`latest` form keeps the install updating as new releases ship; a version-pinned
`releases/download/vX.Y.Z/store.json` URL freezes the plugin at that release.

## Keys

| Keys | Action |
|---|---|
| `1`–`9`, `0` (slot 10) | Jump to that slot's hot cue (no-op when empty) |
| `Cmd`+digit (macOS) / `Ctrl`+digit (Win/Linux) | Set the slot at the playhead |
| `Cmd`/`Ctrl`+`Shift`+digit | Clear that hot cue |
| `Cmd`/`Ctrl`+`Shift`+`M` | Delete the marker nearest the playhead |
| `Cmd`/`Ctrl`+`Shift`+`Backspace` | Clear all markers on the track (hot cues stay) |
| `Cmd`/`Ctrl`+`Shift`+`C` | Clear all hot cues on the track (markers stay) |
| `Cmd`/`Ctrl`+`Shift`+`A` | Clear all hot cues and markers on the track |
| `Cmd`/`Ctrl`+`Shift`+`R` | Recompute the current track's waveform (drops its cached peaks first) |
| `Cmd`+`Z` / `Ctrl`+`Z` | Undo the last marker or hot cue edit |
| `M` | Add a marker at the playhead |
| `W` | Reset the waveform zoom (show the whole track) |
| `L` | Drop the loop start marker; press again to drop the end marker and loop |
| `Shift+L` | Stop the A-B loop (its markers stay) |
| `Alt`+`L` | Cycle the current track's saved loops (seeks to each loop's start) |
| `Alt`+`←` / `Alt`+`→` | Jump to the previous / next marker or cue (wraps around) |
| `Alt`+`Shift`+`←` / `→` | Nudge the nearest mark (within 2 s of the playhead) 10 ms earlier / later |
| `Cmd`/`Ctrl`+`Alt`+`Shift`+`←` / `→` | Nudge the nearest mark 100 ms earlier / later |
| `Esc` | Leave the zoomed waveform (whole track) |

Jump, set and prev/next are registered through `@luna/lib`'s `Shortcut`, so they can be
rebound in Luna Settings. Clearing a single hot cue slot (`Cmd`/`Ctrl`+`Shift`+digit) is matched on `event.code` by the
plugin's own listener because Shift+digit changes `event.key` on many layouts, so it does
not appear in the rebinding list. The prev/next defaults avoid `Shift`+arrows
because `@foukapik/PlayerKeyScroller` (the skip-10-seconds plugin) owns those; if you use
it, set its `changeBy` to the skip size you want. `[`/`]` were dropped as defaults because
on Latin American layouts the brackets are AltGr combinations and land in TIDAL's search
field instead.

## Settings

Luna Settings → Plugins → Waveform Seekbar:

- **Show waveform** — off restores TIDAL's own seekbar and layout and stops background waveform fetches and decoding.
- **Cue and marker hotkeys** — on/off for every shortcut below.
- **Colours** — power ramp (light cyan → dark teal), TidaLuna accent `#31d8ff`, or monochrome.
- **Time labels** — where the elapsed and remaining times sit: below the waveform (default), above it, or beside it on the left and right (reserving 48 px gutters, so an extended rail narrows to make room; rails narrower than 480 px such as the compact mini player fall back to below so the waveform doesn't shrink). Marker numbers in the same band move aside around them, so nothing overlaps.
- **Marker numbers** — where cue numbers and marker labels are drawn: below the waveform (default) or above it. Labels are laid out without colliding: a label whose mark sits on a time label, the band edge or another mark takes the nearest free slot instead of stacking; the hovered mark's label is placed first.
- **Lift playback controls** — move TIDAL's playback buttons up to clear the rail with a little extra breathing room (off keeps TIDAL's layout untouched).
- **Extra lift above the rail** — how much taller the waveform gets when TIDAL's footer is too short for it: just clear the rail, or +4 (default) / +8 / +12 / +16 px. TIDAL's stock 88 px footer cannot fit the 40 px playback row and a 54 px rail (40 + 54 > 88), so for any non-zero setting the plugin grows the footer into its own stack — 2 px, buttons, 6 px, waveform + label band, 2 px — with the waveform 44 / 48 / 52 / 56 px tall (stock footer 108 / 112 / 116 / 120 px), the rail sitting 6 px under the lifted buttons and the buttons 2 px under the footer top; the rail draws its own elapsed/remaining times at the band ends. The same inset is added to the bottom of the main content, and everything is restored on unload or when lifting is turned off. A footer already made tall enough by other plugins (e.g. genre/date rows) is left at its natural height; the same tight stack applies inside it and its spare height is split evenly between the top and bottom margins. With **Lift playback controls** on and **Extra lift** at "just clear the rail", TIDAL's footer is left completely untouched.
- **Lift right-side controls** — in the Now Playing view, lift the right-side controls (thumb feedback, queue, sound output, volume, compact mode, quality badge) level with the playback buttons and extend the waveform rail into the freed space (off keeps TIDAL's placement and seekbar width).
- **Extend seekbar left** — in the Now Playing view, start the waveform rail at the right edge of the track info block so it fills the empty space left of the playback controls (off keeps TIDAL's seekbar width on the left).
- **Marked tracks page** — off hides the Marked tracks tab and its profile-menu entry and pauses background metadata lookups for the page; marks, metadata, tags and saved views stay in storage and come back when re-enabled.
- **Wheel zoom** — on/off for wheel/trackpad zoom over the rail; off ignores scrolling over the rail and keeps the whole track in view.

## Storage

Four entries in Luna's plugin storage (`@luna/pluginStorage` IndexedDB); marks, meta and
peaks are keyed by TIDAL track ID, views are a list:

- `WaveformSeekbar.marks` — `{ tracks: { [trackId]: { slots: (number|null)[10], markers: { time, label? }[], slotLabels?: (string|null)[10], loops?: { start, end }[] } } }` (`slotLabels` only present while some hot cue has a label; `loops` only while the track has saved A-B loops)
- `WaveformSeekbar.meta` — `{ tracks: { [trackId]: { title?, artist?, duration?, key?, keyScale?, bpm?, genre?, publishedAt?, addedAt?, updatedAt?, resolvedAt?, tags? } } }`, cached for the Marked tracks list when marks are saved; key/BPM from TIDAL's track payload, genre from TIDAL's OpenAPI v2 `genres` relationship (falling back to the album genre). Entries without `resolvedAt` are resolved lazily from TIDAL.
- `WaveformSeekbar.views` — `{ views: { id, name, query, sort, direction, pinned? }[] }` (saved dynamic views for the Marked tracks page; `pinned` holds track ids pinned into a view)
- `WaveformSeekbar.peaks.v2` — `{ tracks: { [trackId]: <base64 of 1200 quantised buckets> }, order: string[] }` (capped at 3000 tracks; `order` is oldest-first and the trimmer skips tracks that have marks)

Cues and markers live only on this machine/profile; they survive TIDAL updates and
plugin reinstalls, not clearing TIDAL's site data. Export is in the Marked tracks page
(JSON, M3U, chapters, Rekordbox XML, ZIP), cue sets can be imported back from JSON, and a full
marks/metadata/views/settings backup can be saved and restored from the Marked tracks page.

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
  are still TIDAL internal ids: `#footerPlayer` and `#progressBar` (plus its wider parent
  when the element is just the fill, in `trackRect()`). If a TIDAL update moves them,
  only that function needs touching.
- **No ffmpeg dependency**: the native side reads the `LOW` copy straight from TIDAL's CDN
  (the manifest's BTS url, decrypting `OLD_AES` with Node's crypto, or a DASH track's
  segments fetched a few at a time), and decoding to 8 kHz mono happens in the renderer with
  `OfflineAudioContext`. It does not go through `fetchMediaItemStream`/Luna's shared audio
  cache: that cache serves the playing track at top priority and cuts off lower-priority
  fetches at every chunk, which made a track's background read take ~30 s and starved
  playback. `fetchMediaItemStream` stays as a fallback for manifests the direct reader does
  not handle.
- **Network permissions**: newer Luna builds prompt for plugin network hosts; the
  stream fetch goes through `@luna/lib.native`, so the prompt may appear on first play.
- Store-facing: publish under the `vesahc` account as releases with `store.json`; this
  repo's `dist/` layout matches what `luna/buildPlugins` writes for a store.

## Licence

MITNC-1.0 for this repo's code, see `LICENSE`: MIT-style terms for everyone except
Anthropic, PBC, which gets no rights at all. Source-available, not OSI Open Source.
Design credits in `THIRD_PARTY_NOTICES.md` (Waves for the analysis/rail design,
`@jxnxsdev/audiovisualiser` for the in-player plugin patterns).
