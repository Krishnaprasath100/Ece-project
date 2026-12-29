// Shared educational models. Coordinates use Z up and illustrative proportions.
function detailedPart(part, type, mesh, box, cylinder) {
  const name = part.name.toLowerCase();
  const black = '#252c38',
    steel = '#cbd6df',
    gold = '#f3bd50',
    white = '#f4f7fa',
    red = '#ef3540',
    green = '#088769',
    blue = '#1162c8';
  // Chamfer larger housings and PCB corners. Tiny leads stay square.
  function block(x, y, z, w, d, h, color) {
    if (Math.min(w, d) < 0.11 || h < 0.04) return box([x, y, z], [w, d, h], color);
    const radius = Math.min(w * 0.1, d * 0.1, 0.04);
    const bevel = Math.min(h * 0.12, 0.009);
    function rim(inset, elevation) {
      const a = w / 2 - inset,
        b = d / 2 - inset,
        r = radius - inset * 0.45;
      return [
        [-a + r, -b],
        [a - r, -b],
        [a, -b + r],
        [a, b - r],
        [a - r, b],
        [-a + r, b],
        [-a, b - r],
        [-a, -b + r],
      ].map(([u, v]) => [x + u, y + v, elevation]);
    }
    const rings = [rim(0, z - h / 2), rim(0, z + h / 2 - bevel), rim(bevel, z + h / 2)];
    // Start the cap on a corner so its first triangle has a nonzero normal.
    for (const vertices of [rings[0], rings[2]]) mesh.push({ vertices, color });
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 8; i++) {
        const k = (i + 1) % 8;
        mesh.push({
          color,
          vertices: [rings[j][i], rings[j][k], rings[j + 1][k], rings[j + 1][i]],
        });
      }
  }
  const disc = (x, y, z, r, h, c) => cylinder([x, y, z], r, h, 'z', c);
  const sides = [-1, 1];
  const leads = (n, spacing, start = 0) => {
    for (let i = 0; i < n; i++)
      block((i - (n - 1) / 2) * spacing, 0, start - 0.32, 0.036, 0.036, 0.64, steel);
  };
  function dome(r, z, color) {
    const ring = (i, j) => {
      const a = (i * Math.PI) / 16,
        b = (j * Math.PI) / 12;
      return [r * Math.cos(a) * Math.cos(b), r * Math.cos(a) * Math.sin(b), z + r * Math.sin(a)];
    };
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 24; j++)
        mesh.push({
          color,
          vertices: [ring(i, j), ring(i, j + 1), ring(i + 1, j + 1), ring(i + 1, j)],
        });
  }
  function pcb(color, depth = 0.94) {
    block(0, 0, -0.04, 1.6, depth, 0.08, color);
    for (const x of [-0.72, 0.72])
      for (const y of sides) {
        const pos = y * (depth / 2 - 0.08);
        disc(x, pos, 0.004, 0.05, 0.01, gold);
        disc(x, pos, 0.012, 0.032, 0.01, black);
      }
  }
  function chip(x, y, w = 0.4, d = 0.34) {
    block(x, y, 0.06, w, d, 0.12, black);
    disc(x - w / 2 + 0.055, y + d / 2 - 0.055, 0.123, 0.019, 0.008, '#879397');
    for (const s of sides)
      for (let i = 0; i < 8; i++)
        block(x + ((i - 3.5) * w) / 8, y + s * (d / 2 + 0.025), 0.035, w / 15, 0.067, 0.055, steel);
  }
  function usb() {
    block(-0.696, 0, 0.092, 0.275, 0.27, 0.184, steel);
    block(-0.835, 0, 0.09, 0.008, 0.224, 0.13, black);
    for (const s of sides) {
      block(-0.736, s * 0.066, 0.185, 0.066, 0.032, 0.005, '#506070');
      block(-0.615, s * 0.126, 0.187, 0.035, 0.013, 0.007, white);
    }
    block(-0.842, 0, 0.104, 0.011, 0.17, 0.027, white);
  }
  function header(n, y) {
    block(0, y, 0.089, n * 0.085, 0.083, 0.178, black);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.085;
      block(x, y, 0.181, 0.052, 0.05, 0.009, '#657080');
      block(x, y, 0.187, 0.036, 0.033, 0.005, '#090e16');
      block(x, y, -0.134, 0.028, 0.028, 0.11, gold);
    }
  }
  function antenna(x) {
    for (let i = 0; i < 6; i++) {
      block(x + i * 0.061, 0, 0.012, 0.022, 0.28, 0.018, gold);
      if (i < 5)
        block(x + i * 0.061 + 0.03, i % 2 ? 0.13 : -0.13, 0.012, 0.061, 0.022, 0.018, gold);
    }
  }
  function terminals(x, n) {
    for (let i = 0; i < n; i++) {
      const y = (i - (n - 1) / 2) * 0.25;
      block(x, y, 0.17, 0.33, 0.244, 0.34, '#13a477');
      disc(x, y, 0.344, 0.083, 0.014, steel);
      block(x, y, 0.353, 0.127, 0.021, 0.006, black);
      block(x + 0.166, y, 0.14, 0.006, 0.155, 0.145, black);
    }
  }
  if (/led indicator/.test(name)) {
    block(-0.11, 0, -0.37, 0.034, 0.034, 0.75, steel);
    block(0.11, 0, -0.295, 0.034, 0.034, 0.6, steel);
    disc(0, 0, 0.04, 0.28, 0.08, '#b4112e');
    disc(0, 0, 0.22, 0.245, 0.31, red);
    dome(0.245, 0.375, red);
  } else if (/buzzer/.test(name)) {
    leads(2, 0.37);
    disc(0, 0, 0.26, 0.52, 0.52, black);
    disc(0, 0, 0.524, 0.135, 0.012, '#11131b');
    block(-0.31, 0, 0.526, 0.13, 0.028, 0.01, white);
    block(-0.31, 0, 0.526, 0.028, 0.13, 0.01, white);
  } else if (/relay/.test(name)) {
    pcb('#124f9f');
    block(-0.16, 0, 0.29, 0.77, 0.7, 0.58, '#1286e5');
    terminals(0.59, 3);
    header(3, -0.407);
    disc(-0.66, 0.16, 0.065, 0.05, 0.13, red);
    for (let i = 0; i < 3; i++)
      block(-0.16, i * 0.085, 0.584, 0.48 - i * 0.08, 0.027, 0.009, white);
  } else if (/servo/.test(name)) {
    block(0, 0, 0, 1, 0.57, 0.82, blue);
    block(0, 0, 0.21, 1.36, 0.56, 0.075, '#2186ed');
    disc(0.22, 0, 0.46, 0.268, 0.12, blue);
    disc(0.22, 0, 0.57, 0.114, 0.12, white);
    block(0.06, 0, 0.66, 1.02, 0.15, 0.075, white);
    disc(0.22, 0, 0.705, 0.05, 0.02, steel);
    for (let i = 0; i < 5; i++) disc(-0.38 + i * 0.092, 0, 0.701, 0.02, 0.008, black);
    for (const s of sides) disc(s * 0.59, 0, 0.251, 0.053, 0.01, black);
  } else if (/stepper/.test(name)) {
    block(0, 0, 0, 0.99, 0.99, 0.62, black);
    for (const s of sides) block(0, 0, s * 0.39, 1, 1, 0.16, steel);
    for (const x of sides)
      for (const y of sides) disc(x * 0.403, y * 0.403, 0.475, 0.047, 0.018, black);
    disc(0, 0, 0.51, 0.31, 0.08, '#919dac');
    disc(0, 0, 0.74, 0.08, 0.39, steel);
  } else if (/solenoid/.test(name)) {
    cylinder([0, 0, 0], 0.36, 0.91, 'x', '#bc5523');
    for (const s of sides) block(0.47 * s, 0, 0, 0.07, 0.8, 0.81, steel);
    block(0, 0, -0.4, 1, 0.8, 0.06, steel);
    cylinder([0.17, 0, 0], 0.123, 1.36, 'x', steel);
  } else if (/li-ion|^battery( |$)/.test(name) && !/charging|management/.test(name)) {
    cylinder([0, 0, 0], 0.24, 1.42, 'x', '#16b698');
    for (const s of sides) cylinder([s * 0.714, 0, 0], 0.204, 0.023, 'x', steel);
    cylinder([0.75, 0, 0], 0.098, 0.06, 'x', steel);
  } else if (/lipo/.test(name)) {
    block(0, 0, 0, 1.18, 0.84, 0.25, steel);
    block(-0.5, 0, 0, 0.2, 0.85, 0.26, gold);
    for (const s of sides) block(-0.74, s * 0.15, 0, 0.34, 0.044, 0.04, s > 0 ? red : black);
  } else if (/solar/.test(name)) {
    block(0, 0, 0, 1.66, 1.06, 0.1, steel);
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 4; j++)
        block((i - 2.5) * 0.267, (j - 1.5) * 0.25, 0.06, 0.254, 0.235, 0.025, '#183882');
  } else if (/wireless charging/.test(name)) {
    disc(0, 0, 0, 0.68, 0.06, black);
    for (let i = 0; i < 9; i++)
      disc(
        0,
        0,
        0.033 + i * 0.005,
        0.63 - i * 0.044,
        0.007,
        i === 8 ? black : i % 2 ? '#a74619' : '#ec9144',
      );
  } else if (/breadboard/.test(name)) {
    block(0, 0, -0.08, 1.7, 0.94, 0.16, white);
    block(0, 0, 0.002, 1.66, 0.07, 0.005, '#bfcdd7');
    for (const s of sides) {
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 20; j++)
          block((j - 9.5) * 0.08, s * (0.09 + i * 0.065), 0.002, 0.036, 0.036, 0.005, '#394955');
      block(0, s * 0.415, 0.002, 1.56, 0.019, 0.006, s > 0 ? red : blue);
    }
  } else if (/jumper/.test(name)) {
    for (const s of sides) {
      block(s * 0.57, 0, 0, 0.23, 0.1, 0.1, black);
      block(s * 0.76, 0, 0, 0.17, 0.028, 0.028, steel);
    }
    cylinder([0, 0, 0], 0.04, 0.93, 'x', red);
  } else if (/connector/.test(name)) {
    terminals(0, 5);
  } else if (/mosfet|regulator|transistor/.test(name)) {
    leads(3, 0.19);
    block(0, 0, 0.25, 0.65, 0.28, 0.5, black);
    if (!name.includes('transistor')) {
      block(0, 0.09, 0.65, 0.64, 0.093, 0.34, steel);
      cylinder([0, 0.09, 0.66], 0.081, 0.1, 'y', black);
    }
  } else if (/photoresistor/.test(name)) {
    leads(2, 0.3);
    disc(0, 0, 0.08, 0.47, 0.16, '#df9540');
    disc(0, 0, 0.165, 0.42, 0.02, '#eed4a3');
    for (let i = 0; i < 6; i++) block((i - 2.5) * 0.115, 0, 0.18, 0.05, 0.52, 0.013, '#ab4026');
  } else if (/pcb base/.test(name)) {
    pcb(green);
  } else if (/oled|lcd/.test(name)) {
    const oled = name.includes('oled');
    pcb(oled ? blue : green);
    block(0, 0, 0.078, 1.34, 0.68, 0.156, black);
    block(0, 0, 0.16, 1.2, 0.55, 0.01, oled ? '#092344' : '#a4cc4b');
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 12; i++)
        block(
          (i - 5.5) * 0.091,
          (j - 0.5) * 0.2,
          0.168,
          0.073,
          0.157,
          0.008,
          oled ? '#1460a5' : '#8bb53c',
        );
  } else if (type === 'board') {
    const wide = /uno|mega|nucleo|lpc|controller|^board/.test(name),
      esp = /esp/.test(name);
    pcb(
      esp
        ? '#303744'
        : /pico/.test(name)
          ? green
          : /nucleo/.test(name)
            ? white
            : /uno/.test(name)
              ? '#00889d'
              : blue,
      wide ? 1.13 : 0.75,
    );
    // Solder mask traces and solder pads along the header rows.
    for (let i = 0; i < 10; i++) {
      const x = (i - 4.5) * 0.086;
      const y = wide ? 0.49 : 0.326;
      block(x, 0, 0.002, 0.011, y * 2, 0.004, esp ? '#414855' : '#419799');
      for (const side of sides) disc(x, side * y, -0.081, 0.032, 0.008, gold);
    }
    usb();
    for (const s of sides) header(14, s * (wide ? 0.49 : 0.326));
    if (esp) {
      block(0.133, 0, 0.09, 0.58, 0.46, 0.18, steel);
      antenna(0.462);
    } else {
      chip(0.14, wide ? -0.13 : 0, wide ? 0.78 : 0.36, wide ? 0.27 : 0.33);
      block(0.587, 0.083, 0.055, 0.176, 0.102, 0.11, steel);
    }
    if (/mega/.test(name)) {
      for (let i = 0; i < 7; i++)
        block(0.688, i * 0.094 - 0.281, 0.089, 0.078, 0.078, 0.178, black);
    }
    if (wide) {
      block(-0.66, -0.292, 0.145, 0.316, 0.218, 0.29, black);
      cylinder([-0.823, -0.292, 0.15], 0.083, 0.012, 'x', '#090e16');
      for (const x of [-0.412, -0.24]) {
        disc(x, 0.193, 0.112, 0.074, 0.224, black);
        disc(x, 0.193, 0.23, 0.068, 0.016, steel);
      }
      chip(0.177, 0.231, 0.235, 0.163);
    }
    block(-0.413, 0, 0.054, 0.135, 0.124, 0.108, steel);
    disc(-0.413, 0, 0.129, 0.048, 0.046, red);
    for (let i = 0; i < 3; i++)
      block(-0.29, 0.09 - i * 0.09, 0.038, 0.069, 0.045, 0.076, [gold, white, '#73ff85'][i]);
  } else if (type === 'sensor' || type === 'radio' || type === 'power') {
    pcb(
      type === 'radio'
        ? '#085b69'
        : /water|mq|current/.test(name)
          ? '#b71e39'
          : type === 'power'
            ? '#423996'
            : blue,
    );
    // Through-hole header, gold contacts and underside solder pads.
    const pinCount = /ultrasonic|mq-/.test(name) ? 4 : 3;
    block(0, -0.397, 0.057, pinCount * 0.094, 0.08, 0.112, black);
    for (let i = 0; i < pinCount; i++) {
      const px = (i - (pinCount - 1) / 2) * 0.094;
      block(px, -0.397, -0.025, 0.026, 0.026, 0.41, gold);
      disc(px, -0.397, -0.085, 0.036, 0.02, steel);
    }
    if (/ultrasonic/.test(name)) {
      for (const x of [-0.38, 0.38]) {
        disc(x, 0, 0.019, 0.314, 0.038, black);
        disc(x, 0, 0.205, 0.3, 0.37, steel);
        disc(x, 0, 0.387, 0.307, 0.04, '#a8b5c4');
        disc(x, 0, 0.411, 0.3, 0.015, '#ecf0f4');
        disc(x, 0, 0.422, 0.266, 0.013, '#101b29');
        for (let i = -9; i <= 9; i++) {
          const v = i * 0.026,
            len = 2 * Math.sqrt(0.064 - v * v);
          block(x + v, 0, 0.431, 0.007, len, 0.006, '#748292');
          block(x, v, 0.432, len, 0.007, 0.006, '#94a0ac');
        }
      }
    } else if (/pir/.test(name)) {
      disc(0, 0, 0.071, 0.347, 0.142, white);
      dome(0.342, 0.142, white);
      for (const x of [-0.54, 0.54]) {
        block(x, 0.14, 0.09, 0.205, 0.238, 0.18, '#e89424');
        disc(x, 0.14, 0.2, 0.078, 0.04, white);
        block(x, 0.14, 0.223, 0.1, 0.022, 0.01, '#828a97');
        disc(x, -0.17, 0.127, 0.071, 0.255, black);
        disc(x, -0.17, 0.261, 0.063, 0.016, steel);
      }
    } else if (/mq-/.test(name)) {
      disc(0, 0, 0.24, 0.34, 0.48, steel);
      disc(0, 0, 0.49, 0.292, 0.02, black);
      for (let i = -6; i <= 6; i++) {
        const len = 2 * Math.sqrt(0.076 - i * i * 0.04 ** 2);
        block(i * 0.04, 0, 0.504, 0.012, len, 0.009, steel);
        block(0, i * 0.04, 0.505, len, 0.012, 0.009, steel);
      }
    } else if (/dht/.test(name)) {
      block(0, 0, 0.183, 0.77, 0.636, 0.366, /11/.test(name) ? '#00ade5' : white);
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++)
          block(i * 0.126, j * 0.106, 0.369, 0.078, 0.059, 0.007, '#254766');
    } else if (/water|soil/.test(name)) {
      for (let i = -4; i <= 4; i++) block(0.217, i * 0.076, 0.013, 0.994, 0.036, 0.026, gold);
      chip(-0.533, 0, 0.242, 0.25);
      for (const side of sides) {
        block(-0.35, side * 0.19, 0.033, 0.06, 0.135, 0.066, steel);
        block(-0.35, side * 0.19, 0.067, 0.059, 0.081, 0.009, black);
      }
      disc(-0.54, 0.281, 0.038, 0.041, 0.076, '#ff5429');
    } else if (/flame/.test(name)) {
      chip(-0.24, 0);
      cylinder([0.594, 0, 0.14], 0.137, 0.546, 'x', black);
    } else if (/gps|gnss/.test(name)) {
      block(0, 0, 0.124, 0.67, 0.67, 0.248, '#f3cd9a');
      block(0, 0, 0.257, 0.54, 0.54, 0.018, steel);
      disc(0.03, 0, 0.284, 0.045, 0.04, gold);
    } else if (/rfid/.test(name)) {
      chip(-0.45, 0, 0.3, 0.29);
      for (let i = 0; i < 6; i++)
        block(
          0.21,
          0,
          0.008 + i * 0.009,
          0.88 - i * 0.067,
          0.72 - i * 0.067,
          0.009,
          i % 2 ? blue : gold,
        );
    } else if (/bluetooth/.test(name)) {
      chip(-0.08, 0);
      antenna(0.355);
    } else if (/can transceiver/.test(name)) {
      chip(-0.2, 0);
      terminals(0.546, 2);
    } else if (type === 'radio') {
      block(0, 0, 0.117, 0.792, 0.614, 0.234, steel);
      disc(0.58, 0, 0.076, 0.09, 0.152, gold);
    } else if (/battery management/.test(name)) {
      for (let i = -1; i <= 1; i++) chip(i * 0.51, 0, 0.28, 0.37);
    } else if (/converter/.test(name)) {
      disc(0, 0, 0.136, 0.276, 0.272, black);
      disc(0, 0, 0.276, 0.202, 0.01, '#505866');
      for (const x of [-0.53, 0.53]) {
        disc(x, 0, 0.21, 0.138, 0.42, '#204579');
        disc(x, 0, 0.427, 0.129, 0.014, steel);
      }
    } else {
      chip(0, 0);
      if (/gyro|imu|accelerometer/.test(name)) {
        for (const sign of sides) block(-0.46, sign * 0.145, 0.014, 0.164, 0.018, 0.028, white);
        block(-0.46, 0, 0.014, 0.018, 0.29, 0.028, white);
      }
      if (/charging/.test(name)) usb();
      if (/current|voltage/.test(name)) terminals(0.55, 2);
      else
        for (let j = -2; j <= 2; j++)
          block(0.49, j * 0.114, 0.04, 0.142, 0.058, 0.08, j === 2 ? red : steel);
      if (/pressure|temperature/.test(name)) disc(0, 0, 0.163, 0.124, 0.086, steel);
    }
  } else return false;
  return true;
}

// Rasterize convex faces with a depth buffer so small details remain visible
// even when they sit on a larger, tilted surface.
function paintParts(ctx, polygons) {
  const { width, height } = ctx.canvas,
    ratio = ctx.getTransform().a;
  const pixels = ctx.getImageData(0, 0, width, height);
  const depth = new Float32Array(width * height).fill(-Infinity);
  for (const { points, color } of polygons) {
    const [a, b, c] = points;
    const ux = b.x - a.x,
      uy = b.y - a.y,
      uz = b.depth - a.depth;
    const vx = c.x - a.x,
      vy = c.y - a.y,
      vz = c.depth - a.depth;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (Math.abs(nz) < 1e-8) continue;
    const len = Math.hypot(nx, ny, nz);
    const light = Math.max(0, ((-0.43 * nx - 0.68 * ny + 0.59 * nz) * Math.sign(nz)) / len);
    const metal = [
      '#cbd6df',
      '#a8b5c4',
      '#ecf0f4',
      '#f3bd50',
      '#a9b3b7',
      '#adb7ba',
      '#d2d8d9',
      '#c0c7c8',
    ].includes(color);
    const lens = color === '#ef3540';
    const spec = Math.max(0, ((-0.27 * nx - 0.34 * ny + 0.903 * nz) * Math.sign(nz)) / len);
    const rim = Math.pow(1 - Math.abs(nz) / len, 3);
    const gloss =
      Math.pow(spec, lens ? 16 : 26) * (metal ? 112 : lens ? 185 : 24) + rim * (metal ? 55 : 13);
    const rgb = parseInt(color.slice(1), 16);
    const shade = (metal ? 0.44 : 0.6) + 0.53 * light + (0.08 * Math.abs(nz)) / len;
    const left = Math.max(0, Math.floor(Math.min(...points.map((p) => p.x)) * ratio));
    const right = Math.min(width - 1, Math.ceil(Math.max(...points.map((p) => p.x)) * ratio));
    for (let k = 1; k < points.length - 1; k++) {
      const p = points[k],
        q = points[k + 1];
      const bx = (p.x - a.x) * ratio,
        by = (p.y - a.y) * ratio,
        cx = (q.x - a.x) * ratio,
        cy = (q.y - a.y) * ratio;
      const det = bx * cy - by * cx;
      if (Math.abs(det) < 1e-7) continue;
      const top = Math.max(0, Math.floor(Math.min(a.y, p.y, q.y) * ratio));
      const bottom = Math.min(height - 1, Math.ceil(Math.max(a.y, p.y, q.y) * ratio));
      for (let y = top; y <= bottom; y++) {
        const dy = y + 0.5 - a.y * ratio;
        for (let x = left; x <= right; x++) {
          const dx = x + 0.5 - a.x * ratio;
          const s = (dx * cy - dy * cx) / det,
            t = (dy * bx - dx * by) / det;
          if (s < 0 || t < 0 || s + t > 1) continue;
          const z = a.depth + s * (p.depth - a.depth) + t * (q.depth - a.depth);
          const i = y * width + x;
          if (z < depth[i]) continue;
          depth[i] = z;
          const sheen = metal ? 35 * Math.sin(((x * 0.85 + y * 0.38) / width) * 19) : 0;
          const reflection = gloss + sheen;
          pixels.data[i * 4] = (rgb >> 16) * shade + reflection;
          pixels.data[i * 4 + 1] = ((rgb >> 8) & 255) * shade + reflection;
          pixels.data[i * 4 + 2] = (rgb & 255) * shade + reflection;
          pixels.data[i * 4 + 3] = 255;
        }
      }
    }
  }
  // Darken contact edges where nearby surfaces occlude the light.
  if (ratio > 1 || width <= 240) {
    const radius = Math.max(2, Math.round(Math.min(width, height) * 0.009));
    const steps = [radius, -radius, width * radius, -width * radius];
    for (let i = 0; i < depth.length; i++) {
      if (depth[i] === -Infinity) continue;
      let shadow = 0;
      for (const step of steps) {
        if (depth[i + step] - depth[i] > (radius * 0.8) / ratio) shadow += 0.082;
        if (depth[i + step * 2] - depth[i] > (radius * 1.55) / ratio) shadow += 0.034;
      }
      for (let channel = 0; channel < 3; channel++) pixels.data[i * 4 + channel] *= 1 - shadow;
    }
  }
  ctx.putImageData(pixels, 0, 0);
}
function projectModel(mesh, yaw, tilt, scale, x0, y0) {
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw),
    up = Math.cos(tilt),
    forward = Math.sin(tilt);
  return mesh.map(({ color, vertices }) => ({
    color,
    points: vertices.map(([x, y, z]) => {
      const far = x * sin + y * cos;
      return {
        x: x0 + (x * cos - y * sin) * scale,
        y: y0 - (far * up + z * forward) * scale,
        depth: (z * up - far * forward) * scale,
      };
    }),
  }));
}
const thumbnails = new Map();
function componentIllustration(part) {
  if (!part || typeof part === 'string') part = { name: part || 'chip' };
  const key = part.id || part.name;
  if (!thumbnails.has(key)) {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    const mesh = ['chassis', 'wheel'].includes(part.type)
      ? assemblyObjectMeshes(part)
      : componentViewerMeshes(part);
    const faces = projectModel(mesh, -0.48, 0.79, 1, 0, 0);
    const points = faces.flatMap((f) => f.points);
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs),
      h = Math.max(...ys) - Math.min(...ys);
    const size = Math.min(220 / w, 160 / h);
    paintParts(
      ctx,
      projectModel(
        mesh,
        -0.48,
        0.79,
        size,
        120 - (Math.min(...xs) + w / 2) * size,
        90 - (Math.min(...ys) + h / 2) * size,
      ),
    );
    thumbnails.set(key, canvas.toDataURL());
  }
  return `<img class="model-thumb" alt="" src="${thumbnails.get(key)}">`;
}
