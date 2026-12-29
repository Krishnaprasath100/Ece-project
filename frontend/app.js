const API = '/api';
const pageNames = {
  'project-builder': 'Project Assistant',
  'component-library': 'Component Library',
  'microcontroller-library': 'Microcontroller Library',
  'circuit-workspace': 'Circuit Workspace',
  'three-d-studio': '3D Model Studio',
  'pcb-workspace': 'PCB Design Workspace',
  'code-studio': 'Code Studio',
  'simulation-lab': 'Simulation Lab',
  'ai-assistant': 'Catalog Help',
  'my-projects': 'My Projects',
  'project-detail': 'Project Details',
  documentation: 'Documentation',
  'learning-center': 'Learning Center',
  settings: 'Settings',
  profile: 'User Profile',
};
let currentPage = 'project-builder';
let myProjectsSavedOnly = false;
let allProjects = [];
let componentCatalog = [];
let toastTimer;
let selectedProjectId = null;
let activeProjectId = null;
let queuedComponent = null;
let circuitModel = { nodes: [], edges: [], zoom: 1 };
let selectedNodeId = null;
let pendingPin = null;
let circuitClipboard = null;
let circuitUndo = [];
let circuitRedo = [];
let circuitAutoSaveTimer = null;
let circuitAutoSavePending = null;
let pendingCircuitRestore = null;
let circuitHistoryEntries = [];
let circuitHistoryScope = 'all';
let visualModel = { objects: [], settings: {} };
let selectedVisualId = null;
const $ = (s) => document.querySelector(s);
const escapeHTML = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (response.status === 401 && !path.startsWith('/chat')) location.replace('/login');
  if (!response.ok) {
    const detail = await response.json().catch(() => ({ detail: 'Request failed' }));
    throw new Error(detail.detail || `Request failed (${response.status})`);
  }
  return response.status === 204 ? null : response.json();
}
function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('visible'), 2600);
}
let previousPages = [];
let detailId = null;
const navStateKey = 'ece.nav.state.v1.' + document.body.dataset.member;
function persistNavState() {
  const payload = JSON.stringify({
    page: currentPage,
    activeProjectId,
    selectedProjectId,
    detailId,
    myProjectsSavedOnly,
    activeLesson,
    activeDemo,
  });
  try {
    sessionStorage.setItem(navStateKey, payload);
    localStorage.setItem(navStateKey, payload);
  } catch {}
  if (window.location.hash !== '#' + currentPage) {
    try {
      history.replaceState(null, '', '#' + currentPage);
    } catch {}
  }
}
function restoreNavState() {
  let saved = null;
  for (const store of [sessionStorage, localStorage]) {
    try {
      const parsed = JSON.parse(store.getItem(navStateKey));
      if (parsed && typeof parsed === 'object') {
        saved = parsed;
        break;
      }
    } catch {}
  }
  if (saved) {
    if (saved.activeProjectId != null) activeProjectId = Number(saved.activeProjectId) || null;
    if (saved.selectedProjectId != null) selectedProjectId = Number(saved.selectedProjectId) || null;
    if (saved.detailId != null) detailId = Number(saved.detailId) || null;
    myProjectsSavedOnly = Boolean(saved.myProjectsSavedOnly);
    if (typeof saved.activeLesson === 'string') activeLesson = saved.activeLesson;
    if (typeof saved.activeDemo === 'string' && saved.activeDemo) activeDemo = saved.activeDemo;
  }
  const hashPage = window.location.hash.replace(/^#/, '');
  let target =
    (hashPage && Object.hasOwn(pageNames, hashPage) && hashPage) ||
    (saved?.page && Object.hasOwn(pageNames, saved.page) && saved.page) ||
    'project-builder';
  if (target === 'project-detail' && !selectedProjectId) target = 'my-projects';
  return target;
}
$('#pageBack').onclick = () => {
  const previous = previousPages.pop();
  if (!previous) return;
  selectedProjectId = previous.detail;
  activeProjectId = previous.active;
  myProjectsSavedOnly = previous.savedOnly;
  $('#globalSearch').value = previous.search;
  setPage(previous.page, true);
};
function setPage(page, returning = false) {
  if (!returning && currentPage !== page) {
    previousPages.push({
      page: currentPage,
      detail: detailId,
      active: activeProjectId,
      savedOnly: myProjectsSavedOnly,
      search: $('#globalSearch').value,
    });
    if (previousPages.length > 50) previousPages.shift();
  }
  if (page === 'project-detail') detailId = selectedProjectId;
  const back = $('#pageBack');
  back.hidden = !previousPages.length;
  back.title = previousPages.length ? 'Back to ' + pageNames[previousPages.at(-1).page] : 'Back';
  if (currentPage === 'circuit-workspace' && page !== 'circuit-workspace') flushCircuitAutoSave();
  if (currentPage === 'simulation-lab' && page !== 'simulation-lab') demoRunning = false;
  if (page !== 'my-projects') $('#globalSearch').value = '';
  currentPage = page;
  document
    .querySelectorAll('.nav-item[data-page]')
    .forEach((item) =>
      item.classList.toggle(
        'active',
        item.dataset.page === (page === 'project-detail' ? 'my-projects' : page),
      ),
    );
  $('#crumbCurrent').textContent = pageNames[page] || 'Workspace';
  document.title = (pageNames[page] || 'Workspace') + ' · ECE LAB';
  persistNavState();
  setMenu(false);
  window.scrollTo(0, 0);
  return renderPage();
}
const projectCard = (p) =>
  `<article class="project-card"><div class="project-topline"><span class="category-tag">${escapeHTML(p.category)}</span><span class="level-tag">${escapeHTML(p.level)}</span></div><h3>${escapeHTML(p.title)}</h3><p>${escapeHTML(p.summary)}</p><div class="card-meta"><span class="board-pill">${escapeHTML(p.board || 'Board unselected')}</span><span class="card-actions"><button type="button" class="project-delete" data-delete-project="${p.id}" aria-label="Delete ${escapeHTML(p.title)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>Delete</button><button class="save-button ${p.saved ? 'saved' : ''}" data-save="${p.id}" aria-label="${p.saved ? 'Unsave' : 'Save'} ${escapeHTML(p.title)}">${p.saved ? '★ Saved' : '☆ Save'}</button><button class="open-project" data-open="${p.id}">Open project</button></span></div></article>`;
function pageHeading(title, description, action = '') {
  return `<div class="page-heading"><div><div class="eyebrow">ECE LAB / WORKSPACE</div><h1>${escapeHTML(title)}</h1><p>${escapeHTML(description)}</p></div>${action ? `<div class="heading-actions">${action}</div>` : ''}</div>`;
}
async function renderProjectList(savedOnly = false, query = '') {
  const projects = await api(savedOnly ? '/projects?saved=true' : '/projects');
  allProjects = projects;
  const categories = [...new Set(projects.map((p) => p.category))].sort();
  const title = 'My Projects';
  const description = savedOnly
    ? 'Saved projects in this workspace.'
    : 'Search your projects and browse example projects.';
  return `${pageHeading(title, description)}<div class="filter-bar"><label class="search-input-wrap"><span>⌕</span><input aria-label="Search projects" id="listSearch" value="${escapeHTML(query)}" placeholder="Search project name, category, notes…"></label><select aria-label="Difficulty" id="levelFilter"><option value="">All difficulties</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select><select aria-label="Project category" id="categoryFilter"><option value="">All categories</option>${categories.map((x) => `<option>${escapeHTML(x)}</option>`).join('')}</select><select aria-label="Sort order" id="projectSort"><option value="newest">Newest first</option><option value="title">Title A–Z</option></select><select aria-label="Saved projects" id="savedFilter"><option value="all" ${savedOnly ? '' : 'selected'}>All projects</option><option value="saved" ${savedOnly ? 'selected' : ''}>Saved only</option></select><span class="results-count">${projects.length} projects</span></div><div class="project-grid" id="projectResults">${projects.map(projectCard).join('')}</div>${projects.length ? '' : '<div class="empty-state"><strong>No matching projects</strong>Try another search or create a new workspace.<br><button class="button-primary" id="emptyCreate">Create project</button></div>'}`;
}
async function renderComponents() {
  const components = await api('/components');
  componentCatalog = components;
  return `${pageHeading('Component Library', 'Inspect a 3D model or add a part to your circuit. Verify the exact part and pinout before wiring.', '<button class="button-secondary" data-page="microcontroller-library">Browse microcontrollers</button>')}<div class="filter-bar"><label class="search-input-wrap"><span>⌕</span><input aria-label="Find a component" id="librarySearch" placeholder="Search by component, family, protocol…"></label><select aria-label="Component category" id="componentCategory"><option value="">All categories</option>${[...new Set(components.map((c) => c.category))].map((x) => `<option>${escapeHTML(x)}</option>`).join('')}</select><span class="results-count">${components.length} components</span></div><div class="data-grid" id="componentResults">${components.map(componentCard).join('')}</div><div id="componentsEmpty" class="empty-state" hidden><strong>No matching components</strong>Try another name or category.</div>`;
}
const componentCard = (c) =>
  `<article class="library-card component-card" data-search="${escapeHTML(JSON.stringify(c).toLowerCase())}" data-category="${escapeHTML(c.category)}"><div class="component-art-panel kind-${componentVisualType(c)}"><span class="component-art">${componentIllustration(c)}</span><span class="component-art-label">Concept illustration</span></div><div class="library-head"><div><h3>${escapeHTML(c.name)}</h3><p>${escapeHTML(c.note)}</p></div></div><div class="library-meta"><span class="meta-chip">${escapeHTML(c.category)}</span>${c.maker && !c.maker.startsWith('Multiple vendors') ? '<span class="meta-chip">' + escapeHTML(c.maker) + '</span>' : ''}${c.protocols.map((p) => `<span class="meta-chip">${escapeHTML(p)}</span>`).join('')}</div><div class="library-meta"><button class="button-secondary" data-component-inspect="${escapeHTML(c.id)}">View in 3D</button><button class="button-secondary" data-add-to-circuit="${escapeHTML(c.id)}" data-part-name="${escapeHTML(c.name)}">Add to circuit</button></div></article>`;

function componentVisualType(component) {
  const label =
    `${component?.id || ''} ${component?.name || ''} ${component?.category || ''}`.toLowerCase();
  if (
    /microcontroller board|^board-|devkit|arduino|stm32|raspberry pi pico|esp32|esp8266/.test(label)
  )
    return 'board';
  if (/integrated circuit/.test(label)) return 'chip';
  if (/sensor/.test(label)) return 'sensor';
  if (/actuator|motor|servo|relay|solenoid/.test(label)) return 'motor';
  if (/communication|bluetooth|lora|gsm|lte|rfid|can bus|radio/.test(label)) return 'radio';
  if (/power|battery|charger|regulator|converter|solar/.test(label)) return 'power';
  if (/capacitor/.test(label)) return 'capacitor';
  if (/diode|led/.test(label)) return 'diode';
  if (/resistor/.test(label)) return 'resistor';
  if (/passive|transistor|mosfet|inductor/.test(label)) return 'passive';
  if (/connector|header|jumper|switch|breadboard/.test(label)) return 'connector';
  return 'chip';
}

const viewerState = { component: null, yaw: -0.58, pitch: 0.62, zoom: 1, drag: null };

function viewerComponent(componentId) {
  return componentCatalog.find((part) => part.id === componentId) || componentCatalog[0];
}

function addViewerBox(meshes, center, size, color, label = '') {
  const [x, y, z] = center;
  const [sx, sy, sz] = size;
  const vertices = [
    [x - sx / 2, y - sy / 2, z - sz / 2],
    [x + sx / 2, y - sy / 2, z - sz / 2],
    [x + sx / 2, y + sy / 2, z - sz / 2],
    [x - sx / 2, y + sy / 2, z - sz / 2],
    [x - sx / 2, y - sy / 2, z + sz / 2],
    [x + sx / 2, y - sy / 2, z + sz / 2],
    [x + sx / 2, y + sy / 2, z + sz / 2],
    [x - sx / 2, y + sy / 2, z + sz / 2],
  ];
  const faces = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ];
  faces.forEach((indices) =>
    meshes.push({ vertices: indices.map((index) => vertices[index]), color, label }),
  );
}

function addViewerCylinder(meshes, center, radius, length, axis, color, segments = 32) {
  const [x, y, z] = center;
  const rings = [[], []];
  for (let end = 0; end < 2; end++) {
    const along = ((end ? 1 : -1) * length) / 2;
    for (let i = 0; i < segments; i++) {
      const angle = (Math.PI * 2 * i) / segments;
      const a = Math.cos(angle) * radius;
      const b = Math.sin(angle) * radius;
      rings[end].push(
        axis === 'x'
          ? [x + along, y + a, z + b]
          : axis === 'y'
            ? [x + a, y + along, z + b]
            : [x + a, y + b, z + along],
      );
    }
  }
  meshes.push({ vertices: [...rings[0]].reverse(), color, label: '' });
  meshes.push({ vertices: rings[1], color, label: '' });
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    meshes.push({
      vertices: [rings[0][i], rings[0][next], rings[1][next], rings[1][i]],
      color,
      label: '',
    });
  }
}

function componentViewerMeshes(component) {
  const type = componentVisualType(component);
  const mesh = [];
  const box = (center, size, color, label) => addViewerBox(mesh, center, size, color, label);
  const cylinder = (center, radius, length, axis, color) =>
    addViewerCylinder(mesh, center, radius, length, axis, color);
  if (detailedPart(component, type, mesh, box, cylinder)) return mesh;
  if (type === 'motor') {
    cylinder([0, 0, 0.03], 0.39, 0.78, 'x', '#a9b3b7');
    cylinder([-0.41, 0, 0.03], 0.31, 0.08, 'x', '#d2d8d9');
    cylinder([0.46, 0, 0.03], 0.085, 0.48, 'x', '#c0c7c8');
    cylinder([-0.14, 0, 0.03], 0.4, 0.12, 'x', '#78858a');
    box([-0.51, -0.16, 0.03], [0.16, 0.065, 0.096], '#d69332');
    box([-0.51, 0.16, 0.03], [0.16, 0.065, 0.096], '#d69332');
  } else if (type === 'resistor') {
    cylinder([0, 0, 0], 0.146, 0.65, 'x', '#ebcb8b');
    for (const side of [-1, 1]) {
      cylinder([side * 0.289, 0, 0], 0.163, 0.124, 'x', '#ebcb8b');
      cylinder([side * 0.353, 0, 0], 0.139, 0.035, 'x', '#e7c183');
      cylinder([side * 0.379, 0, 0], 0.089, 0.029, 'x', '#d1a970');
    }
    cylinder([-0.59, 0, 0], 0.035, 0.48, 'x', '#aeb8ba');
    cylinder([0.59, 0, 0], 0.035, 0.48, 'x', '#aeb8ba');
    [-0.21, -0.05, 0.12, 0.27].forEach((x, i) =>
      cylinder(
        [x, 0, 0],
        i === 3 ? 0.167 : 0.154,
        0.045,
        'x',
        ['#8e523e', '#b94b35', '#704335', '#c09b51'][i],
      ),
    );
  } else if (type === 'capacitor') {
    cylinder([0, 0, 0.13], 0.29, 0.72, 'z', '#397d99');
    cylinder([0, 0, 0.51], 0.29, 0.06, 'z', '#b9c3c3');
    cylinder([-0.1, 0, -0.39], 0.035, 0.42, 'z', '#c7ae67');
    cylinder([0.1, 0, -0.39], 0.035, 0.42, 'z', '#c7ae67');
  } else if (type === 'diode') {
    cylinder([0, 0, 0], 0.16, 0.64, 'x', '#303b42');
    cylinder([-0.48, 0, 0], 0.035, 0.32, 'x', '#adb7ba');
    cylinder([0.48, 0, 0], 0.035, 0.32, 'x', '#adb7ba');
    cylinder([0.2, 0, 0], 0.165, 0.07, 'x', '#c3c9c9');
  } else if (type === 'passive') {
    box([0, 0, 0.13], [0.42, 0.34, 0.3], '#26343c', 'TRANSISTOR');
    [-0.15, 0, 0.15].forEach((x) => cylinder([x, 0, -0.16], 0.035, 0.4, 'z', '#c2a75f'));
  } else if (type === 'connector') {
    box([0, 0, 0.1], [1.25, 0.72, 0.48], '#d1b05d', 'CONNECTOR');
    for (let i = 0; i < 4; i++)
      cylinder([-0.42 + i * 0.28, 0.01, 0.36], 0.09, 0.025, 'z', '#34454a');
    for (let i = 0; i < 4; i++)
      box([-0.42 + i * 0.28, -0.44, -0.06], [0.07, 0.08, 0.26], '#d4b56b');
  } else {
    box([0, 0, 0.05], [0.9, 0.72, 0.28], '#26343e', 'IC');
    for (let i = 0; i < 4; i++) {
      const offset = -0.27 + i * 0.18;
      box([offset, -0.42, -0.04], [0.055, 0.17, 0.12], '#c8aa67');
      box([offset, 0.42, -0.04], [0.055, 0.17, 0.12], '#c8aa67');
    }
  }
  return mesh;
}

function drawComponentViewer() {
  const canvas = $('#componentViewerCanvas');
  const component = viewerState.component;
  if (!canvas || !component || !$('#componentViewerDialog')?.open) return;
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width < 2 || bounds.height < 2) return;
  const dpr = viewerState.drag ? 1 : 2;
  canvas.width = Math.round(bounds.width * dpr);
  canvas.height = Math.round(bounds.height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const width = bounds.width;
  const height = bounds.height;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#f8fbfd');
  gradient.addColorStop(1, '#eaf0f3');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  const scale = Math.min(width * 0.49, height * 0.45) * viewerState.zoom;
  ctx.save();
  ctx.translate(width * 0.5, height * 0.81);
  ctx.scale(1, 0.14);
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, scale * 0.75);
  shadow.addColorStop(0, 'rgba(22,38,65,.18)');
  shadow.addColorStop(1, 'rgba(22,38,65,0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(-scale, -scale, scale * 2, scale * 2);
  ctx.restore();
  paintParts(
    ctx,
    projectModel(
      componentViewerMeshes(component),
      viewerState.yaw,
      viewerState.pitch,
      scale,
      width / 2,
      height * 0.51,
    ),
  );
}

function selectViewerComponent(componentId) {
  const component = viewerComponent(componentId);
  if (!component) return;
  viewerState.component = component;
  viewerState.zoom = 1;
  const title = $('#componentViewerTitle');
  const details = $('#componentViewerDetails');
  const select = $('#componentViewerSelect');
  if (title) title.textContent = component.name;
  if (select) select.value = component.id;
  if (details)
    details.innerHTML = `<div class="viewer-category">${escapeHTML(component.category)}</div><h3>${escapeHTML(component.name)}</h3><p>${escapeHTML(component.note || 'Catalogue illustration for component identification.')}</p><dl class="viewer-specs"><div><dt>Manufacturer / family</dt><dd>${escapeHTML(component.maker || 'Not specified')}</dd></div><div><dt>Catalog model</dt><dd>${escapeHTML(component.model || component.model_number || 'Family reference')}</dd></div><div><dt>Protocols</dt><dd>${component.protocols?.length ? component.protocols.map(escapeHTML).join(', ') : 'Not listed'}</dd></div><div><dt>Electrical limits</dt><dd>Verify the exact part datasheet</dd></div></dl><div class="viewer-disclaimer">This is a category-level concept model. It is not a manufacturer CAD model, exact footprint, or pinout drawing.</div>`;
  drawComponentViewer();
}

async function openComponentViewer(componentId = '') {
  if (!componentCatalog.length) componentCatalog = await api('/components');
  const select = $('#componentViewerSelect');
  if (!select) return;
  select.innerHTML = componentCatalog
    .map((part) => `<option value="${escapeHTML(part.id)}">${escapeHTML(part.name)}</option>`)
    .join('');
  const dialog = $('#componentViewerDialog');
  if (!dialog.open) dialog.showModal();
  selectViewerComponent(componentId || componentCatalog[0]?.id);
}

function bindComponentViewerEvents() {
  const page = $('#pageContent');
  if (!page || page.dataset.viewerBound) return;
  page.dataset.viewerBound = 'true';
  page.addEventListener('click', (event) => {
    const inspect = event.target.closest('[data-component-inspect]');
    const browse = event.target.closest('[data-open-component-viewer]');
    if (!inspect && !browse) return;
    event.preventDefault();
    openComponentViewer(inspect?.dataset.componentInspect || '');
  });
}

function initComponentViewer() {
  const dialog = $('#componentViewerDialog');
  const canvas = $('#componentViewerCanvas');
  if (!dialog || !canvas) return;
  $('#componentViewerClose').addEventListener('click', () => dialog.close());
  $('#componentViewerDone').addEventListener('click', () => dialog.close());
  $('#componentViewerSelect').addEventListener('change', (event) =>
    selectViewerComponent(event.target.value),
  );
  $('#componentZoomIn').addEventListener('click', () => {
    viewerState.zoom = Math.min(2.25, viewerState.zoom + 0.12);
    drawComponentViewer();
  });
  $('#componentZoomOut').addEventListener('click', () => {
    viewerState.zoom = Math.max(0.55, viewerState.zoom - 0.12);
    drawComponentViewer();
  });
  $('#componentRotateLeft').addEventListener('click', () => {
    viewerState.yaw -= Math.PI / 8;
    drawComponentViewer();
  });
  $('#componentRotateRight').addEventListener('click', () => {
    viewerState.yaw += Math.PI / 8;
    drawComponentViewer();
  });
  $('#componentViewerReset').addEventListener('click', () => {
    viewerState.yaw = -0.58;
    viewerState.pitch = 0.62;
    viewerState.zoom = 1;
    drawComponentViewer();
  });
  canvas.addEventListener('pointerdown', (event) => {
    viewerState.drag = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!viewerState.drag) return;
    viewerState.yaw += (event.clientX - viewerState.drag.x) * 0.012;
    viewerState.pitch = Math.max(
      0,
      Math.min(Math.PI, viewerState.pitch + (event.clientY - viewerState.drag.y) * 0.009),
    );
    viewerState.drag = { x: event.clientX, y: event.clientY };
    drawComponentViewer();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) =>
    canvas.addEventListener(type, () => {
      if (viewerState.drag) {
        viewerState.drag = null;
        drawComponentViewer();
      }
    }),
  );
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      viewerState.zoom = Math.max(
        0.55,
        Math.min(2.25, viewerState.zoom - Math.sign(event.deltaY) * 0.08),
      );
      drawComponentViewer();
    },
    { passive: false },
  );
  window.addEventListener('resize', drawComponentViewer);
  window.addEventListener('resize', drawAssemblyScene);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

async function renderBoards() {
  const [boards, parts] = await Promise.all([api('/boards'), api('/components')]);
  componentCatalog = parts;
  const boardPreview = (b) => {
    const part = parts.find(
      (c) => c.id === 'board-' + b.id.replace(/-family$/, '').replace('rp2040-pico', 'pico'),
    );
    if (!part) return '';
    return (
      '<button class="board-art" data-component-inspect="' +
      escapeHTML(part.id) +
      '" aria-label="Inspect ' +
      escapeHTML(b.name) +
      ' in 3D">' +
      componentIllustration(part) +
      '<span>View 3D ↗</span></button>'
    );
  };
  return `${pageHeading('Microcontroller Library', 'Board family profiles to help you choose the right starting point.')}<div class="notice"><b>Pin safety</b> — these are family profiles, not exact pinout definitions. Select a specific board revision and consult its manufacturer documentation before wiring.</div><div class="data-grid">${boards.map((b) => `<article class="library-card board-card">${boardPreview(b)}<div class="library-head"><div><h3>${escapeHTML(b.name)}</h3><p>${escapeHTML(b.details)}</p></div></div><div class="library-meta"><span class="meta-chip">${escapeHTML(b.family)}</span><span class="meta-chip">${escapeHTML(b.vendor)}</span><span class="meta-chip">${escapeHTML(b.compatibility)}</span><button class="button-secondary choose-board" data-board="${escapeHTML(b.name)}">Use in new project</button></div></article>`).join('')}</div>`;
}
const lessons = [
  {
    id: 'circuit-basics',
    track: 'Foundations',
    title: 'Voltage, current, and resistance',
    body: 'Voltage is the potential difference that drives charge through a circuit. Current is the rate of charge flow. Resistance describes opposition to current. For an ideal resistor, Ohm’s law relates them: V = I × R. A real design also needs part ratings and a suitable supply.',
    question: 'A 1 kΩ resistor has 2 V across it. What current follows from Ohm’s law?',
    choices: ['2 mA', '2 A', '500 mA'],
    correct: 0,
  },
  {
    id: 'logic-levels',
    track: 'Digital electronics',
    title: 'Logic levels and input limits',
    body: 'Digital inputs interpret voltage ranges as logical states. The exact thresholds and absolute maximum ratings depend on the chosen device. A signal that is acceptable for one board can damage another. Check the exact datasheet and use level shifting when needed.',
    question: 'What should you verify before connecting a sensor output to a controller input?',
    choices: [
      'The sensor color',
      'Voltage thresholds and input ratings for both exact parts',
      'Only the wire length',
    ],
    correct: 1,
  },
  {
    id: 'interfaces',
    track: 'Embedded systems',
    title: 'Digital buses at a glance',
    body: 'UART uses separate transmit and receive signals and a shared baud rate. I²C uses clock and data lines with addressed devices and pull-up requirements. SPI uses a clock, data lines, and chip select. Board pin multiplexing and voltage levels remain device-specific.',
    question: 'Which bus uses an address on a shared clock-and-data pair?',
    choices: ['I²C', 'UART', 'Single-ended analog'],
    correct: 0,
  },
  {
    id: 'power-domains',
    track: 'Safety',
    title: 'Power domains and grounds',
    body: 'A design may have separate logic and motor supplies. Their voltage, current capacity, transient behavior, and return paths must match the parts. A shared ground is often required for signal reference, but the right topology depends on the design. Never infer a safe supply from a generic component name.',
    question: 'Can a generic GPIO pin directly power a DC motor?',
    choices: [
      'Yes, if the motor is small',
      'No; use an appropriately selected driver and supply',
      'Only when PWM is enabled',
    ],
    correct: 1,
  },
  {
    id: 'firmware-structure',
    track: 'Programming',
    title: 'A small embedded program',
    body: 'A typical Arduino-style program initializes peripherals in setup() and repeatedly executes loop(). Keep sensor acquisition, decision logic, and output control distinct. Add timeouts and safe output states, then test the code against the actual board and wiring.',
    question: 'When does setup() normally run?',
    choices: [
      'Once when the program starts',
      'Before every line in loop()',
      'Only when a sensor changes',
    ],
    correct: 0,
  },
  {
    id: 'reading-datasheets',
    track: 'Engineering practice',
    title: 'Find the right datasheet details',
    body: 'Confirm the exact manufacturer part number and revision. Look up recommended operating conditions, absolute maximum ratings, pin functions, timing, current requirements, thermal limits, and application notes. Absolute maximum ratings describe stress limits, not normal operating targets.',
    question: 'Are absolute maximum ratings normal operating targets?',
    choices: ['Yes', 'No; use recommended operating conditions', 'Only for motors'],
    correct: 1,
  },
];
async function renderLearning() {
  if (activeLesson) {
    const lesson = lessons.find((x) => x.id === activeLesson);
    return `${pageHeading(lesson.title, lesson.track, `<button class="button-secondary" id="backLessons">All lessons</button>`)}<article class="lesson-sheet"><div class="eyebrow">PRACTICAL NOTE</div><p class="lesson-body">${escapeHTML(lesson.body)}</p><div class="quiz-block"><h2>Check your understanding</h2><p>${escapeHTML(lesson.question)}</p><div class="quiz-choices">${lesson.choices.map((choice, i) => `<button class="quiz-choice" data-answer="${i}">${escapeHTML(choice)}</button>`).join('')}</div><div id="quizResult" aria-live="polite"></div></div></article>`;
  }
  return `${pageHeading('Learning center', 'Short lessons for practical electronics and embedded development.')}<div class="learning-grid">${lessons.map((x) => `<article class="learning-item"><div class="eyebrow">${escapeHTML(x.track)}</div><h2>${escapeHTML(x.title)}</h2><p>${escapeHTML(x.body.slice(0, 105))}…</p><button class="text-link" data-lesson="${x.id}">Read lesson <span>→</span></button></article>`).join('')}</div>`;
}
async function renderDocs() {
  const docs = await api('/docs-content');
  return `${pageHeading('Documentation', 'How this local development workspace works.')}<div class="doc-list">${docs.map((d) => `<article class="doc-card"><h3>${escapeHTML(d.title)}</h3><p>${escapeHTML(d.description)}</p></article>`).join('')}</div>`;
}
async function renderProjectDetail() {
  activeProjectId = selectedProjectId;
  const p = await api(`/projects/${selectedProjectId}`);
  return `${pageHeading(p.title, `${p.category} · ${p.level}`, `<button class="button-secondary" id="openDetailCircuit">Open circuit</button><button class="button-secondary" id="openDetailCode">Code studio</button><button class="button-secondary" id="exportProjectJson">Export JSON</button><button class="button-secondary" id="exportProjectReport">Project report</button>`)}<div class="notice"><b>Project outline</b> — plan, circuit, source, and preview workspaces are saved separately under this project. Electrical validation, compilation, and physical results are never implied.</div><div class="doc-list"><article class="doc-card"><div class="eyebrow">PROJECT CATEGORY</div><h3 style="margin-top:8px">${escapeHTML(p.category)}</h3><p>Difficulty: ${escapeHTML(p.level)}</p></article><article class="doc-card"><div class="eyebrow">MICROCONTROLLER PROFILE</div><h3 style="margin-top:8px">${escapeHTML(p.board)}</h3><p>Confirm the exact board revision before relying on pin mappings or electrical limits.</p></article><article class="doc-card" style="grid-column:1/-1"><div class="eyebrow">PROJECT NOTES</div><h3 style="margin-top:8px">Summary</h3><p>${escapeHTML(p.summary || 'No project notes have been added yet.')}</p></article><article class="doc-card"><div class="eyebrow">WORKSPACE STATUS</div><h3 style="margin-top:8px">Local project record</h3><p>Created ${escapeHTML(p.created_at)}. ${p.saved ? 'This project is saved.' : 'This project is not saved to favorites yet.'}</p><div class="library-meta"><button class="save-button ${p.saved ? 'saved' : ''}" id="detailSave">${p.saved ? '★ Saved' : '☆ Save project'}</button><button class="button-secondary" id="editProject">Edit details</button><button class="button-secondary" id="duplicateProject">Duplicate</button><button class="button-secondary danger-action" id="deleteProject">Delete</button></div></article><article class="doc-card"><div class="eyebrow">WORKSPACES</div><h3 style="margin-top:8px">Engineering tools</h3><div class="workspace-links"><button data-page="circuit-workspace">Circuit Workspace</button><button data-page="code-studio">Code Studio</button><button data-page="three-d-studio">3D Model Studio</button><button data-page="pcb-workspace">PCB Workspace</button></div></article></div>`;
}
async function getActiveProject(projects) {
  if (!projects.length) {
    activeProjectId = null;
    return null;
  }
  const valid = projects.some((p) => p.id === Number(activeProjectId));
  if (!valid) activeProjectId = projects[0].id;
  return projects.find((p) => p.id === Number(activeProjectId));
}
function projectSelect(projects) {
  return `<label class="project-select-label">Project<select id="activeProjectSelect">${projects.map((p) => `<option value="${p.id}" ${Number(activeProjectId) === p.id ? 'selected' : ''}>${escapeHTML(p.title)}</option>`).join('')}</select></label>`;
}
const catalogPinsNote =
  'Exact board revision and pin definitions are not provided by this catalogue.';
async function renderCircuit() {
  const requestVersion = renderVersion;
  const projects = await api('/projects'),
    parts = await api('/components');
  componentCatalog = parts;
  if (!projects.length)
    return `${pageHeading('Circuit Workspace', 'Create a project before assembling a circuit.')}<button class="button-primary" id="circuitCreateProject">Create a project</button>`;
  if (requestVersion !== renderVersion) return;
  const activeProject = await getActiveProject(projects);
  circuitUndo = [];
  circuitRedo = [];
  const received = await api(`/projects/${activeProjectId}/circuit`);
  if (requestVersion !== renderVersion) return;
  let restoredLabel = '';
  if (pendingCircuitRestore && pendingCircuitRestore.projectId === Number(activeProjectId)) {
    circuitModel = {
      project_id: Number(activeProjectId),
      ...structuredClone(pendingCircuitRestore.workspace),
      updated_at: pendingCircuitRestore.created_at || null,
    };
    restoredLabel = 'Restored from history · unsaved';
    pendingCircuitRestore = null;
  } else {
    circuitModel = received;
  }
  selectedNodeId = null;
  pendingPin = null;
  if (queuedComponent) {
    const part = parts.find((p) => p.id === queuedComponent);
    if (part) {
      circuitModel.nodes.push({
        id: `node-${crypto.randomUUID()}`,
        component_id: part.id,
        label: part.name,
        x: 70 + (circuitModel.nodes.length % 3) * 260,
        y: 65 + Math.floor(circuitModel.nodes.length / 3) * 190,
        pins: starterPins(part.id),
        metadata_source: 'catalogue',
      });
      queuedComponent = null;
    }
  }
  return `${pageHeading('Circuit Workspace', activeProject?.title || 'Untitled project', `<button class="button-secondary" id="circuitHistory"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4v5h5M3 9a9 9 0 1 1 0 6M12 7v5l3 2"/></svg>History</button><button class="button-secondary" data-page="code-studio">Code &amp; test</button><button class="button-primary" id="circuitSave">Save workspace</button>`)}<div class="engineering-notice"><b>Electrical review required.</b> Checks cover circuit structure only. Verify pinouts, voltage and current before wiring.</div><div class="circuit-toolbar">${projectSelect(projects)}<span id="circuitSaveState" class="state-note">${restoredLabel || `Loaded ${circuitModel.updated_at ? 'saved workspace' : 'new workspace'}`}</span><div class="tool-group"><button class="button-secondary" id="circuitCopy" title="Copy selected block">Copy</button><button class="button-secondary" id="circuitPaste" title="Paste copied block">Paste</button><button class="button-secondary" id="circuitUndo" title="Undo">Undo</button><button class="button-secondary" id="circuitRedo" title="Redo">Redo</button></div><div class="tool-group"><button class="button-secondary" id="circuitZoomOut" aria-label="Zoom out">−</button><span class="zoom-label" id="circuitZoomLabel">${Math.round((circuitModel.zoom || 1) * 100)}%</span><button class="button-secondary" id="circuitZoomIn" aria-label="Zoom in">＋</button></div></div><div class="circuit-layout"><aside class="tool-rail"><div class="tool-title">Parts catalogue</div><input class="rail-search" id="partSearch" placeholder="Filter parts" aria-label="Filter parts"><p class="property-empty" id="partMiss" hidden>No parts match your search.</p><div class="parts-list" id="partsList">${parts.map((p) => `<button class="part-option" draggable="true" data-add-part="${escapeHTML(p.id)}" data-part-name="${escapeHTML(p.name)}"><span class="part-glyph kind-${componentVisualType(p)}">${componentIllustration(p)}</span><span><b>${escapeHTML(p.name)}</b><small>${escapeHTML(p.category)}</small></span><span class="part-add" aria-hidden="true">+</span></button>`).join('')}<button class="part-option custom-part" id="addCustomPart"><span class="part-glyph">＋</span><span><b>Custom component</b><small>Add user-described part</small></span></button></div></aside><section class="circuit-stage"><div class="canvas-meta"><span>SCHEMATIC CANVAS · STRUCTURAL VIEW</span><span id="wireModeLabel">Click a terminal, then another to draw a wire</span></div><div id="circuitViewport" class="circuit-viewport"><div id="circuitWorld" class="circuit-world"><svg id="wireLayer" class="wire-layer" aria-hidden="true"></svg><div id="circuitNodes"></div></div></div><div id="validationPanel" class="validation-panel"><span class="status-dot amber"></span><span>Electrical status: <b>unverified</b>. Add exact terminal metadata, then run structural checks.</span></div></section><aside class="property-panel" id="circuitProperties"><div class="tool-title">Properties</div><div class="property-empty">Select a component to review or edit its user-entered terminal labels.</div></aside></div>`;
}
function renderCircuitNodes() {
  if (
    pendingPin &&
    !circuitModel.nodes
      .find((n) => n.id === pendingPin.node)
      ?.pins.some((p) => p.id === pendingPin.pin)
  ) {
    pendingPin = null;
    $('#wireModeLabel').textContent = 'Choose a terminal';
  }
  refreshBench();
  const host = $('#circuitNodes');
  if (!host) return;
  host.innerHTML = circuitModel.nodes
    .map(
      (node) =>
        `<article class="circuit-node ${selectedNodeId === node.id ? 'selected' : ''}" data-node-id="${escapeHTML(node.id)}" style="left:${node.x}px;top:${node.y}px"><header class="node-head"><span class="node-symbol kind-${componentVisualType(componentCatalog.find((part) => part.id === node.component_id))}">${componentIllustration(componentCatalog.find((part) => part.id === node.component_id))}</span><span class="node-title">${escapeHTML(node.label)}</span><button class="node-remove" data-remove-node="${escapeHTML(node.id)}" aria-label="Remove ${escapeHTML(node.label)}">×</button></header><div class="node-part">${escapeHTML(node.component_id)} · ${node.metadata_source === 'user_entered' ? 'user entry' : 'catalogue record'}</div><div class="node-pins">${node.pins.length ? node.pins.map((pin) => `<button class="node-pin ${pendingPin?.node === node.id && pendingPin?.pin === pin.id ? 'pin-pending' : ''}" data-node-pin="${escapeHTML(node.id)}" data-pin-id="${escapeHTML(pin.id)}"><i></i><span>${escapeHTML(pin.name)}</span><small>${escapeHTML(pin.direction)}</small></button>`).join('') : '<div class="no-pins">No pin map in catalogue</div>'}</div></article>`,
    )
    .join('');
  host.querySelectorAll('[data-remove-node]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      pushCircuitUndo();
      circuitModel.nodes = circuitModel.nodes.filter((n) => n.id !== b.dataset.removeNode);
      circuitModel.edges = circuitModel.edges.filter(
        (x) => x.source !== b.dataset.removeNode && x.target !== b.dataset.removeNode,
      );
      selectedNodeId = null;
      renderCircuitNodes();
      renderCircuitProperties();
      drawCircuitWires();
    }),
  );
  host.querySelectorAll('.circuit-node').forEach((card) => {
    card.addEventListener('pointerdown', startNodeDrag);
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-node-pin]') || e.target.closest('[data-remove-node]')) return;
      selectedNodeId = card.dataset.nodeId;
      renderCircuitNodes();
      renderCircuitProperties();
    });
  });
  host.querySelectorAll('[data-node-pin]').forEach((button) =>
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      handlePinClick(button.dataset.nodePin, button.dataset.pinId);
    }),
  );
  drawCircuitWires();
}
function renderCircuitProperties() {
  const pane = $('#circuitProperties');
  if (!pane) return;
  const node = circuitModel.nodes.find((n) => n.id === selectedNodeId);
  if (!node) {
    pane.innerHTML =
      '<div class="tool-title">Properties</div><div class="property-empty">Select a component to review or edit its user-entered terminal labels.</div>';
    return;
  }
  const catalogPart = componentCatalog.find((part) => part.id === node.component_id);
  pane.innerHTML = `<div class="tool-title">Component properties</div>${catalogPart ? `<button class="button-secondary component-inspect-wide" data-component-inspect="${escapeHTML(catalogPart.id)}">Inspect ${escapeHTML(catalogPart.name)} in 3D</button>` : ''}<label class="field-label">Display name<input id="nodeLabelInput" value="${escapeHTML(node.label)}" maxlength="100"></label><div class="property-meta"><span class="meta-chip">${escapeHTML(node.component_id)}</span><span class="meta-chip">${node.metadata_source === 'user_entered' ? 'User-entered metadata' : 'Catalogue reference only'}</span></div><div class="pin-editor-head"><b>Terminal labels</b><small>${node.pins.length} added</small></div>${node.pins.map((pin) => `<div class="pin-edit-row"><span>${escapeHTML(pin.name)}</span><small>${escapeHTML(pin.direction)} · ${escapeHTML(pin.signal_type)}</small><button data-remove-pin="${escapeHTML(pin.id)}" aria-label="Remove terminal">×</button></div>`).join('')}<form id="addPinForm" class="pin-form"><label class="field-label">Add user-entered terminal<input name="name" required maxlength="80" placeholder="Use the exact datasheet label"></label><div class="pin-form-grid"><select name="direction"><option value="unknown">Direction unknown</option><option value="input">Input</option><option value="output">Output</option><option value="bidirectional">Bidirectional</option><option value="passive">Passive</option></select><select name="signal_type"><option value="unknown">Type unknown</option><option value="digital">Digital</option><option value="analog">Analog</option><option value="power">Power</option><option value="ground">Ground</option><option value="communication">Communication</option></select></div><label class="field-label">Source note<input name="note" maxlength="180" placeholder="Datasheet page, board revision, etc."></label><button class="button-secondary" type="submit">Add terminal</button></form><div class="engineering-note-small">Manual terminal labels are not verified metadata. Confirm them against the exact part datasheet.</div>`;
  const ledOutput = node.id === 'uno' && node.pins.find((pin) => pin.id === 'D8');
  if (ledOutput) {
    const field = document.createElement('label');
    field.className = 'field-label';
    field.textContent = 'LED output · update the sketch too';
    const select = document.createElement('select');
    select.id = 'ledOutput';
    for (const pin of ['D8', 'D9', 'D10', 'D11', 'D12']) {
      const option = new Option(pin, pin, false, pin === ledOutput.name);
      option.disabled = node.pins.some((p) => p !== ledOutput && p.name === pin);
      select.add(option);
    }
    field.append(select);
    $('#nodeLabelInput').closest('label').after(field);
    select.onchange = () => {
      pushCircuitUndo();
      ledOutput.name = select.value;
      renderCircuitNodes();
      renderCircuitProperties();
      $('#circuitSaveState').textContent =
        'Save the circuit and update the LED pin in Code Studio.';
    };
  }
  $('#nodeLabelInput').addEventListener('input', (e) => {
    node.label = e.target.value;
    const title = document.querySelector(`[data-node-id="${CSS.escape(node.id)}"] .node-title`);
    if (title) title.textContent = node.label;
  });
  $('#nodeLabelInput').addEventListener('change', () => {
    renderCircuitNodes();
    scheduleCircuitAutoSave();
  });
  $('#addPinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      name = String(form.get('name')).trim();
    if (node.pins.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      toast('That terminal label already exists on this component');
      return;
    }
    pushCircuitUndo();
    node.metadata_source = 'user_entered';
    node.pins.push({
      id: `pin-${crypto.randomUUID()}`,
      name,
      direction: form.get('direction'),
      signal_type: form.get('signal_type'),
      note: form.get('note'),
    });
    renderCircuitNodes();
    renderCircuitProperties();
  });
  pane.querySelectorAll('[data-remove-pin]').forEach((b) =>
    b.addEventListener('click', () => {
      pushCircuitUndo();
      node.pins = node.pins.filter((p) => p.id !== b.dataset.removePin);
      circuitModel.edges = circuitModel.edges.filter(
        (edge) =>
          !(edge.source === node.id && edge.source_pin === b.dataset.removePin) &&
          !(edge.target === node.id && edge.target_pin === b.dataset.removePin),
      );
      renderCircuitNodes();
      renderCircuitProperties();
    }),
  );
}
function addCircuitNode(componentId, label, x, y) {
  pushCircuitUndo();
  const node = {
    id: `node-${crypto.randomUUID()}`,
    component_id: componentId,
    label,
    x: Math.round(x / 20) * 20,
    y: Math.round(y / 20) * 20,
    pins: starterPins(componentId),
    metadata_source: componentId === 'user-defined' ? 'user_entered' : 'catalogue',
  };
  circuitModel.nodes.push(node);
  selectedNodeId = node.id;
  renderCircuitNodes();
  renderCircuitProperties();
}
function bindCircuitDragEvents() {
  const viewport = $('#circuitViewport');
  if (!viewport) return;
  changeCircuitZoom(0);
  document.querySelectorAll('[data-add-part]').forEach((button) =>
    button.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData(
        'application/ece-component',
        JSON.stringify({ id: button.dataset.addPart, label: button.dataset.partName }),
      );
      e.dataTransfer.effectAllowed = 'copy';
    }),
  );
  viewport.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  viewport.addEventListener('drop', (e) => {
    e.preventDefault();
    try {
      const item = JSON.parse(e.dataTransfer.getData('application/ece-component')),
        rect = viewport.getBoundingClientRect(),
        zoom = circuitModel.zoom || 1;
      addCircuitNode(
        item.id,
        item.label,
        (e.clientX - rect.left + viewport.scrollLeft) / zoom,
        (e.clientY - rect.top + viewport.scrollTop) / zoom,
      );
    } catch {
      toast('Could not place that catalogue item');
    }
  });
  $('#circuitCopy').addEventListener('click', () => {
    const node = circuitModel.nodes.find((n) => n.id === selectedNodeId);
    if (!node) return toast('Select a component first');
    circuitClipboard = JSON.parse(JSON.stringify(node));
    toast('Component copied');
  });
  $('#circuitPaste').addEventListener('click', () => {
    if (!circuitClipboard) return toast('Copy a component before pasting');
    const node = JSON.parse(JSON.stringify(circuitClipboard));
    node.id = `node-${crypto.randomUUID()}`;
    node.x += 32;
    node.y += 32;
    const pinMap = new Map(node.pins.map((p) => [p.id, `pin-${crypto.randomUUID()}`]));
    node.pins = node.pins.map((pin) => ({ ...pin, id: pinMap.get(pin.id) }));
    pushCircuitUndo();
    circuitModel.nodes.push(node);
    selectedNodeId = node.id;
    renderCircuitNodes();
    renderCircuitProperties();
  });
}
async function flushCircuitAutoSave() {
  if (!circuitAutoSavePending) return;
  clearTimeout(circuitAutoSaveTimer);
  circuitAutoSaveTimer = null;
  const { projectId, snapshot } = circuitAutoSavePending;
  circuitAutoSavePending = null;
  try {
    await api(`/projects/${projectId}/circuit`, {
      method: 'PUT',
      body: snapshot,
    });
    if (
      currentPage === 'circuit-workspace' &&
      Number(activeProjectId) === projectId &&
      $('#circuitSaveState') &&
      !circuitAutoSavePending
    ) {
      $('#circuitSaveState').textContent = 'Auto-saved to history';
    }
  } catch {
    // Keep manual Save workspace available if auto-save fails.
  }
}
function scheduleCircuitAutoSave() {
  if (!activeProjectId) return;
  const projectId = Number(activeProjectId);
  circuitAutoSavePending = { projectId, snapshot: JSON.stringify(circuitModel) };
  clearTimeout(circuitAutoSaveTimer);
  circuitAutoSaveTimer = setTimeout(flushCircuitAutoSave, 1100);
}
function pushCircuitUndo() {
  if ($('#circuitSaveState')) $('#circuitSaveState').textContent = 'Saving to history…';
  circuitUndo.push(JSON.stringify(circuitModel));
  if (circuitUndo.length > 40) circuitUndo.shift();
  circuitRedo = [];
  scheduleCircuitAutoSave();
}
function undoCircuit() {
  if (!circuitUndo.length) return toast('Nothing to undo');
  pendingPin = null;
  circuitRedo.push(JSON.stringify(circuitModel));
  circuitModel = JSON.parse(circuitUndo.pop());
  selectedNodeId = null;
  renderCircuitNodes();
  renderCircuitProperties();
  scheduleCircuitAutoSave();
}
function redoCircuit() {
  if (!circuitRedo.length) return toast('Nothing to redo');
  pendingPin = null;
  circuitUndo.push(JSON.stringify(circuitModel));
  circuitModel = JSON.parse(circuitRedo.pop());
  selectedNodeId = null;
  renderCircuitNodes();
  renderCircuitProperties();
  scheduleCircuitAutoSave();
}
function handlePinClick(nodeId, pinId) {
  if (!pendingPin) {
    pendingPin = { node: nodeId, pin: pinId };
    $('#wireModeLabel').textContent = 'Choose a second terminal to complete the wire';
    renderCircuitNodes();
    return;
  }
  if (pendingPin.node === nodeId && pendingPin.pin === pinId) {
    pendingPin = null;
    $('#wireModeLabel').textContent = 'Click a terminal, then another to draw a wire';
    renderCircuitNodes();
    return;
  }
  pushCircuitUndo();
  circuitModel.edges.push({
    id: `wire-${crypto.randomUUID()}`,
    source: pendingPin.node,
    source_pin: pendingPin.pin,
    target: nodeId,
    target_pin: pinId,
    label: '',
  });
  pendingPin = null;
  $('#wireModeLabel').textContent = 'Click a terminal, then another to draw a wire';
  renderCircuitNodes();
}
function drawCircuitWires() {
  const svg = $('#wireLayer');
  if (!svg) return;
  svg.setAttribute('width', '2200');
  svg.setAttribute('height', '1600');
  // Read actual terminal positions after zoom, text wrapping and layout changes.
  const world = $('#circuitWorld').getBoundingClientRect();
  const zoom = circuitModel.zoom || 1;
  const pins = new Map();
  for (const pin of document.querySelectorAll('[data-node-pin]')) {
    const rect = pin.getBoundingClientRect();
    pins.set(JSON.stringify([pin.dataset.nodePin, pin.dataset.pinId]), {
      left: (rect.left - world.left) / zoom,
      right: (rect.right - world.left) / zoom,
      y: (rect.top + rect.height / 2 - world.top) / zoom,
    });
  }
  svg.innerHTML = circuitModel.edges
    .map((edge) => {
      const a = pins.get(JSON.stringify([edge.source, edge.source_pin]));
      const b = pins.get(JSON.stringify([edge.target, edge.target_pin]));
      if (!a || !b) return '';
      const vertical = a.left < b.right && a.right > b.left;
      const x = vertical || a.left > b.left ? a.left : a.right;
      const end = vertical || b.left > a.left ? b.left : b.right;
      const mid = vertical ? Math.min(x, end) - 42 : (x + end) / 2;
      const color =
        edge.label === 'power'
          ? '#e35047'
          : edge.label === 'ground'
            ? '#62738a'
            : edge.label === 'analog'
              ? '#008f7b'
              : '#3869e5';
      return (
        '<path d="M ' +
        x +
        ' ' +
        a.y +
        ' C ' +
        mid +
        ' ' +
        a.y +
        ', ' +
        mid +
        ' ' +
        b.y +
        ', ' +
        end +
        ' ' +
        b.y +
        '" class="wire-path" style="stroke:' +
        color +
        '"/>'
      );
    })
    .join('');
}
function startNodeDrag(event) {
  if (event.target.closest('button') || event.button !== 0) return;
  const card = event.currentTarget,
    node = circuitModel.nodes.find((n) => n.id === card.dataset.nodeId);
  if (!node) return;
  const startX = event.clientX,
    startY = event.clientY,
    originX = node.x,
    originY = node.y,
    scale = circuitModel.zoom || 1;
  let moved = false;
  card.setPointerCapture(event.pointerId);
  const move = (e) => {
    if (!moved) {
      pushCircuitUndo();
      moved = true;
    }
    node.x = Math.round(Math.max(0, originX + (e.clientX - startX) / scale) / 20) * 20;
    node.y = Math.round(Math.max(0, originY + (e.clientY - startY) / scale) / 20) * 20;
    card.style.left = `${node.x}px`;
    card.style.top = `${node.y}px`;
    drawCircuitWires();
  };
  const end = () => {
    card.removeEventListener('pointermove', move);
    card.removeEventListener('pointerup', end);
    card.removeEventListener('pointercancel', end);
  };
  card.addEventListener('pointermove', move);
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
}
function bindCircuitEvents() {
  if (!$('#circuitViewport')) return;
  $('#activeProjectSelect').addEventListener('change', async (e) => {
    await flushCircuitAutoSave();
    activeProjectId = Number(e.target.value);
    renderPage();
  });

  document.querySelectorAll('[data-add-part]').forEach((button) =>
    button.addEventListener('click', () => {
      pushCircuitUndo();
      const count = circuitModel.nodes.length,
        node = {
          id: `node-${crypto.randomUUID()}`,
          component_id: button.dataset.addPart,
          label: button.dataset.partName,
          x: 50 + (count % 3) * 260,
          y: 55 + Math.floor(count / 3) * 190,
          pins: starterPins(button.dataset.addPart),
          metadata_source: 'catalogue',
        };
      circuitModel.nodes.push(node);
      selectedNodeId = node.id;
      renderCircuitNodes();
      renderCircuitProperties();
    }),
  );

  $('#partSearch').addEventListener('input', (e) => {
    const term = e.target.value.toLowerCase();
    document
      .querySelectorAll('[data-add-part]')
      .forEach((item) => (item.hidden = !item.dataset.partName.toLowerCase().includes(term)));
    $('#partMiss').hidden = !!document.querySelector('[data-add-part]:not([hidden])');
  });
  $('#circuitSave').addEventListener('click', async () => {
    clearTimeout(circuitAutoSaveTimer);
    circuitAutoSaveTimer = null;
    circuitAutoSavePending = null;
    try {
      const result = await api(`/projects/${activeProjectId}/circuit`, {
        method: 'PUT',
        body: JSON.stringify(circuitModel),
      });
      const title =
        result?.project_title ||
        $('#activeProjectSelect')?.selectedOptions?.[0]?.textContent?.trim() ||
        'Circuit workspace';
      $('#circuitSaveState').textContent = `Saved “${title}” to history`;
      toast(`Saved “${title}” to history`);
    } catch (e) {
      toast(e.message);
    }
  });
  $('#circuitHistory')?.addEventListener('click', openCircuitHistory);
  $('#circuitUndo').addEventListener('click', undoCircuit);
  $('#circuitRedo').addEventListener('click', redoCircuit);
  $('#circuitZoomOut').addEventListener('click', () => changeCircuitZoom(-0.1));
  $('#circuitZoomIn').addEventListener('click', () => changeCircuitZoom(0.1));
  renderCircuitNodes();
}
function changeCircuitZoom(delta) {
  circuitModel.zoom = Math.max(0.5, Math.min(1.7, (circuitModel.zoom || 1) + delta));
  $('#circuitWorld').style.transform = `scale(${circuitModel.zoom})`;
  drawCircuitWires();
  $('#circuitZoomLabel').textContent = `${Math.round(circuitModel.zoom * 100)}%`;
}
let currentPlan = null;
const codeDrafts = new Map();
let codeFiles = [];
async function renderCodeStudio() {
  const requestVersion = renderVersion;
  const projects = await api('/projects');
  if (!projects.length)
    return `${pageHeading('Code studio', 'Create a project to store firmware files.')}<button class="button-primary" id="codeCreateProject">Create a project</button>`;
  if (requestVersion !== renderVersion) return;
  const activeProject = await getActiveProject(projects);
  const files = await api(`/projects/${activeProjectId}/firmware`),
    file = files.find((f) => f.filename === 'main.ino') || files[0];
  if (requestVersion !== renderVersion) return;
  codeFiles = files;
  const received = await api('/projects/' + activeProjectId + '/plan');
  if (requestVersion !== renderVersion) return;
  currentPlan = received;
  if (currentPlan && !componentCatalog.length) componentCatalog = await api('/components');
  return `${pageHeading('Code Studio', 'Edit firmware and test supported projects.', `<button class="button-secondary" data-page="simulation-lab">Virtual demos</button><button class="button-secondary" data-open-component-viewer>Inspect parts</button><button class="button-secondary" id="generateCode">Starter code</button><button class="button-secondary" id="downloadCode">Download file</button><button class="button-primary" id="saveCode">Save firmware</button>`)}<div class="engineering-notice"><b>Source editor only.</b> Save or download the source here. Compile and flash it with your board toolchain.</div><div class="circuit-toolbar">${projectSelect(projects)}<span class="state-note">Target profile: ${escapeHTML(projects.find((p) => p.id === Number(activeProjectId))?.board || 'Unselected')}</span><label class="range-inline">Language<select id="codeLanguage"><option value="arduino">Arduino C++</option><option value="c">Embedded C</option><option value="python">Python / MicroPython</option></select></label></div>${currentPlan ? projectTest(currentPlan) : ''}<section class="code-editor-shell"><div class="editor-top"><span class="editor-tab">${escapeHTML(file?.filename || 'main.ino')}</span><span id="codeStatus">${file ? 'Saved file' : 'No firmware file yet'}</span><button class="editor-action" id="copyCode">Copy</button></div><div class="code-body"><pre class="line-numbers" id="lineNumbers">1</pre><textarea id="codeEditor" spellcheck="false" aria-label="Firmware source code">${escapeHTML(file?.content || '// Create a starter template to begin.\n// No board-specific pin assignments have been generated.\n')}</textarea></div><div class="editor-footer"><span id="codeStats">${(file?.content || '').split('\n').length} lines</span><span>Compile status: <b>not compiled</b></span></div></section><div class="notice code-note">Confirm the exact board, pin assignments and circuit before using hardware.</div>`;
}
function codeFilename() {
  const language = $('#codeLanguage')?.value || 'arduino';
  return language === 'c' ? 'main.c' : language === 'python' ? 'main.py' : 'main.ino';
}
function bindCodeEvents() {
  if (!$('#codeEditor')) return;
  $('#activeProjectSelect').addEventListener('change', async (e) => {
    await flushCircuitAutoSave();
    activeProjectId = Number(e.target.value);
    renderPage();
  });
  const projectId = activeProjectId;
  const language = $('#codeLanguage');
  const tab = $('.editor-tab');
  language.value = codeFiles.find((f) => f.filename === tab.textContent)?.language || 'arduino';
  const draftKey = () => projectId + '/' + codeFilename();
  const editor = $('#codeEditor'),
    sync = () => {
      $('#lineNumbers').textContent = Array.from(
        { length: Math.max(1, editor.value.split('\n').length) },
        (_, i) => i + 1,
      ).join('\n');
      $('#codeStats').textContent =
        `${editor.value.split('\n').length} lines · ${editor.value.length} chars`;
      $('#codeStatus').textContent = 'Unsaved changes';
    };
  function showFile() {
    const file = codeFiles.find((f) => f.filename === codeFilename());
    const draft = codeDrafts.get(draftKey());
    tab.textContent = codeFilename();
    editor.value = draft ?? file?.content ?? '';
    editor.scrollTop = 0;
    sync();
    $('#codeStatus').textContent =
      draft !== undefined ? 'Unsaved changes' : file ? 'Saved file' : 'New file';
    $('#generateCode').disabled = language.value !== 'arduino';
    $('#generateCode').title =
      language.value === 'arduino'
        ? 'Generate Arduino code'
        : 'Choose Arduino C++ to generate a starter';
  }
  language.addEventListener('change', showFile);
  showFile();
  editor.addEventListener('input', () => {
    codeDrafts.set(draftKey(), editor.value);
    sync();
  });
  editor.addEventListener('scroll', () => {
    $('#lineNumbers').scrollTop = editor.scrollTop;
  });
  $('#saveCode').addEventListener('click', async () => {
    try {
      const key = draftKey();
      const result = await api(`/projects/${projectId}/firmware`, {
        method: 'PUT',
        body: JSON.stringify({
          filename: codeFilename(),
          language: $('#codeLanguage').value,
          content: editor.value,
        }),
      });
      if (codeDrafts.get(key) === result.content) codeDrafts.delete(key);
      if (!editor.isConnected) return;
      codeFiles = [...codeFiles.filter((f) => f.filename !== result.filename), result];
      if (key !== draftKey() || editor.value !== result.content) return;
      $('#codeStatus').textContent = `Saved ${result.updated_at}`;
      toast('Firmware source saved');
    } catch (e) {
      toast(e.message);
    }
  });
  $('#generateCode').addEventListener('click', async () => {
    try {
      const result = await api(`/projects/${activeProjectId}/firmware/generate`, {
        method: 'POST',
      });
      if (!editor.isConnected || language.value !== 'arduino') return;
      if (
        editor.value.trim() &&
        editor.value !== result.content &&
        !confirm(
          'Replace the editor contents with the starter? Your saved file will stay unchanged until you save.',
        )
      )
        return;
      editor.value = result.content;
      codeDrafts.set(draftKey(), editor.value);
      sync();
      $('#codeStatus').textContent = 'Generated starter · not compiled';
      toast('Starter source generated');
    } catch (e) {
      toast(e.message);
    }
  });
  $('#downloadCode').addEventListener('click', () =>
    downloadText(codeFilename(), editor.value, 'text/plain'),
  );
  $('#copyCode').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(editor.value);
      toast('Code copied');
    } catch {
      toast('Clipboard access is unavailable in this browser');
    }
  });
}
function downloadText(filename, content, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type })),
    link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
let activeDemo = 'water-level';
let demoRunning = false;
let demoStartedAt = 0;
let demoValues = { water: 54, flame: 10, speed: 55, distance: 120, direction: 'stop' };
let activeLesson = '';
async function renderSimulation() {
  const requestVersion = renderVersion;
  const projects = await api('/projects'),
    sessions = await api('/simulations');
  if (requestVersion !== renderVersion) return;
  if (projects.length) await getActiveProject(projects);
  return `${pageHeading('Simulation lab', 'Interactive virtual logic demonstrations for three example systems.', `<span class="status-chip">Virtual models · not electrical simulation</span>`)}<div class="engineering-notice"><b>Simulation scope:</b> these demonstrations update software state from user controls. They do not solve circuit equations, model component tolerances, or reproduce physical hardware.</div><div class="sim-layout"><aside class="sim-picker"><div class="tool-title">Demonstrations</div>${[
    { id: 'water-level', name: 'Water-level control', desc: 'Sensor threshold and pump logic' },
    { id: 'fire-alarm', name: 'Fire alarm logic', desc: 'Input threshold and alert outputs' },
    { id: 'rc-car', name: 'RC car controls', desc: 'Direction and speed commands' },
  ]
    .map(
      (x) =>
        `<button class="sim-choice ${activeDemo === x.id ? 'selected' : ''}" data-demo="${x.id}"><b>${x.name}</b><small>${x.desc}</small></button>`,
    )
    .join('')}<div class="sim-history"><div class="tool-title">Recent virtual sessions</div>${
    sessions
      .map(
        (x) =>
          `<div class="session-row"><span>${escapeHTML(x.demo_id.replaceAll('-', ' '))}</span><small>${escapeHTML(x.output_summary)}</small><small>${escapeHTML(x.created_at)}</small></div>`,
      )
      .join('') || '<small>No sessions recorded yet.</small>'
  }</div></aside><section class="sim-stage"><div class="sim-stage-head"><div><div class="eyebrow">${activeDemo.replaceAll('-', ' ').toUpperCase()}</div><h2>${activeDemo === 'water-level' ? 'Water-level controller' : activeDemo === 'fire-alarm' ? 'Fire alarm response' : 'RC car command panel'}</h2></div><span class="virtual-label">VIRTUAL MODEL</span></div><div class="circuit-toolbar">${projects.length ? projectSelect(projects) : 'No project selected'}</div>${renderDemoContent()}<div class="sim-controls"><button class="button-secondary" id="resetDemo">Reset values</button><button class="button-primary" id="runDemo">${demoRunning ? 'Stop and record session' : 'Run virtual demo'}</button><span class="state-note" id="demoStatus">${demoRunning ? 'Running virtual logic' : 'Ready · no hardware connected'}</span></div><div class="sim-log" id="simLog">${escapeHTML(getDemoSummary())}</div></section></div>`;
}
function renderDemoContent() {
  if (activeDemo === 'water-level')
    return `<div class="demo-schematic"><div class="tank-shell"><div class="tank-water" id="waterFill" style="height:${demoValues.water}%"></div><div class="tank-reading"><b id="waterRead">${demoValues.water}%</b><small>Virtual level</small></div><div class="threshold-mark" style="bottom:25%"><span>pump threshold</span></div><div class="threshold-mark high" style="bottom:90%"><span>high-level alert</span></div></div><div class="demo-output-list"><div class="output-row"><span>Pump logic</span><b id="pumpState">${demoValues.water < 25 ? 'ON' : 'OFF'}</b></div><div class="output-row"><span>High-level flag</span><b id="waterAlert">${demoValues.water >= 90 ? 'ACTIVE' : 'CLEAR'}</b></div><div class="output-row"><span>Threshold</span><b>25% / 90%</b></div><label class="range-control">Set virtual water level<input id="waterSlider" type="range" min="0" max="100" value="${demoValues.water}"><span id="waterSliderValue">${demoValues.water}%</span></label></div></div>`;
  if (activeDemo === 'fire-alarm')
    return `<div class="demo-schematic fire-demo"><div class="flame-meter"><div class="flame-icon">△</div><b id="flameRead">${demoValues.flame}%</b><small>Virtual sensor input</small><div class="meter-track"><i id="flameMeter" style="width:${demoValues.flame}%"></i></div></div><div class="demo-output-list"><div class="output-row"><span>Alarm threshold</span><b>60%</b></div><div class="output-row"><span>Alarm state</span><b id="alarmState">${demoValues.flame >= 60 ? 'ACTIVE' : 'CLEAR'}</b></div><div class="output-row"><span>LED output</span><b id="ledState">${demoValues.flame >= 60 ? 'ON' : 'OFF'}</b></div><label class="range-control">Set virtual sensor level<input id="flameSlider" type="range" min="0" max="100" value="${demoValues.flame}"><span id="flameSliderValue">${demoValues.flame}%</span></label></div></div>`;
  return `<div class="rc-sim"><div class="rover-visual"><div class="rover-body"><span>ECE LAB</span></div><i class="wheel wheel-a"></i><i class="wheel wheel-b"></i><i class="wheel wheel-c"></i><i class="wheel wheel-d"></i><span class="rover-direction" id="roverDirection">${escapeHTML(demoValues.direction.toUpperCase())}</span></div><div class="demo-output-list"><div class="output-row"><span>Command</span><b id="driveCommand">${escapeHTML(demoValues.direction.toUpperCase())}</b></div><div class="output-row"><span>Command speed</span><b id="speedRead">${demoValues.speed}%</b></div><label class="range-control">Speed command<input id="speedSlider" type="range" min="0" max="100" value="${demoValues.speed}"><span id="speedSliderValue">${demoValues.speed}%</span></label><label class="range-control">Virtual obstacle distance (cm)<input id="distanceSlider" type="range" min="0" max="300" value="${demoValues.distance}"><span id="distanceSliderValue">${demoValues.distance} cm</span></label><div class="drive-pad"><button data-direction="forward">↑</button><button data-direction="left">←</button><button data-direction="stop">■</button><button data-direction="right">→</button><button data-direction="reverse">↓</button></div></div></div>`;
}
function getDemoSummary() {
  if (activeDemo === 'water-level')
    return `Virtual rule: pump state is ON below 25%; high-level flag is ACTIVE at or above 90%. These are demonstration thresholds, not a recommended pump design.`;
  if (activeDemo === 'fire-alarm')
    return 'Virtual rule: alarm and LED state turn on at a software input threshold of 60%. This is not a fire safety device or a sensor model.';
  return 'Virtual rule: controls send direction and speed commands to a display model. No motor driver, battery, radio, or physical behavior is simulated.';
}
function updateDemoValues() {
  if (activeDemo === 'water-level') {
    const value = Number($('#waterSlider').value);
    demoValues.water = value;
    $('#waterRead').textContent = `${value}%`;
    $('#waterSliderValue').textContent = `${value}%`;
    $('#waterFill').style.height = `${value}%`;
    $('#pumpState').textContent = value < 25 ? 'ON' : 'OFF';
    $('#waterAlert').textContent = value >= 90 ? 'ACTIVE' : 'CLEAR';
  } else if (activeDemo === 'fire-alarm') {
    const value = Number($('#flameSlider').value);
    demoValues.flame = value;
    $('#flameRead').textContent = `${value}%`;
    $('#flameSliderValue').textContent = `${value}%`;
    $('#flameMeter').style.width = `${value}%`;
    $('#alarmState').textContent = value >= 60 ? 'ACTIVE' : 'CLEAR';
    $('#ledState').textContent = value >= 60 ? 'ON' : 'OFF';
  } else if (activeDemo === 'rc-car') {
    const speed = Number($('#speedSlider').value),
      distance = Number($('#distanceSlider').value);
    demoValues.speed = speed;
    demoValues.distance = distance;
    $('#speedRead').textContent = `${speed}%`;
    $('#speedSliderValue').textContent = `${speed}%`;
    $('#distanceSliderValue').textContent = `${distance} cm`;
  }
}
async function finishDemo() {
  demoRunning = false;
  const summary =
    getDemoSummary() +
    (activeDemo === 'water-level'
      ? ` Level ${demoValues.water}%, pump ${demoValues.water < 25 ? 'ON' : 'OFF'}.`
      : activeDemo === 'fire-alarm'
        ? ` Input ${demoValues.flame}%, alarm ${demoValues.flame >= 60 ? 'ACTIVE' : 'CLEAR'}.`
        : ` Command ${demoValues.direction} at ${demoValues.speed}%.`);
  try {
    const path = activeProjectId ? `/simulations?project_id=${activeProjectId}` : '/simulations';
    await api(path, {
      method: 'POST',
      body: JSON.stringify({ demo_id: activeDemo, output_summary: summary }),
    });
    toast('Virtual demo session recorded');
  } catch (e) {
    toast(e.message);
  }
  renderPage();
}
function bindSimulationEvents() {
  if ($('#activeProjectSelect')) $('#activeProjectSelect').disabled = demoRunning;
  $('#activeProjectSelect')?.addEventListener('change', (e) => {
    activeProjectId = Number(e.target.value);
    renderPage();
  });
  document.querySelectorAll('[data-demo]').forEach((b) =>
    b.addEventListener('click', () => {
      if (demoRunning) {
        toast('Stop the current demo before switching');
        return;
      }
      activeDemo = b.dataset.demo;
      renderPage();
    }),
  );
  $('#resetDemo').addEventListener('click', () => {
    demoRunning = false;
    demoValues = { water: 54, flame: 10, speed: 55, distance: 120, direction: 'stop' };
    renderPage();
  });
  $('#runDemo').addEventListener('click', async () => {
    if (demoRunning) {
      await finishDemo();
      return;
    }
    demoRunning = true;
    if ($('#activeProjectSelect')) $('#activeProjectSelect').disabled = true;
    demoStartedAt = Date.now();
    $('#demoStatus').textContent = 'Running virtual logic';
    $('#runDemo').textContent = 'Stop and record session';
    $('#simLog').textContent =
      'Virtual model is active. Change inputs to observe deterministic software outputs.';
  });
  $('#waterSlider')?.addEventListener('input', updateDemoValues);
  $('#flameSlider')?.addEventListener('input', updateDemoValues);
  $('#speedSlider')?.addEventListener('input', updateDemoValues);
  $('#distanceSlider')?.addEventListener('input', updateDemoValues);
  document.querySelectorAll('[data-direction]').forEach((b) =>
    b.addEventListener('click', () => {
      demoValues.direction = b.dataset.direction;
      $('#driveCommand').textContent = b.dataset.direction.toUpperCase();
      $('#roverDirection').textContent = b.dataset.direction.toUpperCase();
    }),
  );
}
async function renderAssistant() {
  return `${pageHeading('Catalog help', 'Find projects and parts in the local catalog.', `<button class="button-primary" data-page="project-builder">Build with chat →</button>`)}<div class="assistant-layout"><section class="assistant-thread"><div class="assistant-intro"><div class="assistant-mark">E</div><div><b>ECE LAB catalogue assistant</b><p>I retrieve matching project and component records. I do not generate or approve circuit wiring.</p></div></div><div class="suggestion-row"><button class="suggestion" data-ask="Suggest an ESP32 RC car project">ESP32 RC car</button><button class="suggestion" data-ask="How do I connect a motor driver to GPIO?">Motor driver wiring</button><button class="suggestion" data-ask="Find an air quality project">Air quality</button></div><form id="assistantForm" class="assistant-form"><textarea id="assistantQuery" rows="3" maxlength="300" placeholder="Ask about a project, component, or engineering concept"></textarea><div class="assistant-form-foot"><span>Local search over curated records · source coverage varies</span><button class="button-primary">Search records</button></div></form><div id="assistantResult" class="assistant-result" aria-live="polite"><div class="property-empty">Ask a question to search the local catalogue.</div></div></section><aside class="assistant-context"><div class="tool-title">Knowledge sources</div><div class="source-card"><b>Project outlines</b><p>Search saved projects and example outlines by topic.</p></div><div class="source-card"><b>Component catalogue</b><p>Starter records without verified stock, prices, or datasheet URLs.</p></div><div class="source-card"><b>Electrical data</b><p>No exact board revisions or sourced pin limits are present yet.</p></div><div class="engineering-note-small">No third-party AI key is configured. Responses come from deterministic local search.</div></aside></div>`;
}
function bindAssistantEvents() {
  document.querySelectorAll('[data-ask]').forEach((b) =>
    b.addEventListener('click', () => {
      $('#assistantQuery').value = b.dataset.ask;
      $('#assistantForm').requestSubmit();
    }),
  );
  $('#assistantForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const result = $('#assistantResult'),
      query = $('#assistantQuery').value.trim();
    if (!query) return;
    result.innerHTML = '<div class="loading">Searching local records…</div>';
    try {
      const data = await api('/assistant', { method: 'POST', body: JSON.stringify({ query }) });
      result.innerHTML = `<article class="assistant-answer"><div class="answer-meta">LOCAL CATALOGUE RESPONSE · ${escapeHTML(data.confidence)}</div><p>${escapeHTML(data.answer)}</p>${data.sources.length ? `<div class="source-list"><b>Sources</b>${data.sources.map((s) => `<button class="source-link" data-source-type="${escapeHTML(s.type)}" data-source-id="${escapeHTML(s.id)}">${escapeHTML(s.title)} <span>${escapeHTML(s.type)}</span></button>`).join('')}</div>` : ''}</article>`;
      result.querySelectorAll('.source-link').forEach((b) =>
        b.addEventListener('click', () => {
          if (b.dataset.sourceType === 'project') {
            selectedProjectId = Number(b.dataset.sourceId);
            setPage('project-detail');
          } else setPage('component-library');
        }),
      );
    } catch (error) {
      result.innerHTML = `<div class="empty-state"><strong>Search failed</strong>${escapeHTML(error.message)}</div>`;
    }
  });
}
function bindLearningEvents() {
  document.querySelectorAll('[data-lesson]').forEach((b) =>
    b.addEventListener('click', () => {
      activeLesson = b.dataset.lesson;
      renderPage();
    }),
  );
  $('#backLessons')?.addEventListener('click', () => {
    activeLesson = '';
    renderPage();
  });
  document.querySelectorAll('[data-answer]').forEach((b) =>
    b.addEventListener('click', () => {
      const lesson = lessons.find((x) => x.id === activeLesson),
        correct = Number(b.dataset.answer) === lesson.correct;
      document.querySelectorAll('[data-answer]').forEach((button) => (button.disabled = true));
      $('#quizResult').innerHTML =
        `<div class="quiz-feedback ${correct ? 'correct' : 'incorrect'}">${correct ? 'Correct.' : 'Not quite.'} ${correct ? 'Good recall.' : 'Review the note above, then move on.'}</div>`;
    }),
  );
}
function bindProfileEvents() {
  const profileForm = $('#profileForm');
  const passwordForm = $('#passwordForm');
  profileForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const payload = Object.fromEntries(new FormData(form));
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/account/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || 'Could not update profile');
      localStorage.setItem(
        'ece-lab-profile.' + document.body.dataset.member,
        JSON.stringify({ name: body.name, focus: body.focus }),
      );
      toast('Profile updated');
      renderPage();
    } catch (err) {
      toast(err.message);
      if (btn) btn.disabled = false;
    }
  });
  passwordForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form));
    if (data.new_password !== data.confirm_password) {
      toast('New passwords do not match');
      return;
    }
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/account/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: data.current_password,
          new_password: data.new_password,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || 'Could not update password');
      form.reset();
      toast('Password updated');
    } catch (err) {
      toast(err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
function bindSettingsEvents() {
  $('#settingsConnect').onclick = () => chatConnection.edit((config) => {
    aiPreferred = Boolean(config);
    renderPage();
  });
  $('#settingsTheme').addEventListener('click', () => {
    toggleTheme();
    renderPage();
  });
  $('#reduceMotionToggle').addEventListener('change', (e) => {
    localStorage.setItem('ece-lab-reduced-motion', String(e.target.checked));
    document.body.classList.toggle('reduce-motion', e.target.checked);
  });
  $('#exportAllProjects').addEventListener('click', async () => {
    try {
      const projects = await api('/projects'),
        all = [];
      for (const project of projects) all.push(await api(`/projects/${project.id}/export`));
      downloadText('ece-lab-projects.json', JSON.stringify(all, null, 2));
      toast(`${all.length} project records exported`);
    } catch (e) {
      toast(e.message);
    }
  });
}
let extendedEventsBound = false;
function bindExtendedPageEvents() {
  $('#circuitCreateProject')?.addEventListener('click', () => openDialog());
  $('#codeCreateProject')?.addEventListener('click', () => openDialog());
  $('#sceneCreateProject')?.addEventListener('click', () => openDialog());
  $('#pcbCreateProject')?.addEventListener('click', () => openDialog());
  $('#openDetailCircuit')?.addEventListener('click', () => setPage('circuit-workspace'));
  $('#openDetailCode')?.addEventListener('click', () => setPage('code-studio'));
  $('#exportProjectJson')?.addEventListener('click', async () => {
    try {
      const data = await api(`/projects/${selectedProjectId}/export`);
      downloadText(`ece-lab-project-${selectedProjectId}.json`, JSON.stringify(data, null, 2));
      toast('Project data exported');
    } catch (e) {
      toast(e.message);
    }
  });
  $('#exportProjectReport')?.addEventListener('click', async () => {
    try {
      const data = await api(`/projects/${selectedProjectId}/export`),
        p = data.project,
        report = `# ${p.title}\n\n- Category: ${p.category}\n- Difficulty: ${p.level}\n- Board profile: ${p.board}\n- Created: ${p.created_at}\n\n## Project outline\n\n${p.summary || 'No project summary supplied.'}\n\n## Circuit workspace\n\n${data.circuit.nodes.length} component blocks and ${data.circuit.edges.length} wires. Electrical compatibility is not verified.\n\n## Firmware files\n\n${data.firmware.length ? data.firmware.map((f) => `### ${f.filename}\n\n\`\`\`${f.language}\n${f.content}\n\`\`\``).join('\n\n') : 'No firmware files saved.'}\n\n## Verification status\n\nThis report contains user workspace data. It does not claim electrical approval, compilation, simulation, or physical testing.\n`;
      downloadText(`ece-lab-report-${selectedProjectId}.md`, report, 'text/markdown');
      toast('Project report exported');
    } catch (e) {
      toast(e.message);
    }
  });
  $('#lessonDownload')?.addEventListener('click', () =>
    toast('Lesson notes are available in the page content'),
  );
  if (!extendedEventsBound) {
    extendedEventsBound = true;
    document.addEventListener(
      'click',
      async (e) => {
        if (e.target.closest('#addCustomPart')) {
          e.preventDefault();
          e.stopImmediatePropagation();
          openCustomNodeForm();
        }
        const circuitAdd = e.target.closest('[data-add-to-circuit]');
        if (circuitAdd) {
          e.preventDefault();
          e.stopImmediatePropagation();
          queuedComponent = circuitAdd.dataset.addToCircuit;
          setPage('circuit-workspace');
        }
        const pcbAdd = e.target.closest('[data-pcb-add]');
        if (pcbAdd) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (pcbAdd.disabled) return;
          const rail = pcbAdd.closest('.tool-rail');
          rail.querySelectorAll('button').forEach((b) => (b.disabled = true));
          const ref = pcbAdd.dataset.pcbAdd,
            used = new Set(visualModel.objects.map((o) => o.ref));
          let count = 0;
          while (used.has(ref + (count + 1))) count++;
          visualModel.objects.push({
            id: `pcb-${crypto.randomUUID()}`,
            ref: `${ref}${count + 1}`,
            label: pcbAdd.dataset.partLabel,
            component_id: pcbAdd.dataset.component,
            x: 17 + (visualModel.objects.length % 4) * 22,
            y: 17 + (Math.floor(visualModel.objects.length / 4) % 4) * 22,
            rotation: 0,
            w: 10,
            h: 8,
          });
          visualModel.settings.width = Number($('#pcbWidth').value);
          visualModel.settings.height = Number($('#pcbHeight').value);
          try {
            await api(`/projects/${activeProjectId}/workspace/pcb`, {
              method: 'PUT',
              body: JSON.stringify(visualModel),
            });
            if (pcbAdd.isConnected) renderPage();
          } catch (error) {
            if (pcbAdd.isConnected) {
              visualModel.objects.pop();
              rail.querySelectorAll('button').forEach((b) => (b.disabled = false));
            }
            toast(error.message);
          }
        }
      },
      true,
    );
  }
}
function openCustomNodeForm() {
  const host = $('#partsList');
  host.querySelector('#customNodeForm')?.remove();
  const form = document.createElement('form');
  form.id = 'customNodeForm';
  form.className = 'custom-part-form';
  form.innerHTML =
    '<label class="field-label">Component label<input name="label" required maxlength="80" placeholder="Exact part or assembly"></label><button class="button-secondary">Add to canvas</button>';
  host.prepend(form);
  form.elements.label.focus();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const label = form.elements.label.value.trim();
    if (!label) return;
    pushCircuitUndo();
    const node = {
      id: `node-${crypto.randomUUID()}`,
      component_id: 'user-defined',
      label,
      x: 80 + (circuitModel.nodes.length % 3) * 260,
      y: 80 + Math.floor(circuitModel.nodes.length / 3) * 190,
      pins: [],
      metadata_source: 'user_entered',
    };
    circuitModel.nodes.push(node);
    selectedNodeId = node.id;
    renderCircuitNodes();
    renderCircuitProperties();
    form.remove();
  });
}
async function render3DStudio() {
  const requestVersion = renderVersion;
  const [projects, parts] = await Promise.all([api('/projects'), api('/components')]);
  componentCatalog = parts;
  if (!projects.length)
    return `${pageHeading('3D Model Studio', 'Create a project before assembling a scene.')}<button class="button-primary" id="sceneCreateProject">Create a project</button>`;
  if (requestVersion !== renderVersion) return;
  const activeProject = await getActiveProject(projects);
  const received = await api(`/projects/${activeProjectId}/workspace/assembly`);
  if (requestVersion !== renderVersion) return;
  visualModel = received;
  const example = parts.find((p) => p.name === 'Arduino Uno') || parts[0];
  const primitiveTypes = [
    { type: 'board', name: 'Controller board', shape: 'Basic model' },
    { type: 'sensor', name: 'Sensor module', shape: 'Basic model' },
    { type: 'motor', name: 'DC motor', shape: 'Basic model' },
    { type: 'battery', name: 'Battery pack', shape: 'Basic model' },
    { type: 'wheel', name: 'Wheel', shape: 'Basic model' },
    { type: 'chassis', name: 'Robot chassis', shape: 'Basic model' },
  ];
  return `${pageHeading('3D Model Studio', 'Build an assembly and inspect each part from any angle.', `<button class="button-secondary" data-open-component-viewer>Inspect parts</button><button class="button-secondary" id="sceneReset">Reset camera</button><button class="button-secondary" id="sceneExport">Export JSON</button><button class="button-primary" id="sceneSave">Save assembly</button>`)}
    <div class="circuit-toolbar">${projectSelect(projects)}<span class="state-note">Scene objects: <b id="sceneCount">${visualModel.objects.length}</b></span><label class="range-inline">Orbit <input id="sceneAngle" type="range" min="0" max="360" value="35" aria-label="Orbit around the scene"><output id="sceneAngleValue">35°</output></label><label class="range-inline">Tilt <input id="scenePitch" type="range" min="25" max="75" value="55" aria-label="Tilt the 3D camera"><output id="scenePitchValue">55°</output></label><label class="range-inline">Zoom <input id="sceneScale" type="range" min="28" max="200" value="58" aria-label="Zoom the 3D scene"><output id="sceneScaleValue">58%</output></label></div>
    <div class="studio-layout"><aside class="tool-rail"><div class="tool-title">Parts library &middot; ${parts.length}</div><input class="rail-search" id="scenePartSearch" placeholder="Search components" aria-label="Search components to add to the 3D scene"><p id="sceneMiss" class="property-empty" hidden>No parts match your search.</p><div class="parts-list scene-catalog-list">${parts.map((part) => `<button class="part-option" data-scene-component="${escapeHTML(part.id)}"><span class="part-glyph kind-${componentVisualType(part)}">${componentIllustration(part)}</span><span><b>${escapeHTML(part.name)}</b><small>${escapeHTML(part.category)}</small></span><span class="part-add">+</span></button>`).join('')}</div>
      <div class="tool-title catalog-title">Mechanical &amp; basic parts</div>${primitiveTypes.map((item) => `<button class="part-option" data-scene-add="${item.type}"><span class="part-glyph">${componentIllustration({ ...item, name: item.type })}</span><span><b>${item.name}</b><small>${item.shape}</small></span><span class="part-add">+</span></button>`).join('')}
    </aside><section class="scene-wrap"><canvas id="sceneCanvas" aria-label="Interactive 3D scene. Drag empty space to orbit, drag a component to move it, and scroll to zoom."></canvas><div class="scene-empty-hint" id="sceneEmptyHint"><button class="button-primary" id="addExample" data-example="${escapeHTML(example?.id || '')}">+ Add ${escapeHTML(example?.name || 'part')}</button></div><div class="scene-caption">Drag space to orbit &middot; Drag part to move &middot; Scroll to zoom</div></section><aside class="property-panel" id="sceneProperties"><div class="tool-title">Object properties</div><div class="property-empty">Choose a part from the library or select one in the scene. Models are illustrative. Dimensions and pin layouts are approximate.</div></aside></div>`;
}
function assemblyObjectMeshes(item) {
  const mesh = [];
  if (item.type === 'wheel') {
    addViewerCylinder(mesh, [0, 0, 0.48], 0.48, 0.28, 'x', '#30383d', 24);
    addViewerCylinder(mesh, [0, 0, 0.48], 0.23, 0.31, 'x', '#9ca8ad', 20);
    addViewerCylinder(mesh, [0, 0, 0.48], 0.09, 0.34, 'x', '#d0b66e', 16);
    return mesh;
  }
  if (item.type === 'chassis') {
    addViewerBox(mesh, [0, 0, 0.13], [3.1, 1.75, 0.24], '#9daab0', 'CHASSIS');
    addViewerBox(mesh, [0, 0, 0.29], [1.25, 0.95, 0.08], '#c7d0d2');
    [-1.05, 1.05].forEach((x) => {
      addViewerBox(mesh, [x, 0, 0.42], [0.58, 0.58, 0.24], '#343b40', 'MOTOR MOUNT');
      addViewerCylinder(mesh, [x, 0, 0.56], 0.15, 0.05, 'z', '#aab5b8', 16);
    });
    addViewerBox(mesh, [0, -0.55, 0.43], [0.72, 0.28, 0.22], '#3f6175', 'BATTERY');
    return mesh;
  }
  const component = item.component_id
    ? componentCatalog.find((part) => part.id === item.component_id)
    : null;
  const fallback = {
    id: item.type,
    name: item.type,
    category:
      item.type === 'board'
        ? 'Microcontroller boards'
        : item.type === 'sensor'
          ? 'Sensors'
          : item.type === 'motor'
            ? 'Actuators'
            : item.type === 'battery'
              ? 'Power components'
              : item.type,
  };
  const meshes = componentViewerMeshes(component || fallback);
  const minZ = Math.min(...meshes.flatMap((face) => face.vertices.map((point) => point[2])));
  return meshes.map((face) => ({
    ...face,
    vertices: face.vertices.map(([x, y, z]) => [x, y, z - minZ]),
  }));
}
function sceneProject(x, y, z, camera, w, h) {
  const localX = x - camera.targetX;
  const localY = y - camera.targetY;
  const yaw = (camera.yaw * Math.PI) / 180;
  const pitch = (camera.pitch * Math.PI) / 180;
  const rotatedX = localX * Math.cos(yaw) - localY * Math.sin(yaw);
  const rotatedY = localX * Math.sin(yaw) + localY * Math.cos(yaw);
  const screenY = rotatedY * Math.cos(pitch) + (z - camera.targetZ) * Math.sin(pitch);
  const depth = (z * Math.cos(pitch) - rotatedY * Math.sin(pitch)) * camera.scale;

  return {
    x: w / 2 + rotatedX * camera.scale,
    y: h * 0.53 - screenY * camera.scale,
    depth,
  };
}

function drawAssemblyScene() {
  const canvas = $('#sceneCanvas');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const dpr = canvas.classList.contains('orbiting') || canvas.dragCamera ? 1 : 2;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width;
  const h = rect.height;
  const preview = !visualModel.objects.length;
  const objects = preview
    ? [
        {
          x: 0,
          y: 0,
          z: 0,
          id: 'preview',
          type: 'board',
          label: 'Preview',
          component_id: $('#addExample').dataset.example,
        },
      ]
    : visualModel.objects;
  $('#sceneEmptyHint').hidden = !preview;
  const angle = Number($('#sceneAngle')?.value ?? 35);
  const pitch = Number($('#scenePitch')?.value ?? 55);

  $('#sceneAngleValue').textContent = `${Math.round(angle)}°`;
  $('#scenePitchValue').textContent = `${Math.round(pitch)}°`;
  $('#sceneScaleValue').textContent = `${Math.round(Number($('#sceneScale')?.value ?? 58))}%`;
  const targetX = objects.length
    ? (Math.min(...objects.map((item) => item.x)) + Math.max(...objects.map((item) => item.x))) / 2
    : 0;
  const targetY = objects.length
    ? (Math.min(...objects.map((item) => item.y)) + Math.max(...objects.map((item) => item.y))) / 2
    : 0;

  const targetZ =
    (Math.max(...objects.map((o) => o.z || 0)) + Math.min(...objects.map((o) => o.z || 0))) / 2 +
    0.25;
  const radius = Math.max(
    ...objects.map(
      (o) =>
        Math.hypot(o.x - targetX, o.y - targetY, (o.z || 0) - targetZ) +
        (o.type === 'chassis' ? 1.8 : 0.96),
    ),
  );
  const scale =
    canvas.dragCamera?.scale ??
    (((Math.min(w, h - 60) * 0.441) / radius) * Number($('#sceneScale').value)) / 58;
  const camera = (canvas.camera = canvas.dragCamera || {
    yaw: angle,
    pitch,
    scale,
    targetX,
    targetY,
    targetZ,
  });

  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, '#fbfdff');
  gradient.addColorStop(1, '#edf2f6');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  // A floor grid gives each model a clear reference plane.
  ctx.strokeStyle = 'rgba(87, 112, 139, .12)';
  ctx.lineWidth = 1;
  const gridStep = Math.max(0.5, Math.ceil(Math.max(w, h) / scale / 5) / 2);
  for (let index = -10; index <= 10; index++) {
    const offset = index * gridStep;
    const a = sceneProject(targetX + offset, targetY - 10 * gridStep, 0, camera, w, h);
    const b = sceneProject(targetX + offset, targetY + 10 * gridStep, 0, camera, w, h);
    const c = sceneProject(targetX - 10 * gridStep, targetY + offset, 0, camera, w, h);
    const d = sceneProject(targetX + 10 * gridStep, targetY + offset, 0, camera, w, h);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.stroke();
  }

  // Soft contact shadows make the models read as physical objects above the ground plane.
  objects.forEach((item) => {
    const position = sceneProject(item.x, item.y, 0.005, camera, w, h);
    const selected = item.id === selectedVisualId;
    ctx.save();
    ctx.translate(position.x, position.y);
    ctx.rotate(-0.12);
    ctx.filter = 'blur(12px)';
    ctx.fillStyle = 'rgba(22, 42, 63, .21)';
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(24, scale * 0.62), Math.max(8, scale * 0.2), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  const polygons = [];
  const labels = [];
  for (const item of objects) {
    const rotation = ((Number(item.rotation) || 0) * Math.PI) / 180;
    const transform = ([localX, localY, localZ]) => {
      const x = localX * Math.cos(rotation) - localY * Math.sin(rotation) + item.x;
      const y = localX * Math.sin(rotation) + localY * Math.cos(rotation) + item.y;
      return sceneProject(x, y, (item.z || 0) + localZ, camera, w, h);
    };
    const meshes = assemblyObjectMeshes(item);
    const projected = meshes.map((face) => ({
      color: face.color,
      points: face.vertices.map(transform),
    }));
    polygons.push(...projected);
    const allPoints = projected.flatMap((face) => face.points);
    if (!allPoints.length) continue;
    const minX = Math.min(...allPoints.map((point) => point.x));
    const maxX = Math.max(...allPoints.map((point) => point.x));
    const minY = Math.min(...allPoints.map((point) => point.y));
    const maxY = Math.max(...allPoints.map((point) => point.y));
    Object.defineProperty(item, '_screen', {
      configurable: true,
      value: { minX, maxX, minY, maxY },
    });
    if (preview || selectedVisualId === item.id || objects.length <= 4)
      labels.push({ item, x: (minX + maxX) / 2, y: minY - 13 });
  }
  paintParts(ctx, polygons);
  labels.forEach(({ item, x, y }) => {
    ctx.font = '600 13px Segoe UI, sans-serif';
    y = Math.max(16, y);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.strokeText(item.label, x, y);
    ctx.fillStyle = item.id === selectedVisualId ? '#195ce0' : '#263c50';
    ctx.fillText(item.label, x, y);
  });
}
function renderSceneProperties() {
  const pane = $('#sceneProperties'),
    obj = visualModel.objects.find((x) => x.id === selectedVisualId);
  if (!pane) return;
  if (!obj) {
    pane.innerHTML =
      '<div class="tool-title">Object properties</div><div class="property-empty">Choose a part from the library or select one in the scene. Models are illustrative. Dimensions and pin layouts are approximate.</div>';
    return;
  }
  pane.innerHTML = `<div class="tool-title">Object properties</div><label class="field-label">Object label<input id="sceneLabel" maxlength="80" value="${escapeHTML(obj.label)}"></label>${obj.component_id ? `<div class="property-meta"><span class="meta-chip">${escapeHTML(obj.component_id)}</span><span class="meta-chip">Catalog component</span></div><button class="button-secondary component-inspect-wide" data-component-inspect="${escapeHTML(obj.component_id)}">Inspect in 3D</button>` : ''}<div class="scene-position"><label class="field-label">X<input id="sceneX" type="number" step="0.25" value="${obj.x}"></label><label class="field-label">Y<input id="sceneY" type="number" step="0.25" value="${obj.y}"></label><label class="field-label">Z<input id="sceneZ" type="number" step="0.25" value="${obj.z || 0}"></label></div><button class="button-secondary" id="sceneRotate">Rotate 15&deg;</button><button class="button-secondary danger-action" id="sceneDelete">Remove object</button><div class="engineering-note-small">Concept model with arbitrary scene units. Exact part dimensions are not implied.</div>`;
  $('#sceneLabel').addEventListener('input', (e) => {
    obj.label = e.target.value;
    drawAssemblyScene();
  });
  [
    ['sceneX', 'x'],
    ['sceneY', 'y'],
    ['sceneZ', 'z'],
  ].forEach(([id, key]) =>
    $('#' + id).addEventListener('input', (e) => {
      obj[key] = Number(e.target.value) || 0;
      drawAssemblyScene();
    }),
  );
  $('#sceneRotate').addEventListener('click', () => {
    obj.rotation = (obj.rotation || 0) + 15;
    drawAssemblyScene();
  });
  $('#sceneDelete').addEventListener('click', () => {
    visualModel.objects = visualModel.objects.filter((x) => x.id !== obj.id);
    selectedVisualId = null;
    $('#sceneCount').textContent = visualModel.objects.length;
    drawAssemblyScene();
    renderSceneProperties();
  });
}
function bind3DEvents() {
  if (!$('#sceneCanvas')) return;
  $('#activeProjectSelect').addEventListener('change', async (e) => {
    await flushCircuitAutoSave();
    activeProjectId = Number(e.target.value);
    renderPage();
  });
  document.querySelectorAll('[data-scene-add]').forEach((b) =>
    b.addEventListener('click', () => {
      const type = b.dataset.sceneAdd,
        count = visualModel.objects.length;
      visualModel.objects.push({
        id: `obj-${crypto.randomUUID()}`,
        type,
        label: `${type[0].toUpperCase() + type.slice(1)} ${count + 1}`,
        x: (count % 4) * 1.9,
        y: Math.floor(count / 4) * 1.6,
        z: 0,
        rotation: 0,
        size:
          type === 'chassis'
            ? [3.8, 2, 0.24]
            : type === 'motor'
              ? [1.3, 1.1, 0.8]
              : type === 'wheel'
                ? [0.8, 0.8, 0.3]
                : [2, 1.2, 0.35],
      });
      selectedVisualId = visualModel.objects.at(-1).id;
      $('#sceneCount').textContent = visualModel.objects.length;
      drawAssemblyScene();
      renderSceneProperties();
    }),
  );
  document.querySelectorAll('[data-scene-component]').forEach((button) =>
    button.addEventListener('click', () => {
      const part = componentCatalog.find((entry) => entry.id === button.dataset.sceneComponent);
      if (!part) return;
      const count = visualModel.objects.length;
      visualModel.objects.push({
        id: `obj-${crypto.randomUUID()}`,
        type: componentVisualType(part),
        component_id: part.id,
        label: part.name,
        x: (count % 4) * 1.9,
        y: Math.floor(count / 4) * 1.6,
        z: 0,
        rotation: 0,
      });
      selectedVisualId = visualModel.objects.at(-1).id;
      $('#sceneCount').textContent = visualModel.objects.length;
      drawAssemblyScene();
      renderSceneProperties();
    }),
  );
  $('#addExample').onclick = () =>
    document
      .querySelector(
        '[data-scene-component="' + CSS.escape($('#addExample').dataset.example) + '"]',
      )
      ?.click();
  $('#scenePartSearch').addEventListener('input', (event) => {
    const query = event.target.value.trim().toLowerCase();
    document.querySelectorAll('[data-scene-component], [data-scene-add]').forEach((button) => {
      if (button.dataset.sceneAdd && query === '') {
        button.hidden = false;
        return;
      }
      button.hidden = !button.textContent.toLowerCase().includes(query);
    });
    $('#sceneMiss').hidden = !!document.querySelector(
      '[data-scene-component]:not([hidden]),[data-scene-add]:not([hidden])',
    );
  });
  $('#sceneSave').addEventListener('click', async () => {
    try {
      await api(`/projects/${activeProjectId}/workspace/assembly`, {
        method: 'PUT',
        body: JSON.stringify(visualModel),
      });
      toast('Assembly saved');
    } catch (e) {
      toast(e.message);
    }
  });
  $('#sceneExport').addEventListener('click', () =>
    downloadText('ece-lab-assembly.json', JSON.stringify(visualModel, null, 2)),
  );
  $('#sceneReset').addEventListener('click', () => {
    $('#sceneAngle').value = 35;
    $('#scenePitch').value = 55;
    $('#sceneScale').value = 58;
    drawAssemblyScene();
  });
  ['sceneAngle', 'scenePitch', 'sceneScale'].forEach((id) =>
    $('#' + id).addEventListener('input', drawAssemblyScene),
  );
  const canvas = $('#sceneCanvas');
  if (!visualModel.objects.some((item) => item.id === selectedVisualId))
    selectedVisualId = visualModel.objects.at(-1)?.id;
  let pointerAction = null;
  const angleToRad = (degrees) => (Number(degrees) * Math.PI) / 180;

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const hit = [...visualModel.objects].reverse().find((item) => {
      const bounds = item._screen;
      return (
        bounds && px >= bounds.minX && px <= bounds.maxX && py >= bounds.minY && py <= bounds.maxY
      );
    });
    const orbit = event.button === 1 || event.button === 2 || event.shiftKey || !hit;
    if (!orbit && hit) {
      canvas.dragCamera = canvas.camera;
      selectedVisualId = hit.id;
      renderSceneProperties();
      pointerAction = {
        mode: 'move',
        item: hit,
        x: event.clientX,
        y: event.clientY,
        objectX: hit.x,
        objectY: hit.y,
      };
    } else {
      if (!hit) {
        selectedVisualId = null;
        renderSceneProperties();
      }
      pointerAction = {
        mode: 'orbit',
        x: event.clientX,
        y: event.clientY,
        yaw: Number($('#sceneAngle').value),
        pitch: Number($('#scenePitch').value),
      };
    }
    drawAssemblyScene();
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add(pointerAction.mode === 'orbit' ? 'orbiting' : 'moving-part');
    event.preventDefault();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointerAction) return;
    const dx = event.clientX - pointerAction.x;
    const dy = event.clientY - pointerAction.y;
    if (pointerAction.mode === 'orbit') {
      $('#sceneAngle').value = String((((pointerAction.yaw + dx * 0.48) % 360) + 360) % 360);
      $('#scenePitch').value = String(Math.max(25, Math.min(75, pointerAction.pitch - dy * 0.3)));
    } else {
      const scale = canvas.camera.scale;
      const pitch = angleToRad($('#scenePitch').value);
      const yaw = angleToRad($('#sceneAngle').value);
      const rotatedX = dx / scale;
      const rotatedY = -dy / (scale * Math.max(0.25, Math.cos(pitch)));
      pointerAction.item.x =
        pointerAction.objectX + rotatedX * Math.cos(yaw) + rotatedY * Math.sin(yaw);
      pointerAction.item.y =
        pointerAction.objectY - rotatedX * Math.sin(yaw) + rotatedY * Math.cos(yaw);
    }
    drawAssemblyScene();
  });
  const finishPointerAction = () => {
    if (!pointerAction) return;
    pointerAction = null;
    canvas.dragCamera = null;
    canvas.classList.remove('orbiting', 'moving-part');
    drawAssemblyScene();
  };
  canvas.addEventListener('pointerup', finishPointerAction);
  canvas.addEventListener('pointercancel', finishPointerAction);
  canvas.addEventListener('lostpointercapture', finishPointerAction);
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const zoom = Number($('#sceneScale').value);
      $('#sceneScale').value = String(
        Math.max(28, Math.min(200, zoom - Math.sign(event.deltaY) * 4)),
      );
      drawAssemblyScene();
    },
    { passive: false },
  );
  drawAssemblyScene();
  renderSceneProperties();
}
async function renderPCBWorkspace() {
  if (!componentCatalog.length) componentCatalog = await api('/components');
  const requestVersion = renderVersion;
  const projects = await api('/projects');
  if (!projects.length)
    return `${pageHeading('PCB Workspace', 'Create a project before laying out a board.')}<button class="button-primary" id="pcbCreateProject">Create a project</button>`;
  if (requestVersion !== renderVersion) return;
  const activeProject = await getActiveProject(projects);
  const received = await api(`/projects/${activeProjectId}/workspace/pcb`);
  if (requestVersion !== renderVersion) return;
  visualModel = received;
  const dimension = (value, fallback) =>
    Math.max(20, Math.min(400, Math.round(Number(value) || fallback)));
  const width = dimension(visualModel.settings.width, 100),
    height = dimension(visualModel.settings.height, 70);
  return `${pageHeading('PCB Workspace', 'Arrange parts on a board and check their spacing.', `<button class="button-secondary" data-open-component-viewer>Inspect 3D parts</button><button class="button-secondary" id="pcbImport">Add circuit parts</button><button class="button-secondary" id="pcbCheck">Check placement</button><button class="button-secondary" id="pcbExport">Export layout JSON</button><button class="button-primary" id="pcbSave">Save preview</button>`)}<div class="engineering-notice"><b>Preview only:</b> Generic footprints are for layout practice only. Routing and manufacturing files are unavailable.</div><div class="circuit-toolbar">${projectSelect(projects)}<label class="range-inline">Board width (mm)<input id="pcbWidth" type="number" min="20" max="400" required value="${width}"></label><label class="range-inline">Height (mm)<input id="pcbHeight" type="number" min="20" max="400" required value="${height}"></label></div><div class="pcb-layout"><aside class="tool-rail"><div class="tool-title">PCB parts</div><input class="rail-search" id="pcbFilter" placeholder="Filter parts" aria-label="Filter PCB parts"><div class="parts-list">${[
    { ref: 'U', name: 'IC package' },
    { ref: 'J', name: 'Connector' },
    { ref: 'R', name: 'Resistor' },
    { ref: 'C', name: 'Capacitor' },
    { ref: 'D', name: 'Diode' },
  ]
    .map(
      (x) =>
        `<button class="part-option" data-pcb-add="${x.ref}" data-part-label="${x.name}"><span class="part-glyph kind-${{ U: 'chip', J: 'connector', R: 'resistor', C: 'capacitor', D: 'diode' }[x.ref]}">${componentIllustration({ U: 'chip', J: 'connector', R: 'resistor', C: 'capacitor', D: 'diode' }[x.ref])}</span><span><b>${x.name}</b><small>Placement model</small></span><span class="part-add" aria-hidden="true">+</span></button>`,
    )
    .join(
      '',
    )}${pcbCatalogue()}</div></aside><section class="pcb-stage"><div class="pcb-board" id="pcbBoard" style="aspect-ratio:${width}/${height}">${visualModel.objects.map((o) => `<button class="pcb-part ${selectedVisualId === o.id ? 'selected' : ''}" data-pcb-object="${escapeHTML(o.id)}" style="left:${o.x}%;top:${o.y}%;transform:translate(-50%,-50%) rotate(${o.rotation || 0}deg)"><span class="pcb-designator">${escapeHTML(o.ref)}</span><span class="pcb-component-art">${componentIllustration(componentCatalog.find((p) => p.id === o.component_id) || { U: 'chip', J: 'connector', R: 'resistor', C: 'capacitor', D: 'diode' }[o.ref[0]?.toUpperCase()] || 'chip')}</span></button>`).join('')}</div><div class="pcb-coordinate" id="pcbStatus">${visualModel.objects.length} parts · grid is illustrative</div></section><aside class="property-panel" id="pcbProperties"><div class="tool-title">Placement check</div><div id="pcbFindings" class="property-empty">Run a geometry-only check. Footprint compatibility and electrical rules are unavailable.</div></aside></div>`;
}
function renderPCBProperties() {
  refreshBench();
  const pane = $('#pcbProperties'),
    obj = visualModel.objects.find((x) => x.id === selectedVisualId);
  if (!pane) return;
  if (!obj) {
    pane.innerHTML =
      '<div class="tool-title">Placement check</div><div id="pcbFindings" class="property-empty">Run a geometry-only check. Footprint compatibility and electrical rules are unavailable.</div>';
    return;
  }
  pane.innerHTML = `<div class="tool-title">${escapeHTML(obj.ref)} · Placement</div><p class="property-empty">This is not a manufacturer footprint.</p><button class="button-secondary" id="pcbRotate">Rotate 90°</button><button class="button-secondary danger-action" id="pcbDelete">Remove part</button><div class="engineering-note-small">Save the preview to persist this edit. Geometry checks use approximate block positions.</div>`;
  $('#pcbRotate').addEventListener('click', () => {
    obj.rotation = (obj.rotation || 0) + 90;
    refreshBench();
    const el = document.querySelector(`[data-pcb-object="${CSS.escape(obj.id)}"]`);
    if (el) el.style.transform = `translate(-50%,-50%) rotate(${obj.rotation}deg)`;
  });
  $('#pcbDelete').addEventListener('click', () => {
    visualModel.objects = visualModel.objects.filter((x) => x.id !== obj.id);
    selectedVisualId = null;
    document.querySelector(`[data-pcb-object="${CSS.escape(obj.id)}"]`)?.remove();
    $('#pcbStatus').textContent =
      visualModel.objects.length + ' placement models · Unsaved changes';
    renderPCBProperties();
  });
}
function bindPCBEvents() {
  if (!$('#pcbBoard')) return;
  $('#activeProjectSelect').addEventListener('change', async (e) => {
    await flushCircuitAutoSave();
    activeProjectId = Number(e.target.value);
    renderPage();
  });
  function resizeBoard() {
    for (const [id, key] of [
      ['pcbWidth', 'width'],
      ['pcbHeight', 'height'],
    ]) {
      const input = $('#' + id);
      input.value = Math.max(
        20,
        Math.min(
          400,
          Math.round(
            Number(input.value) || visualModel.settings[key] || (key === 'width' ? 100 : 70),
          ),
        ),
      );
      visualModel.settings[key] = Number(input.value);
    }
    refreshBench();
    $('#pcbBoard').style.aspectRatio =
      visualModel.settings.width + '/' + visualModel.settings.height;
  }
  $('#pcbWidth').addEventListener('change', resizeBoard);
  $('#pcbHeight').addEventListener('change', resizeBoard);
  function bindPlacement(b) {
    b.addEventListener('click', () => {
      selectedVisualId = b.dataset.pcbObject;
      document
        .querySelectorAll('.pcb-part')
        .forEach((x) => x.classList.toggle('selected', x === b));
      renderPCBProperties();
    });
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const obj = visualModel.objects.find((x) => x.id === b.dataset.pcbObject);
      selectedVisualId = obj.id;
      const rect = $('#pcbBoard').getBoundingClientRect(),
        move = (ev) => {
          obj.x = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100));
          obj.y = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / rect.height) * 100));
          b.style.left = `${obj.x}%`;
          b.style.top = `${obj.y}%`;
        },
        up = () => {
          b.removeEventListener('pointermove', move);
          b.removeEventListener('pointerup', up);
          b.removeEventListener('pointercancel', up);
          renderPCBProperties();
        };
      b.setPointerCapture(e.pointerId);
      b.addEventListener('pointermove', move);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
    });
  }
  document.querySelectorAll('[data-pcb-object]').forEach(bindPlacement);
  $('#pcbImport').onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const circuit = await api('/projects/' + activeProjectId + '/circuit');
      if (!button.isConnected) return;
      const pending = circuit.nodes.filter(
        (n) => !visualModel.objects.some((o) => o.circuitId === n.id),
      );
      if (!pending.length) return toast('No new parts in the saved circuit.');
      const used = new Set(visualModel.objects.map((o) => o.ref));
      const total = pending.length + visualModel.objects.length;
      if (total > 200) return toast('This layout can hold up to 200 parts.');
      const cols = Math.max(2, Math.ceil(Math.sqrt(total * 1.3)));
      const rows = Math.ceil(total / cols);
      for (const node of pending) {
        const part = componentCatalog.find((p) => p.id === node.component_id);
        const prefix = pcbPrefix(part);
        let number = 1;
        while (used.has(prefix + number)) number++;
        const index = visualModel.objects.length;
        const o = {
          id: 'pcb-' + crypto.randomUUID(),
          component_id: node.component_id,
          circuitId: node.id,
          label: node.label,
          ref: prefix + number,
          rotation: 0,
          w: 10,
          h: 8,
          x: (100 * ((index % cols) + 1)) / (cols + 1),
          y: (100 * (Math.floor(index / cols) + 1)) / (rows + 1),
        };
        used.add(o.ref);
        visualModel.objects.push(o);
        const el = document.createElement('button');
        el.className = 'pcb-part';
        el.dataset.pcbObject = o.id;
        el.style.cssText = 'left:' + o.x + '%;top:' + o.y + '%;transform:translate(-50%,-50%)';
        el.innerHTML =
          '<span class="pcb-designator">' +
          o.ref +
          '</span><span class="pcb-component-art">' +
          componentIllustration(part || 'chip') +
          '</span>';
        $('#pcbBoard').append(el);
        bindPlacement(el);
      }
      refreshBench();
      $('#pcbStatus').textContent =
        pending.length + ' parts added from saved circuit. Check placement and save preview.';
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  };
  $('#pcbSave').addEventListener('click', async () => {
    visualModel.settings.width = Number($('#pcbWidth').value);
    visualModel.settings.height = Number($('#pcbHeight').value);
    try {
      await api(`/projects/${activeProjectId}/workspace/pcb`, {
        method: 'PUT',
        body: JSON.stringify(visualModel),
      });
      if ($('#pcbStatus'))
        $('#pcbStatus').textContent = visualModel.objects.length + ' placement models · Saved';
      toast('Placement preview saved');
    } catch (e) {
      toast(e.message);
    }
  });
  $('#pcbExport').addEventListener('click', () =>
    downloadText('ece-lab-pcb-placement.json', JSON.stringify(visualModel, null, 2)),
  );
  $('#pcbCheck').addEventListener('click', () => {
    const collisions = [];
    if (!visualModel.objects.length) {
      toast('Add a part before checking placement.');
      return;
    }
    visualModel.objects.forEach((a, i) =>
      visualModel.objects.slice(i + 1).forEach((b) => {
        if (Math.abs(a.x - b.x) < 7 && Math.abs(a.y - b.y) < 6)
          collisions.push(`${a.ref} and ${b.ref} are very close in this schematic preview.`);
      }),
    );
    const outside = visualModel.objects
      .filter((o) => o.x < 4 || o.x > 96 || o.y < 4 || o.y > 96)
      .map((o) => `${o.ref} sits near or beyond the board edge.`);
    const findings = [...collisions, ...outside];
    const pane = $('#pcbProperties');
    pane.innerHTML = `<div class="tool-title">Placement check</div>${findings.length ? `<ul>${findings.map((x) => `<li>${escapeHTML(x)}</li>`).join('')}</ul>` : '<div class="property-empty">No obvious overlaps found. Footprint and electrical checks are not available.</div>'}`;
  });
}
async function renderSettings() {
  const profile = JSON.parse(
    localStorage.getItem('ece-lab-profile.' + document.body.dataset.member) ||
      '{"name":"Engineering Lab","focus":"Embedded systems"}',
  );
  const chat = chatConnection.info() || (await api('/chat/status').catch(() => null));
  return `${pageHeading('Settings', 'Appearance and local data preferences.')}<div class="settings-grid"><article class="library-card"><div class="eyebrow">ASSISTANT</div><h3>AI chat connection</h3><p>${chat?.configured ? escapeHTML(chat.model + ' via ' + chat.host) : 'Use a provider key for this page or configure a server model.'}</p><button class="button-secondary" id="settingsConnect">Connect AI</button></article><article class="library-card"><div class="eyebrow">APPEARANCE</div><h3 style="margin-top:8px">Workspace theme</h3><p>Theme preference is stored in this browser.</p><button class="button-secondary" id="settingsTheme">${document.body.classList.contains('dark') ? 'Switch to light theme' : 'Switch to dark theme'}</button></article><article class="library-card"><div class="eyebrow">ACCESSIBILITY</div><h3 style="margin-top:8px">Motion</h3><p>Reduce interface transitions in addition to your operating-system preference.</p><label class="toggle-row"><input id="reduceMotionToggle" type="checkbox" ${localStorage.getItem('ece-lab-reduced-motion') === 'true' ? 'checked' : ''}> Reduce motion</label></article><article class="library-card"><div class="eyebrow">LOCAL STORAGE</div><h3 style="margin-top:8px">Project data</h3><p>Project records and workspaces are saved on the lab server. Projects belong to your signed-in account.</p><button class="button-secondary" id="exportAllProjects">Export project records JSON</button></article><article class="library-card"><div class="eyebrow">DEVICE PROFILE</div><h3 style="margin-top:8px">${escapeHTML(profile.name)}</h3><p>${escapeHTML(profile.focus)} · browser-local display preferences</p><button class="text-link" data-page="profile">Edit local profile →</button></article></div>`;
}
async function renderProfile() {
  let account = null;
  try {
    const res = await fetch('/account/me');
    if (res.ok) account = await res.json();
  } catch {}
  const fallback = JSON.parse(
    localStorage.getItem('ece-lab-profile.' + document.body.dataset.member) ||
      '{"name":"Engineering Lab","focus":"Embedded systems"}',
  );
  const name = account?.name || fallback.name || '';
  const email = account?.email || '';
  const focus = account?.focus || fallback.focus || 'Embedded systems';
  const bio = account?.bio || '';
  const role = account?.admin ? 'Administrator' : 'Member';
  const joined = account?.joined ? new Date(account.joined * 1000).toLocaleDateString() : '';
  const focuses = [
    'Embedded systems',
    'Robotics',
    'Internet of Things',
    'Analog electronics',
    'Digital design',
    'Communications',
    'Learning and teaching',
    'Other',
  ];
  return `${pageHeading('Profile & Account', 'Manage your personal details, email address, and account password.')}
  <div class="profile-grid">
    <form id="profileForm" class="profile-form profile-card">
      <div class="profile-card-head">
        <div>
          <div class="eyebrow">PERSONAL DETAILS</div>
          <h3>Account information</h3>
        </div>
        <div class="profile-badges">
          <span class="meta-chip">${escapeHTML(role)}</span>
          ${joined ? `<span class="meta-chip">Joined ${escapeHTML(joined)}</span>` : ''}
        </div>
      </div>
      <label class="field-label">Full name
        <input name="name" required minlength="1" maxlength="64" value="${escapeHTML(name)}" placeholder="Your name">
      </label>
      <label class="field-label">Email address
        <input name="email" type="email" required maxlength="254" value="${escapeHTML(email)}" placeholder="you@example.com">
      </label>
      <label class="field-label">Engineering focus
        <select name="focus">${focuses.map((x) => `<option ${focus === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      </label>
      <label class="field-label">Bio / Lab note
        <textarea name="bio" rows="3" maxlength="300" placeholder="Optional note about your hardware focus or lab role…">${escapeHTML(bio)}</textarea>
      </label>
      <div class="profile-actions">
        <button class="button-primary" type="submit">Save changes</button>
      </div>
    </form>
    <form id="passwordForm" class="profile-form profile-card">
      <div class="profile-card-head">
        <div>
          <div class="eyebrow">SECURITY</div>
          <h3>Change password</h3>
        </div>
      </div>
      <label class="field-label">Current password
        <input name="current_password" type="password" required autocomplete="current-password" placeholder="Enter your current password">
      </label>
      <label class="field-label">New password
        <input name="new_password" type="password" required minlength="6" maxlength="256" autocomplete="new-password" placeholder="At least 6 characters">
      </label>
      <label class="field-label">Confirm new password
        <input name="confirm_password" type="password" required minlength="6" maxlength="256" autocomplete="new-password" placeholder="Re-enter new password">
      </label>
      <div class="engineering-note-small">Updating your password keeps this browser signed in and signs out other sessions.</div>
      <div class="profile-actions">
        <button class="button-primary" type="submit">Update password</button>
      </div>
    </form>
  </div>`;
}
let renderVersion = 0;
async function renderPage() {
  disposeBench();
  const version = ++renderVersion;
  const container = $('#pageContent');
  container.onclick = null;
  container.innerHTML = '<div class="loading">Loading workspace…</div>';
  try {
    let html;
    if (currentPage === 'my-projects') {
      html = await renderProjectList(myProjectsSavedOnly, $('#globalSearch').value);
    } else if (currentPage === 'project-builder') {
      componentCatalog = await api('/components');
      html = renderPlanner();
    } else if (currentPage === 'project-detail') html = await renderProjectDetail();
    else if (currentPage === 'component-library') html = await renderComponents();
    else if (currentPage === 'microcontroller-library') html = await renderBoards();
    else if (currentPage === 'learning-center') html = await renderLearning();
    else if (currentPage === 'documentation') html = await renderDocs();
    else if (currentPage === 'circuit-workspace') html = await renderCircuit();
    else if (currentPage === 'code-studio') html = await renderCodeStudio();
    else if (currentPage === 'simulation-lab') html = await renderSimulation();
    else if (currentPage === 'ai-assistant') html = await renderAssistant();
    else if (currentPage === 'three-d-studio') html = await render3DStudio();
    else if (currentPage === 'pcb-workspace') html = await renderPCBWorkspace();
    else if (currentPage === 'settings') html = await renderSettings();
    else if (currentPage === 'profile') html = await renderProfile();
    else throw new Error('Unknown workspace');
    if (version !== renderVersion) return;
    container.dataset.view = currentPage;
    persistNavState();
    container.innerHTML = html;
    document.querySelectorAll('.nav-item').forEach((item) => {
      if (item.classList.contains('active')) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    bindPageEvents();
    bindExtendedPageEvents();
    bindComponentViewerEvents();
    if (currentPage === 'circuit-workspace') {
      bindCircuitEvents();
      bindCircuitDragEvents();
    }
    if (currentPage === 'project-builder') bindPlanner();
    if (currentPage === 'code-studio') {
      bindCodeEvents();
      if ($('#testRun')) bindProjectTest(currentPlan);
    }
    if (currentPage === 'simulation-lab') bindSimulationEvents();
    if (currentPage === 'ai-assistant') bindAssistantEvents();
    if (currentPage === 'three-d-studio') bind3DEvents();
    if (currentPage === 'pcb-workspace') bindPCBEvents();
    if ($('#pcbBoard') || $('#circuitViewport')) mountBench(Boolean($('#pcbBoard')));
    if (currentPage === 'learning-center') bindLearningEvents();
    if (currentPage === 'profile') bindProfileEvents();
    if (currentPage === 'settings') bindSettingsEvents();
  } catch (error) {
    if (version !== renderVersion) return;
    container.innerHTML = `<div class="empty-state"><strong>Workspace could not load</strong>${escapeHTML(error.message)}<br><button class="button-secondary" id="retryPage">Try again</button></div>`;
    $('#retryPage')?.addEventListener('click', renderPage);
  }
}
function bindPageEvents() {
  $('#pageContent')
    .querySelectorAll('[data-page]')
    .forEach((button) => button.addEventListener('click', () => setPage(button.dataset.page)));
  document.querySelectorAll('[data-save]').forEach((button) =>
    button.addEventListener('click', async () => {
      try {
        await api(`/projects/${button.dataset.save}/saved`, { method: 'PATCH' });
        toast('Saved state updated');
        renderPage();
      } catch (e) {
        toast(e.message);
      }
    }),
  );
  document.querySelectorAll('[data-open]').forEach((button) =>
    button.addEventListener('click', () => {
      selectedProjectId = Number(button.dataset.open);
      setPage('project-detail');
    }),
  );
  $('#emptyCreate')?.addEventListener('click', () => openDialog());
  $('#listSearch')?.addEventListener('input', (event) => {
    $('#globalSearch').value = event.target.value;
    runProjectFilters();
  });
  const runProjectFilters = () =>
    filterProjects(
      $('#listSearch')?.value || '',
      $('#levelFilter')?.value || '',
      $('#categoryFilter')?.value || '',
      $('#projectSort')?.value || 'newest',
    );
  if ($('#listSearch')?.value && allProjects.length) runProjectFilters();
  $('#levelFilter')?.addEventListener('change', runProjectFilters);
  $('#categoryFilter')?.addEventListener('change', runProjectFilters);
  $('#projectSort')?.addEventListener('change', runProjectFilters);
  $('#savedFilter')?.addEventListener('change', (e) => {
    myProjectsSavedOnly = e.target.value === 'saved';
    renderPage();
  });
  $('#librarySearch')?.addEventListener('input', filterComponents);
  $('#componentCategory')?.addEventListener('change', filterComponents);
  document
    .querySelectorAll('.choose-board')
    .forEach((button) => button.addEventListener('click', () => openDialog(button.dataset.board)));
  $('#editProject')?.addEventListener('click', () => editProject(selectedProjectId));
  $('#duplicateProject')?.addEventListener('click', async () => {
    try {
      const copy = await api(`/projects/${selectedProjectId}/duplicate`, { method: 'POST' });
      selectedProjectId = detailId = copy.id;
      toast('Project duplicated');
      renderPage();
    } catch (e) {
      toast(e.message);
    }
  });
  $('#projectResults')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-delete-project]');
    if (!button) return;
    const project = allProjects.find((p) => p.id === Number(button.dataset.deleteProject));
    if (!project || !(await deleteProject(project.id, project.title, button))) return;
    if (!event.target.isConnected) return;
    allProjects = allProjects.filter((p) => p.id !== project.id);
    if (allProjects.length) runProjectFilters();
    else renderPage();
  });
  $('#deleteProject')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (!(await deleteProject(selectedProjectId, $('.page-heading h1').textContent, button))) return;
    if (!button.isConnected) return;
    myProjectsSavedOnly = false;
    if (previousPages.at(-1)?.page === 'my-projects') previousPages.pop();
    setPage('my-projects', true);
  });
  $('#detailSave')?.addEventListener('click', async () => {
    await api(`/projects/${selectedProjectId}/saved`, { method: 'PATCH' });
    renderPage();
  });
}
async function deleteProject(id, title, button) {
  if (!confirm(`Delete "${title}" and its circuit, firmware, 3D assembly and PCB layout? This cannot be undone.`)) return false;
  button.disabled = true;
  try {
    await api(`/projects/${id}`, { method: 'DELETE' });
    for (const key of codeDrafts.keys()) {
      if (key.startsWith(id + '/')) codeDrafts.delete(key);
    }
    previousPages = previousPages.filter((p) => p.page !== 'project-detail' || p.detail !== id);
    if (activeProjectId === id) activeProjectId = null;
    if (selectedProjectId === id) selectedProjectId = null;
    if (detailId === id) detailId = null;
    $('#pageBack').hidden = !previousPages.length;
    toast('Project deleted');
    return true;
  } catch (error) {
    button.disabled = false;
    toast(error.message);
    return false;
  }
}
function filterProjects(query, level, category = '', sort = 'newest') {
  let filtered = allProjects.filter(
    (p) =>
      `${p.title} ${p.category} ${p.summary}`.toLowerCase().includes(query.toLowerCase()) &&
      (!level || p.level === level) &&
      (!category || p.category === category),
  );
  if (sort === 'title') filtered.sort((a, b) => a.title.localeCompare(b.title));
  $('#projectResults').innerHTML =
    filtered.map(projectCard).join('') ||
    '<div class="empty-state"><strong>No matching projects</strong>Try a different search.</div>';
  document.querySelector('.results-count').textContent = `${filtered.length} projects`;
  document.querySelectorAll('[data-save]').forEach((button) =>
    button.addEventListener('click', async () => {
      await api(`/projects/${button.dataset.save}/saved`, { method: 'PATCH' });
      renderPage();
    }),
  );
  document.querySelectorAll('[data-open]').forEach((button) =>
    button.addEventListener('click', () => {
      selectedProjectId = Number(button.dataset.open);
      setPage('project-detail');
    }),
  );
}
function filterComponents() {
  const query = $('#librarySearch').value.trim().toLowerCase(),
    category = $('#componentCategory').value,
    cards = [...document.querySelectorAll('#componentResults .library-card')];
  let visible = 0;
  cards.forEach((card) => {
    card.hidden = !(
      card.dataset.search.includes(query) &&
      (!category || card.dataset.category === category)
    );
    if (!card.hidden) visible++;
  });
  $('#componentsEmpty').hidden = visible > 0;
  $('.results-count').textContent = visible + ' of ' + cards.length + ' components';
}
function setBoardSelect(value) {
  const select = $('#projectForm').elements.namedItem('board');
  if (!value) return;
  if (![...select.options].some((option) => option.value === value)) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.add(option);
  }
  select.value = value;
}
function openDialog(board = '') {
  const dialog = $('#projectDialog'),
    form = $('#projectForm');
  form.reset();
  delete form.dataset.editId;
  dialog.querySelector('h2').textContent = 'Create a project';
  dialog.querySelector('[type="submit"]').innerHTML = 'Create project <span>→</span>';
  setBoardSelect(board);
  dialog.showModal();
}
async function editProject(id) {
  try {
    const project = await api(`/projects/${id}`),
      form = $('#projectForm');
    form.dataset.editId = id;
    for (const [key, value] of Object.entries(project)) {
      const control = form.elements.namedItem(key);
      if (control) control.value = value;
    }
    setBoardSelect(project.board);
    $('#projectDialog').querySelector('h2').textContent = 'Edit project';
    $('#projectDialog').querySelector('[type="submit"]').innerHTML = 'Save changes <span>→</span>';
    $('#projectDialog').showModal();
  } catch (e) {
    toast(e.message);
  }
}
function toggleTheme() {
  const dark = document.body.classList.toggle('dark');
  localStorage.setItem('ece-lab-theme-v2', dark ? 'dark' : 'light');
  $('#themeToggle').textContent = dark ? '☼' : '◐';
}
$('#themeToggle').addEventListener('click', toggleTheme);
if (localStorage.getItem('ece-lab-theme-v2') !== 'light') {
  document.body.classList.add('dark');
  $('#themeToggle').textContent = '☼';
}
if (localStorage.getItem('ece-lab-reduced-motion') === 'true')
  document.body.classList.add('reduce-motion');
$('#brandHome').addEventListener('click', (e) => {
  e.preventDefault();
  setPage('project-builder');
});
const compactNavigation = matchMedia('(max-width:760px)');
function setMenu(open) {
  const shown = compactNavigation.matches && open;
  $('#sidebar').classList.toggle('open', shown);
  $('#sidebar').inert = compactNavigation.matches && !shown;
  $('.main-area').inert = shown;
  $('#menuShade').hidden = !shown;
  $('#mobileMenu').setAttribute('aria-expanded', String(shown));
  if (shown) $('#brandHome').focus();
}
function closeMenu() {
  setMenu(false);
  $('#mobileMenu').focus();
}
$('#mobileMenu').onclick = () => setMenu(true);
$('#menuShade').onclick = closeMenu;
$('#closeMenu').onclick = closeMenu;
compactNavigation.addEventListener('change', () => setMenu(false));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#menuShade').hidden) closeMenu();
});
setMenu(false);
document
  .querySelectorAll('.nav-item[data-page],.resource-links [data-page]')
  .forEach((button) => button.addEventListener('click', () => setPage(button.dataset.page)));
$('#createProject').addEventListener('click', () => openDialog());
$('#closeDialog').addEventListener('click', () => $('#projectDialog').close());
$('#cancelDialog').addEventListener('click', () => $('#projectDialog').close());
$('#projectForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const target = e.currentTarget,
    values = Object.fromEntries(new FormData(target)),
    editId = target.dataset.editId;
  try {
    const project = editId
      ? await api(`/projects/${editId}`, { method: 'PATCH', body: JSON.stringify(values) })
      : await api('/projects', { method: 'POST', body: JSON.stringify(values) });
    $('#projectDialog').close();
    target.reset();
    delete target.dataset.editId;
    toast(editId ? 'Project details updated' : `Created “${project.title}”`);
    if (editId) {
      selectedProjectId = project.id;
      setPage('project-detail');
    } else {
      activeProjectId = selectedProjectId = project.id;
      myProjectsSavedOnly = false;
      setPage('project-detail');
    }
  } catch (error) {
    toast(error.message);
  }
});
$('#globalSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    myProjectsSavedOnly = false;
    setPage('my-projects');
  }
});
$('#globalSearch').addEventListener('input', (event) => {
  const field = $('#listSearch');
  if (field) {
    field.value = event.target.value;
    field.dispatchEvent(new Event('input'));
  }
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    $('#globalSearch').focus();
  }
});
function attachHistoryFirmware(entry) {
  if (!entry?.firmware?.length) return;
  for (const file of entry.firmware) {
    if (file?.filename && typeof file.content === 'string') {
      codeDrafts.set(`${entry.project_id}/${file.filename}`, file.content);
    }
  }
}

function renderCircuitHistoryList() {
  const list = $('#circuitHistoryList');
  const count = $('#circuitHistoryCount');
  if (!list) return;
  const items =
    circuitHistoryScope === 'current'
      ? circuitHistoryEntries.filter((item) => item.project_id === Number(activeProjectId))
      : circuitHistoryEntries;
  if (count) count.textContent = `${items.length} ${items.length === 1 ? 'workspace' : 'workspaces'}`;
  if (!items.length) {
    list.innerHTML =
      '<div class="empty-state"><strong>No saved circuit history yet</strong>Save a circuit workspace to record it here along with its attached firmware code.</div>';
    return;
  }
  list.innerHTML = items
    .map((entry, idx) => {
      const primaryCode =
        entry.firmware?.find((f) => f.filename === 'main.ino') || entry.firmware?.[0] || null;
      const lineCount = primaryCode?.content ? primaryCode.content.split('\n').length : 0;
      const isCurrent = entry.project_id === Number(activeProjectId);
      const partNames = (entry.workspace?.nodes || [])
        .map((n) => n.label)
        .filter(Boolean)
        .slice(0, 5);
      return `<article class="circuit-history-item" data-history-index="${idx}">
        <div class="history-item-head">
          <div>
            <h3>${escapeHTML(entry.project_title)}${isCurrent ? ' <span class="status-chip">Active</span>' : ''}</h3>
            <div class="history-item-meta">
              <span class="meta-chip">${escapeHTML(entry.board || 'Board unselected')}</span>
              <span class="meta-chip">${entry.node_count} parts · ${entry.edge_count} wires</span>
              <span class="meta-chip">${primaryCode ? `${escapeHTML(primaryCode.filename)} · ${lineCount} lines` : 'No code attached'}</span>
              <span class="history-time">${escapeHTML(entry.created_at || 'Saved')}</span>
            </div>
          </div>
          ${entry.id !== null ? `<button type="button" class="project-delete" data-history-delete="${entry.id}" aria-label="Delete history entry" title="Delete snapshot">Delete</button>` : ''}
        </div>
        ${partNames.length ? `<p class="history-parts">Components: ${escapeHTML(partNames.join(', '))}${entry.node_count > 5 ? ` +${entry.node_count - 5} more` : ''}</p>` : ''}
        ${
          primaryCode
            ? `<details class="history-code-details">
                <summary>Attached code · ${escapeHTML(primaryCode.filename)} (${escapeHTML(primaryCode.language || 'arduino')})</summary>
                <div class="chatSnippet">
                  <div>
                    <span>${escapeHTML(primaryCode.filename)}</span>
                    <button type="button" data-history-copy="${idx}">Copy code</button>
                  </div>
                  <pre><code>${escapeHTML(primaryCode.content)}</code></pre>
                </div>
              </details>`
            : ''
        }
        <div class="history-item-actions">
          <button type="button" class="button-primary" data-history-load="${idx}">Open circuit</button>
          <button type="button" class="button-secondary" data-history-code="${idx}">${primaryCode ? 'Open attached code' : 'Open Code Studio'}</button>
        </div>
      </article>`;
    })
    .join('');
}

async function openCircuitHistory() {
  const dialog = $('#circuitHistoryDialog');
  const list = $('#circuitHistoryList');
  if (!dialog || !list) return;
  list.innerHTML = '<div class="loading">Loading circuit history…</div>';
  if (!dialog.open) dialog.showModal();
  try {
    circuitHistoryEntries = await api('/circuit-history');
    renderCircuitHistoryList();
  } catch (e) {
    list.innerHTML = `<div class="empty-state"><strong>Could not load history</strong>${escapeHTML(e.message)}</div>`;
  }
}

function initCircuitHistoryDialog() {
  const dialog = $('#circuitHistoryDialog');
  if (!dialog) return;
  $('#circuitHistoryClose')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.querySelectorAll('[data-history-scope]').forEach((button) => {
    button.addEventListener('click', () => {
      circuitHistoryScope = button.dataset.historyScope;
      dialog
        .querySelectorAll('[data-history-scope]')
        .forEach((b) =>
          b.setAttribute('aria-pressed', String(b.dataset.historyScope === circuitHistoryScope)),
        );
      renderCircuitHistoryList();
    });
  });
  $('#circuitHistoryList')?.addEventListener('click', async (event) => {
    const items =
      circuitHistoryScope === 'current'
        ? circuitHistoryEntries.filter((item) => item.project_id === Number(activeProjectId))
        : circuitHistoryEntries;
    const copyBtn = event.target.closest('[data-history-copy]');
    if (copyBtn) {
      const entry = items[Number(copyBtn.dataset.historyCopy)];
      const file =
        entry?.firmware?.find((f) => f.filename === 'main.ino') || entry?.firmware?.[0];
      if (!file) return;
      try {
        await navigator.clipboard.writeText(file.content);
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = 'Copy code';
        }, 1500);
      } catch {
        toast('Clipboard access is unavailable in this browser');
      }
      return;
    }
    const deleteBtn = event.target.closest('[data-history-delete]');
    if (deleteBtn) {
      const historyId = Number(deleteBtn.dataset.historyDelete);
      if (!confirm('Remove this saved snapshot from circuit history?')) return;
      deleteBtn.disabled = true;
      try {
        await api(`/circuit-history/${historyId}`, { method: 'DELETE' });
        circuitHistoryEntries = circuitHistoryEntries.filter((item) => item.id !== historyId);
        renderCircuitHistoryList();
        toast('History snapshot removed');
      } catch (e) {
        deleteBtn.disabled = false;
        toast(e.message);
      }
      return;
    }
    const loadBtn = event.target.closest('[data-history-load]');
    if (loadBtn) {
      const entry = items[Number(loadBtn.dataset.historyLoad)];
      if (!entry) return;
      attachHistoryFirmware(entry);
      pendingCircuitRestore = {
        projectId: entry.project_id,
        workspace: entry.workspace,
        created_at: entry.created_at,
      };
      activeProjectId = selectedProjectId = entry.project_id;
      dialog.close();
      await renderPage();
      toast(
        entry.firmware?.length
          ? `Loaded "${entry.project_title}" circuit with attached code`
          : `Loaded "${entry.project_title}" circuit`,
      );
      return;
    }
    const codeBtn = event.target.closest('[data-history-code]');
    if (codeBtn) {
      const entry = items[Number(codeBtn.dataset.historyCode)];
      if (!entry) return;
      attachHistoryFirmware(entry);
      activeProjectId = selectedProjectId = entry.project_id;
      dialog.close();
      setPage('code-studio');
      toast(`Opened "${entry.project_title}" in Code Studio`);
    }
  });
}

initComponentViewer();
initCircuitHistoryDialog();
setPage(restoreNavState(), true);
