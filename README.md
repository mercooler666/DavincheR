<div align="center">

# DavincheR

**One button. A full edit. Right inside DaVinci Resolve.**

Speed ramps, beat-synced cuts, film looks and the **Symbiote edit**, without a trip to After Effects.

[**Download ZIP**](https://github.com/mercooler666/DavincheR/archive/refs/heads/main.zip) · [Install](#install-windows) · [Releases](https://github.com/mercooler666/DavincheR/releases)

<img src="docs/demo.gif" width="720" alt="A Symbiote card edit built by DavincheR from racing footage">

*Built by the Symbiote button from two gameplay clips. No keyframes, no masks drawn by hand.*

</div>

## 🩸 Symbiote edit

Drop one clip or several on a timeline, press **SYMBIOTE**, get a new timeline. Two styles:

**Symbiote card** (default): one card per shot, cut to the beat.
- the subject **cut out automatically** by Resolve's Depth Map and turned into a black and white halftone with a white glow
- black backdrop with glossy red blood, specks and a glowing red edge
- your **skill icon**, the ability name with a glitch, and a description that types itself
- shot length, slow motion, glow, glitch and dot size on sliders; blood and picture stay off the text

**Red comic**: a calm black and white opening, then red, black and white ink with huge titles behind the subject.

**Whole video or one shot.** "Apply to" takes the whole timeline, only the clip under the playhead, or a stretch from the playhead. For one shot you get a copy of your timeline with the effect on new tracks over that shot; the rest of the video and its sound stay.

**Tune it:** pulse type, strength and beat rate; animation speed; cut distance, edge softness and how much background stays; threshold, glow and glow radius.

Write the cards in the panel: name on the first line, description under it, an empty line between cards. Your own timeline is never changed. Every text is an ordinary **Text+** clip you can rewrite in the Inspector, and every layer sits on its own named track.

<img src="docs/styles.jpg" width="100%" alt="Four frames of the Symbiote edit">

<img src="docs/symbiote.jpg" width="100%" alt="The Symbiote tab with live preview and settings">

## 🎨 Live looks

13 styles (Realism for game footage, Transformers, Matrix, John Wick, Avengers, Interstellar, Tarantino, two VHS, three black and whites, Teal and Orange), all playing on **your** shot. Drag the line across the picture to compare before and after. Nothing changes until **Apply**.

<img src="docs/color.jpg" width="100%" alt="Color tab with a before and after line and live style tiles">

## ⚡ Speed, shake, transitions

CapCut-style speed curves, zoom and shake presets, 12 transitions. Hover a tile to see it move on your own frame.

<img src="docs/speed.jpg" width="100%" alt="Speed tab with curve editor, effects and transitions">

## Everything inside

| Tab | What it does |
| --- | --- |
| **Speed** | Speed curve with a playhead and points, presets, zoom and shake, transitions |
| **Auto Edit** | Picks moments from your footage and cuts them to the beat |
| **Beats** | Frequency analysis, beat markers, flash + shake and speed ramps on hits |
| **Motion Blur, Depth** | Fine sliders, optional live apply, before / after frame preview for Motion Blur. RSMB and REZup need the RevisionFX plugins |
| **Color** | Live film looks, PowerGrade from a reference picture or frame |
| **Enhancer** | Before / after preview of the frame; DLSS 5 NR through [Visual Enhancer](https://github.com/Merserk/dlss5-visual-enhancer) (installed separately, NVIDIA GPU) |
| **Symbiote** | The one-button graphic edit |

## Install (Windows)

You need **DaVinci Resolve Studio** (the free version does not load Workflow Integration panels). Tested on Resolve Studio 21.1.1.

1. [Download the ZIP](https://github.com/mercooler666/DavincheR/archive/refs/heads/main.zip) and unpack it.
2. Close DaVinci. In PowerShell, from the unpacked folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
```

If it says "access denied", run PowerShell as administrator.

3. Open DaVinci: **Workspace → Workflow Integrations → DavincheR**.

To remove it, run the same command with `-Uninstall`.

**Mac:** `sudo sh install.sh` (not tested on a Mac).

## Updating

When a new version is out, **Update now** appears in the panel header. The **auto** box updates on opening. Then close and reopen the panel; restart Resolve if effects or transitions changed.

The updater downloads and runs code from this repository. If you do not want that, leave the box off.

## Good to know

- The Symbiote cut-out follows what is **closest to the camera**. A car, aircraft or person in front works best. With nothing close, the footage stays as a faint print, or turn "cut out the subject" off.
- Rendering a Symbiote edit is slow because of Depth Map: in tests it took from under half a second to several seconds per frame.
- The Symbiote preview in the panel is approximate; the real cut-out is made in Resolve.

- Shots can be slowed down but not sped up: there are no spare frames to take from.
- Each Symbiote build keeps its background frames in `Videos\SpeedFX\symbiote_*`; deleting them breaks that edit.

## 1.15.0

New **Symbiote** tab with two styles, for the whole timeline or a single shot. Frame preview on the Motion Blur tab; wheel zoom on the large previews; the Enhancer and Motion Blur previews fill the window with settings on the right. Before / Split / After modes and a draggable line on the Symbiote, Color and Enhancer previews. The Enhancer tab shows the frame before and after DLSS or any of its effects. Animated hover previews for Zoom & shake and Transitions. Optional live apply for Motion Blur and Depth. Fixed: removing one effect could disconnect effects added after it.

## 1.14.0

Live looks on the Color tab, a window that scales (Color fits one screen), finer motion blur with shutter buttons.

Older versions: see [Releases](https://github.com/mercooler666/DavincheR/releases).

## License

Free to download and use, including commercial work. Modifying and redistributing are not allowed: see [LICENSE](LICENSE).

Not affiliated with Blackmagic Design, NVIDIA, RevisionFX or the author of Visual Enhancer.
