const partsQuestion =
  /\b(?:components?|parts?|materials?|bom|what (?:do i|will i|we) need|what is required|wiring|connections?|pinout)\b|கூறுகள்|பாகங்கள்|பொருட்கள்|தேவையான|கனெக்ஷன்|கம்போனெண்ட்|இணைப்பு|என்னென்ன|enna(?:enna| enna) (?:venum|thevai)/i;

function chatCode(source, language = '') {
  return `<div class="chatSnippet"><div><span>${escapeHTML(language || 'Code')}</span><button type="button" data-copy-code>Copy code</button></div><pre><code>${escapeHTML(source)}</code></pre></div>`;
}

function matchedParts(answer) {
  const words = ' ' + answer.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  const aliases = {
    'board-arduino-uno': ['arduino uno', 'uno r3'],
    'board-esp32-devkit': ['esp32'],
    'sensor-hc-sr04': ['hc sr04', 'hcsr04', 'ultrasonic'],
    'actuator-led': ['led', 'leds'],
    'passive-jumper': ['jumper wires', 'jumper wire'],
    'sensor-ldr': ['ldr', 'photoresistor'],
    'sensor-pir': ['pir'],
    'actuator-servo': ['servo'],
    'actuator-dc-motor': ['dc motor'],
  };
  return componentCatalog
    .filter((part) => {
      const names = [
        part.name,
        part.id.slice(part.id.indexOf('-') + 1),
        ...(aliases[part.id] || []),
      ];
      return names.some((name) => {
        const token = name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        return (
          token.length > 2 &&
          (words.includes(' ' + token + ' ') || words.includes(' ' + token + 's '))
        );
      });
    })
    .map((p) => ({ component_id: p.id, label: p.name }));
}

// Persist the recipe with its message. Newer drafts must not change old setup buttons.
function projectAttachment(plan, request, language, thread) {
  const { nodes, edges } = plan.circuit;
  const parts = nodes.map(({ component_id, label }) => ({ component_id, label }));
  for (const part of componentCatalog.filter((p) =>
    ['passive-breadboard', 'passive-jumper'].includes(p.id),
  )) {
    parts.push({
      component_id: part.id,
      label: part.id === 'passive-jumper' ? edges.length + ' jumper wires' : part.name,
    });
  }
  const end = (id, pin) => {
    const node = nodes.find((n) => n.id === id);
    return node.label + ' · ' + (node.pins.find((p) => p.id === pin)?.name || pin);
  };
  const links = edges.map((e) => [end(e.source, e.source_pin), end(e.target, e.target_pin)]);
  const key = JSON.stringify([plan.title, plan.code]);
  const prior = thread.messages.findLast((m) => m.setup?.key === key)?.setup;
  return { parts, links, request, language, key, title: plan.title, projectId: prior?.projectId };
}

function illustratedReply(message, index) {
  const setup = message.setup;
  const parts = setup?.parts || message.parts;
  if (!parts?.length) return '';
  const cards = parts
    .map(({ component_id, label }) => {
      const part = componentCatalog.find((p) => p.id === component_id);
      if (!part) return '';
      return `<button type="button" data-component-inspect="${escapeHTML(part.id)}" title="Inspect in 3D">${componentIllustration(part)}<span>${escapeHTML(label)}</span></button>`;
    })
    .join('');
  const heading = setup?.title || 'Matching catalogue parts';
  const gallery = `<section class="chatParts"><strong>${escapeHTML(heading)}</strong><div class="chatPartsGrid">${cards}</div>`;
  const action = `<button type="button" class="button-primary" data-setup="${index}">Circuit connection</button></section>`;
  if (!setup) return gallery + '<small>' + cataloguePreview(parts).summary + '</small>' + action;
  const instruction =
    setup.language === 'ta'
      ? 'கீழே உள்ள ஒவ்வொரு ஜோடி பின்களையும் இணைக்கவும். சிமுலேஷனில் உள்ளீட்டை மாற்றி LED எப்படி மாறுகிறது என்று பாருங்கள்.'
      : setup.language === 'tanglish'
        ? 'Keela irukkura pin pairs-a connect pannunga. Simulation-la input-a maathi LED epdi maarudhunu paarunga.'
        : 'Connect each pair of pins below. In the simulation, watch the LED as the input changes.';
  return (
    gallery +
    `<p>${instruction}</p><ol>${setup.links.map(([a, b]) => `<li>${escapeHTML(a)} ↔ ${escapeHTML(b)}</li>`).join('')}</ol>
    <small>Virtual prototype · Verify actual pinouts and power limits before hardware use.</small>
    ` +
    action
  );
}

async function resolvePartsRequest(text, thread, post, answer = '') {
  if (!partsQuestion.test(text)) return null;
  const current =
    thread.draft && thread.request ? { draft: thread.draft, request: thread.request } : null;
  const previous = thread.messages.findLast((m) => m.setup)?.setup;
  const custom =
    /esp32|esp8266|raspberry|dht\d|relay|buzzer|servo|motor|robot|pump|bluetooth|oled|lcd/i;
  if (custom.test(text) || custom.test(answer)) return null;
  const request = { idea: text.slice(0, 1000) };
  const draft = await post('/planner', request);
  if (draft.circuit && !draft.scope) {
    if (
      current?.draft.title === draft.title &&
      !/above|below|every|active (?:low|high)/i.test(text)
    )
      return current;
    return { draft, request };
  }
  if (/\b(?:for (?!it\b|this\b|that\b|the same\b)|new project|different project)/i.test(text))
    return null;
  if (answer && /arduino|uno/i.test(answer) && /\bled\b/i.test(answer)) {
    const matched = matchedParts(answer).filter((p) => p.component_id.startsWith('sensor-'));
    if (matched.length === 1) {
      const hint = {
        'sensor-hc-sr04': 'parking',
        'sensor-ldr': 'night light',
        'sensor-pir': 'motion',
      }[matched[0].component_id];
      if (hint) {
        const inferred = await post('/planner', { idea: hint });
        if (inferred.circuit) {
          if (current?.draft.title === inferred.title) return current;
          return { draft: inferred, request: { idea: inferred.title } };
        }
      }
    }
  }
  if (current) return current;
  if (previous) {
    const restored = await post('/planner', previous.request);
    if (restored.circuit) return { draft: restored, request: previous.request };
  }
  return null;
}

// These links describe module roles in a virtual demo, never hardware pin assignments.
function cataloguePreview(parts) {
  const ids = new Set(parts.map((p) => p.component_id));
  const rfid = ['board-arduino-uno', 'comm-rfid', 'actuator-lcd', 'actuator-buzzer'].every((id) =>
    ids.has(id),
  );
  const board =
    parts.find((p) => p.component_id === 'board-arduino-uno') ||
    parts.find((p) => p.component_id.startsWith('board-'));
  const summary = rfid
    ? 'Test a known or unknown card. The virtual Uno reads the card, updates the LCD and signals a rejected card with the buzzer. Simulation links only.'
    : board
      ? 'Trace virtual input and output connections. Unsupported parts need manual wiring. This preview does not run firmware.'
      : 'Open the parts in 3D and add connections manually. No controller was identified.';
  return { rfid, board, summary };
}

function catalogueProject(parts) {
  const { board, rfid, summary } = cataloguePreview(parts);
  const nodes = [],
    edges = [];
  function node(part, x, y) {
    if (!part) return null;
    const item = {
      id: 'virtual-' + part.component_id,
      component_id: part.component_id,
      label: part.label.slice(0, 100),
      x,
      y,
      pins: [],
    };
    nodes.push(item);
    return item;
  }
  function link(from, output, to, input) {
    for (const [part, name, direction] of [
      [from, output, 'output'],
      [to, input, 'input'],
    ]) {
      if (!part.pins.some((pin) => pin.id === name))
        part.pins.push({ id: name, name, direction, signal_type: 'communication' });
    }
    edges.push({
      id: 'bus-' + edges.length,
      source: from.id,
      source_pin: output,
      target: to.id,
      target_pin: input,
      label: 'Virtual link',
    });
  }
  const control = node(board, 335, 110);
  let left = 0,
    right = 0,
    other = 0;
  for (const part of parts) {
    const id = part.component_id;
    if (part === board || (id === 'passive-jumper' && parts.length > 1)) continue;
    if (control && (id.startsWith('sensor-') || id === 'comm-rfid')) {
      const input = node(part, 34, 65 + 230 * left++);
      link(
        input,
        id === 'comm-rfid' ? 'Card ID' : 'Reading',
        control,
        id === 'comm-rfid' ? 'RFID input' : 'Input ' + left,
      );
    } else if (control && id.startsWith('actuator-')) {
      const output = node(part, 650, 55 + 230 * right++);
      link(
        control,
        id === 'actuator-lcd' ? 'Display' : id === 'actuator-buzzer' ? 'Alert' : 'Output ' + right,
        output,
        id === 'actuator-lcd' ? 'Text' : 'Control',
      );
    } else {
      const item = node(part, 335, 405 + 230 * other++);
      item.pins = starterPins(id);
    }
  }
  return {
    title: rfid
      ? 'RFID card reader demo'
      : ('3D preview - ' + parts.map((p) => p.label).join(' + ')).slice(0, 120),
    board: board?.label || 'Unselected',
    category: 'Virtual connections',
    summary,
    circuit: { nodes, edges, zoom: 0.7 },
  };
}

function isCardDemo(circuit) {
  return (
    circuit.nodes.some((n) => n.id === 'virtual-comm-rfid') &&
    circuit.nodes.some((n) => n.id === 'virtual-board-arduino-uno') &&
    circuit.nodes.some((n) => n.id === 'virtual-actuator-lcd') &&
    circuit.nodes.some((n) => n.id === 'virtual-actuator-buzzer')
  );
}

function checkCardDemo(circuit) {
  const expected = catalogueProject(circuit.nodes).circuit;
  for (const link of expected.edges) {
    const matches = (e, a, b) =>
      e.source === link[a] &&
      e.source_pin === link[a + '_pin'] &&
      e.target === link[b] &&
      e.target_pin === link[b + '_pin'];
    if (
      !circuit.edges.some((e) => matches(e, 'source', 'target') || matches(e, 'target', 'source'))
    )
      throw Error('Missing virtual connection: ' + link.source_pin + ' ↔ ' + link.target_pin);
  }
  if (circuit.edges.length !== expected.edges.length)
    throw Error('Remove extra links before testing this virtual demo.');
}
