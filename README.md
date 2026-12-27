# Waveform Seekbar

TIDAL, with the song's shape under your fingers.

A real loudness waveform in the player bar, ten hot cues and unlimited markers you can drop,
move, label and search, and a crate of every track you have marked, sorted, filtered and
synced to your TIDAL playlists. Built as a TidaLuna plugin for the TIDAL desktop app.

## Highlights

- **See the music**: TIDAL's plain seek bar becomes the track's own waveform, drawn in
  TIDAL's accent colour so you can read a drop, a break or an intro before you hear it.
  Waveforms are computed once in the background and cached, so second plays are instant.
- **Hot cues, one key away**: ten per track on the number row. Press a digit to jump, add a
  modifier to set it, never overwrite by accident, and undo any edit with `Cmd`/`Ctrl`+`Z`.
- **Markers and labels**: press `M` to drop a marker at the moment that matters, give it a
  name like `intro`, `drop` or `break`, drag it to the exact spot, and step through every
  cue and marker with `Alt`+arrows.
- **Share a track at a cue or marker**: right from TIDAL's own track menu (next to
  `Copy link` and `Copy embed code`) or from the Marked tracks page, copy a link that
  carries the track's cues, markers and labels. It is chat-friendly and opens a small page
  with the artwork, title, artist and each mark clickable; on macOS it hands off to the
  TIDAL app at that marker, with the shared marks loaded. Existing local marks are left
  alone.
- **The Marked tracks crate**: every track you have marked, with key (Camelot and musical),
  BPM, genre, dates, tags and its cue/marker chips. Click a chip to jump straight to that
  mark. Sort it, search it, colour-coded by key and tempo.
- **Filter and saved views**: filters like `label:drop`, `key:8A`, `bpm:85-110`,
  `compat:8A` for harmonic neighbours, `duration:>3:00`, `has:cues`, with autocomplete as
  you type. Save any filter and sort as a view chip, or pin tracks to a view by hand.
- **Promote markers to hot cues** in one click, filling the lowest free slots in time order.
- **TIDAL playlists that follow you**: make a playlist from your selection or a view, or link
  a playlist so every track you mark is added automatically and stays in sync.
- **Take it anywhere**: export a cue set as JSON, M3U, chapter text, Rekordbox XML or a single
  `.zip`; import a cue-set JSON back; back up and restore all marks, metadata, tags, views and
  settings in one file.
- **Made for long sessions**: wheel zoom up to 50x for precise cue placement, drag or nudge
  marks by 10 or 100 ms, and the layout adapts to the footer, the compact mini player and the
  Now Playing page. Clear or regenerate the cached waveforms from the Data menu whenever you
  want. Turning **Show waveform** off stops everything and gives TIDAL back its own bar.

## Install

In TIDAL with TidaLuna installed: Luna Settings, Plugin Store, Install from URL, and paste

```
https://github.com/vesahc/tidaluna-toolkit/releases/latest/download/store.json
```

or add that URL as a store. The `latest` form keeps the plugin updating as new releases ship.

## Keys

| Keys | Action |
|---|---|
| `1`-`9`, `0` (slot 10) | Jump to that slot's hot cue |
| `Cmd`+digit (macOS) / `Ctrl`+digit (Win/Linux) | Set the slot at the playhead |
| `Cmd`/`Ctrl`+`Shift`+digit | Clear that hot cue |
| `Cmd`/`Ctrl`+`Shift`+`M` | Delete the marker nearest the playhead |
| `Cmd`/`Ctrl`+`Shift`+`Backspace` | Clear all markers on the track |
| `Cmd`/`Ctrl`+`Shift`+`C` | Clear all hot cues on the track |
| `Cmd`/`Ctrl`+`Shift`+`A` | Clear all hot cues and markers |
| `Cmd`/`Ctrl`+`Shift`+`R` | Recompute the current track's waveform |
| `Cmd`+`Z` / `Ctrl`+`Z` | Undo the last marker or hot cue edit |
| `M` | Add a marker at the playhead |
| `W` | Reset the waveform zoom |
| `Alt`+`←` / `Alt`+`→` | Previous / next marker or cue |
| `Alt`+`Shift`+`←` / `→` | Nudge the nearest mark 10 ms |
| `Cmd`/`Ctrl`+`Alt`+`Shift`+`←` / `→` | Nudge the nearest mark 100 ms |
| `Esc` | Leave the zoomed waveform |

Jump, set and prev/next can be rebound in Luna Settings.

## Settings

Luna Settings, Plugins, Waveform Seekbar:

- **Show waveform**: off restores TIDAL's own seek bar and stops all waveform work.
- **Cue and marker hotkeys**: on/off for every shortcut.
- **Colours**: power ramp (light cyan to deep teal), TidaLuna accent, or monochrome.
- **Time labels**: below, above, or beside the waveform.
- **Marker numbers**: below or above the waveform, laid out so labels never collide.
- **Lift playback controls**: clear the rail with a little breathing room, or leave TIDAL's
  layout untouched.
- **Extra lift above the rail**: how much taller the waveform gets when TIDAL's footer is too
  short for it.
- **Lift right-side controls** and **Extend seekbar left**: use the empty space in Now Playing
  for a wider rail.
- **Marked tracks page**: show or hide the tab and its menu entry.
- **Wheel zoom**: on/off for zooming with the wheel or trackpad over the rail.

## How it works

The interesting internals (data shapes, storage, layout maths, the native stream reader and
development commands) are in [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Licence

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](LICENSE)

MITNC-1.1 for this repo's code, see `LICENSE`: MIT-style terms for everyone except
Excluded Parties, AI labs that train or commission a general-purpose model on public
work and then either restrict public research while keeping their own models
unrestricted, or gate frontier access to an invitation-only or vetted group. The rule
is conduct-based, not a named company, and rights return 30 days after the conduct
stops. Source-available, not OSI Open Source.
Design credits in `THIRD_PARTY_NOTICES.md`.
