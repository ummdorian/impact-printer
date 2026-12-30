(() => {
  const { types, newContext, h, encode, pack, hex, link } = ImpactPrinter;

  const STORAGE_KEY = 'impact-printer-receipt';
  const TEMPLATES_KEY = 'impact-printer-templates';
  const FILE_FORMAT = 'impact-printer-template';
  const REPLIES = {
    N: 'Printer did not answer. Is it switched on?',
    E: 'Bus error while sending to the printer.',
    T: 'The bridge timed out waiting for the rest of the frame.',
    '?': 'The bridge rejected the frame length.',
  };

  const $ = id => document.getElementById(id);
  const receipt = $('receipt');
  const editor = $('editor');

  let elements = load();
  let selectedId = null;
  let contexts = new Map();
  let printing = false;
  let lastTemplate = '';
  let nextId = elements.reduce((max, el) => Math.max(max, el.id), 0) + 1;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(saved)) return saved.filter(el => types.has(el.type)).map(migrate);
    } catch (e) {}
    return [
      { id: 1, type: 'text', text: 'IMPACT PRINTER', reverse: false, tall: true },
      { id: 2, type: 'text', text: 'HELLO WORLD', reverse: false, tall: false },
      { id: 3, type: 'feed', lines: 3 },
    ];
  }

  function migrate(el) {
    types.get(el.type).migrate?.(el);
    return el;
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(elements));
    } catch (e) {}
  }

  const selected = () => elements.find(el => el.id === selectedId);

  function uiFor(el) {
    return {
      update(patch, { receipt: redrawReceipt = true, editor: redrawEditor = false } = {}) {
        Object.assign(el, patch);
        if (redrawReceipt) renderReceipt();
        if (redrawEditor) renderEditor();
        changed();
      },
    };
  }

  function renderReceipt() {
    const ctx = newContext();
    contexts = new Map();
    const nodes = elements.map(el => {
      contexts.set(el.id, { ...ctx });
      const host = h('div', {
        class: 'el' + (el.id === selectedId ? ' selected' : ''),
        onclick: () => select(el.id),
        onfocusin: () => select(el.id),
      });
      host.dataset.id = el.id;
      types.get(el.type).render(el, ctx, host, uiFor(el));
      return host;
    });
    if (!nodes.length) nodes.push(h('div', { class: 'empty-receipt' }, 'Add an element from the right to begin.'));
    receipt.replaceChildren(...nodes);
  }

  function renderEditor() {
    const el = selected();
    if (!el) {
      editor.replaceChildren(h('p', { class: 'none' }, 'Click anything on the receipt to edit it.'));
      return;
    }
    const def = types.get(el.type);
    const index = elements.indexOf(el);
    const head = h('div', { class: 'editor-head' },
      h('strong', {}, def.label),
      h('button', { type: 'button', title: 'Move up', disabled: index === 0, onclick: () => move(-1) }, '↑'),
      h('button', { type: 'button', title: 'Move down', disabled: index === elements.length - 1, onclick: () => move(1) }, '↓'),
      h('button', { type: 'button', title: 'Duplicate', onclick: duplicate }, 'Copy'),
      h('button', { type: 'button', class: 'danger', onclick: remove }, 'Delete'));
    editor.replaceChildren(head, ...def.edit(el, contexts.get(el.id) || newContext(), uiFor(el)).filter(Boolean));
  }

  function renderBytes() {
    let text;
    let summary = '';
    try {
      const frames = pack(encode(elements));
      const total = frames.reduce((n, f) => n + f.length, 0);
      summary = `(${total} in ${frames.length} frame${frames.length === 1 ? '' : 's'})`;
      text = frames.map((f, i) => `#${i + 1}  ${f.length} bytes\n${hex(f)}`).join('\n\n') || 'Nothing to send.';
    } catch (e) {
      text = e.message;
    }
    $('bytes').textContent = text;
    $('byte-count').textContent = summary;
  }

  function changed() {
    save();
    renderBytes();
  }

  function redraw() {
    renderReceipt();
    renderEditor();
    changed();
  }

  function select(id) {
    if (id === selectedId) return;
    selectedId = id;
    for (const node of receipt.children) {
      node.classList.toggle('selected', Number(node.dataset.id) === id);
    }
    renderEditor();
  }

  function add(type) {
    const el = { id: nextId++, type, ...types.get(type).create() };
    const at = selected() ? elements.indexOf(selected()) + 1 : elements.length;
    elements.splice(at, 0, el);
    selectedId = el.id;
    redraw();
  }

  function move(step) {
    const from = elements.indexOf(selected());
    const to = from + step;
    if (to < 0 || to >= elements.length) return;
    elements.splice(to, 0, ...elements.splice(from, 1));
    redraw();
  }

  function duplicate() {
    const el = selected();
    const copy = { ...structuredClone(el), id: nextId++ };
    elements.splice(elements.indexOf(el) + 1, 0, copy);
    selectedId = copy.id;
    redraw();
  }

  function remove() {
    const index = elements.indexOf(selected());
    elements.splice(index, 1);
    selectedId = (elements[index] || elements[index - 1])?.id ?? null;
    redraw();
  }

  function status(text, kind = '') {
    const node = $('status');
    node.textContent = text;
    node.className = 'status ' + kind;
  }

  function syncButtons() {
    $('print').disabled = printing || !link.supported;
    $('disconnect').hidden = !link.connected;
  }

  async function print() {
    let frames;
    try {
      frames = pack(encode(elements));
    } catch (e) {
      return status(e.message, 'error');
    }
    if (!frames.length) return status('Nothing to print.');

    if (!link.connected) {
      try {
        await link.connect();
      } catch (e) {
        return status(e.name === 'NotFoundError' ? 'No port chosen.' : e.message, 'error');
      }
    }

    printing = true;
    syncButtons();
    try {
      for (let i = 0; i < frames.length; i++) {
        status(`Sending ${i + 1} of ${frames.length}…`);
        const reply = await link.sendFrame(frames[i]);
        if (reply !== 'K') throw new Error(REPLIES[reply] || `Unexpected reply 0x${hex([reply.charCodeAt(0)])}.`);
      }
      status('Sent.', 'ok');
    } catch (e) {
      status(e.message, 'error');
    }
    printing = false;
    syncButtons();
  }

  function readTemplates() {
    try {
      const saved = JSON.parse(localStorage.getItem(TEMPLATES_KEY));
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
    } catch (e) {}
    return {};
  }

  function writeTemplates(templates) {
    try {
      localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
      return true;
    } catch (e) {
      return false;
    }
  }

  function replaceElements(list) {
    if (!Array.isArray(list)) throw new Error('That file is not a receipt design.');
    elements = structuredClone(list).filter(el => el && types.has(el.type)).map(migrate);
    elements.forEach((el, i) => { el.id = i + 1; });
    nextId = elements.length + 1;
    selectedId = null;
    redraw();
  }

  function openDialog(title, ...body) {
    const dialog = $('templates');
    dialog.replaceChildren(
      h('h2', {}, title),
      ...body,
      h('div', { class: 'dialog-foot' },
        h('button', { type: 'button', onclick: () => dialog.close() }, 'Close')));
    if (!dialog.open) dialog.showModal();
  }

  function saveTemplateDialog() {
    const note = h('p', { class: 'hint', role: 'status' });
    const name = h('input', { type: 'text', value: lastTemplate, placeholder: 'Design name' });
    const named = () => {
      const value = name.value.trim();
      if (!value) note.textContent = 'Give the design a name first.';
      return value;
    };
    const existing = Object.keys(readTemplates()).sort((x, y) => x.localeCompare(y));
    const picker = existing.length && ImpactPrinter.field('Or overwrite a saved design', h('select', {
      onchange: e => {
        if (e.target.value) name.value = e.target.value;
        note.textContent = '';
      },
    }, h('option', { value: '' }, 'Choose a design…'),
      ...existing.map(value => h('option', { value, selected: value === lastTemplate }, value))));
    openDialog('Save design',
      ImpactPrinter.field('Name', name),
      picker || null,
      h('div', { class: 'dialog-actions' },
        h('button', {
          type: 'button', class: 'primary',
          onclick: () => {
            const value = named();
            if (!value) return;
            const templates = readTemplates();
            const replaced = value in templates;
            templates[value] = elements;
            if (!writeTemplates(templates)) {
              note.textContent = 'This browser has no room left for it. Download it as a file instead.';
              return;
            }
            lastTemplate = value;
            note.textContent = replaced ? `Replaced "${value}".` : `Saved "${value}" in this browser.`;
          },
        }, 'Save in this browser'),
        h('button', {
          type: 'button',
          onclick: () => {
            const value = named();
            if (!value) return;
            const data = JSON.stringify({ format: FILE_FORMAT, version: 1, name: value, elements });
            const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
            h('a', { href: url, download: `${value}.receipt.json` }).click();
            URL.revokeObjectURL(url);
            lastTemplate = value;
          },
        }, 'Download as file')),
      note);
    name.select();
  }

  function loadTemplateDialog() {
    const dialog = $('templates');
    const note = h('p', { class: 'hint', role: 'status' });
    const use = (name, list) => {
      try {
        replaceElements(list);
      } catch (e) {
        note.textContent = e.message;
        return;
      }
      lastTemplate = name;
      dialog.close();
      status(`Loaded "${name}".`);
    };
    const templates = readTemplates();
    const names = Object.keys(templates).sort((a, b) => a.localeCompare(b));
    const rows = names.map(name => h('li', {},
      h('span', {}, name),
      h('button', { type: 'button', onclick: () => use(name, templates[name]) }, 'Load'),
      h('button', {
        type: 'button', class: 'danger',
        onclick: () => {
          if (!confirm(`Delete the design "${name}"?`)) return;
          const rest = readTemplates();
          delete rest[name];
          writeTemplates(rest);
          loadTemplateDialog();
        },
      }, 'Delete')));
    const file = h('input', {
      type: 'file', accept: '.json,application/json', hidden: true,
      onchange: async () => {
        try {
          const data = JSON.parse(await file.files[0].text());
          if (data?.format !== FILE_FORMAT) throw new Error('That file is not a receipt design.');
          use(data.name || file.files[0].name, data.elements);
        } catch (e) {
          note.textContent = e instanceof SyntaxError ? 'That file is not a receipt design.' : e.message;
        }
      },
    });
    openDialog('Load design',
      rows.length
        ? h('ul', { class: 'template-list' }, ...rows)
        : h('p', { class: 'none' }, 'No designs saved in this browser yet.'),
      h('p', { class: 'hint' }, 'Loading replaces the receipt you have open.'),
      h('div', { class: 'dialog-actions' },
        h('button', { type: 'button', onclick: () => file.click() }, 'Open a file…'), file),
      note);
  }

  // Paper edge is a random tear, fixed per load so it does not shift on redraw.
  function tearTop() {
    const points = ['0 100%', '0 9px'];
    const teeth = 46;
    for (let i = 1; i < teeth; i++) {
      points.push(`${(i / teeth * 100).toFixed(2)}% ${(Math.random() * 10).toFixed(1)}px`);
    }
    points.push('100% 7px', '100% 100%');
    receipt.style.clipPath = `polygon(${points.join(',')})`;
  }

  function fitFont() {
    const style = getComputedStyle(document.documentElement);
    const g = document.createElement('canvas').getContext('2d');
    g.font = `100px ${style.getPropertyValue('--mono')}`;
    const advance = g.measureText('M').width / 100;
    const cell = parseFloat(style.getPropertyValue('--dot')) * 6;
    document.documentElement.style.setProperty('--font-size', `${cell / advance}px`);
  }

  $('palette').append(...[...types.values()].map(def =>
    h('button', { type: 'button', onclick: () => add(def.type) }, def.label, h('small', {}, def.hint))));

  $('print').addEventListener('click', print);
  $('disconnect').addEventListener('click', () => link.disconnect());
  $('save-template').addEventListener('click', saveTemplateDialog);
  $('load-template').addEventListener('click', loadTemplateDialog);
  link.onchange = () => {
    syncButtons();
    if (!printing) status(link.connected ? 'Connected.' : '');
  };

  fitFont();
  tearTop();
  redraw();
  syncButtons();
  if (!link.supported) status('Printing needs Chrome or Edge on a desktop computer.', 'error');
})();
