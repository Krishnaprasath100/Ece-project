import * as T from './vendor/three.module.min.js';

export async function renderBoard(canvas) {
  const parts = await (await fetch('/lab-parts.json')).json();
  const partKey = canvas.dataset.part && parts[canvas.dataset.part] ? canvas.dataset.part : 'board-arduino-uno';
  const scene = new T.Scene();
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(1440, 1128, false);
  const positions = [],
    colors = [];
  for (const [hex, coords, indices] of parts[partKey].shapes) {
    const c = new T.Color('#' + hex);
    for (const i of indices) {
      positions.push(coords[3 * i], coords[3 * i + 1], coords[3 * i + 2]);
      colors.push(c.r, c.g, c.b);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.computeBoundingBox();
  const center = geo.boundingBox.getCenter(new T.Vector3());
  geo.translate(-center.x, -center.y, -center.z);
  geo.computeVertexNormals();
  const size = geo.boundingBox.getSize(new T.Vector3());
  const radius = Math.max(size.x, size.y, size.z, 0.5) * 0.72;
  const aspect = 1440 / 1128;
  const camera = new T.OrthographicCamera(
    -radius * aspect,
    radius * aspect,
    radius,
    -radius,
    0.1,
    100,
  );
  scene.add(
    new T.Mesh(
      geo,
      new T.MeshPhongMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        shininess: 35,
        specular: 0x384151,
      }),
    ),
  );
  const key = new T.DirectionalLight(0xffffff, 2.15);
  key.position.set(-3, -4, 7);
  const rim = new T.DirectionalLight(0xcfe6ff, 1.65);
  rim.position.set(3, 4, 3);
  scene.add(key, rim, new T.AmbientLight(0xffffff, 1.25));
  camera.up.set(0, 0, 1);
  let angle = partKey === 'sensor-hc-sr04' ? 0.42 : partKey === 'actuator-led' ? 0.72 : 0.56;
  function draw() {
    camera.position.set(6 * Math.sin(angle), -6 * Math.cos(angle), 5.6);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }
  draw();
  canvas.parentElement.classList.add('ready');
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      angle += e.movementX * 0.012;
      draw();
    }
  };
  canvas.onkeydown = (e) => {
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      angle += e.key === 'ArrowLeft' ? -0.18 : 0.18;
      draw();
    }
  };
}
