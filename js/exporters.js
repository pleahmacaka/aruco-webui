/*
 * exporters.js -- output generators.
 *
 *   Unified 3D model:
 *     - Binary STL (single material): body + black cells raised as relief.
 *     - 3MF (two materials): white body/cells + black cells, flush 2-colour.
 *   Assembly net:
 *     - SVG sheet of every face marker at true mm scale (print / laser).
 *     - ZIP of per-face PNGs.
 *   Preview snapshot: PNG of the current 3D view.
 *
 * Geometry helpers reuse window.Polyhedra.V. 3MF zipping uses fflate.
 */
(function (global) {
  "use strict";

  const V = global.Polyhedra.V;

  // ---- small utilities ---------------------------------------------------

  function download(data, filename, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function triNormal(p0, p1, p2) {
    return V.norm(V.cross(V.sub(p1, p0), V.sub(p2, p0)));
  }

  // Push the 12 triangles of a box onto `out`.
  //   O: origin point on face plane; u,v,n: unit basis; (cx,cy): cell centre
  //   in face coords; hs: half cell size; h0,h1: inner/outer heights along n.
  function emitBox(out, O, u, v, n, cx, cy, hs, h0, h1) {
    function P(du, dv, h) {
      return [
        O[0] + u[0] * du + v[0] * dv + n[0] * h,
        O[1] + u[1] * du + v[1] * dv + n[1] * h,
        O[2] + u[2] * du + v[2] * dv + n[2] * h,
      ];
    }
    const b00 = P(cx - hs, cy - hs, h0);
    const b10 = P(cx + hs, cy - hs, h0);
    const b11 = P(cx + hs, cy + hs, h0);
    const b01 = P(cx - hs, cy + hs, h0);
    const t00 = P(cx - hs, cy - hs, h1);
    const t10 = P(cx + hs, cy - hs, h1);
    const t11 = P(cx + hs, cy + hs, h1);
    const t01 = P(cx - hs, cy + hs, h1);
    const q = (a, b, c, d) => {
      out.push([a, b, c]);
      out.push([a, c, d]);
    };
    q(t00, t10, t11, t01); // top (+n)
    q(b01, b11, b10, b00); // bottom (-n)
    q(b00, b10, t10, t00); // -v side
    q(b11, b01, t01, t11); // +v side
    q(b10, b11, t11, t10); // +u side
    q(b01, b00, t00, t01); // -u side
  }

  // Triangulate the closed solid body (fan per face).
  function bodyTris(solid) {
    const out = [];
    solid.faces.forEach((face) => {
      for (let i = 1; i < face.length - 1; i++) {
        out.push([
          solid.vertices[face[0]],
          solid.vertices[face[i]],
          solid.vertices[face[i + 1]],
        ]);
      }
    });
    return out;
  }

  /**
   * Per-face cell prisms.
   *   grids[i] : G x G marker grid for face i (1 = white, 0 = black)
   *   baseH    : height of white/black tile above the face (mm)
   *   featH    : extra height of black cells above white (mm)
   * Returns { white:[tris], black:[tris] }.
   */
  function cellTris(solid, grids, baseH, featH) {
    const white = [];
    const black = [];
    solid.frames.forEach((fr, fi) => {
      const grid = grids[fi];
      if (!grid) return;
      const G = grid.length;
      const s = fr.square.side;
      const cs = s / G;
      const hs = cs / 2;
      const O = fr.center;
      const u = fr.u;
      const v = fr.v;
      const n = fr.normal;
      for (let r = 0; r < G; r++) {
        for (let c = 0; c < G; c++) {
          const cx = -s / 2 + (c + 0.5) * cs; // col -> +u
          const cy = s / 2 - (r + 0.5) * cs; // row -> -v
          if (grid[r][c]) {
            if (baseH > 0) emitBox(white, O, u, v, n, cx, cy, hs, 0, baseH);
          } else {
            emitBox(black, O, u, v, n, cx, cy, hs, 0, baseH + featH);
          }
        }
      }
    });
    return { white, black };
  }

  // ---- binary STL --------------------------------------------------------

  function trisToSTL(tris) {
    const n = tris.length;
    const buf = new ArrayBuffer(84 + n * 50);
    const dv = new DataView(buf);
    // 80-byte header left as zeros
    dv.setUint32(80, n, true);
    let off = 84;
    for (let i = 0; i < n; i++) {
      const [a, b, c] = tris[i];
      const nrm = triNormal(a, b, c);
      dv.setFloat32(off, nrm[0], true);
      dv.setFloat32(off + 4, nrm[1], true);
      dv.setFloat32(off + 8, nrm[2], true);
      const pts = [a, b, c];
      for (let k = 0; k < 3; k++) {
        dv.setFloat32(off + 12 + k * 12, pts[k][0], true);
        dv.setFloat32(off + 12 + k * 12 + 4, pts[k][1], true);
        dv.setFloat32(off + 12 + k * 12 + 8, pts[k][2], true);
      }
      dv.setUint16(off + 48, 0, true);
      off += 50;
    }
    return new Uint8Array(buf);
  }

  function exportSTL(solid, grids, opts) {
    opts = opts || {};
    const featH = opts.featureHeightMm == null ? 0.8 : opts.featureHeightMm;
    const { black } = cellTris(solid, grids, 0, featH); // relief on body
    const all = bodyTris(solid).concat(black);
    download(trisToSTL(all), (opts.name || "marker-solid") + ".stl",
      "model/stl");
  }

  function uuid() {
    if (global.crypto && global.crypto.randomUUID) return global.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  // Two-colour geometry.
  //   raised (default): white = plain body, black = marker cells raised.
  //   flush           : white = body + white cells, black = black cells,
  //                     both a thin coplanar tile (smooth 2-colour face).
  function twoColorTris(solid, grids, h, style) {
    if (style === "flush") {
      const { white, black } = cellTris(solid, grids, h, 0);
      return { whiteTris: bodyTris(solid).concat(white), blackTris: black };
    }
    const { black } = cellTris(solid, grids, 0, h);
    return { whiteTris: bodyTris(solid), blackTris: black };
  }

  // ---- STL, colour-separated (two files) ---------------------------------
  // STL has no material info, so colour separation is done with one file per
  // colour. Both meshes share the same origin, so they align automatically.
  function exportSTLColorZip(solid, grids, opts) {
    opts = opts || {};
    const h = opts.tileHeightMm == null ? 1.0 : opts.tileHeightMm;
    const { whiteTris, blackTris } = twoColorTris(solid, grids, h, opts.style);
    const name = opts.name || "marker-solid";
    const readme =
      "Two-colour print from two STL files\r\n" +
      "===================================\r\n\r\n" +
      name + "_white.stl  ->  light / white filament\r\n" +
      name + "_black.stl  ->  dark / black filament\r\n\r\n" +
      "Both files use the same origin, so they line up automatically.\r\n" +
      "In your slicer: load both files and choose \"load as a single object\r\n" +
      "with multiple parts\" (Prusa/Bambu), or add one object then right-click\r\n" +
      "> Add part > the other file. Then assign a different filament / colour\r\n" +
      "to each part and slice.\r\n";
    const files = {};
    files[name + "_white.stl"] = trisToSTL(whiteTris);
    files[name + "_black.stl"] = trisToSTL(blackTris);
    files["HOW-TO.txt"] = new TextEncoder().encode(readme);
    const zipped = global.fflate.zipSync(files, { level: 6 });
    download(zipped, name + "_stl_2colour.zip", "application/zip");
  }

  // ---- 3MF (multi-material, flush 2-colour) ------------------------------

  function meshXML(tris) {
    // dedupe vertices
    const map = new Map();
    const verts = [];
    const key = (p) =>
      p[0].toFixed(4) + "," + p[1].toFixed(4) + "," + p[2].toFixed(4);
    function idx(p) {
      const k = key(p);
      let i = map.get(k);
      if (i === undefined) {
        i = verts.length;
        map.set(k, i);
        verts.push(p);
      }
      return i;
    }
    const tri = tris.map((t) => [idx(t[0]), idx(t[1]), idx(t[2])]);
    let vx = "";
    for (const p of verts)
      vx += `<vertex x="${p[0].toFixed(4)}" y="${p[1].toFixed(4)}" z="${p[2].toFixed(4)}"/>`;
    let tx = "";
    for (const t of tri) tx += `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`;
    return `<mesh><vertices>${vx}</vertices><triangles>${tx}</triangles></mesh>`;
  }

  function build3MF(solid, grids, opts) {
    opts = opts || {};
    const h = opts.tileHeightMm == null ? 1.0 : opts.tileHeightMm;
    const { whiteTris, blackTris } = twoColorTris(solid, grids, h, opts.style);
    const name = opts.name || "marker-solid";

    // Bambu Studio / OrcaSlicer project: ONE assembled object with two parts
    // (cube + marker), each pre-assigned to a filament in model_settings.config
    // so it opens ready to print in two colours (no manual part setup).
    const MAT = 1, WHITE = 2, BLACK = 3, ASM = 4;
    const T = "1 0 0 0 1 0 0 0 1 0 0 0";
    const model =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<model unit="millimeter" xml:lang="en-US" ` +
      `xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ` +
      `xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">` +
      `<metadata name="Application" value="Polyhedron ArUco Marker Generator"/>` +
      `<resources>` +
      `<basematerials id="${MAT}">` +
      `<base name="white" displaycolor="#F5F5F5FF"/>` +
      `<base name="black" displaycolor="#111111FF"/>` +
      `</basematerials>` +
      `<object id="${WHITE}" p:UUID="${uuid()}" type="model" pid="${MAT}" pindex="0">${meshXML(whiteTris)}</object>` +
      `<object id="${BLACK}" p:UUID="${uuid()}" type="model" pid="${MAT}" pindex="1">${meshXML(blackTris)}</object>` +
      `<object id="${ASM}" p:UUID="${uuid()}" type="model"><components>` +
      `<component p:path="/3D/3dmodel.model" objectid="${WHITE}" p:UUID="${uuid()}" transform="${T}"/>` +
      `<component p:path="/3D/3dmodel.model" objectid="${BLACK}" p:UUID="${uuid()}" transform="${T}"/>` +
      `</components></object>` +
      `</resources>` +
      `<build p:UUID="${uuid()}"><item objectid="${ASM}" p:UUID="${uuid()}" transform="${T}" printable="1"/></build>` +
      `</model>`;

    const settings =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<config>` +
      `<object id="${ASM}">` +
      `<metadata key="name" value="${name}"/>` +
      `<metadata key="extruder" value="1"/>` +
      `<part id="${WHITE}" subtype="normal_part">` +
      `<metadata key="name" value="cube"/><metadata key="extruder" value="1"/></part>` +
      `<part id="${BLACK}" subtype="normal_part">` +
      `<metadata key="name" value="marker"/><metadata key="extruder" value="2"/></part>` +
      `</object></config>`;

    const contentTypes =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>` +
      `<Default Extension="config" ContentType="application/xml"/>` +
      `</Types>`;

    const rels =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Target="/3D/3dmodel.model" Id="rel0" ` +
      `Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>` +
      `</Relationships>`;

    const enc = (s) => new TextEncoder().encode(s);
    const files = {
      "[Content_Types].xml": enc(contentTypes),
      "_rels/.rels": enc(rels),
      "3D/3dmodel.model": enc(model),
      "Metadata/model_settings.config": enc(settings),
    };
    const zipped = global.fflate.zipSync(files, { level: 6 });
    download(zipped, name + ".3mf", "model/3mf");
  }

  // ---- SVG net sheet -----------------------------------------------------

  function markerSVG(grid, sizeMm, x, y) {
    const G = grid.length;
    const cs = sizeMm / G;
    let s = `<rect x="${x}" y="${y}" width="${sizeMm}" height="${sizeMm}" fill="#fff"/>`;
    for (let r = 0; r < G; r++) {
      for (let c = 0; c < G; c++) {
        if (!grid[r][c]) {
          s += `<rect x="${(x + c * cs).toFixed(3)}" y="${(y + r * cs).toFixed(
            3
          )}" width="${cs.toFixed(3)}" height="${cs.toFixed(3)}" fill="#000"/>`;
        }
      }
    }
    return s;
  }

  function buildNetSVG(solid, grids, labels, opts) {
    opts = opts || {};
    const size = solid.metrics.squareSideMm;
    const gap = opts.gapMm == null ? 8 : opts.gapMm;
    const capH = 6; // caption height mm
    const n = solid.faces.length;
    const cols = opts.cols || Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const tileW = size + gap;
    const tileH = size + capH + gap;
    const W = cols * tileW + gap;
    const H = rows * tileH + gap;

    let body = "";
    for (let i = 0; i < n; i++) {
      const cx = gap + (i % cols) * tileW;
      const cy = gap + Math.floor(i / cols) * tileH;
      body += markerSVG(grids[i], size, cx, cy);
      body += `<rect x="${cx}" y="${cy}" width="${size}" height="${size}" fill="none" stroke="#888" stroke-width="0.2"/>`;
      const cap = labels[i] || "F" + i;
      body += `<text x="${cx + size / 2}" y="${(cy + size + capH - 1).toFixed(
        2
      )}" font-family="sans-serif" font-size="3.2" text-anchor="middle" fill="#333">${cap}</text>`;
    }

    return (
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" ` +
      `viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">` +
      `<rect width="${W}" height="${H}" fill="#fff"/>` +
      body +
      `</svg>`
    );
  }

  function exportNetSVG(solid, grids, labels, opts) {
    const svg = buildNetSVG(solid, grids, labels, opts);
    download(svg, ((opts && opts.name) || "marker-net") + ".svg",
      "image/svg+xml");
  }

  // ---- per-face PNG zip --------------------------------------------------

  function exportFacePNGZip(solid, canvases, labels, opts) {
    opts = opts || {};
    const files = {};
    for (let i = 0; i < canvases.length; i++) {
      const dataUrl = canvases[i].toDataURL("image/png");
      const bin = atob(dataUrl.split(",")[1]);
      const arr = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
      const safe = (labels[i] || "face" + i).replace(/[^\w.-]+/g, "_");
      files[`face_${String(i).padStart(2, "0")}_${safe}.png`] = arr;
    }
    const zipped = global.fflate.zipSync(files, { level: 6 });
    download(zipped, (opts.name || "marker-faces") + ".zip",
      "application/zip");
  }

  function exportPNG(dataUrl, name) {
    const bin = atob(dataUrl.split(",")[1]);
    const arr = new Uint8Array(bin.length);
    for (let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
    download(arr, (name || "preview") + ".png", "image/png");
  }

  global.Exporters = {
    exportSTL,
    exportSTLColorZip,
    build3MF,
    exportNetSVG,
    buildNetSVG,
    exportFacePNGZip,
    exportPNG,
    // exposed for tests
    _bodyTris: bodyTris,
    _cellTris: cellTris,
    _trisToSTL: trisToSTL,
  };
})(window);
