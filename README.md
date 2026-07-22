# Polyhedron ArUco Marker Generator

Generate **multi-face fiducial marker objects** — an ArUco marker on every
face of a regular solid — for 3D printing, laser cutting, or paper. Useful as
robust 6-DoF tracking targets in computer vision / robotics / AR, where a
single flat marker isn't visible from all angles.

Supported solids (pick freely):

| Faces | Solid | Face shape |
|------:|-------|------------|
| 4  | Tetrahedron  | triangle |
| 6  | Cube         | square   |
| 8  | Octahedron   | triangle |
| 12 | Dodecahedron | pentagon |
| 20 | Icosahedron  | triangle |

A square ArUco marker is centred and inscribed on each face (square faces are
filled edge-to-edge; other faces get the largest safely-inscribed square).

## Features

- **Dictionaries:** ArUco 4×4 / 5×5 / 6×6 / 7×7 (50–1000), ArUco original,
  AprilTag 16h5 / 25h9 / 36h11 — read straight from OpenCV's predefined
  dictionaries, so the printed markers are detected by `cv2.aruco` out of the box.
- **Marker IDs:** sequential from a start ID, or a manual per-face list
  (comma-separated), or one-click randomize.
- **Interactive 3D preview** (three.js) that updates live.
- **Exports:**
  - **STL (1-colour):** solid body with the black modules raised as a tactile
    relief — single-filament print or paint-fill.
  - **STL (2-colour):** a ZIP with two aligned meshes — the white cube and the
    black marker — plus a HOW-TO. Load both into your slicer, make the marker a
    part of the cube, and give it a second filament.
  - **3MF (2-colour, one file):** a single standard 3MF holding the white cube
    and black marker as two coloured objects. Opens in Bambu Studio / Prusa /
    Cura with the geometry intact; click the marker and give it a second
    filament. Marker style (Raised / Flush) applies to both 2-colour exports.
  - **SVG net:** every face marker at true millimetre size on one sheet —
    print on a sticker/label or laser-cut, then glue onto a printed blank.
  - **Face PNGs:** a ZIP of one PNG per face.
  - **Preview PNG:** snapshot of the current 3D view.

## Run

It's a static site with **no build step** and everything bundled locally, so it
works offline.

- **Just open** `index.html` in a browser (double-click / `file://`), **or**
- serve the folder and visit it:

  ```bash
  cd polymarker
  python3 -m http.server 8000      # then open http://localhost:8000
  ```

## Detecting the markers

Use the matching OpenCV dictionary. IDs are the same you selected in the UI:

```python
import cv2
d = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_6X6_1000)  # match the family
detector = cv2.aruco.ArucoDetector(d, cv2.aruco.DetectorParameters())
corners, ids, _ = detector.detectMarkers(image)
```

(The `_50 / _100 / _250 / _1000` predefined ArUco dictionaries are nested, so a
marker exported at "50" is detected by the `_1000` dictionary too.)

## Regenerating the dictionary data

`js/dictionaries.js` is produced once from OpenCV (Apache-2.0):

```bash
pip install opencv-contrib-python-headless numpy
cd tools && python3 gen_dicts.py ../js/dictionaries.js
```

## License

Bundled three.js and fflate are MIT — see `js/vendor/LICENSES.txt`.
