/*
 * preview.js -- interactive Three.js preview of a marker polyhedron.
 * Renders the solid body (matte) plus one unlit, crisp marker plane on
 * each face. Requires THREE and THREE.OrbitControls (classic globals).
 */
(function (global) {
  "use strict";

  const THREE = global.THREE;
  let scene, camera, renderer, controls, root, container;
  let markerGroup, bodyMesh;
  let running = false;

  function init(el) {
    container = el;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e1116);

    const w = el.clientWidth || 600;
    const h = el.clientHeight || 480;
    camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100000);
    camera.position.set(180, 140, 220);

    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    el.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    scene.add(new THREE.AmbientLight(0xffffff, 0.65));
    const d1 = new THREE.DirectionalLight(0xffffff, 0.9);
    d1.position.set(1, 1.4, 0.8);
    scene.add(d1);
    const d2 = new THREE.DirectionalLight(0xffffff, 0.35);
    d2.position.set(-1, -0.5, -1);
    scene.add(d2);

    root = new THREE.Group();
    scene.add(root);

    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(onResize).observe(el);
    } else {
      global.addEventListener("resize", onResize);
    }

    running = true;
    animate();
  }

  function onResize() {
    if (!container) return;
    const w = container.clientWidth || 600;
    const h = container.clientHeight || 480;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function animate() {
    if (!running) return;
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }

  function disposeGroup(g) {
    if (!g) return;
    g.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    root.remove(g);
  }

  function buildBody(solid, color) {
    const positions = [];
    solid.faces.forEach((face) => {
      // fan triangulation (convex faces)
      for (let i = 1; i < face.length - 1; i++) {
        const a = solid.vertices[face[0]];
        const b = solid.vertices[face[i]];
        const c = solid.vertices[face[i + 1]];
        positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: color || 0xf3f4f6,
      metalness: 0.0,
      roughness: 0.85,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    return new THREE.Mesh(geo, mat);
  }

  function markerPlane(frame, canvas, offset) {
    const c = frame.square.corners;
    const n = frame.normal;
    const off = [n[0] * offset, n[1] * offset, n[2] * offset];
    const P = (p) => [p[0] + off[0], p[1] + off[1], p[2] + off[2]];
    const tl = P(c.tl), tr = P(c.tr), br = P(c.br), bl = P(c.bl);

    const positions = [
      ...tl, ...tr, ...br,
      ...tl, ...br, ...bl,
    ];
    // UVs: tl=(0,1) tr=(1,1) br=(1,0) bl=(0,0) -> marker top-left at tl corner
    const uvs = [
      0, 1, 1, 1, 1, 0,
      0, 1, 1, 0, 0, 0,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;

    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    return new THREE.Mesh(geo, mat);
  }

  /**
   * Update the scene with a built solid and its per-face marker canvases.
   * faceCanvases[i] corresponds to solid.faces[i].
   */
  function update(solid, faceCanvases, opts) {
    opts = opts || {};
    disposeGroup(bodyMesh);
    disposeGroup(markerGroup);

    bodyMesh = buildBody(solid, opts.bodyColor);
    root.add(bodyMesh);

    const size = solid.metrics.circumDiameterMm;
    const offset = Math.max(0.15, size * 0.002);
    markerGroup = new THREE.Group();
    solid.frames.forEach((fr, i) => {
      if (faceCanvases[i]) markerGroup.add(markerPlane(fr, faceCanvases[i], offset));
    });
    root.add(markerGroup);

    frame(size);
  }

  function frame(size) {
    const dist = size * 1.9;
    camera.position.setLength(dist);
    controls.target.set(0, 0, 0);
    camera.near = size / 100;
    camera.far = size * 20;
    camera.updateProjectionMatrix();
    controls.update();
  }

  function resetView() {
    if (bodyMesh) frame(200);
  }

  /** Return a PNG data URL of the current view (for screenshot export). */
  function snapshot() {
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  }

  global.Preview = { init, update, resetView, snapshot };
})(window);
