/*
 * aruco.js -- ArUco / AprilTag marker bit generation.
 *
 * Reads the embedded, base64-packed dictionaries from window.ARUCO_DICTS
 * (see tools/gen_dicts.py for how that data was produced from OpenCV).
 * Produces marker bit grids and renders them to a <canvas>.
 */
(function (global) {
  "use strict";

  const DICTS = global.ARUCO_DICTS || {};

  // Human-friendly labels + selectable counts.
  const FAMILY_LABELS = {
    "4X4": "ArUco 4x4",
    "5X5": "ArUco 5x5",
    "6X6": "ArUco 6x6",
    "7X7": "ArUco 7x7",
    "ARUCO_ORIGINAL": "ArUco (original)",
    "APRILTAG_16h5": "AprilTag 16h5",
    "APRILTAG_25h9": "AprilTag 25h9",
    "APRILTAG_36h11": "AprilTag 36h11",
  };

  const _byteCache = {};

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function familyBytes(key) {
    if (!_byteCache[key]) _byteCache[key] = b64ToBytes(DICTS[key].data);
    return _byteCache[key];
  }

  /** List of {key, label, markerSize, counts, max} for the UI. */
  function families() {
    return Object.keys(DICTS).map((key) => ({
      key,
      label: FAMILY_LABELS[key] || key,
      markerSize: DICTS[key].markerSize,
      counts: DICTS[key].counts.slice(),
      max: DICTS[key].max,
    }));
  }

  function familyInfo(key) {
    const d = DICTS[key];
    if (!d) throw new Error("Unknown dictionary: " + key);
    return d;
  }

  function maxId(key) {
    return familyInfo(key).max - 1;
  }

  /**
   * Inner data bits for (dictionary, id): markerSize x markerSize array,
   * value 1 = white, 0 = black. Row 0 is the top row.
   */
  function dataBits(key, id) {
    const d = familyInfo(key);
    const N = d.markerSize;
    const nbits = N * N;
    const nbytes = (nbits + 7) >> 3;
    if (id < 0 || id >= d.max) {
      throw new Error(`id ${id} out of range for ${key} (0..${d.max - 1})`);
    }
    const bytes = familyBytes(key);
    const off = id * nbytes;
    const grid = [];
    for (let r = 0; r < N; r++) {
      const row = new Array(N);
      for (let c = 0; c < N; c++) {
        const i = r * N + c;
        const bit = (bytes[off + (i >> 3)] >> (7 - (i & 7))) & 1;
        row[c] = bit;
      }
      grid.push(row);
    }
    return grid;
  }

  /**
   * Full marker grid including the black border (and optional white quiet
   * zone). Returns a 2D array, 1 = white, 0 = black, row 0 = top.
   *
   *   border    : black border thickness in cells (ArUco standard = 1)
   *   quietZone : white margin thickness in cells outside the black border
   */
  function markerGrid(key, id, opts) {
    opts = opts || {};
    const border = opts.border == null ? 1 : opts.border;
    const quiet = opts.quietZone == null ? 0 : opts.quietZone;

    // Special test markers: -1 = all white, -2 = all black (like classic tools)
    let data;
    let N;
    if (id === -1 || id === -2) {
      N = familyInfo(key).markerSize;
      const fill = id === -1 ? 1 : 0;
      data = Array.from({ length: N }, () => new Array(N).fill(fill));
    } else {
      data = dataBits(key, id);
      N = data.length;
    }

    const pad = border + quiet;
    const S = N + 2 * pad;
    const grid = Array.from({ length: S }, () => new Array(S).fill(1)); // white
    // paint black border ring region as black first, then data
    for (let r = 0; r < S; r++) {
      for (let c = 0; c < S; c++) {
        const inQuiet =
          r < quiet || c < quiet || r >= S - quiet || c >= S - quiet;
        if (inQuiet) {
          grid[r][c] = 1; // quiet zone white
        } else {
          grid[r][c] = 0; // border black by default
        }
      }
    }
    // stamp data bits in the centre
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        grid[r + pad][c + pad] = data[r][c];
      }
    }
    return grid;
  }

  /** Total cells per side for a marker grid with given options. */
  function gridSize(key, opts) {
    opts = opts || {};
    const border = opts.border == null ? 1 : opts.border;
    const quiet = opts.quietZone == null ? 0 : opts.quietZone;
    return familyInfo(key).markerSize + 2 * (border + quiet);
  }

  /**
   * Draw a marker grid to a canvas. Returns the canvas.
   *   opts.cellPx : pixels per cell (default derives from opts.size)
   *   opts.size   : target canvas size in px (used if cellPx not given)
   *   opts.black / opts.white : CSS colours
   */
  function drawGrid(canvas, grid, opts) {
    opts = opts || {};
    const S = grid.length;
    const cell = opts.cellPx || Math.max(1, Math.floor((opts.size || 320) / S));
    canvas.width = cell * S;
    canvas.height = cell * S;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = opts.white || "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = opts.black || "#000000";
    for (let r = 0; r < S; r++) {
      for (let c = 0; c < S; c++) {
        if (!grid[r][c]) ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
    return canvas;
  }

  /** Convenience: render (key,id) straight to a canvas. */
  function drawMarker(canvas, key, id, opts) {
    return drawGrid(canvas, markerGrid(key, id, opts), opts);
  }

  global.Aruco = {
    families,
    familyInfo,
    maxId,
    dataBits,
    markerGrid,
    gridSize,
    drawGrid,
    drawMarker,
    FAMILY_LABELS,
  };
})(window);
