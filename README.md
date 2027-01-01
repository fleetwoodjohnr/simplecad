# SimpleCAD

Parametric CAD for mechanical design and functional 3D printing, on Linux, Windows and macOS.

**Easy by default. Powerful when needed.** The viewport is the application: tools appear when they are relevant,
and every dimension accepts an expression as readily as a number.

## What it does

| Area | |
|---|---|
| **Make** | Boxes, cylinders and the other basic shapes without sketching; sketches with constraints for extrude, revolve, sweep and loft; 3D text; construction planes, axes and points; an accessory rail (Picatinny or Weaver) and slide-switch knob caps and guards that fit themselves to an imported switch's lever, with saved profiles for any shape |
| **Change** | Click and drag to move or turn, with magnets that land flush and the distance there to retype; drag text across its face; push and pull faces; fillet, chamfer, shell, draft; split, combine, mirror, pattern, scale; face textures and vents; colour and opacity for each part; rename parts; replace a section |
| **Place** | Stack & Place and Align open on the best fit between two parts and step through the others: a shaft in its hole, parts that touch, faces that match; Arrange in rows, grids, circles and other patterns |
| **Join** | Pegs, snaps, tabs, dovetails, screws or a thread offered as soon as two parts meet; lids, caps, bases and plugs made to fit the part you click; simple, counterbored, countersunk and threaded holes; printable threads with their matching nuts and bolts; clip joints, sliding rails and hinges |
| **Check** | A section view through the parts; each part's exact size and position, typed to change them; measure points, edges, faces and bodies (axis-to-axis hole distance, the distance between parallel faces, angles, radius); print checks; fit and clearance calibration; thread test gauges |
| **Files** | `.scad3` projects with full editable history. Imports STEP, B-Rep, IGES, STL, OBJ, 3MF, glTF and OpenSCAD (needs OpenSCAD installed). Exports STEP, STL, OBJ and 3MF; sends to your slicer |
| **Keeps your work** | Autosave and crash recovery; the geometry engine runs in its own process, so a failed operation does not take the window with it |

What changed in each version: [CHANGELOG.md](CHANGELOG.md).

![The window: tools down the left, a chosen face's bar beside it, and the part's exact size, the parts and History on the right](docs/shots/selection_bar.png)

## Your first part

![The start screen: new, open, import and the projects opened last](docs/shots/start.png)

1. **Start.** Choose a new project, open one, or import a model.
2. **Add a shape.** Open **Shape**, pick a box, cylinder or another shape, and set its size. Sizes take
   expressions such as `12mm` or `width / 2`. No sketch is needed.

   ![The Shape gallery](docs/shots/shapes.png)

3. **Change it.** Click a face or edge and use the bar beside it: push or pull, round or bevel, add a hole.
   Drag the arrows to move a part, or type the distance. Every tool shows its result before it is made: press Enter,
   click empty space or start another tool to keep it, or Escape to drop it.
4. **Check it.** Use **Measure** and **Section view**, then **Print check** before printing.
5. **Keep it.** `Ctrl+S` saves a `.scad3` project with its whole editable history.
6. **Print it.** **Export…** writes STEP, STL, OBJ or 3MF, or use **Send to slicer**.

Double-click a part to change how it was made. `Ctrl+Z` undoes, `Ctrl+K` searches every command and `?` lists
the keyboard shortcuts.

## Parts that fit each other

- **A lid, cap, base or plug.** Click the rim of an open box, a flat top, an underside or a hole, and choose the piece
  on the bar. It appears in place with your printer's clearance, and follows the part when that one changes size.

  ![A lid for an open box, pulled apart to show the lip that goes inside](docs/shots/lid.png)

- **Stack and join.** Choose two parts and press `S`. The best fit shows at once, and **Next fit** steps through the
  others. Where the parts meet, point at a joint under **Join with** to see it on both. Placing and joining are one Undo.

  ![Stack & Place: the fit it suggests, and the joints offered where the parts meet](docs/shots/stack_guides.png)

- **A matching thread.** Click a threaded shaft or hole, then **Matching Part** for the nut or bolt that goes with it.

## Drawer organizers

![The Drawer Organizer: the plan from above, the parts in 3D, and the chosen part's settings](docs/shots/organizer.png)

1. Choose **Drawer organizer** on the start screen, or **Create → More → Drawer Organizer**, and type the drawer's inside
   width, depth and height.
2. Pick **Exact fit** to use the whole drawer, or **Gridfinity** for 42 mm bins and a baseplate.
3. Add things from the menus over the plan, or fill the drawer with a grid of bins. Batteries stand up if the drawer closes over them, and lie down if not.
4. Drag a part to move it, or a side to resize it. Its panel has the exact size, compartments, scoop, finger notch, label
   and pocket clearance. **Grow** takes up the free room around it.
5. **Create** makes each bin its own part. Double-click one to open the plan again.

Pockets are 0.6 mm wider than what goes in them. Print one holder first and change **Pocket clearance** if yours come out
tight. Baseplates bigger than the print bed come in pieces; the bed's size is under **Walls and gaps**.

## Architectural shapes

Open **Shape → Architectural** for an ornate picture frame, two corner appliqués, repeating straight molding
and two Ionic pillars. Choose **Solid** view to see the carvings. Double-click a part to adjust its dimensions.

For a frame, enter the photo size or pick a preset under **Profile**. Swap width and height for landscape.
The default 4 × 6 inch frame measures 159.6 × 210.4 mm overall. The opening hides 3 mm of each photo edge.
The pocket on the back allows 0.25 mm per side. Set its depth for the glass, picture and backing together.
The frame is one piece. Check its outside dimensions against your print bed before slicing.

![Six architectural shapes in the Shape gallery](docs/shots/architecture.png)

## Requirements

64-bit Linux (glibc 2.35 or newer), Windows 10 or 11, or macOS 13 or newer, with working WebGL. There are no ARM
builds for Linux or Windows. Release builds need nothing else.

## Install and run

### Install from a release

Download the file for your system from the
[latest release](https://github.com/fleetwoodjohnr/simplecad/releases/latest)
(`<version>` below is the release number, e.g. `0.3.0`). All builds are 64-bit
x86, plus Apple silicon on macOS.

| System | File | Install |
|---|---|---|
| **Linux, any distribution** (glibc 2.35+: Ubuntu 22.04, Debian 12, Fedora 36 or newer) | `SimpleCAD-<version>-linux-x86_64.AppImage` | `chmod +x SimpleCAD-*.AppImage` then run it. Nothing is installed; it updates itself |
| **Debian, Ubuntu, Mint** | `SimpleCAD-<version>-linux-x86_64.deb` | `sudo apt install ./SimpleCAD-*.deb` |
| **Fedora, RHEL, openSUSE** | `SimpleCAD-<version>-linux-x86_64.rpm` | `sudo dnf install ./SimpleCAD-*.rpm` (openSUSE: `sudo zypper install ./SimpleCAD-*.rpm`) |
| **Windows 10 / 11** | `SimpleCAD-<version>-windows-x86_64-setup.exe` | Run it. It installs for your user only and needs no administrator |
| **macOS 13+, Apple silicon** | `SimpleCAD-<version>-macos-arm64.dmg` | Open it and drag SimpleCAD to Applications |
| **macOS 13+, Intel** | `SimpleCAD-<version>-macos-x86_64.dmg` | Open it and drag SimpleCAD to Applications |

The .deb and .rpm put SimpleCAD in `/opt/simplecad` and `simplecad` on your
`PATH`, with a menu entry. Updates come through your package manager.

**First launch on Windows and macOS.** Neither build is code-signed by
Microsoft or Apple yet:
- **Windows:** SmartScreen says it protected your PC. Choose **More info → Run
  anyway**.
- **macOS:** the first open is refused. Go to **System Settings → Privacy &
  Security** and choose **Open Anyway**. Right-click → Open no longer does this
  on macOS 15. You can also clear the flag in a terminal:
  `xattr -dr com.apple.quarantine /Applications/SimpleCAD.app`.

Updates are signed by the project either way.

**Updates.** SimpleCAD looks for a new release once a day and offers to install it and restart.
The AppImage and the Windows and macOS builds update in place; the .deb and .rpm update through your
package manager. **File → Check for updates** checks now, and Settings → Updates turns the check off.

**Flatpak.** The release carries `simplecad-bundle-x86_64.tar.gz` for a local
Flatpak build:

```bash
git clone https://github.com/fleetwoodjohnr/simplecad && cd simplecad
mkdir -p build && cp ~/Downloads/simplecad-bundle-x86_64.tar.gz build/
flatpak-builder --user --install --install-deps-from=flathub build-flatpak \
    packaging/flatpak/io.github.fleetwoodjohnr.SimpleCAD.yml
flatpak run io.github.fleetwoodjohnr.SimpleCAD
```

**Checking a download (optional).** `SHA256SUMS` in the release lists every
file's checksum. Run this in the folder you downloaded to:

```bash
sha256sum -c SHA256SUMS --ignore-missing     # macOS: shasum -a 256 -c SHA256SUMS --ignore-missing
```


## Interaction

Click what you want to change, then drag it or pick a tool from the bar beside
it. Every tool is also on the rail down the left, grouped as Create, Modify,
Arrange, Combine and Inspect, with the rest of each group under its More button.
A tool's settings open at the top of the inspector on the right; the button
beside Section view in the top bar hides the inspector for a bigger view. A
dimmed tool's tooltip says what it needs. Press ? for every keyboard shortcut.

While a tool is open, the bar under the model says what is shown. **Apart** pulls the pieces away from each other,
**X-ray** shows inside them, and **Apply** and **Cancel** finish.

![Three parts chosen: the bar leads with Arrange, and the inspector gives their size together](docs/shots/context_bar.png)
![An edge rounded by dragging its handle, the radius beside it](docs/shots/fillet_drag.png)
![Subtract: the cutter see-through red, the panel naming both parts](docs/shots/combine_roles.png)
![Text on a face, dragged by its letters, with its distances from the left and the bottom](docs/shots/text.png)
![Command search: "glue" finds Join](docs/shots/search.png)
![Align in the inspector: picture buttons for each side and spacing](docs/shots/align.png)
![Section view: a switch guard cut through, moved with the slider in the view's corner or the handle on the cut](docs/shots/section.png)
![Connect: one gallery of joints, each with a picture and a sentence](docs/shots/connect.png)
![Settings > Controls: every shortcut and mouse button, recorded by pressing it, with clashes named](docs/shots/controls.png)
![Measure: the distance between two round sides' axes, from the exact shapes](docs/shots/measure.png)

| | |
|---|---|
| Turn the view | Left-drag anywhere |
| Pan / zoom | Middle-drag (or Shift + left-drag) / wheel |
| Select a part | Left-click it: its face and the part are chosen, and the bar beside it offers what fits |
| Add or take away a part | Shift-, Ctrl- or Cmd-click it |
| Select several | Right-drag a box, anywhere. Left to right takes what it surrounds, right to left what it touches; Shift adds |
| Select all | `Ctrl+A`, or right-click empty space → Select all |
| Clear the selection | Click empty space |
| Your own keys and mouse | Settings → Controls: press Change, then the keys or mouse button; clashes are named; Reset puts one or all back; a set of controls is saved as a file and read back |
| A part in a group | A click takes the group; double-click to reach inside for the one part |
| Change how a part was made | Double-click it: the settings of the step that made it open (or right-click it → Edit) |
| Right-click | A part, a face, a row in Bodies or a step in History: what can be done to it (on a part of a several-part selection, to all of them; on empty space, Select all, Clear and Fit). Shift+F10 or the Menu key from the keyboard |
| Move or turn a part | Drag one of the arrows or rings already on it; letting go is one step. Several chosen parts move together. A move catches flush on other parts' edges, middles, corners and centres and says what it met; a turn holds at each step. Shift drags freely, Ctrl finely |
| An exact move or turn | Type the number while dragging, or open Move / Rotate from the bar |
| Lock a drag to one axis / plane | While dragging, X / Y / Z, or Shift + X / Y / Z |
| Push / pull a face | Drag its handle (snaps to 0.25 mm; Shift for free, Ctrl for 0.05 mm), or type the distance in the bar |
| Push / pull by a step | Up / Down: 0.25 mm a press. Left / Right (and Ctrl + Up / Down) move the part |
| Round or bevel an edge | The edge under the pointer lights up. Click it (Shift-click for more), choose Round or Bevel on the bar, then drag the handle or type the size and press Enter |
| Split a part | Split on the bar, then drag the plane through it; the readout shows both halves |
| Subtract, join, intersect | Click the part, Shift-click the other, then Subtract (or Join, Intersect). The kept part is tinted, the cutters drawn see-through red (green to join, blue to intersect), and the panel says which is which; Swap turns it round, and a click on another part adds it |
| Thread a shaft into a hole | Click the shaft, Shift-click the hole on the other part, then Thread together. Matching Part on the bar threads a round face or drills a threaded hole that fits the thread |
| Line parts up | Choose two or more parts (Ctrl-click), then Align (`A`). It opens on the smallest move that lines them up; point at any button to preview it and click to apply: left, centre, right and the rest along X, Y and Z, or spaced out evenly or by a set gap. Line up with all of them, or with the first or last chosen |
| Stack parts | Choose both parts, then Stack & Place (`S`): the best fit shows, and Next fit steps through the others. Or choose one and click the face it goes on. Adjust has the side, the place and the gaps. Drag the part on that face (it catches flush and centred), with its distances from the face's edges shown. Join with adds the joint in the same Undo |
| Measure | With nothing selected, Measure snaps to corners, centres and midpoints: click two points for the distance and ΔX, ΔY, ΔZ |
| Arrange parts | Right-drag a box round them, Arrange, then click the face or the plate they go on |
| Join two parts | Choose both (Ctrl-click) or click a face on each, then Connect and pick a joint: clips, hooks, pegs, rails, screws, hinges or a thread. Where the parts touch, the faces are found for you; both show see-through while you set it up. Drag the dots to move clips, pegs, screws or hooks, or click the distances on the model (From left, From bottom) and type them; green fits, orange is thin, red won't fit |
| Make a lid, cap, base or plug | Click the rim, the flat top, the underside or the hole it is for, then Lid, Cap, Base or Plug on the bar. Fit, thickness and how far it goes in are in its panel |
| Put text on a face | Click the face, Text (`T`), type. Drag the letters to place them (they catch on the middle and the edges; Shift drags freely), and use the handles to turn and size them. Arrow keys nudge |
| Tools | Each opens as a short panel and previews as you type. More… holds the rest of its settings. Enter, a click on empty space or another tool applies it; Esc cancels |
| Keys for tools | `S` Stack & Place, `A` Align, `J` Join, `M` Move, `R` Rotate, `H` Hole, `T` Text, and `Shift+R` for the last tool again |
| Every other tool | The ⋯ on the bar, or command search (`Ctrl+K`, or the search button). It also knows other words: "glue" finds Join, "hollow" finds Shell |
| Undo / redo | `Ctrl+Z` / `Ctrl+Shift+Z` |
| Updates | SimpleCAD looks for a new release by itself once a day and offers to install it and restart (Settings → Updates turns that off; File → Check for updates any time) |
| Fit the view | `F` |
| New / Open / Save / Save As / Import | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` / `Ctrl+I` |
| Delete | `Delete` or `Backspace` |
| Copy, cut, paste, duplicate | `Ctrl+C`, `Ctrl+X`, `Ctrl+V`, `Ctrl+D`, or right-click a part. A paste is a new part with its own History, beside the others, in this project or another |

On a Mac, Cmd stands for Ctrl.

Hold an arrow to repeat; release it and pause to finish one undoable edit.
Escape cancels pending steps.

Dimension fields take expressions: `12`, `12mm`, `0.5in`, `wall`, `width / 2`,
`hole + 0.4mm`.

## Troubleshooting

- **Windows or macOS refuses to open it.** The builds are not signed; see [Install from a release](#install-from-a-release).
- **The 3D view fails or stays blank.** Update your graphics driver. In a virtual machine or over remote desktop,
  3D runs in software and may be slow or unavailable.
- **It closed before you saved.** Start it again; it offers the recovered work.
- **An update does not install.** Download the installer from the releases page and install it over the old one.

## Development

The desktop app is in `app/` (Electron, React, TypeScript); the geometry engine is in `engine/` (Rust over OCCT
8.0.1). Shared tables and the update key are in `data/`. How they fit together:
[docs/architecture.md](docs/architecture.md). Building, running and testing: [app/README.md](app/README.md).
Cutting a release: [docs/release.md](docs/release.md). Current work: [docs/roadmap.md](docs/roadmap.md).

SimpleCAD up to 0.4.4 was a Python and Qt application. It was removed from the tree after 0.6.0 and remains at the
Git tag `legacy-python`.
