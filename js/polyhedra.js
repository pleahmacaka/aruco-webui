/*
 * polyhedra.js -- regular (Platonic) solids and per-face marker placement.
 *
 * Supports tetrahedron(4), cube(6), octahedron(8), dodecahedron(12) and
 * icosahedron(20). For each face we build a local frame and the largest
 * centred square that safely fits, which is where a (square) ArUco marker
 * is placed. The dodecahedron is derived as the dual of the icosahedron.
 *
 * Coordinate convention: right-handed, marker viewed from OUTSIDE the solid
 * reads un-mirrored with +u to the right and +v up; marker column increases
 * along +u and row increases along -v (downwards).
 */
(function (global) {
  "use strict";

  // ---- tiny vec3 helpers (arrays [x,y,z]) --------------------------------
  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    mid: (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
  };

  const PHI = (1 + Math.sqrt(5)) / 2;

  // ---- base solids (unnormalised; scaled later) --------------------------

  function tetrahedron() {
    const vertices = [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ];
    const faces = [
      [0, 1, 2],
      [0, 3, 1],
      [0, 2, 3],
      [1, 3, 2],
    ];
    return { vertices, faces };
  }

  function cube() {
    const vertices = [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ];
    const faces = [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [3, 2, 6, 7],
      [0, 3, 7, 4],
      [1, 2, 6, 5],
    ];
    return { vertices, faces };
  }

  function octahedron() {
    const vertices = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    const faces = [
      [0, 2, 4],
      [2, 1, 4],
      [1, 3, 4],
      [3, 0, 4],
      [0, 5, 2],
      [2, 5, 1],
      [1, 5, 3],
      [3, 5, 0],
    ];
    return { vertices, faces };
  }

  // Canonical icosahedron ("icosphere" construction).
  function icosahedron() {
    const t = PHI;
    const vertices = [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ];
    const faces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];
    return { vertices, faces };
  }

  // Dodecahedron as the dual of the icosahedron: dodeca vertices are the
  // icosa face centroids; each dodeca (pentagon) face is the ring of icosa
  // faces around one icosa vertex.
  function dodecahedron() {
    const ico = icosahedron();
    const dv = ico.faces.map((f) => {
      const c = f.reduce((s, i) => V.add(s, ico.vertices[i]), [0, 0, 0]);
      return V.scale(c, 1 / f.length);
    });

    const faces = [];
    for (let vi = 0; vi < ico.vertices.length; vi++) {
      // icosa faces touching vertex vi, and for each the two OTHER vertices
      const touching = [];
      ico.faces.forEach((f, fi) => {
        if (f.indexOf(vi) !== -1) {
          const others = f.filter((x) => x !== vi);
          touching.push({ fi, others });
        }
      });
      // order the ring: chain faces that share a neighbour vertex
      const ring = [touching[0]];
      const used = new Set([0]);
      while (ring.length < touching.length) {
        const last = ring[ring.length - 1];
        let next = -1;
        for (let k = 0; k < touching.length; k++) {
          if (used.has(k)) continue;
          const shares = touching[k].others.some(
            (o) => o === last.others[0] || o === last.others[1]
          );
          if (shares) {
            next = k;
            break;
          }
        }
        if (next === -1) break; // safety
        used.add(next);
        ring.push(touching[next]);
      }
      faces.push(ring.map((r) => r.fi));
    }
    return { vertices: dv, faces };
  }

  const BUILDERS = {
    tetrahedron: { fn: tetrahedron, faceCount: 4 },
    cube: { fn: cube, faceCount: 6 },
    octahedron: { fn: octahedron, faceCount: 8 },
    dodecahedron: { fn: dodecahedron, faceCount: 12 },
    icosahedron: { fn: icosahedron, faceCount: 20 },
  };

  const BY_FACES = {
    4: "tetrahedron",
    6: "cube",
    8: "octahedron",
    12: "dodecahedron",
    20: "icosahedron",
  };

  // ---- face geometry -----------------------------------------------------

  function faceCentroid(verts, face) {
    const c = face.reduce((s, i) => V.add(s, verts[i]), [0, 0, 0]);
    return V.scale(c, 1 / face.length);
  }

  // Newell's method: robust polygon normal, sign follows winding order.
  function faceNormal(verts, face) {
    let n = [0, 0, 0];
    for (let i = 0; i < face.length; i++) {
      const cur = verts[face[i]];
      const nxt = verts[face[(i + 1) % face.length]];
      n[0] += (cur[1] - nxt[1]) * (cur[2] + nxt[2]);
      n[1] += (cur[2] - nxt[2]) * (cur[0] + nxt[0]);
      n[2] += (cur[0] - nxt[0]) * (cur[1] + nxt[1]);
    }
    return V.norm(n);
  }

  // distance from centroid to an edge line = face apothem (regular faces)
  function apothem(verts, face, center) {
    let minD = Infinity;
    for (let i = 0; i < face.length; i++) {
      const a = verts[face[i]];
      const b = verts[face[(i + 1) % face.length]];
      const ab = V.sub(b, a);
      const ac = V.sub(center, a);
      const d = V.len(V.cross(ac, ab)) / (V.len(ab) || 1);
      if (d < minD) minD = d;
    }
    return minD;
  }

  /**
   * Build a face frame + the inscribed marker square.
   *   marginFrac: shrink the square by this fraction (quiet zone / safety).
   */
  function faceFrame(verts, face, marginFrac) {
    const center = faceCentroid(verts, face);
    let normal = faceNormal(verts, face);
    let ordered = face.slice();
    // ensure outward normal (solids are origin-centred & convex)
    if (V.dot(normal, center) < 0) {
      normal = V.scale(normal, -1);
      ordered = ordered.slice().reverse();
    }

    const P0 = verts[ordered[0]];
    const P1 = verts[ordered[1]];
    const edgeLen = V.len(V.sub(P1, P0));
    const inR = apothem(verts, ordered, center);

    let u;
    if (ordered.length === 4) {
      // square face: align marker with the edges (point u at an edge midpoint)
      u = V.norm(V.sub(V.mid(P0, P1), center));
    } else {
      // other faces: point u at a vertex; square inscribed in the incircle
      u = V.norm(V.sub(P0, center));
    }
    const v = V.norm(V.cross(normal, u)); // n = u x v (right-handed)

    const margin = marginFrac == null ? 0.92 : marginFrac;
    let side;
    if (ordered.length === 4) {
      side = edgeLen * margin;
    } else {
      side = inR * Math.SQRT2 * margin;
    }

    const half = side / 2;
    const corners = {
      tl: V.add(center, V.add(V.scale(u, -half), V.scale(v, half))),
      tr: V.add(center, V.add(V.scale(u, half), V.scale(v, half))),
      br: V.add(center, V.add(V.scale(u, half), V.scale(v, -half))),
      bl: V.add(center, V.add(V.scale(u, -half), V.scale(v, -half))),
    };

    return {
      face: ordered,
      center,
      normal,
      u,
      v,
      edgeLen,
      inRadius: inR,
      square: { side, corners },
    };
  }

  /**
   * Build a fully-placed solid.
   *   name       : one of BUILDERS keys, OR pass opts.faceCount
   *   opts.markerSizeMm : desired marker (square) side in mm -> sets scale
   *   opts.marginFrac   : square margin fraction (default 0.92)
   *
   * Returns { name, faceCount, vertices, faces, frames[], metrics }.
   */
  function build(name, opts) {
    opts = opts || {};
    if (!BUILDERS[name] && opts.faceCount) name = BY_FACES[opts.faceCount];
    const spec = BUILDERS[name];
    if (!spec) throw new Error("Unknown solid: " + name);

    const base = spec.fn();
    const margin = opts.marginFrac == null ? 0.92 : opts.marginFrac;

    // frames at base scale to measure the raw square side (faces congruent)
    const rawFrames = base.faces.map((f) => faceFrame(base.vertices, f, margin));
    const rawSide = rawFrames[0].square.side;

    const markerSizeMm = opts.markerSizeMm || 40;
    const scale = markerSizeMm / rawSide;

    const vertices = base.vertices.map((p) => V.scale(p, scale));
    const faces = rawFrames.map((fr) => fr.face); // outward-ordered
    const frames = faces.map((f) => faceFrame(vertices, f, margin));

    // metrics (mm)
    const circumR = V.len(vertices[0]);
    const inRadiusSolid = V.dot(frames[0].center, frames[0].normal); // center-to-face
    const edgeLen = frames[0].edgeLen;

    return {
      name,
      faceCount: faces.length,
      vertices,
      faces,
      frames,
      metrics: {
        markerSizeMm,
        squareSideMm: frames[0].square.side,
        edgeLenMm: edgeLen,
        circumDiameterMm: 2 * circumR,
        faceToCenterMm: inRadiusSolid,
        widthAcrossMm: 2 * inRadiusSolid, // face-to-face-ish footprint
      },
    };
  }

  function list() {
    return Object.keys(BUILDERS).map((k) => ({
      name: k,
      faceCount: BUILDERS[k].faceCount,
    }));
  }

  global.Polyhedra = { build, list, byFaces: BY_FACES, V };
})(window);
