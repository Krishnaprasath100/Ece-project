const parts = [
  ['HC-SR04', '#ffe285', 340, 225, 184, 174],
  ['Arduino Uno', '#8effaf', 655, 145, 505, 310],
  ['Resistor', '#8dbdff', 885, 275, 200, 602],
  ['Red LED', '#ff82ba', 1150, 155, 525, 759],
];
// Rounded traces follow the two axes of the isometric grid.
const wide = [
  'M-300 8 L340 252',
  'M340 252 L440 290 Q455 296 470 287 L655 172',
  'M655 172 L777 218 Q792 224 779 232 L566 364 Q554 372 570 378 L616 396 Q630 401 644 392 L809 264 Q816 258 822 259',
  'M948 302 L984 340 Q1000 346 1014 337 L1101 283 Q1114 275 1100 269 L1068 256 Q1054 250 1067 242 L1142 173',
];
const narrow = [
  'M-180 66 L184 205',
  'M184 205 L505 341',
  'M505 341 L601 378 Q615 384 602 392 L122 570 Q111 575 124 582',
  'M276 634 L515 781',
];
export function signalStage() {
  return `<div class="signal" role="group" aria-label="Animated signal flow from an ultrasonic sensor through an Arduino Uno and resistor to a red LED">
 <div class="grid-plane"></div><div class="stage">
 <svg class="traces" aria-hidden="true"></svg>
 ${parts
   .map(
     ([label, color], i) => `<div class="station" style="--tone:${color};--atlas:${i * 25}%">
 <div class="component"></div>${i === 3 ? '<div class="power"></div>' : ''}
 <span>${label}</span></div>`,
   )
   .join('')}
 </div>
 </div>`;
}

export function animateSignal() {
  const host = document.querySelector('.signal'),
    svg = host.querySelector('svg');
  const compact = matchMedia('(max-width: 680px)');
  const duration = 10000;
  let animations = [],
    visible = true;
  function update() {
    for (const a of animations) visible ? a.play() : a.pause();
  }
  function track(el, property, keys) {
    const frames = keys.map(([time, value]) => ({ offset: time / 10, [property]: value }));
    const a = el.animate(frames, { duration, iterations: Infinity });
    a.currentTime = 0;
    animations.push(a);
  }
  function draw() {
    const previousTime = animations[0]?.currentTime ?? 0;
    animations.forEach((a) => a.cancel());
    animations = [];
    const small = compact.matches,
      w = small ? 720 : 1440,
      h = small ? 980 : 500;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.innerHTML = (small ? narrow : wide)
      .map(
        (d) =>
          `<g><path d="${d}" class="trail"/><path d="${d}" pathLength="1" class="wire"/><path d="${d}" pathLength="1" class="spark"/></g>`,
      )
      .join('');
    host.querySelectorAll('.station').forEach((station, i) => {
      const [, , x, y, mx, my] = parts[i];
      station.style.left = ((small ? mx : x) * 100) / w + '%';
      station.style.top = ((small ? my : y) * 100) / h + '%';
      const group = svg.children[i],
        t = [1, 3.4, 5.9, 8.25][i],
        start = [0, 2.25, 4.2, 6.95][i],
        end = 9.15 + i * 0.17;
      for (const el of group.querySelectorAll('.wire,.spark')) {
        const offset = el.matches('.spark') ? 0 : 1;
        track(el, 'strokeDashoffset', [
          [0, offset],
          [start, offset],
          [t, offset - 1],
          [10, offset - 1],
        ]);
        track(el, 'opacity', [
          [0, 0],
          [start, 0],
          [start + 0.12, 1],
          [el.matches('.spark') ? t : end, 1],
          [el.matches('.spark') ? t + 0.12 : end + 0.29, 0],
          [10, 0],
        ]);
      }
      for (const el of station.querySelectorAll('.power,span')) {
        track(el, 'opacity', [
          [0, 0],
          [t, 0],
          [t + 0.16, 1],
          [end, 1],
          [end + 0.29, 0],
          [10, 0],
        ]);
      }
    });
    for (const a of animations) a.currentTime = previousTime;
    update();
  }
  compact.onchange = draw;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(host);
  draw();
}
