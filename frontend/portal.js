import { signalStage, animateSignal } from './signal.js';
const root = document.querySelector('#portal');
const page = location.pathname.slice(1);
const paths = {
  logo: 'M2 12h5l3-9 4 18 3-9h5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  circuit: 'M3 12h5l3-9 4 18 3-9h3',
  cube: 'm12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  pcb: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 3l-4 18',
  eye: 'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  rotate: 'M4 10a9 5 0 1 1 1 6m0 4v-4h4M9 9l3-2 3 2v4l-3 2-3-2z',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  folder: 'M2 5h8l2 3h10v12H2z',
  check: 'M4 12l5 5L20 6',
};
function icon(key) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
}
const brand = `<a class="brand" href="/"><i>${icon('logo')}</i>ECE LAB</a>`;
const authParts = {
  login: { part: 'board-arduino-uno', num: '01', name: 'Arduino Uno R3', accent: '#8effaf' },
  signup: { part: 'sensor-hc-sr04', num: '02', name: 'HC-SR04 Ultrasonic Sensor', accent: '#ffe285' },
  'forgot-password': { part: 'actuator-led', num: '03', name: 'Red Indicator LED', accent: '#ff82ba' },
};
function authShowcase(mode) {
  const item = authParts[mode] || authParts.login;
  return `<figure><div class="model" data-part="${item.part}"><canvas data-part="${item.part}" tabindex="0" aria-label="${item.name}. Drag or use the left and right arrow keys to rotate."></canvas></div><figcaption><b style="color:${item.accent}">${item.num}</b> ${item.name} <span>${icon('rotate')} Drag to rotate</span></figcaption></figure>`;
}
async function api(url, data, method = 'POST') {
  const res = await fetch(
    url,
    data
      ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : {},
  );
  const value = await res.json();
  if (!res.ok)
    throw Error(
      typeof value.detail === 'string' ? value.detail : 'Please check the form and try again.',
    );
  return value;
}
const workspace = '<a href="/workspace" class="btn">Open workspace ' + icon('arrow') + '</a>';
function home() {
  root.classList.add('night', 'landing');
  const features = [
    ['circuit', 'Circuit Workspace', 'Connect components and test supported circuits in 3D.'],
    ['cube', '3D Model Studio', 'Rotate parts and arrange them into an assembly.'],
    ['pcb', 'PCB Workspace', 'Explore component placement on a virtual board.'],
    ['code', 'Code Studio', 'Generate starter code and edit your firmware.'],
  ];
  root.innerHTML = `<header><nav>${brand}<div class="actions"><a href="/login">Log in</a><a href="/signup" class="btn">Sign up ${icon('arrow')}</a></div></nav></header>
 <main><section class="hero"><div class="wrap intro"><div>
 <h1>From idea to <em>working circuit.</em></h1>
 <p>Plan your project with AI, connect real-world components in 3D, and write the code that brings them to life.</p>
 <div class="cta"><a class="btn" href="/signup">Start building ${icon('arrow')}</a><a href="#tools" class="btn light">Explore tools</a></div></div></div>${signalStage()}</section>
 <section id="tools" class="wrap block"><h2>Four tools. One project.</h2><div class="features">${features.map(([i, t, d]) => `<article><i>${icon(i)}</i><h3>${t}</h3><p>${d}</p></article>`).join('')}</div></section>
 <section id="workflow" class="wrap block"><h2>Start with a question.</h2>
 <div class="steps">${['Tell the Project Assistant what you want to build, in your own language.', 'Review the suggested parts and open a supported example in Circuit Workspace.', 'Try different inputs, check the output, and adjust your code before building.'].map((x, i) => `<p><b>0${i + 1}</b>${x}</p>`).join('')}</div></section></main><footer class="wrap">${brand}<a href="/login">Log in ${icon('arrow')}</a></footer>`;
  animateSignal();
  api('/account/me').then((user) => {
    if (user) {
      document.querySelector('.actions').innerHTML =
        (user.admin ? '<a href="/admin">Admin console</a>' : '') + workspace;
      document.querySelector('.cta a').outerHTML = workspace;
      document.querySelector('footer a:last-child').outerHTML = workspace;
    }
  });
}
function auth() {
  const signup = page === 'signup',
    login = page === 'login';
  const title = login ? 'Welcome back' : signup ? 'Create your account' : 'Forgot password?';
  const label = login ? 'Log in' : signup ? 'Sign up' : 'Reset password';
  document.title = title + ' · ECE LAB';
  root.classList.add('night', 'account');
  root.innerHTML = `<header><nav>${brand}
    <button class="auth-back" type="button">${icon('arrow')} Back</button>
  </nav></header>
  <div class="grid-plane" aria-hidden="true"></div>
  <main class="auth wrap">
    <aside>
      <h2>From idea to<br>working circuit.</h2>
      <div class="board-scene">
        ${authShowcase(page)}
      </div>
    </aside>
    <section class="auth-panel">
 <form><h1>${title}</h1><p>${login ? 'Log in to continue to your projects.' : signup ? 'Save your projects and access all four workspaces.' : 'Use your email and the latest recovery code you saved to set a new password.'}</p>
 ${signup ? '<label>Full name<input name="name" placeholder="Your name" autocomplete="name" maxlength="64" required></label>' : ''}
 <label>Email address<input type="email" name="email" placeholder="you@example.com" autocomplete="username" maxlength="254" required></label>
 ${signup || login ? '' : '<label>Recovery code<input name="recovery" placeholder="Enter your recovery code" autocomplete="off" required></label>'}
 <label for="password">${signup || login ? 'Password' : 'New password'}</label>
 <div class="password"><input id="password" name="password" type="password" placeholder="${login ? 'Enter your password' : 'At least 10 characters'}" minlength="${login ? 1 : 10}" maxlength="256" autocomplete="${login ? 'current' : 'new'}-password" required><button type="button" aria-label="Show password">${icon('eye')}</button></div>
 ${login ? '<a class="forgot" href="/forgot-password">Forgot password?</a>' : ''}
 ${signup ? '<details><summary>Administrator setup</summary><label>Setup key (admins only)<input type="password" autocomplete="off" name="setup"></label></details>' : ''}
 <div role="alert"></div><button class="btn">${label} ${icon('arrow')}</button>
 <p class="switch">${login ? 'New to ECE LAB? <a href="/signup">Sign up</a>' : signup ? 'Already have an account? <a href="/login">Log in</a>' : '<a href="/login">Back to login</a>'}</p></form></section></main>`;
  document.querySelector('.auth-back').onclick = () => {
    if (history.length > 1) history.back();
    else location.assign(page === 'forgot-password' ? '/login' : '/');
  };
  const form = document.querySelector('form'),
    pass = form.elements.password;
  form.querySelector('.password button').onclick = (e) => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    e.currentTarget.setAttribute(
      'aria-label',
      pass.type === 'text' ? 'Hide password' : 'Show password',
    );
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector('.btn');
    form.querySelector('[role=alert]').textContent = '';
    button.disabled = true;
    try {
      const { code } = await api('/account/' + page, Object.fromEntries(new FormData(form)));
      if (!code) {
        location.assign(location.search === '?next=admin' ? '/admin' : '/workspace');
        return;
      }
      form.innerHTML = `<h1>Save your recovery code</h1><p>Keep this code somewhere private. You'll need it to reset your password. It appears only once.</p><code></code><button class="copy" type="button">Copy code</button>${workspace}`;
      form.querySelector('code').textContent = code;
      form.querySelector('.copy').onclick = async (e) => {
        const el = e.currentTarget;
        try {
          await navigator.clipboard.writeText(code);
          el.textContent = 'Copied';
        } catch {
          el.textContent = 'Select the code above to copy it';
        }
      };
    } catch (err) {
      form.querySelector('[role=alert]').textContent = err.message;
      button.disabled = false;
    }
  };
}
async function admin() {
  document.title = 'Admin console · ECE LAB';
  root.classList.add('night');
  root.innerHTML = `<header><nav>${brand}<div class="actions"><a href="/workspace">Workspace</a><button class="btn light">Log out</button></div></nav></header><main class="wrap admin"><div class="eyebrow">Administration</div><h1>Admin console</h1><div class="metrics"></div><section><div class="filter"><h3>Members</h3><input type="search" aria-label="Search members" placeholder="Search name or email"></div><p role="alert"></p><div class="scroll"><table><thead><tr>${['Member', 'Role', 'Joined', 'Projects', 'Status', 'Access'].map((x) => '<th>' + x + '</th>').join('')}</tr></thead><tbody></tbody></table></div></section></main>`;
  document.querySelector('nav button').onclick = () => {
    let dialog = document.querySelector('#adminLogoutDialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'adminLogoutDialog';
      dialog.className = 'logout-dialog';
      dialog.innerHTML = `<div class="logout-dialog-body">
        <div class="logout-dialog-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg></div>
        <h2>Confirm Logout</h2>
        <p>Are you sure you want to log out of your ECE LAB account?</p>
        <div class="logout-dialog-actions">
          <button type="button" class="btn light" data-cancel>Cancel</button>
          <button type="button" class="btn danger" data-confirm><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>Yes, Log Out</span></button>
        </div>
      </div>`;
      document.body.append(dialog);
      dialog.onclick = (e) => {
        if (e.target === dialog) dialog.close();
      };
      dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
      dialog.querySelector('[data-confirm]').onclick = async (e) => {
        const btn = e.currentTarget;
        const label = btn.querySelector('span');
        btn.disabled = true;
        if (label) label.textContent = 'Logging out…';
        await api('/account/logout', {});
        location.assign('/');
      };
    }
    if (!dialog.open) dialog.showModal();
  };
  const search = document.querySelector('input'),
    body = document.querySelector('tbody'),
    error = document.querySelector('[role=alert]');
  async function refresh() {
    try {
      const list = await api('/api/admin/members');
      document.querySelector('.metrics').innerHTML = [
        ['user', 'Total members', list.length],
        ['check', 'Active members', list.filter((u) => u.active).length],
        ['folder', 'Projects', list.reduce((n, u) => n + u.projects, 0)],
      ]
        .map(([i, t, n]) => `<article><i>${icon(i)}</i>${t}<strong>${n}</strong></article>`)
        .join('');
      search.oninput = () => {
        body.replaceChildren();
        for (const u of list.filter((u) =>
          (u.name + ' ' + u.email).toLowerCase().includes(search.value.trim().toLowerCase()),
        )) {
          const row = body.insertRow();
          row.innerHTML = `<td><strong></strong><small></small></td><td>${u.admin ? 'Administrator' : 'Member'}</td><td>${new Date(u.joined * 1000).toLocaleDateString()}</td><td>${u.projects}</td><td><span class="status s${u.active}">${u.active ? 'Active' : 'Suspended'}</span></td><td>${u.admin ? 'Protected' : '<button>' + (u.active ? 'Suspend' : 'Reactivate') + '</button>'}</td>`;
          row.querySelector('strong').textContent = u.name;
          row.querySelector('small').textContent = u.email;
          if (!u.admin)
            row.querySelector('button').onclick = async () => {
              if (u.active && !confirm('Suspend access for ' + u.email + '?')) return;
              try {
                await api('/api/admin/members/' + u.id, { active: !u.active }, 'PATCH');
                await refresh();
              } catch (e) {
                error.textContent = e.message;
              }
            };
        }
        if (!body.rows.length) body.innerHTML = '<tr><td colspan="6">No matching members</td></tr>';
      };
      search.oninput();
    } catch (e) {
      error.textContent = e.message;
    }
  }
  await refresh();
}
if (page === 'admin') admin();
else if (['login', 'signup', 'forgot-password'].includes(page)) auth();
else home();
const canvas = document.querySelector('canvas');
if (canvas)
  import('./board.js?v=2').then((m) => m.renderBoard(canvas)).catch(() => (canvas.hidden = true));
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
