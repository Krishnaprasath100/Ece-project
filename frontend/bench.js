// Shared 3D views edit the same in-memory models as the schematic and placement editors.
let bench = null;
const benchModes = { circuit: true, pcb: true };
let pendingChatSimulation = null;
function disposeBench() {
  bench?.destroy();
  bench = null;
}
function refreshBench() {
  bench?.update();
}
function starterPins(key) {
  const pins = {
    'board-arduino-uno': [
      '5V',
      'GND',
      ...Array.from({ length: 14 }, (_, i) => 'D' + i),
      ...Array.from({ length: 6 }, (_, i) => 'A' + i),
    ],
    'sensor-hc-sr04': ['VCC', 'TRIG', 'ECHO', 'GND'],
    'passive-resistor': ['1', '2'],
    'actuator-led': ['Anode', 'Cathode'],
    'sensor-pir': ['VCC', 'OUT', 'GND'],
    'sensor-flame': ['VCC', 'GND', 'DO'],
    'sensor-ldr': ['1', '2'],
  };
  const names =
    pins[key] ||
    (/^sensor-(temperature|water-level|soil-moisture|mq2|mq135)$/.test(key)
      ? ['VCC', 'GND', 'AO']
      : []);
  return names.map((name) => ({
    id: name,
    name,
    direction: 'passive',
    signal_type:
      name === 'GND'
        ? 'ground'
        : /^(5V|VCC)$/.test(name)
          ? 'power'
          : /^A/.test(name)
            ? 'analog'
            : 'unknown',
  }));
}
function pcbPrefix(p) {
  if (p?.id === 'actuator-led') return 'D';
  return (
    { resistor: 'R', diode: 'D', capacitor: 'C', connector: 'J', sensor: 'S', motor: 'M' }[
      componentVisualType(p)
    ] || 'U'
  );
}
function pcbCatalogue() {
  return componentCatalog
    .map((p) => {
      const ref = pcbPrefix(p);
      return `<button class="part-option" data-pcb-add="${ref}" data-component="${escapeHTML(p.id)}" data-part-label="${escapeHTML(p.name)}"><span class="part-glyph">${componentIllustration(p)}</span><span><b>${escapeHTML(p.name)}</b><small>${escapeHTML(p.category)}</small></span><span>+</span></button>`;
    })
    .join('');
}
async function mountBench(pcb) {
  const key = pcb ? 'pcb' : 'circuit',
    stage = $(pcb ? '.pcb-stage' : '.circuit-stage');
  const view = document.createElement('div');
  view.className = 'lab3d';
  view.innerHTML = `<div class="labViewport">
    <div class="labControls"><button data-view3="out" aria-label="Zoom out">−</button><button data-view3="in" aria-label="Zoom in">+</button><button data-view3="reset">Fit</button><button data-view3="top">Top</button><button data-view3="labels" aria-pressed="true">Labels</button></div>
    <div class="labEmpty">Loading 3D models…</div><div class="labOverlay"></div>
    <div class="labHint">Drag to orbit · Scroll to zoom · Drag a part to move</div></div>
    <div class="labPins"></div><div class="labSignals"></div>`;
  stage.prepend(view);
  const toggle = document.createElement('div');
  toggle.className = 'labMode';
  toggle.innerHTML = `<button data-mode3="3">3D view</button><button data-mode3="2">${pcb ? '2D layout' : 'Schematic'}</button>`;
  $('.circuit-toolbar').prepend(toggle);
  if (pcb)
    $('#pcbFilter').oninput = (e) => {
      const query = e.target.value.toLowerCase().trim();
      document
        .querySelectorAll('[data-pcb-add]')
        .forEach((b) => (b.hidden = !b.textContent.toLowerCase().includes(query)));
    };
  const project = activeProjectId;
  const startSimulation = !pcb && pendingChatSimulation === project;
  if (!pcb) pendingChatSimulation = null;
  let engine,
    disposed = false;
  function mode(on) {
    stage.classList.toggle('show3d', on);
    $('.circuit-toolbar').classList.toggle('in3d', on);
    view.hidden = !on;
    toggle
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode3 === '3') === on)));
    if (on) engine?.update();
    else {
      engine?.stop();
      if (!pcb) requestAnimationFrame(drawCircuitWires);
    }
  }
  toggle.onclick = (e) => {
    if (e.target.dataset.mode3) mode((benchModes[key] = e.target.dataset.mode3 === '3'));
  };
  bench = {
    destroy() {
      disposed = true;
      engine?.destroy();
    },
    update() {
      if (!view.hidden) engine?.update();
    },
  };
  mode(benchModes[key]);
  try {
    const [T, parts, plan, files] = await Promise.all([
      import('./vendor/three.module.min.js'),
      fetch('/lab-parts.json')
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
      pcb ? null : api('/projects/' + project + '/plan').catch(() => null),
      pcb ? [] : api('/projects/' + project + '/firmware').catch(() => []),
    ]);
    if (disposed || !view.isConnected) return;
    engine = buildBench(
      T,
      view,
      pcb,
      parts,
      plan,
      files.find((f) => f.filename === 'main.ino')?.content,
    );
    if (!view.hidden) engine.update();
    if (startSimulation && !view.hidden && circuitModel.edges.length)
      view.querySelector('.labSignals button')?.click();
  } catch (error) {
    if (disposed) return;
    console.error(error);
    mode(false);
    toggle.firstElementChild.disabled = true;
    toast('3D needs WebGL. The 2D editor is still available.');
  }
}

function buildBench(T, view, pcb, assets, plan, source) {
  const port = view.querySelector('.labViewport'),
    overlay = view.querySelector('.labOverlay'),
    empty = view.querySelector('.labEmpty'),
    pins = view.querySelector('.labPins'),
    signals = view.querySelector('.labSignals');
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  const canvas = renderer.domElement;
  port.prepend(canvas);
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const scene = new T.Scene(),
    root = new T.Group(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 2000);
  const V = (...xyz) => new T.Vector3(...xyz);
  camera.up.set(0, 0, 1);
  scene.add(root, new T.HemisphereLight(0xf5faff, 0xb4bfd2, 1.7));
  for (const [x, y, z, intensity] of [
    [-4, -5, 10, 2.15],
    [4, 6, 4, 1.05],
  ]) {
    const light = new T.DirectionalLight(0xffffff, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }
  let yaw = 0.14,
    tilt = 0.68,
    zoom = 1,
    span = 5,
    focus = V(0, 0, 0),
    labels = true,
    boardW,
    boardH;
  let items = [],
    wires = [],
    dots = [],
    selectedWire = null,
    running = false,
    frame,
    last = 0,
    started = 0;
  const meshes = new Map(),
    anchors = new Map(),
    geometries = new Map();
  const ray = new T.Raycaster(),
    plane = new T.Plane(V(0, 0, 1), 0);
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 96;
  const ctx = tmp.getContext('2d'),
    shade = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  shade.addColorStop(0, 'rgba(10,22,40,.55)');
  shade.addColorStop(0.56, 'rgba(10,22,40,.29)');
  shade.addColorStop(1, 'rgba(10,22,40,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 96, 96);
  const shadow = new T.CanvasTexture(tmp);
  function solid(parent, geometry, color, x, y, z, shine = 24) {
    const obj = new T.Mesh(
      geometry,
      new T.MeshPhongMaterial({ color, shininess: shine, specular: 0x434852, side: T.DoubleSide }),
    );
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  }
  function geometry(key, part) {
    if (geometries.has(key)) return geometries.get(key);
    const vertices = [],
      colors = [];
    function add(color, points, idx) {
      const rgb = new T.Color(color);
      for (const i of idx) {
        vertices.push(points[3 * i], points[3 * i + 1], points[3 * i + 2]);
        colors.push(rgb.r, rgb.g, rgb.b);
      }
    }
    if (Object.hasOwn(assets, key)) {
      for (const [hex, points, idx] of assets[key].shapes) add('#' + hex, points, idx);
    } else {
      for (const face of componentViewerMeshes(part)) {
        const idx = [];
        for (let i = 2; i < face.vertices.length; i++) idx.push(0, i - 1, i);
        add(face.color, face.vertices.flat(), idx);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.userData.shared = true;
    geometries.set(key, geo);
    return geo;
  }
  function label(obj, text, offset, kind = '') {
    const tag = document.createElement('span');
    tag.className = 'labTag ' + kind;
    tag.textContent = text;
    overlay.append(tag);
    items.push({ obj, offset, tag });
    return tag;
  }
  function draw() {
    if (!port.clientWidth || view.hidden) return;
    const w = port.clientWidth,
      h = port.clientHeight;
    const half = span / zoom / 2;
    camera.left = (-half * w) / h;
    camera.right = -camera.left;
    camera.top = half;
    camera.bottom = -half;
    camera.position
      .set(Math.sin(yaw) * Math.sin(tilt), -Math.cos(yaw) * Math.sin(tilt), Math.cos(tilt))
      .multiplyScalar(700)
      .add(focus);
    camera.lookAt(focus);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    for (const { obj, offset, tag } of items) {
      const p = obj.localToWorld(offset.clone()).project(camera);
      tag.style.left = ((1 + p.x) * w) / 2 + 'px';
      tag.style.top = ((1 - p.y) * h) / 2 + 'px';
    }
  }
  function fit() {
    const box = new T.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    box.getCenter(focus);
    const size = box.getSize(V());
    span =
      Math.max(
        1.8,
        size.y + 0.35 * size.z + 0.25 * size.x,
        ((size.x + 0.16 * size.y) * port.clientHeight) / Math.max(1, port.clientWidth),
      ) * 1.08;
  }
  function clear(group) {
    group.traverse((obj) => {
      if (obj.geometry && !obj.geometry.userData.shared) obj.geometry.dispose();
      obj.material?.dispose();
    });
    group.clear();
  }
  function placement(obj) {
    return pcb
      ? V((obj.x / 100 - 0.5) * boardW, (0.5 - obj.y / 100) * boardH, 0.012)
      : V(obj.x / 78, -obj.y / 78, 0.01);
  }
  function addPart(obj) {
    const part = componentCatalog.find((p) => p.id === obj.component_id);
    const key =
      pcb && !part
        ? obj.ref?.[0]
        : obj.component_id === 'passive-resistor'
          ? 'R'
          : obj.component_id;
    const geo = geometry(key, part || { name: obj.label || 'IC package', id: key || 'unknown' });
    const size = geo.boundingBox.getSize(V()),
      group = new T.Group();
    const scale = pcb
      ? Math.min(0.95, (boardW * 0.16) / Math.max(size.x, size.y, 0.1))
      : Math.min(1.2, 2.65 / Math.max(size.x, size.y, 0.1));
    group.position.copy(placement(obj));
    group.rotation.z = (-(obj.rotation || 0) * Math.PI) / 180;
    group.scale.setScalar(scale);
    root.add(group);
    const body = solid(group, geo, 0xffffff, 0, 0, -geo.boundingBox.min.z + 0.035);
    body.material.vertexColors = true;
    body.userData.item = obj;
    const floor = new T.Mesh(
      new T.PlaneGeometry(size.x * 1.52, size.y * 1.65),
      new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }),
    );
    floor.position.z = 0.004;
    group.add(floor);
    const selected = (pcb ? selectedVisualId : selectedNodeId) === obj.id;
    const tag = label(
      group,
      pcb ? obj.ref : obj.label,
      V(0, -size.y / 2 - (pcb ? 0.035 : 0.13), 0.03),
      selected ? 'active' : '',
    );
    meshes.set(obj.id, { group, body, obj, tag });
    if (pcb) {
      const footprint = { U: [4, 2], J: [5, 1], C: [2, 1], R: [2, 1], D: [2, 1] }[key] || [2, 2];
      for (let row = 0; row < footprint[1]; row++)
        for (let col = 0; col < footprint[0]; col++) {
          solid(
            group,
            new T.BoxGeometry(0.11, 0.15, 0.025),
            0xe4b768,
            (col / (footprint[0] - 1) - 0.5) * size.x * 0.91,
            footprint[1] === 1 ? 0 : (row - 0.5) * size.y,
            0.021,
          );
        }
      return;
    }
    const pinMap = new Map();
    anchors.set(obj.id, pinMap);
    obj.pins.forEach((pin, i) => {
      const point = assets[key]?.pins?.[pin.name] || assets[key]?.pins?.[pin.id];
      const pos = point
        ? V(...point)
        : V(size.x * ((i + 1) / (obj.pins.length + 1) - 0.5), -size.y / 2, size.z * 0.4);
      pos.z += body.position.z;
      const wire = selectedWire && circuitModel.edges.find((e) => e.id === selectedWire);
      const traced =
        wire &&
        ((wire.source === obj.id && wire.source_pin === pin.id) ||
          (wire.target === obj.id && wire.target_pin === pin.id));
      const active = traced || (pendingPin?.node === obj.id && pendingPin.pin === pin.id);
      const marker = solid(
        group,
        new T.SphereGeometry(active ? 0.078 : 0.046, 12, 8),
        active ? 0x14ffd1 : 0xffc656,
        ...pos.toArray(),
      );
      marker.userData = { item: obj, pin: pin.id };
      if (active) label(marker, pin.name, V(0, 0, 0.35), 'active');
      pinMap.set(pin.id, marker);
    });
  }

  const wireGroup = new T.Group();
  function route() {
    clear(wireGroup);
    wires = [];
    dots = [];
    root.add(wireGroup);
    circuitModel.edges.forEach((edge, index) => {
      const from = anchors.get(edge.source)?.get(edge.source_pin),
        to = anchors.get(edge.target)?.get(edge.target_pin);
      if (!from || !to) return;
      const a = from.getWorldPosition(V()),
        b = to.getWorldPosition(V());
      const lift = Math.max(a.z, b.z) + 0.44 + (index % 5) * 0.125;
      const path = new T.CubicBezierCurve3(a, V(a.x, a.y, lift), V(b.x, b.y, lift), b);
      const color = [edge.source_pin, edge.target_pin].some((p) => /^(5V|3V3|VCC)$/i.test(p))
        ? 0xe0383a
        : [edge.source_pin, edge.target_pin].includes('GND')
          ? 0x253348
          : [0x1768ed, 0x00a688, 0xee8914, 0x944cd9][index % 4];
      const wire = solid(
        wireGroup,
        new T.TubeGeometry(path, 32, selectedWire === edge.id ? 0.049 : 0.029, 9, false),
        color,
        0,
        0,
        0,
      );
      if (
        selectedWire &&
        circuitModel.edges.some((e) => e.id === selectedWire) &&
        selectedWire !== edge.id
      ) {
        wire.material.transparent = true;
        wire.material.opacity = 0.24;
        wire.material.depthWrite = false;
      }
      wire.userData.edge = edge;
      wires.push(wire);
      const dot = solid(wireGroup, new T.SphereGeometry(0.056, 10, 8), 0xfff7a3, 0, 0, 0);
      dot.material.emissive.set(0xffd983);
      dot.visible = false;
      dots.push({ dot, path, edge });
    });
  }
  function info() {
    pins.replaceChildren();
    function button(title, action, active = false) {
      const btn = document.createElement('button');
      btn.textContent = title;
      btn.onclick = action;
      btn.setAttribute('aria-pressed', String(active));
      pins.append(btn);
    }
    const selected = meshes.get(pcb ? selectedVisualId : selectedNodeId)?.obj;
    const wire = !pcb && circuitModel.edges.find((e) => e.id === selectedWire);
    if (wire) {
      function end(id, pin) {
        const node = meshes.get(id)?.obj;
        return (
          (node?.label || 'Part') + ' · ' + (node?.pins.find((p) => p.id === pin)?.name || pin)
        );
      }
      pins.textContent =
        end(wire.source, wire.source_pin) + ' ↔ ' + end(wire.target, wire.target_pin);
      button('Remove wire', () => {
        pushCircuitUndo();
        circuitModel.edges = circuitModel.edges.filter((e) => e.id !== wire.id);
        selectedWire = null;
        renderCircuitNodes();
      });
    } else if (selected) {
      pins.textContent = selected.label;
      if (!pcb) {
        for (const pin of selected.pins)
          button(
            pin.name,
            () => handlePinClick(selected.id, pin.id),
            pendingPin?.node === selected.id && pendingPin.pin === pin.id,
          );
        if (!selected.pins.length) pins.append(' · Add terminals in Properties');
        button('Remove part', () =>
          document.querySelector('[data-remove-node="' + CSS.escape(selected.id) + '"]')?.click(),
        );
      } else button('Rotate 90°', () => $('#pcbRotate')?.click());
    } else
      pins.textContent = pcb
        ? 'Select a part to rotate or inspect its placement.'
        : 'Select a part to see pins, or select a wire to trace its endpoints.';
    if (!pcb && pendingPin) {
      button('Cancel wire', () => {
        pendingPin = null;
        $('#wireModeLabel').textContent = 'Choose a terminal';
        renderCircuitNodes();
      });
    }
    if (!pcb) renderConnections();
  }

  // Keep inspection independent of the simulation clock and sensor values.
  const connections = document.createElement('details');
  connections.className = 'simConnections';
  connections.open = true;
  if (!pcb) view.append(connections);
  let showPins = false;
  function renderConnections() {
    const { nodes, edges } = circuitModel;
    connections.hidden = !nodes.length;
    const scroll = connections.querySelector('.simList')?.scrollTop || 0;
    const pinCount = nodes.reduce((total, n) => total + n.pins.length, 0);
    connections.innerHTML = `<summary>Connections <span>${edges.length} wires ? ${pinCount} pins</span></summary>
      <div class="simTabs"><button aria-pressed="${!showPins}">Wires</button>
      <button aria-pressed="${showPins}">All pins</button>
      <small>${showPins ? 'Choose two pins to connect' : 'Select a wire to highlight it'}</small></div>
      <div class="simList"></div>`;
    connections.querySelectorAll('.simTabs button').forEach((button, i) => {
      button.onclick = () => {
        showPins = Boolean(i);
        renderConnections();
        connections.querySelector('.simList').scrollTop = 0;
        connections.querySelectorAll('.simTabs button')[i].focus({ preventScroll: true });
      };
    });
    const list = connections.querySelector('.simList');
    function row(text, active, onClick) {
      const button = document.createElement('button');
      button.textContent = text;
      button.setAttribute('aria-pressed', String(active));
      button.onclick = onClick;
      list.append(button);
      return button;
    }
    if (showPins) {
      for (const node of nodes) {
        const heading = document.createElement('strong');
        heading.textContent = node.label;
        list.append(heading);
        if (!node.pins.length) {
          row('Add pins in Properties', false, () => {
            selectedNodeId = node.id;
            selectedWire = null;
            renderCircuitProperties();
            update(true);
          });
        }
        for (const pin of node.pins) {
          const matches = edges.filter(
            (e) =>
              (e.source === node.id && e.source_pin === pin.id) ||
              (e.target === node.id && e.target_pin === pin.id),
          );
          const active = pendingPin?.node === node.id && pendingPin.pin === pin.id;
          const btn = row(pin.name, active, () => {
            selectedWire = null;
            selectedNodeId = node.id;
            handlePinClick(node.id, pin.id);
            renderCircuitProperties();
          });
          const detail = document.createElement('small');
          detail.textContent =
            (pin.direction || 'unknown') +
            ' ? ' +
            (matches.length
              ? matches.length + (matches.length === 1 ? ' wire' : ' wires')
              : 'Unconnected');
          btn.append(detail);
        }
      }
    } else {
      const end = (id, pin) => {
        const part = meshes.get(id)?.obj;
        return (
          (part?.label || 'Missing part') +
          ' ? ' +
          (part?.pins.find((p) => p.id === pin)?.name || pin)
        );
      };
      if (!edges.length) list.textContent = 'No wires yet. Open All pins to connect two terminals.';
      const colors = new Map(
        wires.map((w) => [w.userData.edge.id, w.material.color.getHexString()]),
      );
      for (const edge of edges) {
        const active = edge.id === selectedWire;
        const btn = row(
          end(edge.source, edge.source_pin) + ' ? ' + end(edge.target, edge.target_pin),
          active,
          () => {
            selectedWire = active ? null : edge.id;
            update(true);
          },
        );
        btn.style.setProperty('--wire', '#' + (colors.get(edge.id) || '8695ab'));
      }
    }
    list.scrollTop = scroll;
  }
  let simulate,
    ranges = [];
  const cardDemo = !pcb && !plan && isCardDemo(circuitModel);
  function displayCard(state) {
    for (const key of ['lcd', 'buzzer']) {
      const item = meshes.get('virtual-actuator-' + key);
      if (!item) continue;
      const isLCD = key === 'lcd';
      item.body.material.emissive.set(
        !state
          ? 0
          : isLCD
            ? state === 'known'
              ? 0x09752f
              : 0x8c3104
            : state === 'unknown'
              ? 0x8c1405
              : 0,
      );
      item.tag.textContent = state
        ? isLCD
          ? state === 'known'
            ? 'LCD · Welcome'
            : 'LCD · Card rejected'
          : state === 'unknown'
            ? 'Buzzer · On'
            : 'Buzzer · Off'
        : item.obj.label;
    }
  }
  function stop() {
    running = false;
    cancelAnimationFrame(frame);
    for (const { dot } of dots) dot.visible = false;
    meshes.get('led')?.body.material.emissive.set(0);
    if (simulate) {
      simulate.textContent = plan ? 'Run logic' : cardDemo ? 'Run demo' : 'Trace wires';
      if (cardDemo) displayCard(null);
      signals.querySelector('output').textContent = plan
        ? 'Virtual logic · Saved sketch'
        : cardDemo
          ? 'Virtual RFID test · Module links only'
          : 'Connection paths only';
    }
    draw();
  }
  function controls() {
    if (pcb) return;
    signals.innerHTML =
      '<button class="button-primary"></button><output role="status"></output><span class="labKey"><i style="background:#e0383a"></i>Power<i style="background:#253348"></i>Ground<i style="background:#1768ed"></i>Signals</span>';
    simulate = signals.querySelector('button');
    const status = signals.querySelector('output');
    let cardState = '';
    if (cardDemo) {
      signals.querySelector('.labKey').remove();
      for (const state of ['known', 'unknown']) {
        const btn = document.createElement('button');
        btn.className = 'button-secondary';
        btn.textContent = state === 'known' ? 'Known card' : 'Unknown card';
        btn.onclick = () => {
          if (!running) simulate.click();
          if (!running) return;
          cardState = state;
          displayCard(state);
          draw();
        };
        signals.insertBefore(btn, status);
      }
    }
    const specs = plan?.inputs || (plan && plan.sensor !== 'timer' ? [plan] : []);
    ranges = specs.map((s) => {
      const label = document.createElement('label');
      const range = document.createElement('input');
      range.type = 'range';
      range.min = s.minimum;
      range.max = s.maximum;
      range.value = s.limit;
      const caption = document.createElement('span');
      function sync() {
        caption.textContent = (s.pin || s.units) + ' · ' + range.value;
      }
      range.oninput = sync;
      sync();
      label.title = s.title + ' (' + s.units + ')';
      label.append(caption, range);
      signals.insertBefore(label, status);
      return range;
    });
    simulate.onclick = () => {
      if (running) return stop();
      let program;
      try {
        if (!wires.length) throw Error('Connect two terminals first.');
        if (cardDemo) {
          if (!isCardDemo(circuitModel))
            throw Error('Restore the RFID reader, Uno, LCD and buzzer to test.');
          checkCardDemo(circuitModel);
          cardState = '';
        }
        if (plan) {
          if (!source) throw Error('Save main.ino in Code Studio first.');
          if (plan.inputs) {
            if (source.trim() !== plan.code.trim())
              throw Error('This combined test needs the original sketch.');
            program = {
              pin: 8,
              on: () => {
                const hits = plan.inputs.map((s, i) =>
                  comparisons[s.op](ranges[i].valueAsNumber, s.limit),
                );
                return plan.mode === 'all' ? hits.every(Boolean) : hits.some(Boolean);
              },
            };
          } else program = sketchLogic(source, plan);
          checkWiring(circuitModel, plan, program.pin);
        }
      } catch (e) {
        status.textContent = e.message;
        return;
      }
      running = true;
      simulate.textContent = 'Stop';
      started = performance.now();
      function tick(now) {
        if (!running) return;
        frame = requestAnimationFrame(tick);
        if (now - last < 33) return;
        last = now;
        const on = program?.on(ranges[0]?.valueAsNumber ?? now - started);
        const led = meshes.get('led');
        if (led && program) led.body.material.emissive.set(on ? 0xff4421 : 0);
        if (cardDemo) {
          if (cardState) displayCard(cardState);
          status.textContent =
            cardState === 'known'
              ? 'Welcome · Buzzer off'
              : cardState === 'unknown'
                ? 'Card rejected · Buzzer on'
                : 'Choose a virtual card to test.';
        } else if (program) status.textContent = on ? 'LED on' : 'LED off';
        else status.textContent = wires.length + ' paths · Tracing only, no signal values';
        dots.forEach(({ dot, path, edge }, i) => {
          dot.visible =
            (!selectedWire || edge.id === selectedWire) &&
            !matchMedia('(prefers-reduced-motion: reduce)').matches;
          path.getPointAt(((now - started) / 1900 + i * 0.15) % 1, dot.position);
        });
        draw();
      }
      tick(started);
    };
  }
  function update(inspect = false) {
    if (!inspect) stop();
    clear(root);
    clear(wireGroup);
    overlay.replaceChildren();
    items = [];
    meshes.clear();
    anchors.clear();
    const nodes = pcb ? visualModel.objects : circuitModel.nodes;
    if (pcb) {
      boardW = Number($('#pcbWidth').value) / 10;
      boardH = Number($('#pcbHeight').value) / 10;
      solid(root, new T.BoxGeometry(boardW, boardH, 0.13), 0x087358, 0, 0, -0.065);
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          const x = sx * (boardW / 2 - 0.245),
            y = sy * (boardH / 2 - 0.245);
          solid(root, new T.RingGeometry(0.075, 0.135, 32), 0xe8bc62, x, y, 0.004);
          solid(root, new T.CircleGeometry(0.074, 32), 0x142331, x, y, 0.005);
        }
      const border = new T.EdgesGeometry(new T.PlaneGeometry(boardW - 0.22, boardH - 0.22));
      const silk = new T.LineSegments(border, new T.LineBasicMaterial({ color: 0x7fc8ae }));
      silk.position.z = 0.003;
      root.add(silk);
    }
    nodes.forEach(addPart);
    if (!pcb) {
      if (!circuitModel.edges.some((e) => e.id === selectedWire)) selectedWire = null;
      route();
    }
    empty.hidden = nodes.length > 0;
    empty.textContent = pcb
      ? 'Add a part to the board'
      : 'Choose a part from the catalogue to start wiring';
    if (!pcb && !nodes.length && !plan) {
      const demo = document.createElement('button');
      demo.className = 'button-primary';
      demo.textContent = 'Create parking sensor demo';
      demo.onclick = async () => {
        demo.disabled = true;
        try {
          const project = await api('/planner/build', {
            method: 'POST',
            body: JSON.stringify({ idea: 'Parking distance indicator' }),
          });
          if (demo.isConnected) {
            activeProjectId = project.id;
            renderPage();
          }
        } catch (error) {
          toast(error.message);
          demo.disabled = false;
        }
      };
      empty.append(demo);
    }
    info();
    fit();
    draw();
  }
  function resize() {
    if (!port.clientWidth) return;
    renderer.setSize(port.clientWidth, port.clientHeight, false);
    fit();
    draw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(port);
  function setZoom(factor) {
    zoom = Math.max(0.3, Math.min(9, zoom * factor));
    draw();
  }
  view.querySelector('.labControls').onclick = (e) => {
    switch (e.target.dataset.view3) {
      case 'in':
        return setZoom(1.25);
      case 'out':
        return setZoom(0.8);
      case 'top':
        yaw = 0;
        tilt = 0.001;
        break;
      case 'reset':
        yaw = 0.14;
        tilt = 0.68;
        zoom = 1;
        fit();
        break;
      case 'labels':
        labels = !labels;
        overlay.hidden = !labels;
        e.target.setAttribute('aria-pressed', String(labels));
        break;
    }
    draw();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    setZoom(Math.exp(-e.deltaY * 0.00125));
  };
  function pointer(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      { x: (2 * (e.clientX - r.left)) / r.width - 1, y: 1 - (2 * (e.clientY - r.top)) / r.height },
      camera,
    );
    return ray.ray.intersectPlane(plane, V());
  }
  let drag = null;
  canvas.onpointerdown = (e) => {
    if (drag) return;
    const point = pointer(e);
    const target = ray
      .intersectObjects(root.children, true)
      .find((h) => h.object.userData.item || h.object.userData.edge)?.object.userData;
    drag = {
      target,
      x: e.clientX,
      y: e.clientY,
      yaw,
      tilt,
      point,
      id: e.pointerId,
      origin: target?.item && placement(target.item),
      focus: focus.clone(),
      pan: e.shiftKey || e.button === 2,
    };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    const obj = drag.target?.item;
    if (drag.pan) {
      focus
        .copy(drag.focus)
        .addScaledVector(
          V(1, 0, 0).applyQuaternion(camera.quaternion),
          (-dx * span) / zoom / port.clientHeight,
        )
        .addScaledVector(
          V(0, 1, 0).applyQuaternion(camera.quaternion),
          (dy * span) / zoom / port.clientHeight,
        );
    } else if (obj && !drag.target.pin) {
      if (!drag.moved && !pcb) pushCircuitUndo();
      const pos = pointer(e).sub(drag.point).add(drag.origin);
      if (pcb) {
        obj.x = T.MathUtils.clamp((pos.x / boardW + 0.5) * 100, 0, 100);
        obj.y = T.MathUtils.clamp((0.5 - pos.y / boardH) * 100, 0, 100);
        const el = document.querySelector('[data-pcb-object="' + CSS.escape(obj.id) + '"]');
        el.style.left = obj.x + '%';
        el.style.top = obj.y + '%';
        $('#pcbStatus').textContent = 'Unsaved placement changes';
      } else {
        obj.x = Math.max(0, Math.round(pos.x * 78));
        obj.y = Math.max(0, Math.round(-pos.y * 78));
      }
      meshes.get(obj.id).group.position.copy(placement(obj));
      if (!pcb) {
        if (!circuitModel.edges.some((e) => e.id === selectedWire)) selectedWire = null;
        route();
      }
    } else {
      yaw = drag.yaw - dx * 0.009;
      tilt = T.MathUtils.clamp(drag.tilt + dy * 0.008, 0.001, 1.48);
    }
    drag.moved = true;
    draw();
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const { target, moved, pan } = drag;
    drag = null;
    if (pan) return;
    if (moved) {
      if (target?.item && !pcb && !target.pin) renderCircuitNodes();
      return;
    }
    if (e.type === 'pointercancel') return;
    selectedWire = target?.edge?.id;
    if (pcb) {
      selectedVisualId = target?.item?.id;
      renderPCBProperties();
    } else {
      selectedNodeId = target?.item?.id;
      if (target?.pin) handlePinClick(selectedNodeId, target.pin);
      else update(true);
      renderCircuitProperties();
    }
  };
  controls();
  return {
    update,
    stop,
    destroy() {
      observer.disconnect();
      stop();
      clear(root);
      shadow.dispose();
      geometries.forEach((g) => g.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
