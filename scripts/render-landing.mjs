// Run from a browser on the lab origin via Playwright to regenerate the component atlas. The final frame contains only the lit LED lens.
export default async function renderLanding() {
  const T = await import('/vendor/three.module.min.js');
  const models = await (await fetch('/lab-parts.json')).json();
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(600, 480);
  const atlas = document.createElement('canvas');
  atlas.width = 3000;
  atlas.height = 480;
  const ctx = atlas.getContext('2d');
  const camera = new T.OrthographicCamera(-2.5, 2.5, 2, -2, 0.1, 50);
  camera.up.set(0, 0, 1);
  camera.position.set(6, -8, 5.6);
  camera.lookAt(0, 0, 0.5);
  for (const [i, id] of [
    'sensor-hc-sr04',
    'board-arduino-uno',
    'R',
    'actuator-led',
    'actuator-led',
  ].entries()) {
    const lit = i === 4;
    const positions = [],
      colors = [];
    for (const [hex, points, idx] of models[id].shapes) {
      const lead = id === 'actuator-led' && hex === 'bbc7cf';
      if (lit && lead) continue;
      const rgb = new T.Color('#' + hex);
      if (i === 3 && !lead) rgb.multiplyScalar(0.38);
      for (const j of idx) {
        positions.push(...points.slice(j * 3, j * 3 + 3));
        colors.push(rgb.r, rgb.g, rgb.b);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const scene = new T.Scene();
    const part = new T.Mesh(
      geo,
      new T.MeshPhongMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        shininess: 38,
        specular: 0x555555,
        emissive: lit ? 0xff4825 : 0,
      }),
    );
    part.scale.setScalar([1.54, 1.24, 3, 1.95, 1.95][i]);
    part.position.x = i === 1 ? 0.12 : 0;
    scene.add(part);
    const key = new T.DirectionalLight(0xffffff, 1.95);
    key.position.set(-3, -4, 7);
    const rim = new T.DirectionalLight(0xd0eaff, 2.4);
    rim.position.set(4, 4, 3);
    scene.add(key, rim, new T.AmbientLight(0xffffff, 1.3));
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, i * 600, 0);
  }
  return atlas.toDataURL('image/webp', 0.97);
}
