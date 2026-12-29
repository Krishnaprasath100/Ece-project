// Keep conversations in browser storage and name each thread by its analyzed project.
const chatKey = 'ece.conversations.v1.' + document.body.dataset.member;
function freshThread() {
  return { id: crypto.randomUUID(), title: '', messages: [], request: null, draft: null };
}
function analyzeChatProjectName(thread) {
  if (!thread) return 'Untitled project';
  if (thread.draft?.title) return thread.draft.title;
  const setupTitle = thread.messages?.findLast?.((m) => m.setup?.title)?.setup?.title;
  if (setupTitle) return setupTitle;

  const messages = Array.isArray(thread.messages) ? thread.messages : [];
  if (!messages.length) return 'New chat';

  const genericHeading =
    /^(?:parts|components?|materials?|bom|wiring|connections?|pinout|pin map|code|sketch|firmware|steps|how it works|summary|overview|introduction|notes?|testing|test|before hardware|assumptions|power|debugging|required components?|circuit)$/i;
  const trivialUser =
    /^(?:hi|hey|hello|helo|hii+|good (?:morning|afternoon|evening)|thanks?|thank you|ok|okay|yes|no|sure|cool|great|help|what can you do|show wiring|explain code|how do i test it\??|parts|components?|wiring|code|sketch|vanakkam|epdi irukka\??)$/i;

  // 1. Check assistant replies for explicit project titles or headings.
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.user || m.failed || !m.text) continue;
    const explicit = m.text.match(/(?:^|\n)\s*(?:\*\*)?(?:project(?:\s+name|\s+title)?|title)\s*:\s*\**([^*\n]{3,65})/i);
    if (explicit) {
      const candidate = explicit[1].replace(/[*`#]+/g, '').trim();
      if (candidate.length >= 3 && !genericHeading.test(candidate)) return candidate;
    }
    const heading = m.text.match(/(?:^|\n)\s*#{1,3}\s+([^\n]{3,65})/);
    if (heading) {
      const candidate = heading[1].replace(/[*`#]+/g, '').trim();
      if (candidate.length >= 3 && !genericHeading.test(candidate)) return candidate;
    }
  }

  // 2. Analyze meaningful user messages + conversation text for electronics project topics.
  const userTexts = messages
    .filter((m) => m.user && m.text && !trivialUser.test(m.text.trim().replace(/[?!.]+$/, '')))
    .map((m) => m.text.trim());
  const combined = [...userTexts, ...messages.filter((m) => !m.user && !m.failed).map((m) => m.text || '')]
    .join('\n')
    .toLowerCase();

  const boardMatch = combined.match(
    /\b(esp32-s3|esp32|esp8266|arduino uno|arduino nano|arduino mega|arduino|stm32|raspberry pi pico|raspberry pi|pico|lpc2148)\b/i,
  );
  const boardLabel = boardMatch
    ? boardMatch[1]
        .replace(/^esp/i, 'ESP')
        .replace(/^stm/i, 'STM')
        .replace(/^lpc/i, 'LPC')
        .replace(/\barduino\b/i, 'Arduino')
        .replace(/\buno\b/i, 'Uno')
        .replace(/\bnano\b/i, 'Nano')
        .replace(/\bmega\b/i, 'Mega')
        .replace(/\braspberry pi\b/i, 'Raspberry Pi')
        .replace(/\bpico\b/i, 'Pico')
    : '';

  const projectPatterns = [
    [/\b(?:smart\s+)?greenhouse\b/, 'Smart Greenhouse Monitor'],
    [/\bweather\s+station\b/, 'Weather Station'],
    [/\bhome\s+automation\b/, 'Home Automation System'],
    [/\bline\s+follow(?:er|ing)\b/, 'Line Follower Robot'],
    [/\bobstacle\s+avoid(?:er|ing)\b/, 'Obstacle Avoiding Robot'],
    [/\b(?:rc\s+car|rover|robot\s+car)\b/, 'RC Robot Car'],
    [/\bsolar\s+track(?:er|ing)\b/, 'Solar Tracker'],
    [/\bsmart\s+(?:dustbin|trash|bin)\b/, 'Smart Dustbin'],
    [/\b(?:rfid|nfc)\b/, 'RFID Access System'],
    [/\b(?:parking|ultrasonic|hc-?sr04|distance)\b/, 'Parking Distance Indicator'],
    [/\b(?:water[- ]?level|tank|flood)\b/, 'Water Level Indicator'],
    [/\b(?:soil|irrigat(?:ion|e)|plant\s+water)\b/, 'Smart Irrigation System'],
    [/\b(?:night[- ]?light|street[- ]?light|ldr|photoresistor)\b/, 'Automatic Night Light'],
    [/\b(?:motion|pir|intruder|burglar)\b/, 'Motion Detector'],
    [/\b(?:fire|flame)\b/, 'Flame Detection Alarm'],
    [/\b(?:air\s+quality|mq-?135|pollution)\b/, 'Air Quality Monitor'],
    [/\b(?:gas|smoke|mq-?2)\b/, 'Gas & Smoke Detector'],
    [/\b(?:temp(?:erature)?|dht11|dht22|thermometer)\b/, 'Temperature Monitor'],
    [/\b(?:blink|flash)\b.*\bled\b|\bled\b.*\b(?:blink|flash)\b/, 'Blinking LED'],
  ];

  // Try cleaning the first meaningful user project prompt into a concise project title.
  const firstPrompt = userTexts[0] || '';
  if (firstPrompt) {
    let cleaned = firstPrompt
      .replace(/\s+/g, ' ')
      .replace(
        /^(?:hi|hey|hello|please|can you|could you|help me|i want to|i need to|i would like to|let'?s|how to|how do i|give me|suggest|build|make|create|design|develop|plan|explain|show me)\b[\s,:-]*/gi,
        '',
      )
      .replace(
        /^(?:build|make|create|design|develop|plan|give me|suggest)\b[\s,:-]*/gi,
        '',
      )
      .replace(/^(?:a|an|the|my|me)\s+/i, '')
      .replace(/^(?:simple|basic|small|mini|new|electronics?|ece|embedded|iot)\s+project\s+(?:on|for|about|using)\s+/i, '')
      .replace(/^project\s+(?:on|for|about|using)\s+/i, '')
      .replace(/[?!.]+$/g, '')
      .trim();

    if (cleaned.length >= 4 && cleaned.length <= 52 && !trivialUser.test(cleaned)) {
      return cleaned[0].toUpperCase() + cleaned.slice(1);
    }
  }

  for (const [pattern, name] of projectPatterns) {
    if (pattern.test(combined)) {
      return boardLabel && !name.toLowerCase().includes(boardLabel.toLowerCase())
        ? `${boardLabel} ${name}`
        : name;
    }
  }

  const fallback = userTexts[0] || messages[0].text || 'Untitled project';
  return fallback.replace(/\s+/g, ' ').trim().slice(0, 52);
}

function loadThreads() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const items = JSON.parse(store.getItem(chatKey));
      if (Array.isArray(items) && items.length) {
        return items.map((t) => ({ ...t, title: t.title || analyzeChatProjectName(t) }));
      }
    } catch {}
  }
  return [freshThread()];
}
let threads = loadThreads();
let planning = threads[0];
let pendingChat = null;
const starters = [
  ['Parking sensor', 'Parking distance indicator', 'sensor-hc-sr04'],
  ['Water level', 'Water level indicator', 'sensor-water-level'],
  ['Motion detector', 'Motion detector', 'sensor-pir'],
  ['Blink an LED', 'Blinking LED', 'actuator-led'],
];
function icon(path) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}
const sparkle = icon('M11 3Q11 12 2 13Q11 13 11 22Q12 13 21 13Q12 12 11 3ZM19 2v6m-3-3h6');
function ideaButtons(titles) {
  return titles
    .map(
      (t) =>
        `<button type="button" class="suggestion" data-idea="${escapeHTML(t)}">${escapeHTML(t)}</button>`,
    )
    .join('');
}
let aiPreferred = true;
let replyLanguage = 'auto';
function renderPlanner() {
  return `<div class="chat-tools">
 <button class="button-secondary" id="connectAI">Connect AI</button>
 <button class="button-secondary" id="togglePlan" aria-controls="planPreview" aria-expanded="false" hidden>View plan</button>
 <button class="button-secondary" id="chatHistory">${icon('M3 4v5h5M3 9a9 9 0 1 1 0 6M12 7v5l3 2')} History</button>
 <button class="button-secondary" id="newPlan">${icon('M12 5H5v14h14v-7M10 14l1-4 9-9 3 3-9 9z')} New chat</button>
 <div id="pastChats" hidden></div></div>
 <div class="plan-grid">
 <section class="plan-chat">
 <div class="chat-start"><div class="assistant-emblem">${sparkle}</div>
 <h1>What would you like to <em>build?</em></h1>
 <p>Describe your idea to get a parts list, circuit and Arduino code.</p></div>
 <div id="conversation" role="log" aria-live="polite"></div>
 <form id="planForm"><textarea id="ideaInput" aria-label="Message Project Assistant" placeholder="Describe a project or ask about a component…" rows="1" maxlength="1000" required></textarea>
 <div class="plan-actions">
 <button type="button" id="chatMode" aria-expanded="false"><i></i><b>Local planner</b>${icon('M6 9l6 6 6-6')}</button>
 <select id="replyLanguage" aria-label="AI reply language" hidden><option value="auto">Auto language</option><option value="ta">தமிழ்</option><option value="tanglish">Thanglish</option><option value="en">English</option></select>
 <div id="modeMenu" hidden></div>
 <button class="button-primary" id="sendChat" aria-label="Send message">${icon('M12 20V4m-7 7 7-7 7 7')}</button></div></form>
 <div class="starter-wrap"><div class="starter-label">Start with an example</div>
 <div class="starter-list">${starters.map(([name, idea, id]) => `<button data-idea="${idea}"><span>${componentIllustration(componentCatalog.find((c) => c.id === id))}</span>${name}${icon('M6 18 18 6M6 6h12v12')}</button>`).join('')}</div></div>
 <div id="chatFoot"></div></section>
 <aside class="panel" id="planPreview"></aside></div>`;
}

function planDetails(plan) {
  const nodes = plan.circuit.nodes;
  const name = (id) => escapeHTML(nodes.find((n) => n.id === id).label);
  return `<div class="plan-kicker">PROTOTYPE &nbsp; / &nbsp; ${escapeHTML(plan.board)}</div><h2>${escapeHTML(plan.title)}</h2>
 <p>${escapeHTML(plan.goal)}</p>
 <h3>Required components</h3>
 <div class="plan-parts">${nodes.map((n) => `<button data-component-inspect="${escapeHTML(n.component_id)}"><span>${componentIllustration(componentCatalog.find((c) => c.id === n.component_id))}</span><b>1 × ${escapeHTML(n.label)}</b><small>3D ↗</small></button>`).join('')}</div>
 <p>${plan.supplies.map(escapeHTML).join(' · ')}</p>
 <details><summary>Connection plan · ${plan.circuit.edges.length} wires</summary>
 ${plan.circuit.edges.map((e) => `<p>${name(e.source)} <b>${escapeHTML(e.source_pin)}</b> ↔ ${name(e.target)} <b>${escapeHTML(e.target_pin)}</b></p>`).join('')}</details>
 <details><summary>Arduino sketch · main.ino</summary>${chatCode(plan.code, 'Arduino C++')}</details>
 <details><summary>Before hardware</summary><p>${escapeHTML(plan.review)}</p><a href="https://docs.arduino.cc/hardware/uno-rev3/" target="_blank" rel="noopener">Uno R3 documentation ↗</a></details>`;
}
function messageBody(text) {
  return text
    .split('```')
    .map((chunk, i) =>
      i % 2
        ? chatCode(chunk.replace(/^[\w+#.-]*\r?\n/, ''), chunk.match(/^([\w+#.-]+)\r?\n/)?.[1])
        : escapeHTML(chunk).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>'),
    )
    .join('');
}
function localAnswer(text, plan) {
  const q = text.toLowerCase().replace(/[?!]+$/, '');
  const concepts = [
    [
      /\bcapacitors?\b/,
      'passive-capacitor',
      'A capacitor stores charge. Across a supply it can smooth rapid voltage changes. Its capacitance tells you how much charge it stores per volt.',
    ],
    [
      /\bleds?\b/,
      'actuator-led',
      'An LED emits light when current flows in its forward direction. Our examples use a series resistor to limit current and a digital output to switch it.',
    ],
    [
      /\b(?:uno|arduino)\b/,
      'board-arduino-uno',
      'The Uno is a programmable board. The setup function runs once, then loop repeats. In our projects it reads an input and switches an LED on D8.',
    ],
    [
      /\b(?:pir|motion sensor)\b/,
      'sensor-pir',
      'A PIR module detects changes in infrared radiation. Its output changes when a warm object moves across its field of view. Try the motion detector to see how a digital input works.',
    ],
    [
      /ultrasonic|hc-sr04/,
      'sensor-hc-sr04',
      'An ultrasonic sensor measures the round-trip time of a sound pulse. Dividing the travel distance by two gives the distance to the obstacle. Try the parking sensor example.',
    ],
    [
      /\bldr\b|photoresistor/,
      'sensor-ldr',
      'An LDR changes resistance with light. Pair it with a fixed resistor to produce a voltage the Uno can read. Test the automatic night light with bright and dark samples.',
    ],
    [
      /\btransistor\b/,
      'passive-transistor',
      'A transistor controls current in a circuit. It can act as a switch or as an amplifier depending on how it is connected and driven.',
    ],
  ];
  if (
    /^(what|how|why|explain|tell me)/.test(q) &&
    !/(project|build|code|sketch|wiring|connect|parts)/.test(q)
  ) {
    const hit = concepts.find(([pattern]) => pattern.test(q));
    if (hit) return { part: hit[1], text: hit[2] };
    if (/\badc\b|raw count/.test(q))
      return {
        text: 'An analog-to-digital converter turns a voltage into a number. The Uno examples use readings from 0 to 1023. Compare the sensor readings in two known conditions before choosing your threshold.',
      };
  }
  if (/^(hi|hey|hello|help|what can you do)\b/.test(q))
    return {
      text: 'Hi! Tell me what you want to sense. I can plan an Uno project, explain a component, or help you test LED behavior.',
      choices: starters.map((x) => x[1]),
    };
  if (plan?.inputs) {
    if (/wiring|connections|pinout/.test(q)) return { text: plan.goal, detail: 0 };
    if (/code|sketch|program/.test(q)) return { text: plan.goal, detail: 1 };
    if (/test|simulate|run/.test(q))
      return {
        text:
          'Build in the workspace, run the logic test and vary each sensor separately. Compare the LED with this rule. ' +
          plan.goal,
      };
  }
  if (plan) {
    const sensor = plan.circuit.nodes.find((n) => n.id === 'input')?.label;
    if (/\b(wiring|connections?|wire|connect|pins?|pinout)\b/.test(q))
      return {
        text: 'Here’s the proposed wiring. Verify your exact parts before connecting them.',
        detail: 0,
      };
    if (/\b(show|explain|give|see|write|view)\b.*\b(code|sketch|program)\b|^(code|sketch)$/.test(q))
      return {
        text:
          'The setup function configures the pins. The loop ' +
          (sensor
            ? 'reads the ' + sensor + ' and compares the value with LIMIT to control D8.'
            : 'alternates D8 between HIGH and LOW, waiting LIMIT milliseconds each time.'),
        detail: 1,
      };
    if (/\b(parts|components|materials|what do i need)\b/.test(q))
      return {
        text:
          plan.circuit.nodes.map((n) => n.label).join(', ') +
          '. Also bring ' +
          plan.supplies.join(', ') +
          '.',
      };
    if (/\b(test|simulate|run)\b/.test(q))
      return {
        text:
          'Select Build in workspace, then Run test in Code Studio. ' +
          (sensor
            ? 'Move the input slider across ' + plan.limit + ' and watch the LED.'
            : 'Watch the LED switch every ' + plan.limit + ' ms.') +
          ' This tests the example logic only.',
      };
    if (/\bhow .*work|explain (it|this)|what does it do/.test(q)) return { text: plan.goal };
  }
  if (/\bresistor\b/.test(q) && /why|what|how/.test(q))
    return {
      text: 'A resistor limits current. In these projects the series resistor helps protect the LED. For an LED, the estimated current is (supply voltage − LED forward voltage) divided by resistance.',
    };
  if (/^(what is|what does|explain|tell me about|how does) /.test(q)) {
    const part = componentCatalog.find((c) =>
      c.name
        .toLowerCase()
        .split(' ')
        .some(
          (w) =>
            w.length >= 3 &&
            !['module', 'sensor', 'board', 'the', 'indicator'].includes(w) &&
            q.split(' ').includes(w),
        ),
    );
    if (part)
      return {
        text:
          part.name +
          ' · ' +
          part.category +
          '\n' +
          (part.note || 'Open the model to inspect its shape and package.'),
        part: part.id,
      };
  }
}
async function bindPlanner() {
  const form = $('#planForm'),
    input = $('#ideaInput'),
    thread = $('#conversation'),
    preview = $('#planPreview'),
    grid = $('.plan-grid'),
    submit = $('#sendChat'),
    history = $('#pastChats'),
    mode = $('#chatMode'),
    menu = $('#modeMenu');
  let model = chatConnection.info(),
    useAI = Boolean(model && aiPreferred);
  const language = $('#replyLanguage');
  language.value = replyLanguage;
  language.onchange = () => {
    replyLanguage = language.value;
  };
  $('#connectAI').onclick = () =>
    chatConnection.edit((config) => {
      model = config;
      aiPreferred = useAI = Boolean(config);
      paint();
      input.focus();
    });
  function save() {
    if (planning.messages.length) planning.title = analyzeChatProjectName(planning);
    threads = [planning, ...threads.filter((t) => t.id !== planning.id && t.messages.length)].slice(
      0,
      20,
    );
    try {
      if (threads.some((t) => t.messages.length)) {
        const serialized = JSON.stringify(threads);
        localStorage.setItem(chatKey, serialized);
        sessionStorage.setItem(chatKey, serialized);
      } else {
        localStorage.removeItem(chatKey);
        sessionStorage.removeItem(chatKey);
      }
    } catch {
      toast('Chat storage is full. This conversation stays in memory.');
    }
  }
  const planToggle = $('#togglePlan');
  function showPlan(open) {
    grid.classList.toggle('has-plan', open);
    planToggle.setAttribute('aria-expanded', String(open));
    planToggle.textContent = open ? 'Hide plan' : 'View plan';
  }
  planToggle.onclick = () => {
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 8;
    showPlan(!grid.classList.contains('has-plan'));
    if (atEnd) thread.scrollTop = thread.scrollHeight;
    if (window.innerWidth <= 1050 && grid.classList.contains('has-plan'))
      preview.scrollIntoView({ block: 'start' });
  };
  function paint() {
    if (!grid.isConnected) return;
    const busy = Boolean(pendingChat);
    planToggle.hidden = !planning.draft;
    if (!planning.draft) showPlan(false);
    grid.classList.toggle('in-chat', !!planning.messages.length);
    thread.innerHTML =
      planning.messages
        .map(
          (m, i) =>
            `<div class="${m.user ? 'plan-user' : 'plan-reply'}">${m.user ? '' : '<b class="bot-name">' + sparkle + escapeHTML(m.model || 'ECE Assistant') + '</b>'}<div dir="auto">${messageBody(m.text)}</div>${m.code ? chatCode(m.code, 'Arduino C++') : ''}${m.part ? `<button data-component-inspect="${escapeHTML(m.part)}" class="button-secondary">Inspect in 3D</button>` : ''}${m.choices ? '<div class="plan-options">' + ideaButtons(m.choices) + '</div>' : ''}${m.user ? '' : `<button class="copy-message" data-copy="${i}" aria-label="Copy reply">${icon('M9 9h12v12H9zM5 15H3V3h12v2')}</button>`}${illustratedReply(m, i)}</div>`,
        )
        .join('') + (busy ? '<div class="bot-name">' + sparkle + 'Working…</div>' : '');
    thread.scrollTop = thread.scrollHeight;
    preview.innerHTML = planning.draft
      ? planDetails(planning.draft) +
        '<button class="button-primary" id="buildPlan">Build in workspace →</button>'
      : '';
    const details = preview.querySelectorAll('details')[planning.messages.at(-1)?.detail];
    if (details) {
      showPlan(true);
      details.open = true;
      if (window.innerWidth <= 1050) details.scrollIntoView({ block: 'center' });
      else
        preview.scrollTop +=
          details.getBoundingClientRect().top - preview.getBoundingClientRect().top - 16;
    } else preview.scrollTop = 0;
    if (preview.querySelector('button#buildPlan'))
      preview.querySelector('#buildPlan').disabled = busy;
    $('#newPlan').disabled = $('#chatHistory').disabled = mode.disabled = busy;
    submit.setAttribute('aria-label', busy ? 'Stop response' : 'Send message');
    submit.innerHTML = busy ? icon('M6 6h12v12H6z') : icon('M12 20V4m-7 7 7-7 7 7');
    submit.type = busy ? 'button' : 'submit';
    $('#connectAI').disabled = busy;
    $('#connectAI').textContent = model?.configured ? 'AI settings' : 'Connect Gemini';
    language.hidden = true;
    language.disabled = busy;
    mode.querySelector('b').textContent = useAI ? model.model : 'Local planner';
    input.placeholder = useAI
      ? 'Ask anything in your language…'
      : 'Describe a project or ask about a component…';
    input.maxLength = useAI ? 8000 : 1000;
    $('.chat-start h1').innerHTML = useAI
      ? 'How can I <em>help?</em>'
      : 'What would you like to <em>build?</em>';
    $('.chat-start p').textContent = useAI
      ? 'Ask anything in Tamil, English or Thanglish. I’ll follow your language as you switch.'
      : model?.configured
        ? 'Try motion and light sensors together, or describe your own project.'
        : 'Connect Gemini to chat about anything, or use the local planner for electronics projects.';
    $('.starter-wrap').hidden = useAI;
    $('#chatFoot').textContent = useAI
      ? 'Recent messages will be shared with ' +
        model.host +
        '. Review suggestions before using them.'
      : 'Local planner · Arduino Uno R3 · Combine up to 3 sensors';
  }
  function switchThread(t) {
    showPlan(false);
    planning = t;
    input.value = '';
    input.style.height = '';
    history.hidden = menu.hidden = true;
    save();
    paint();
    window.scrollTo(0, 0);
    input.focus({ preventScroll: true });
  }
  $('#newPlan').onclick = () => switchThread(freshThread());
  function drawHistory() {
    const chats = threads.filter((t) => t.messages.length);
    history.innerHTML =
      '<b>Saved chat history</b>' +
      (chats.length
        ? chats
            .map((t) => {
              const title = escapeHTML(t.title || analyzeChatProjectName(t));
              return `<div class="history-row"><button data-thread="${escapeHTML(t.id)}">${title}</button>
          <button data-delete-chat="${escapeHTML(t.id)}" aria-label="Delete chat: ${title}" title="Delete chat">${icon('M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7')}</button></div>`;
            })
            .join('') + '<button data-clear-chats>Clear all chats</button>'
        : '<p>No conversations yet.</p>');
  }
  $('#chatHistory').onclick = () => {
    menu.hidden = true;
    history.hidden = !history.hidden;
    drawHistory();
  };
  history.onclick = (e) => {
    e.stopPropagation();
    const button = e.target.closest('button');
    if (!button || pendingChat) return;
    const all = button.hasAttribute('data-clear-chats');
    const id = button.dataset.deleteChat;
    if (all || id) {
      const target = all
        ? 'all chats and unbuilt plans in this tab'
        : 'this chat and its unbuilt plan';
      if (!confirm('Delete ' + target + '? Saved projects will stay.')) return;
      threads = all ? [] : threads.filter((t) => t.id !== id);
      if (all || planning.id === id) switchThread(freshThread());
      else {
        save();
        drawHistory();
      }
      return;
    }
    const item = threads.find((t) => t.id === button.dataset.thread);
    if (item) switchThread(item);
  };
  mode.onclick = () => {
    history.hidden = true;
    menu.hidden = !menu.hidden;
    mode.setAttribute('aria-expanded', String(!menu.hidden));
    menu.innerHTML =
      '<button data-mode="local">Local planner · Build projects</button>' +
      (model?.configured
        ? `<button data-mode="ai">Chat with ${escapeHTML(model.model)} via ${escapeHTML(model.host)}</button>`
        : '<p>Open-ended AI chat requires a model connection. See Settings.</p><button id="chatSettings">Settings →</button>');
  };
  menu.onclick = (e) => {
    if (e.target.id === 'chatSettings') return setPage('settings');
    if (!e.target.dataset.mode) return;
    aiPreferred = useAI = e.target.dataset.mode === 'ai';
    mode.querySelector('b').textContent = useAI ? model.model : 'Local planner';
    menu.hidden = true;
    mode.setAttribute('aria-expanded', 'false');
    paint();
    input.focus();
  };
  const root = grid.parentElement;
  root.onclick = (e) => {
    if (!e.target.closest('.chat-tools')) history.hidden = true;
    if (!e.target.closest('#modeMenu,#chatMode')) {
      menu.hidden = true;
      mode.setAttribute('aria-expanded', 'false');
    }
  };
  submit.onclick = () => {
    if (pendingChat) pendingChat.abort();
  };
  let building = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || pendingChat || building) return;
    if (/(?:sk-[a-zA-Z0-9_-]{18,}|AIza[\w-]{25,})/.test(text)) {
      input.value = '';
      toast('Use Connect AI to enter a provider key. Message discarded.');
      return;
    }
    if (!useAI && text.length > 1000) {
      toast('Local project descriptions must be at most 1000 characters.');
      return;
    }
    const controller = (pendingChat = new AbortController());
    planning.messages.push({ user: true, text });
    input.value = '';
    input.style.height = '';
    paint();
    const post = (path, data) =>
      api(path, { method: 'POST', body: JSON.stringify(data), signal: controller.signal });
    try {
      const direction = detectChatLanguage(text);
      let attachment;
      if (useAI) {
        const messages = planning.messages
          .filter((m) => !m.failed)
          .slice(-12)
          .map((m) => ({ role: m.user ? 'user' : 'assistant', content: m.text.slice(0, 8000) }));
        const languageForTurn = replyLanguage === 'auto' ? detectChatLanguage(text) : replyLanguage;
        const result = await chatConnection.send(messages, languageForTurn, controller.signal);
        if (!result.draft && partsQuestion.test(text)) {
          const fallback = await resolvePartsRequest(text, planning, post, result.answer).catch(
            () => null,
          );
          if (fallback && !controller.signal.aborted) Object.assign(result, fallback);
        }
        if (result.draft && result.request) {
          attachment = projectAttachment(result.draft, result.request, languageForTurn, planning);
          planning.draft = result.draft;
          planning.request = result.request;
        }
        if (result.notice) result.answer += '\n\n' + result.notice;
        planning.messages.push({ text: result.answer, model: model.model });
      } else {
        const resolved = await resolvePartsRequest(text, planning, post);
        if (resolved) {
          planning.draft = resolved.draft;
          planning.request = resolved.request;
          attachment = projectAttachment(resolved.draft, resolved.request, direction, planning);
        }
        const reply = resolved
          ? {
              text:
                direction === 'ta'
                  ? 'இந்தச் சுற்றுக்குத் தேவையான பாகங்கள் இங்கே.'
                  : direction === 'tanglish'
                    ? 'Indha circuit-ku thevaiyaana parts inga irukku.'
                    : 'Here are the parts and connections for this circuit.',
            }
          : offlineConversation(text, planning) || localAnswer(text, planning.draft);
        if (reply?.detail === 1 && planning.draft) reply.code = planning.draft.code;
        if (reply) planning.messages.push(reply);
        else {
          const req = { idea: text, previous: planning.draft?.title || '' };
          const result = await post('/planner', req);
          if (result.choices)
            planning.messages.push({ text: result.answer, choices: result.choices });
          else {
            planning.draft = result;
            planning.request = req;
            attachment = projectAttachment(result, req, direction, planning);
            planning.messages.push({
              text: (result.scope ? result.scope + '\n\n' : '') + result.goal,
              choices: ['Show wiring', 'Explain code', 'How do I test it?'],
            });
          }
        }
      }
      const response = planning.messages.at(-1);
      if (attachment) response.setup = attachment;
      else if (useAI && partsQuestion.test(text)) response.parts = matchedParts(response.text);
    } catch (error) {
      planning.messages.at(-1).failed = true;
      planning.messages.push({
        failed: true,
        text: controller.signal.aborted ? 'Response stopped.' : error.message,
      });
      input.value = text;
    } finally {
      pendingChat = null;
      save();
      paint();
      if (!grid.isConnected && $('#planForm')) renderPage();
    }
  };
  input.oninput = () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  grid.onclick = async (e) => {
    const snippet = e.target.closest('[data-copy-code]');
    if (snippet) {
      const code = snippet.closest('.chatSnippet').querySelector('code');
      try {
        await navigator.clipboard.writeText(code.textContent);
        snippet.textContent = 'Copied';
        setTimeout(() => {
          snippet.textContent = 'Copy code';
        }, 1500);
      } catch {
        const selection = window.getSelection();
        selection.selectAllChildren(code);
        toast('Code selected. Use your device copy command.');
      }
      return;
    }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      try {
        await navigator.clipboard.writeText(planning.messages[copy.dataset.copy].text);
        toast('Reply copied');
      } catch {
        toast('Clipboard unavailable');
      }
      return;
    }
    if (pendingChat) return;
    const suggestion = e.target.closest('[data-idea]');
    if (suggestion) {
      input.value = suggestion.dataset.idea;
      form.requestSubmit();
      return;
    }
    const action = e.target.closest('[data-setup], #buildPlan');
    if (!action || building) return;
    const target = planning;
    const toCircuit = action.hasAttribute('data-setup');
    const reply = toCircuit ? target.messages[Number(action.dataset.setup)] : null;
    const setup = toCircuit
      ? target.messages[Number(action.dataset.setup)]?.setup
      : target.messages.findLast((m) => m.setup && m.setup.request.idea === target.request?.idea)
          ?.setup;
    const catalogue = !setup && reply?.parts?.length;
    const request = catalogue
      ? catalogueProject(reply.parts)
      : toCircuit
        ? setup?.request
        : target.request;
    if (!request) return;
    building = action.disabled = submit.disabled = true;
    try {
      let id = setup?.projectId || reply?.catalogueProjectId;
      if (id && !(await api('/projects')).some((p) => p.id === id)) id = null;
      if (!id) {
        const project = await api(catalogue ? '/projects' : '/planner/build', {
          method: 'POST',
          body: JSON.stringify(request),
        });
        id = project.id;
        if (catalogue) reply.catalogueProjectId = id;
        if (setup) {
          for (const m of target.messages) {
            if (m.setup?.key === setup.key) m.setup.projectId = id;
          }
        }
        toast('Prototype saved in My Projects');
      }
      if (!catalogue && target.request?.idea === request.idea) target.draft = target.request = null;
      save();
      if (grid.isConnected && planning === target) {
        activeProjectId = selectedProjectId = id;
        queuedComponent = null;
        if (toCircuit) {
          benchModes.circuit = true;
          pendingChatSimulation = id;
        }
        setPage(toCircuit ? 'circuit-workspace' : 'code-studio');
      }
    } catch (err) {
      toast(err.message);
    } finally {
      building = action.disabled = submit.disabled = false;
      paint();
    }
  };
  paint();
  const serverModel = await api('/chat/status').catch(() => null);
  if (grid.isConnected && serverModel) {
    model = chatConnection.sync(serverModel);
    useAI = Boolean(model?.configured && aiPreferred && (model.source === 'account' || model.provider === 'gemini'));
    paint();
  }
}

function projectTest(plan) {
  if (plan.inputs) {
    return `<section class="panel lab-run">
      <div class="plan-actions"><h2>${plan.mode === 'all' ? 'All inputs must match' : 'Any input can match'}</h2>
      <button class="button-primary" id="testRun">Run test</button></div>
      ${plan.inputs
        .map(
          (s) => `<div class="test-row"><label>${escapeHTML(s.title)} · ${escapeHTML(s.pin)}
        <output></output><input type="range" data-sample min="${s.minimum}" max="${s.maximum}" value="${s.minimum}"></label>
        <span>${escapeHTML(s.op)} ${s.limit} ${escapeHTML(s.units)}</span></div>`,
        )
        .join('')}
      <div class="test-row"><span id="lamp" class="test-led">LED idle</span>
        <span id="trace" role="status">Test the original sketch logic against the saved wiring.</span></div>
      <p>Virtual inputs only. This test does not compile code or simulate electrical behavior.</p>
      <button class="button-secondary" data-page="circuit-workspace">Circuit</button>
      <button class="button-secondary" data-page="three-d-studio">3D assembly</button></section>`;
  }
  const timer = plan.sensor === 'timer';
  return `<section class="panel lab-run">
   <div class="plan-actions"><div><div class="plan-kicker">VIRTUAL LOGIC TEST</div><h2>${escapeHTML(plan.title)}</h2></div>
   <button class="button-primary" id="testRun">▶ Run test</button></div>
   <div class="signal-path">${['input', 'uno', 'res', 'led']
     .map((id) => plan.circuit.nodes.find((n) => n.id === id))
     .filter(Boolean)
     .map(
       (n) =>
         `<button type="button" data-component-inspect="${escapeHTML(n.component_id)}" data-stage="${n.id}"><span>${componentIllustration(componentCatalog.find((c) => c.id === n.component_id))}</span>${escapeHTML(n.label)}</button>`,
     )
     .join('<i aria-hidden="true">→</i>')}</div>
   <div class="test-row">
   <label>${timer ? 'Elapsed time' : escapeHTML(plan.units)} <output id="reading"></output>
   <input type="range" id="sample" min="${timer ? 0 : plan.minimum}" max="${timer ? 10000 : plan.maximum}" value="${timer ? 0 : plan.minimum}"></label>
   <span class="test-led" id="lamp">LED · Idle</span>
   <span id="trace" role="status">Run to test the sketch against the saved circuit.</span></div>
   <div id="caseReport" hidden>
   <strong id="liveComparison"></strong>
   <details id="caseTable"><summary id="caseSummary"></summary>
   <p>Choose a sample to inspect it. Differences may be intentional after a code change.</p>
   <table><thead><tr><th>${timer ? 'Time (ms)' : escapeHTML(plan.units)}</th><th>Plan</th><th>Sketch</th><th>Result</th></tr></thead><tbody id="caseRows"></tbody></table>
   </details>
   <div id="testTutor" hidden>
   <button class="button-secondary" id="explainSample">Ask AI about this sample</button>
   <small id="sampleDisclosure"></small>
   <p id="sampleAnswer" role="status" dir="auto"></p>
   </div></div>
   <div class="plan-options">
   <button class="button-secondary" data-page="circuit-workspace">Circuit</button>
   <button class="button-secondary" data-page="three-d-studio">3D assembly</button>
   <button class="button-secondary" data-page="project-builder">New idea</button></div>
   <details><summary>Parts, wiring and hardware review</summary>${planDetails(plan)}<p>${escapeHTML(plan.review)}</p></details>
   <small>Compare the saved circuit and supported sketch logic with the original plan. Edit LIMIT, D8–D12, comparisons, LED states or blink delays. No compilation, electrical simulation or hardware verification.</small></section>`;
}
// Recognize only this project's supported Arduino statement forms. Never evaluate user code.
const comparisons = {
  '>=': (a, b) => a >= b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '<': (a, b) => a < b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
};
function sketchLogic(source, plan) {
  const timer = plan.sensor === 'timer';
  const clean = (s) =>
    s
      .replace(/\/\/[^\n]*/g, '')
      .trim()
      .replace(/\s+/g, ' ');
  const text = clean(source);
  const limitMatch = text.match(/const int LIMIT\s*=\s*(0|[1-9]\d*)\s*;/);
  const output = text.match(/pinMode\(\s*(8|9|10|11|12)\s*,\s*OUTPUT\s*\);/);
  if (!limitMatch || !output)
    throw Error('Keep the LIMIT declaration and configure an LED output from D8 to D12.');
  const limit = Number(limitMatch[1]),
    pin = Number(output[1]);
  if (limit < plan.minimum || limit > plan.maximum)
    throw Error(
      'LIMIT must be between ' + plan.minimum + ' and ' + plan.maximum + ' ' + plan.units + '.',
    );
  let expected = clean(plan.code)
    .replace('const int LIMIT = ' + plan.limit + ';', limitMatch[0])
    .replace('pinMode(8, OUTPUT);', output[0])
    .replaceAll('digitalWrite(8,', 'digitalWrite(' + pin + ',');
  let on, description;
  if (timer) {
    const sequence = [
      ...text.matchAll(
        /digitalWrite\(\s*(\d+)\s*,\s*(HIGH|LOW)\s*\);\s*delay\(\s*(LIMIT|[1-9]\d*)\s*\);/g,
      ),
    ];
    if (sequence.length !== 2 || sequence.some((m) => m[1] !== String(pin)))
      throw Error('Use two digitalWrite and delay pairs on the configured LED pin.');
    const delays = sequence.map((m) => (m[3] === 'LIMIT' ? limit : Number(m[3])));
    if (delays.some((n) => n < 50 || n > 5000)) throw Error('Use delays from 50 to 5000 ms.');
    expected = expected.replace(
      /digitalWrite\(\d+, HIGH\); delay\(LIMIT\); digitalWrite\(\d+, LOW\); delay\(LIMIT\);/,
      sequence.map((m) => m[0]).join(' '),
    );
    on = (t) => sequence[t % (delays[0] + delays[1]) < delays[0] ? 0 : 1][2] === 'HIGH';
    description = sequence.map((m, i) => m[2] + ' ' + delays[i] + ' ms').join(' / ');
  } else {
    const branch = text.match(
      /digitalWrite\(\s*(\d+)\s*,\s*reading\s*(>=|<=|==|!=|>|<)\s*LIMIT\s*\?\s*(HIGH|LOW)\s*:\s*(HIGH|LOW)\s*\);/,
    );
    if (!branch || branch[1] !== String(pin))
      throw Error('Use the configured pin and compare reading with LIMIT in the LED statement.');
    expected = expected.replace(
      'digitalWrite(' + pin + ', reading ' + plan.op + ' LIMIT ? HIGH : LOW);',
      branch[0],
    );
    on = (value) => (comparisons[branch[2]](value, limit) ? branch[3] : branch[4]) === 'HIGH';
    description = 'reading ' + branch[2] + ' ' + limit + ' ? ' + branch[3] + ' : ' + branch[4];
  }
  if (text !== expected)
    throw Error(
      'Unsupported sketch edit. The logic test handles LIMIT, LED pins D8–D12, comparison operators, HIGH/LOW and blink delays. Use an Arduino toolchain for other edits.',
    );
  return { on, limit, pin, description };
}

function checkWiring(actual, plan, pin) {
  const expected = plan.circuit;
  const board = actual.nodes.find((n) => n.id === 'uno');
  const terminal = board?.pins.find((p) => p.id === 'D8');
  if (terminal && terminal.name !== 'D' + pin)
    throw Error(
      'Pin mismatch. The saved circuit uses ' +
        terminal.name +
        ' and the sketch uses D' +
        pin +
        '. Match both and save the circuit.',
    );
  const reference = structuredClone(expected);
  reference.nodes.find((n) => n.id === 'uno').pins.find((p) => p.id === 'D8').name = 'D' + pin;
  const ends = (e) =>
    JSON.stringify(
      [
        [e.source, e.source_pin],
        [e.target, e.target_pin],
      ].sort(),
    );
  for (const n of reference.nodes) {
    const part = actual.nodes.find((item) => item.id === n.id);
    if (part?.component_id !== n.component_id)
      throw Error(
        'Missing or changed part: ' + n.label + '. Restore this part for the guided test.',
      );
    if (
      n.pins.some((p) => !part.pins.some((t) => t.id === p.id && t.name === p.name)) ||
      n.pins.length !== part.pins.length
    )
      throw Error('Check the terminals on ' + n.label + ' against the connection plan.');
  }
  for (const edge of reference.edges) {
    if (!actual.edges.some((e) => ends(e) === ends(edge))) {
      const end = (id, key) => {
        const n = reference.nodes.find((v) => v.id === id);
        return n.label + ' ' + n.pins.find((p) => p.id === key).name;
      };
      throw Error(
        'Missing connection: ' +
          end(edge.source, edge.source_pin) +
          ' ↔ ' +
          end(edge.target, edge.target_pin),
      );
    }
  }
  if (
    actual.nodes.length !== expected.nodes.length ||
    actual.edges.length !== expected.edges.length
  )
    throw Error('Extra components or wires are outside the guided simulation.');
}

function bindCombinedTest(plan) {
  const samples = [...document.querySelectorAll('[data-sample]')];
  const lamp = $('#lamp'),
    trace = $('#trace'),
    editor = $('#codeEditor'),
    run = $('#testRun');
  const project = activeProjectId;
  let running = false;
  function update() {
    const matches = samples.map((slider, i) => {
      const spec = plan.inputs[i];
      const value = slider.valueAsNumber;
      slider.previousElementSibling.value = value;
      return spec.op === '>=' ? value >= spec.limit : value <= spec.limit;
    });
    const on = running && (plan.mode === 'all' ? matches.every(Boolean) : matches.some(Boolean));
    lamp.classList.toggle('on', on);
    lamp.textContent = running ? (on ? 'LED on' : 'LED off') : 'LED idle';
    if (running)
      trace.textContent =
        matches.filter(Boolean).length + ' of ' + matches.length + ' conditions met';
  }
  function reset() {
    running = false;
    trace.textContent = 'Restore the original Arduino sketch to run this guided test.';
    update();
  }
  editor.addEventListener('input', reset);
  $('#codeLanguage').addEventListener('change', reset);
  samples.forEach((slider) => slider.addEventListener('input', update));
  update();
  run.onclick = async () => {
    run.disabled = true;
    running = false;
    update();
    try {
      const circuit = await api('/projects/' + project + '/circuit');
      if (!run.isConnected) return;
      if ($('#codeLanguage').value !== 'arduino' || editor.value.trim() !== plan.code.trim())
        return reset();
      checkWiring(circuit, plan, 8);
      running = true;
      update();
    } catch (error) {
      trace.textContent = error.message;
    } finally {
      run.disabled = false;
    }
  };
}

function bindProjectTest(plan) {
  if (plan.inputs) return bindCombinedTest(plan);
  const button = $('#testRun'),
    sample = $('#sample'),
    trace = $('#trace'),
    lamp = $('#lamp'),
    editor = $('#codeEditor'),
    report = $('#caseReport'),
    path = $('.signal-path');
  const timer = plan.sensor === 'timer';
  const reference = sketchLogic(plan.code, plan);
  const explain = $('#explainSample'),
    answer = $('#sampleAnswer');
  const provider = chatConnection.info();
  if (provider && aiPreferred) {
    $('#testTutor').hidden = false;
    $('#sampleDisclosure').textContent =
      'Shares the input, logic rules and LED results with ' + provider.host + '.';
    explain.onclick = async () => {
      clearInterval(clock);
      const x = Number(sample.value),
        current = logic;
      const prompt =
        'Explain this virtual LED test for a student. Compare the two rules at the selected value, and suggest a useful next test. Input: ' +
        x +
        ' ' +
        plan.units +
        '. Plan: ' +
        reference.description +
        ' gives ' +
        label(reference.on(x)) +
        '. Sketch: ' +
        current.description +
        ' gives ' +
        label(current.on(x)) +
        '.';
      explain.disabled = true;
      answer.textContent = 'Checking this sample…';
      try {
        const result = await chatConnection.send(
          [{ role: 'user', content: prompt }],
          replyLanguage,
        );
        if (current === logic) answer.textContent = 'Sample ' + x + ' · ' + result.answer;
      } catch (error) {
        if (current === logic) answer.textContent = error.message;
      } finally {
        explain.disabled = false;
      }
    };
  }
  const label = (state) => (state ? 'ON' : 'OFF');
  let clock, logic, origin;
  function stop(message) {
    answer.textContent = '';
    clearInterval(clock);
    logic = null;
    button.textContent = '▶ Run test';
    path.classList.remove('active');
    lamp.classList.remove('on');
    lamp.textContent = 'LED · Idle';
    trace.textContent = message;
    report.hidden = true;
  }
  function update() {
    const x = Number(sample.value);
    $('#reading').textContent = x + (timer ? ' ms' : '');
    if (!logic) return;
    const on = logic.on(x);
    path.classList.toggle('active', on);
    lamp.classList.toggle('on', on);
    lamp.textContent = 'D' + logic.pin + ' · ' + label(on);
    trace.textContent = logic.description + ' → ' + (on ? 'HIGH' : 'LOW');
    $('#liveComparison').textContent =
      'Plan expects ' +
      label(reference.on(x)) +
      ' · ' +
      (reference.on(x) === on ? 'Match' : 'Different');
  }
  function compare() {
    const points = new Set([Number(sample.min), Number(sample.max)]);
    for (const n of [plan.limit, logic.limit]) {
      for (const p of [n - 1, n, n + 1, ...(timer ? [n * 2 - 1, n * 2] : [])])
        if (p >= Number(sample.min) && p <= Number(sample.max)) points.add(p);
    }
    const rows = [...points].sort((a, b) => a - b);
    const matches = rows.filter((x) => logic.on(x) === reference.on(x)).length;
    report.hidden = false;
    $('#caseSummary').textContent =
      matches + ' of ' + rows.length + ' samples match the original plan';
    $('#caseRows').innerHTML = rows
      .map((x) => {
        const predicted = reference.on(x),
          actual = logic.on(x);
        return (
          '<tr><td><button type="button" class="text-link" data-value="' +
          x +
          '">' +
          x +
          '</button></td><td>' +
          label(predicted) +
          '</td><td>' +
          label(actual) +
          '</td><td>' +
          (actual === predicted ? 'Match' : 'Different') +
          '</td></tr>'
        );
      })
      .join('');
    $('#caseTable').open = matches !== rows.length;
  }
  sample.oninput = () => {
    if (timer) origin = performance.now() - Number(sample.value);
    update();
  };
  $('#caseRows').onclick = (e) => {
    const value = e.target.dataset.value;
    if (value === undefined) return;
    clearInterval(clock);
    sample.value = value;
    update();
  };
  update();
  editor.addEventListener('input', () => stop('Sketch changed. Run again to compare.'));
  $('#codeLanguage').addEventListener('change', () => stop('Select Arduino C++ to run.'));
  $('#generateCode').addEventListener('click', () => stop('Run again to test the starter.'));
  button.onclick = async () => {
    if (logic) {
      stop('Stopped');
      return;
    }
    button.disabled = true;
    try {
      const circuit = await api('/projects/' + activeProjectId + '/circuit');
      if (!button.isConnected) return;
      if ($('#codeLanguage').value !== 'arduino') throw Error('Select Arduino C++ to run.');
      const program = sketchLogic(editor.value, plan);
      checkWiring(circuit, plan, program.pin);
      logic = program;
      button.textContent = 'Stop test';
      compare();
      if (timer) {
        origin = performance.now();
        sample.value = 0;
        clock = setInterval(() => {
          if (!button.isConnected) {
            clearInterval(clock);
            return;
          }
          sample.value = Math.floor(performance.now() - origin);
          if (Number(sample.value) >= Number(sample.max)) clearInterval(clock);
          update();
        }, 40);
      }
      update();
    } catch (error) {
      if (button.isConnected) stop(error.message);
    } finally {
      button.disabled = false;
    }
  };
}
