/*
 * app.js -- wires the UI to marker generation, the 3D preview and exports.
 */
(function (global) {
  "use strict";

  const Aruco = global.Aruco;
  const Polyhedra = global.Polyhedra;
  const Preview = global.Preview;
  const Exporters = global.Exporters;

  const FACE_INFO = {
    4: { name: "Tetrahedron", faceShape: "triangular" },
    6: { name: "Cube", faceShape: "square" },
    8: { name: "Octahedron", faceShape: "triangular" },
    12: { name: "Dodecahedron", faceShape: "pentagonal" },
    20: { name: "Icosahedron", faceShape: "triangular" },
  };

  const CELL_PX = 26; // marker render resolution (per cell)

  const el = {};
  let state = null; // { solid, grids, canvases, labels, ids, cfg }
  let lastMetricsText = ""; // plain-text version of the info overlay, for copy

  function $(id) {
    return document.getElementById(id);
  }

  function cacheDom() {
    [
      "shape-buttons", "shape-hint", "dict", "dict-count",
      "start-id", "manual-ids", "auto-field", "manual-field", "btn-random",
      "size", "quiet", "margin", "feat-h", "tile-h",
      "btn-stl", "btn-stl2", "btn-3mf", "btn-svg", "btn-png", "btn-snap",
      "btn-code", "btn-copy-info",
      "json-editor", "json-status", "btn-json-copy", "btn-json-download",
      "btn-json-import", "json-file",
      "modal", "modal-title", "modal-body", "modal-actions", "modal-close",
      "metrics", "warn",
    ].forEach((k) => (el[k] = $(k)));
    el.shapeBtns = Array.from(el["shape-buttons"].querySelectorAll("button"));
    el.idmode = Array.from(document.querySelectorAll('input[name="idmode"]'));
  }

  function selectedFaces() {
    const b = el.shapeBtns.find((x) => x.classList.contains("active"));
    return b ? parseInt(b.dataset.faces, 10) : 6;
  }

  function populateDicts() {
    const fams = Aruco.families();
    el.dict.innerHTML = "";
    fams.forEach((f) => {
      const o = document.createElement("option");
      o.value = f.key;
      o.textContent = f.label;
      el.dict.appendChild(o);
    });
    // sensible default
    el.dict.value = fams.some((f) => f.key === "6X6") ? "6X6" : fams[0].key;
    populateCounts();
  }

  function populateCounts() {
    const info = Aruco.familyInfo(el.dict.value);
    el["dict-count"].innerHTML = "";
    info.counts.forEach((c) => {
      const o = document.createElement("option");
      o.value = String(c);
      o.textContent = String(c) + " markers";
      el["dict-count"].appendChild(o);
    });
    // pick a count that comfortably covers the face count
    const faces = selectedFaces();
    const fit = info.counts.find((c) => c >= faces) || info.counts[info.counts.length - 1];
    el["dict-count"].value = String(fit);
  }

  function readConfig() {
    return {
      faces: selectedFaces(),
      dict: el.dict.value,
      count: parseInt(el["dict-count"].value, 10),
      sizeMm: clamp(parseFloat(el.size.value) || 40, 5, 500),
      quiet: parseInt(el.quiet.value, 10),
      marginFrac: clamp((parseFloat(el.margin.value) || 92) / 100, 0.4, 1.0),
      idmode: el.idmode.find((r) => r.checked).value,
      startId: parseInt(el["start-id"].value, 10) || 0,
      manualIds: el["manual-ids"].value,
      featH: clamp(parseFloat(el["feat-h"].value) || 0.8, 0.1, 10),
      tileH: clamp(parseFloat(el["tile-h"].value) || 1.0, 0.2, 10),
      markerStyle:
        (document.querySelector('input[name="markerstyle"]:checked') || {}).value ||
        "raised",
    };
  }

  function clamp(x, lo, hi) {
    return Math.min(hi, Math.max(lo, x));
  }

  function parseManual(str) {
    return str
      .split(/[\s,+;]+/)
      .map((t) => t.trim())
      .filter((t) => t.length)
      .map((t) => parseInt(t, 10))
      .filter((n) => !Number.isNaN(n));
  }

  function computeIds(cfg) {
    const warnings = [];
    const maxId = cfg.count - 1;
    const ids = [];
    const wrap = (n) => {
      if (n === -1 || n === -2) return n; // special markers
      if (n > maxId) return ((n % cfg.count) + cfg.count) % cfg.count;
      if (n < 0) return 0;
      return n;
    };

    if (cfg.idmode === "auto") {
      let start = cfg.startId;
      if (start < 0) {
        warnings.push("Start ID must be ≥ 0 for sequential mode; using 0.");
        start = 0;
      }
      for (let i = 0; i < cfg.faces; i++) {
        const raw = start + i;
        if (raw > maxId) {
          warnings.push(
            `ID ${raw} exceeds dictionary max (${maxId}); wrapped around.`
          );
        }
        ids.push(wrap(raw));
      }
    } else {
      let list = parseManual(cfg.manualIds);
      if (list.length === 0) {
        warnings.push("No valid IDs entered; using 0…" + (cfg.faces - 1) + ".");
        for (let i = 0; i < cfg.faces; i++) list.push(i);
      }
      if (list.length < cfg.faces) {
        warnings.push(
          `Only ${list.length} ID(s) for ${cfg.faces} faces; cycled to fill.`
        );
      } else if (list.length > cfg.faces) {
        warnings.push(
          `${list.length} IDs given; using the first ${cfg.faces}.`
        );
      }
      for (let i = 0; i < cfg.faces; i++) {
        const raw = list[i % list.length];
        if (raw > maxId) {
          warnings.push(`ID ${raw} exceeds dictionary max (${maxId}); wrapped.`);
        }
        ids.push(wrap(raw));
      }
    }
    return { ids, warnings };
  }

  function makeCanvas(grid) {
    const canvas = document.createElement("canvas");
    Aruco.drawGrid(canvas, grid, { cellPx: CELL_PX });
    return canvas;
  }

  function generate() {
    const cfg = readConfig();
    const info = FACE_INFO[cfg.faces];
    el["shape-hint"].textContent =
      `${info.name} · ${cfg.faces} ${info.faceShape} faces`;

    const solid = Polyhedra.build(null, {
      faceCount: cfg.faces,
      markerSizeMm: cfg.sizeMm,
      marginFrac: cfg.marginFrac,
    });

    const { ids, warnings } = computeIds(cfg);
    const grids = [];
    const canvases = [];
    const labels = [];
    const gridOpts = { border: 1, quietZone: cfg.quiet };
    for (let i = 0; i < cfg.faces; i++) {
      const grid = Aruco.markerGrid(cfg.dict, ids[i], gridOpts);
      grids.push(grid);
      canvases.push(makeCanvas(grid));
      const idLabel = ids[i] === -1 ? "white" : ids[i] === -2 ? "black" : "#" + ids[i];
      labels.push(`F${i} ${idLabel}`);
    }

    Preview.update(solid, canvases, {});
    state = { solid, grids, canvases, labels, ids, cfg };

    updateMetrics(solid, cfg);
    showWarnings(warnings);
    refreshJsonView();
  }

  function updateMetrics(solid, cfg) {
    const m = solid.metrics;
    const dictLabel = Aruco.FAMILY_LABELS[cfg.dict] || cfg.dict;
    el.metrics.innerHTML =
      `<b>${FACE_INFO[cfg.faces].name}</b> &middot; ${cfg.faces} faces<br>` +
      `${dictLabel} &middot; ${cfg.count} dict<br>` +
      `marker ${m.markerSizeMm.toFixed(0)} mm &middot; edge ${m.edgeLenMm.toFixed(1)} mm<br>` +
      `overall &oslash; ${m.circumDiameterMm.toFixed(1)} mm &middot; ` +
      `across ${m.widthAcrossMm.toFixed(1)} mm`;

    const idsText =
      state && state.ids
        ? state.ids
            .map((id) => (id === -1 ? "white" : id === -2 ? "black" : id))
            .join(", ")
        : "";
    lastMetricsText =
      `${FACE_INFO[cfg.faces].name} · ${cfg.faces} faces\n` +
      `${dictLabel} · ${cfg.count} dict\n` +
      `marker ${m.markerSizeMm.toFixed(0)} mm · edge ${m.edgeLenMm.toFixed(1)} mm\n` +
      `overall ⌀ ${m.circumDiameterMm.toFixed(1)} mm · across ${m.widthAcrossMm.toFixed(1)} mm\n` +
      `IDs (F0…): ${idsText}`;
  }

  function showWarnings(warnings) {
    if (!warnings || warnings.length === 0) {
      el.warn.hidden = true;
      el.warn.innerHTML = "";
      return;
    }
    const uniq = Array.from(new Set(warnings)).slice(0, 4);
    el.warn.hidden = false;
    el.warn.innerHTML = uniq.map((w) => "⚠ " + w).join("<br>");
  }

  // ---- copy / clipboard --------------------------------------------------

  function flashBtn(btn) {
    if (!btn) return;
    const orig = btn.textContent;
    btn.textContent = "✓ copied";
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = orig;
      btn.disabled = false;
    }, 1100);
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    ta.remove();
    if (done) done();
  }

  function copyText(text, btn) {
    const done = () => flashBtn(btn);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function downloadText(text, filename, mime) {
    const blob = new Blob([text], { type: mime || "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  // ---- JSON config -------------------------------------------------------

  const SHAPE_TO_FACES = {
    tetrahedron: 4, cube: 6, octahedron: 8, dodecahedron: 12, icosahedron: 20,
  };

  function getConfigObject() {
    const c = readConfig();
    const obj = {
      shape: FACE_INFO[c.faces].name.toLowerCase(),
      faces: c.faces,
      dictionary: c.dict,
      dictionarySize: c.count,
      markerSizeMm: c.sizeMm,
      quietZone: c.quiet,
      markerFillPercent: Math.round(c.marginFrac * 100),
      idMode: c.idmode,
      reliefHeightMm: c.featH,
      tileHeightMm: c.tileH,
      markerStyle: c.markerStyle,
    };
    if (c.idmode === "auto") obj.startId = c.startId;
    else obj.ids = parseManual(c.manualIds);
    return obj;
  }

  function knownDict(key) {
    return Aruco.families().some((f) => f.key === key);
  }

  function applyConfig(obj) {
    if (!obj || typeof obj !== "object") throw new Error("expected a JSON object");
    const faces = obj.faces || SHAPE_TO_FACES[String(obj.shape || "").toLowerCase()];
    if (faces && FACE_INFO[faces]) {
      el.shapeBtns.forEach((x) =>
        x.classList.toggle("active", parseInt(x.dataset.faces, 10) === faces));
    }
    if (obj.dictionary && knownDict(obj.dictionary)) el.dict.value = obj.dictionary;
    populateCounts();
    if (obj.dictionarySize != null) {
      const opt = Array.from(el["dict-count"].options).find(
        (o) => o.value === String(obj.dictionarySize));
      if (opt) el["dict-count"].value = String(obj.dictionarySize);
    }
    if (obj.markerSizeMm != null) el.size.value = obj.markerSizeMm;
    if (obj.quietZone != null) el.quiet.value = String(obj.quietZone);
    if (obj.markerFillPercent != null) el.margin.value = obj.markerFillPercent;
    if (obj.reliefHeightMm != null) el["feat-h"].value = obj.reliefHeightMm;
    if (obj.tileHeightMm != null) el["tile-h"].value = obj.tileHeightMm;
    if (obj.markerStyle === "raised" || obj.markerStyle === "flush") {
      const rs = document.querySelector(
        'input[name="markerstyle"][value="' + obj.markerStyle + '"]');
      if (rs) rs.checked = true;
    }
    const manual = obj.idMode === "manual" || (Array.isArray(obj.ids) && obj.idMode == null);
    el.idmode.find((r) => r.value === (manual ? "manual" : "auto")).checked = true;
    toggleIdMode();
    if (!manual && obj.startId != null) el["start-id"].value = obj.startId;
    if (manual && Array.isArray(obj.ids)) el["manual-ids"].value = obj.ids.join(", ");
    generate();
  }

  // ---- cv2 detection code ------------------------------------------------

  const CV2_DICT = {
    "4X4": "DICT_4X4_1000", "5X5": "DICT_5X5_1000",
    "6X6": "DICT_6X6_1000", "7X7": "DICT_7X7_1000",
    "ARUCO_ORIGINAL": "DICT_ARUCO_ORIGINAL",
    "APRILTAG_16h5": "DICT_APRILTAG_16h5",
    "APRILTAG_25h9": "DICT_APRILTAG_25h9",
    "APRILTAG_36h11": "DICT_APRILTAG_36h11",
  };

  function cv2Code(cfg) {
    const D = CV2_DICT[cfg.dict] || "DICT_6X6_1000";
    return [
      "import cv2",
      "d = cv2.aruco.getPredefinedDictionary(cv2.aruco." + D + ")",
      "det = cv2.aruco.ArucoDetector(d, cv2.aruco.DetectorParameters())",
      "cap = cv2.VideoCapture(0)",
      "while True:",
      "    ok, img = cap.read()",
      "    if not ok:",
      "        break",
      "    corners, ids, _ = det.detectMarkers(img)",
      "    cv2.aruco.drawDetectedMarkers(img, corners, ids)",
      '    cv2.imshow("aruco", img)',
      "    if cv2.waitKey(1) == 27:",
      "        break",
      "cap.release()",
      "cv2.destroyAllWindows()",
    ].join("\n");
  }

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function highlightPython(code) {
    const rules = [
      ["str", /(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/y],
      ["num", /\b\d+(?:\.\d+)?\b/y],
      ["kw", /\b(?:import|from|as|def|class|return|if|elif|else|for|while|in|is|not|and|or|break|continue|pass|with|True|False|None)\b/y],
      ["bi", /\b(?:cv2|np|numpy|print|range|len|open)\b/y],
      ["fn", /[A-Za-z_]\w*(?=\s*\()/y],
      ["id", /[A-Za-z_]\w*/y],
      ["sp", /\s+/y],
      ["op", /[^\sA-Za-z0-9_]+/y],
    ];
    let i = 0, out = "";
    while (i < code.length) {
      let matched = false;
      for (let r = 0; r < rules.length; r++) {
        const cls = rules[r][0], re = rules[r][1];
        re.lastIndex = i;
        const m = re.exec(code);
        if (m && m.index === i && m[0].length) {
          const t = esc(m[0]);
          out += (cls === "id" || cls === "sp" || cls === "op")
            ? t
            : '<span class="hl-' + cls + '">' + t + "</span>";
          i += m[0].length;
          matched = true;
          break;
        }
      }
      if (!matched) { out += esc(code[i]); i++; }
    }
    return out;
  }

  // ---- modal (config / code) ---------------------------------------------

  function openModal(title, bodyNode, actions) {
    el["modal-title"].textContent = title;
    el["modal-body"].innerHTML = "";
    el["modal-body"].appendChild(bodyNode);
    el["modal-actions"].innerHTML = "";
    actions.forEach((a) => {
      const b = document.createElement("button");
      b.textContent = a.label;
      if (a.cls) b.className = a.cls;
      b.addEventListener("click", () => a.onClick(b));
      el["modal-actions"].appendChild(b);
    });
    el.modal.classList.remove("hidden");
  }

  function closeModal() {
    el.modal.classList.add("hidden");
  }

  // ---- inline JSON editor (live two-way) ---------------------------------

  let jsonEditing = false;
  let jsonTimer = null;

  function setJsonStatus(msg, kind) {
    const s = el["json-status"];
    if (!s) return;
    s.textContent = msg || "";
    s.className = "json-status" + (kind ? " " + kind : "");
  }

  // Mirror the current config into the editor, unless the user is editing it.
  function refreshJsonView() {
    const ed = el["json-editor"];
    if (!ed || jsonEditing) return;
    ed.value = JSON.stringify(getConfigObject(), null, 2);
    setJsonStatus("", "");
  }

  // Parse the editor and apply it live; report validation status inline.
  function tryApplyJson() {
    const ed = el["json-editor"];
    let obj;
    try {
      obj = JSON.parse(ed.value);
    } catch (e) {
      setJsonStatus("✗ " + e.message, "err");
      return;
    }
    try {
      applyConfig(obj);
      setJsonStatus("✓ applied", "ok");
    } catch (e) {
      setJsonStatus("✗ " + e.message, "err");
    }
  }

  function importJsonFile() {
    const inp = el["json-file"];
    const f = inp && inp.files && inp.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      el["json-editor"].value = String(r.result);
      tryApplyJson();
    };
    r.readAsText(f);
    inp.value = ""; // allow re-importing the same file
  }

  function setupAccordion() {
    document.querySelectorAll(".panel .group > h2").forEach((h) => {
      h.setAttribute("role", "button");
      h.tabIndex = 0;
      const toggle = () => h.parentElement.classList.toggle("collapsed");
      h.addEventListener("click", toggle);
      h.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
      });
    });
    // on phones, start with the tall JSON editor collapsed to save space
    if (window.matchMedia && window.matchMedia("(max-width: 820px)").matches) {
      const cfg = document.getElementById("group-config");
      if (cfg) cfg.classList.add("collapsed");
    }
  }

  function openCode() {
    const cfg = state ? state.cfg : readConfig();
    const code = cv2Code(cfg);
    const pre = document.createElement("pre");
    pre.className = "code";
    const codeEl = document.createElement("code");
    codeEl.innerHTML = highlightPython(code);
    pre.appendChild(codeEl);
    const body = document.createElement("div");
    body.appendChild(pre);
    openModal("Detect with OpenCV · Python", body, [
      { label: "Copy", cls: "primary", onClick: function (b) { copyText(code, b); } },
      { label: "Close", onClick: closeModal },
    ]);
  }

  // ---- exports -----------------------------------------------------------

  function baseName() {
    const c = state.cfg;
    return `${FACE_INFO[c.faces].name.toLowerCase()}_${c.dict}_${c.faces}face`;
  }

  function wireExports() {
    el["btn-stl"].onclick = () => {
      if (!state) return;
      Exporters.exportSTL(state.solid, state.grids, {
        featureHeightMm: state.cfg.featH,
        name: baseName(),
      });
    };
    el["btn-stl2"].onclick = () => {
      if (!state) return;
      Exporters.exportSTLColorZip(state.solid, state.grids, {
        tileHeightMm: state.cfg.tileH,
        style: state.cfg.markerStyle,
        name: baseName(),
      });
    };
    el["btn-3mf"].onclick = () => {
      if (!state) return;
      Exporters.build3MF(state.solid, state.grids, {
        tileHeightMm: state.cfg.tileH,
        style: state.cfg.markerStyle,
        name: baseName(),
      });
    };
    el["btn-svg"].onclick = () => {
      if (!state) return;
      Exporters.exportNetSVG(state.solid, state.grids, state.labels, {
        name: baseName() + "_net",
      });
    };
    el["btn-png"].onclick = () => {
      if (!state) return;
      Exporters.exportFacePNGZip(state.solid, state.canvases, state.labels, {
        name: baseName() + "_faces",
      });
    };
    el["btn-snap"].onclick = () => {
      if (!state) return;
      Exporters.exportPNG(Preview.snapshot(), baseName() + "_preview");
    };
  }

  // ---- events ------------------------------------------------------------

  let debounceTimer = null;
  function scheduleGenerate() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(generate, 120);
  }

  function randomizeIds() {
    const cfg = readConfig();
    const ids = [];
    const used = new Set();
    let guard = 0;
    while (ids.length < cfg.faces && guard++ < 10000) {
      const r = Math.floor(Math.random() * cfg.count);
      if (!used.has(r)) {
        used.add(r);
        ids.push(r);
      }
      if (used.size >= cfg.count) break; // dict smaller than faces
    }
    while (ids.length < cfg.faces) ids.push(ids.length % cfg.count);
    // switch to manual and fill
    el.idmode.find((r) => r.value === "manual").checked = true;
    toggleIdMode();
    el["manual-ids"].value = ids.join(", ");
    generate();
  }

  function toggleIdMode() {
    const mode = el.idmode.find((r) => r.checked).value;
    el["auto-field"].classList.toggle("hidden", mode !== "auto");
    el["manual-field"].classList.toggle("hidden", mode !== "manual");
  }

  function bind() {
    el.shapeBtns.forEach((b) =>
      b.addEventListener("click", () => {
        el.shapeBtns.forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        populateCounts();
        generate();
      })
    );
    el.dict.addEventListener("change", () => {
      populateCounts();
      generate();
    });
    ["dict-count", "quiet"].forEach((k) =>
      el[k].addEventListener("change", generate)
    );
    ["size", "margin", "start-id", "manual-ids", "feat-h", "tile-h"].forEach(
      (k) => el[k].addEventListener("input", scheduleGenerate)
    );
    el.idmode.forEach((r) =>
      r.addEventListener("change", () => {
        toggleIdMode();
        generate();
      })
    );
    el["btn-random"].addEventListener("click", randomizeIds);
    // style only affects the 2-colour export geometry, but regenerate so
    // state.cfg (used by the export handlers) and the JSON view stay current
    document.querySelectorAll('input[name="markerstyle"]').forEach((r) =>
      r.addEventListener("change", generate));

    el["btn-copy-info"].addEventListener("click", (e) => {
      e.stopPropagation();
      copyText(lastMetricsText, el["btn-copy-info"]);
    });
    el["btn-code"].addEventListener("click", openCode);
    el["modal-close"].addEventListener("click", closeModal);
    el.modal.addEventListener("click", (e) => {
      if (e.target === el.modal) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
    });

    // inline JSON editor (live two-way sync)
    const ed = el["json-editor"];
    ed.addEventListener("focus", () => { jsonEditing = true; });
    ed.addEventListener("blur", () => { jsonEditing = false; refreshJsonView(); });
    ed.addEventListener("input", () => {
      clearTimeout(jsonTimer);
      jsonTimer = setTimeout(tryApplyJson, 400);
    });
    el["btn-json-copy"].addEventListener("click", (e) =>
      copyText(ed.value, e.currentTarget));
    el["btn-json-download"].addEventListener("click", () =>
      downloadText(ed.value, baseName() + ".json", "application/json"));
    el["btn-json-import"].addEventListener("click", () => el["json-file"].click());
    el["json-file"].addEventListener("change", importJsonFile);

    setupAccordion();
  }

  function boot() {
    cacheDom();
    populateDicts();
    bind();
    wireExports();
    Preview.init($("preview"));
    toggleIdMode();
    generate();
    global.__polymarker = { state: () => state, generate }; // for tests
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
