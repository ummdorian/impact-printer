(() => {
  const { DOTS, MAX_FRAME, CUSTOM_MARK, register, h, field, petscii, hex, toBase64, fromBase64, charset } = ImpactPrinter;

  const checkbox = (label, checked, onchange) =>
    field(label, h('input', { type: 'checkbox', checked, onchange: e => onchange(e.target.checked) }), true);

  // Glyphs are a fixed 8 dots tall; column modes only change their width.
  function fitLine(node, ctx, k = 1) {
    const sx = 24 / ctx.columns / k;
    node.style.fontSize = `calc(var(--font-size) * ${k})`;
    node.style.lineHeight = `calc(var(--dot) * ${10 * k})`;
    node.style.width = `${100 / sx}%`;
    node.style.transform = `scaleX(${sx})`;
  }

  // ---- Custom character --------------------------------------------------

  const GLYPH_COLS = 6;
  const GLYPH_ROWS = 8;
  const glyphCache = new Map();

  // cols: one byte per column, bit 0 = top row. null draws the "not defined" stand-in.
  function glyphImage(cols, ch = CUSTOM_MARK) {
    const key = (cols || [0x55, 0x80, 0x01, 0x80, 0x01, 0xaa]).join(',');
    if (!glyphCache.has(key)) {
      const canvas = h('canvas', { width: GLYPH_COLS, height: GLYPH_ROWS });
      const g = canvas.getContext('2d');
      g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink');
      key.split(',').forEach((value, x) => {
        for (let y = 0; y < GLYPH_ROWS; y++) if (value >> y & 1) g.fillRect(x, y, 1, 1);
      });
      glyphCache.set(key, canvas.toDataURL());
    }
    const img = h('img', {
      class: 'glyph' + (cols ? '' : ' missing'),
      src: glyphCache.get(key),
      alt: ch === CUSTOM_MARK ? (cols ? 'custom character' : 'custom character, not defined') : charset.specials.get(ch).name,
      draggable: false,
    });
    img.dataset.ch = ch;
    return img;
  }

  const missingNote = () => h('p', { class: 'hint warn' },
    'No custom character is defined above this. Add a Custom character element before it.');

  function glyphGrid(el, ui) {
    let paint = null;
    const set = (cell, x, y, on) => {
      const cols = el.cols.slice();
      cols[x] = on ? cols[x] | 1 << y : cols[x] & ~(1 << y);
      cell.setAttribute('aria-pressed', on);
      ui.update({ cols }, { receipt: true, editor: false });
    };
    const cells = [];
    for (let y = 0; y < GLYPH_ROWS; y++) {
      for (let x = 0; x < GLYPH_COLS; x++) {
        const lit = () => Boolean(el.cols[x] >> y & 1);
        const cell = h('button', {
          type: 'button',
          'aria-label': `Row ${y + 1}, column ${x + 1}`,
          'aria-pressed': lit(),
          onpointerdown: e => {
            e.preventDefault();
            paint = !lit();
            set(cell, x, y, paint);
          },
          onpointerenter: () => { if (paint !== null && lit() !== paint) set(cell, x, y, paint); },
          onkeydown: e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            set(cell, x, y, !lit());
          },
        });
        cells.push(cell);
      }
    }
    return h('div', {
      class: 'glyph-grid', role: 'group', 'aria-label': 'Character dots',
      onpointerup: () => { paint = null; },
      onpointerleave: () => { paint = null; },
    }, ...cells);
  }

  const GLYPH_TOOLS = [
    ['Clear', 'Clear', cols => cols.map(() => 0)],
    ['Invert', 'Invert', cols => cols.map(v => ~v & 0xff)],
    ['\u2190', 'Nudge left', cols => [...cols.slice(1), cols[0]]],
    ['\u2192', 'Nudge right', cols => [cols[cols.length - 1], ...cols.slice(0, -1)]],
    ['\u2191', 'Nudge up', cols => cols.map(v => v >> 1 | (v & 1) << 7)],
    ['\u2193', 'Nudge down', cols => cols.map(v => (v << 1 | v >> 7) & 0xff)],
    ['Flip', 'Flip left to right', cols => cols.slice().reverse()],
  ];

  // ---- Text ---------------------------------------------------------------

  const charImage = (ch, ctx) =>
    (ch === CUSTOM_MARK ? glyphImage(ctx.custom) : glyphImage(charset.specials.get(ch).cols, ch));
  const isDrawn = ch => ch === CUSTOM_MARK || charset.specials.has(ch);

  function readText(node) {
    let text = '';
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) text += child.data;
      else if (child.nodeName === 'IMG') text += child.dataset.ch || CUSTOM_MARK;
      else if (child.nodeName === 'BR') text += '\n';
      else text += readText(child);
    }
    return text;
  }

  // Printer symbols are drawn as dot pictures; everything else stays text.
  function fillText(node, text, ctx) {
    let run = '';
    for (const ch of text) {
      if (!isDrawn(ch)) {
        run += ch;
        continue;
      }
      if (run) node.append(run);
      run = '';
      node.append(charImage(ch, ctx));
    }
    if (run) node.append(run);
  }

  const baseSet = ctx => (ctx.lowercase ? 2 : 1);

  // Lines of text as byte arrays, each ending in a carriage return.
  function encodeLines(lines, ctx, { tall = false, reverse = false, center = false } = {}) {
    const out = [];
    let set = baseSet(ctx);
    for (const text of lines) {
      const line = charset.encodeLine(text, baseSet(ctx), reverse);
      set = line.set;
      out.push([
        ...(tall ? [0x9b] : []),
        // Padding stays outside reverse field so only the text is inverted.
        ...(center ? centerPad(text, ctx.columns) : []),
        ...(reverse ? [0x12] : []),
        ...line.bytes,
        ...(reverse ? [0x92] : []),
        0x0d,
      ]);
    }
    if (set !== baseSet(ctx)) out.push([charset.SET_CODE[baseSet(ctx)]]);
    return out;
  }

  const length = text => [...text].length;
  const centerPad = (text, width) => Array(Math.max(0, Math.floor((width - length(text)) / 2))).fill(0x20);

  const wrap = (text, width) => text.match(new RegExp(`.{1,${width}}`, 'gu')) || [''];

  function insertChar(el, ch, ctx, area, ui) {
    const active = document.activeElement;
    const onReceipt = active?.isContentEditable && active.closest('.el')?.dataset.id === String(el.id);
    const selection = getSelection();
    if (onReceipt && selection.rangeCount && active.contains(selection.anchorNode)) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const img = charImage(ch, ctx);
      range.insertNode(img);
      range.setStartAfter(img);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      area.value = readText(active);
      ui.update({ text: area.value }, { receipt: false, editor: false });
      return;
    }
    const at = active === area ? [area.selectionStart, area.selectionEnd] : [area.value.length, area.value.length];
    area.setRangeText(ch, at[0], at[1], 'end');
    ui.update({ text: area.value }, { receipt: true, editor: false });
  }

  function charPalette(el, ctx, area, ui) {
    return h('div', { class: 'char-palette', role: 'group', 'aria-label': 'Insert character' },
      ...[...charset.palette, CUSTOM_MARK].map(ch => {
        const img = charImage(ch, ctx);
        const name = ch === CUSTOM_MARK ? 'Custom character' : charset.specials.get(ch).name;
        return h('button', {
          type: 'button', title: name, 'aria-label': name,
          // Keeps the cursor where it is, on the receipt or in the text box.
          onmousedown: e => e.preventDefault(),
          onclick: () => insertChar(el, ch, ctx, area, ui),
        }, img);
      }));
  }

  register({
    type: 'text',
    label: 'Text',
    hint: 'Lines of characters',
    create: () => ({ text: 'Hello world', center: false, reverse: false, tall: false }),

    // "mixed: false" used to mean print in capitals.
    migrate(el) {
      if (el.mixed === false) el.text = el.text.toUpperCase();
      delete el.mixed;
    },

    render(el, ctx, host, ui) {
      const node = h('span', {
        class: el.reverse ? 'reverse' : '',
        spellcheck: false,
        oninput: () => ui.update({ text: readText(node) }, { receipt: false, editor: true }),
      });
      node.contentEditable = 'plaintext-only';
      fillText(node, el.text, ctx);
      const box = h('div', {
        class: 'el-text' + (el.center ? ' centered' : ''),
        onclick: e => { if (e.target === box) node.focus(); },
      }, node);
      fitLine(box, ctx, el.tall ? 2 : 1);
      host.append(box);
    },

    edit(el, ctx, ui) {
      const quiet = { receipt: true, editor: false };
      const area = h('textarea', {
        rows: 5,
        value: el.text,
        oninput: () => ui.update({ text: area.value }, quiet),
      });
      return [
        field('Text', area),
        h('p', { class: 'field-label' }, 'Insert character'),
        charPalette(el, ctx, area, ui),
        el.text.includes(CUSTOM_MARK) && !ctx.custom ? missingNote() : null,
        checkbox('Centre', el.center, v => ui.update({ center: v }, quiet)),
        checkbox('Reverse field', el.reverse, v => ui.update({ reverse: v }, quiet)),
        checkbox('Double height', el.tall, v => ui.update({ tall: v }, quiet)),
        h('p', { class: 'hint' },
          `${ctx.columns} columns at this point. Add a control code above this block to change it. ` +
          'Capitals, lower case and symbols can be mixed freely.'),
      ];
    },

    encode(el, ctx) {
      const lines = el.text.split('\n').flatMap(raw => wrap(raw, ctx.columns));
      return encodeLines(lines, ctx, el);
    },
  });

  // ---- Heading ------------------------------------------------------------

  // Eight characters: top left, top, top right, left, right, bottom left, bottom, bottom right.
  const BORDERS = {
    line: ['Line', '\u250c\u2500\u2510\u2502\u2502\u2514\u2500\u2518'],
    round: ['Rounded', '\u256d\u2500\u256e\u2502\u2502\u2570\u2500\u256f'],
    frame: ['Frame', '\u231c\u2594\u231d\u258f\u2595\u231e\u2581\u231f'],
    heavy: ['Heavy', '\u2597\u2584\u2596\u2590\u258c\u259d\u2580\u2598'],
    checker: ['Checker', '\u2592'.repeat(8)],
    diamonds: ['Diamonds', '\u2666'.repeat(8)],
    stars: ['Stars', '*'.repeat(8)],
  };

  // Rows of { left, body, right, text } where text rows carry the heading itself.
  function headingRows(el, ctx) {
    const [tl, t, tr, l, r, bl, b, br] = (BORDERS[el.border] || BORDERS.line)[1];
    const lines = el.text.split('\n').flatMap(raw => wrap(raw, Math.max(1, ctx.columns - 4)));
    const width = el.full ? Math.max(1, ctx.columns - 4) : Math.max(...lines.map(length));
    const pad = el.center && !el.full ? ' '.repeat(Math.max(0, Math.floor((ctx.columns - width - 4) / 2))) : '';
    const middle = lines.map(text => {
      const before = Math.floor((width - length(text)) / 2);
      const body = ' '.repeat(before + 1) + text + ' '.repeat(width - length(text) - before + 1);
      return { left: pad + l, body, right: r, text: true };
    });
    return [
      { left: pad + tl, body: t.repeat(width + 2), right: tr },
      ...middle,
      { left: pad + bl, body: b.repeat(width + 2), right: br },
    ];
  }

  register({
    type: 'heading',
    label: 'Heading',
    hint: 'Text in a box',
    create: () => ({ text: 'Heading', border: 'line', full: false, center: true, reverse: false, tall: false, join: true }),

    render(el, ctx, host) {
      const rows = headingRows(el, ctx);
      rows.forEach((row, i) => {
        const k = row.text && el.tall ? 2 : 1;
        const node = h('div', { class: 'el-text boxed' });
        const body = h('span', { class: row.text && el.reverse ? 'reverse' : '' });
        fillText(node, row.left, ctx);
        fillText(body, row.body, ctx);
        node.append(body);
        fillText(node, row.right, ctx);
        fitLine(node, ctx, k);
        if (el.join && i < rows.length - 1) {
          node.classList.add('joined');
          node.style.lineHeight = `calc(var(--dot) * ${8 * k})`;
        }
        host.append(node);
      });
    },

    edit(el, ctx, ui) {
      const quiet = { receipt: true, editor: false };
      const area = h('textarea', {
        rows: 2,
        value: el.text,
        oninput: () => ui.update({ text: area.value }, quiet),
      });
      return [
        field('Text', area),
        h('p', { class: 'field-label' }, 'Insert character'),
        charPalette(el, ctx, area, ui),
        el.text.includes(CUSTOM_MARK) && !ctx.custom ? missingNote() : null,
        field('Border', h('select', {
          onchange: e => ui.update({ border: e.target.value }, quiet),
        }, ...Object.entries(BORDERS).map(([key, [label, chars]]) =>
          h('option', { value: key, selected: key === (el.border in BORDERS ? el.border : 'line') },
            `${label}  ${chars[0]}${chars[1]}${chars[2]}`)))),
        checkbox('Full width border', el.full, v => ui.update({ full: v }, quiet)),
        checkbox('Centre', el.center, v => ui.update({ center: v }, quiet)),
        checkbox('Reverse field', el.reverse, v => ui.update({ reverse: v }, quiet)),
        checkbox('Double height', el.tall, v => ui.update({ tall: v }, quiet)),
        checkbox('Close the gaps between rows', el.join, v => ui.update({ join: v }, quiet)),
      ];
    },

    encode(el, ctx) {
      const rows = headingRows(el, ctx);
      const base = baseSet(ctx);
      let set = base;
      const part = (text, reversed) => {
        const line = charset.encodeLine(text, base, reversed);
        set = line.set;
        return line.bytes;
      };
      const out = rows.map((row, i) => [
        // 8 removes the gap under a line; 15 restores it for the last one.
        ...(el.join && i < rows.length - 1 ? [0x08] : []),
        ...(el.join && i === rows.length - 1 ? [0x0f] : []),
        ...(row.text && el.tall ? [0x9b] : []),
        ...(row.text && el.reverse
          ? [...part(row.left), 0x12, ...part(row.body, true), 0x92, ...part(row.right)]
          : part(row.left + row.body + row.right)),
        0x0d,
      ]);
      if (set !== base) out.push([charset.SET_CODE[base]]);
      return out;
    },
  });

  // ---- Grocery list -------------------------------------------------------

  const SHAPES = {
    square: { label: 'Square', glyph: '\u2588' },
    circle: { label: 'Circle', glyph: '\u25cb' },
    triangle: { label: 'Triangle', glyph: '\u25e4' },
    heart: { label: 'Heart', glyph: '\u2665' },
    diamond: { label: 'Diamond', glyph: '\u2666' },
    spade: { label: 'Spade', glyph: '\u2660' },
    club: { label: 'Club', glyph: '\u2663' },
    custom: { label: 'Custom', glyph: CUSTOM_MARK },
  };
  const shapeOf = item => SHAPES[item.shape] || SHAPES.square;

  let dragged = null;

  function groceryRow(el, index, ui) {
    const item = el.items[index];
    const redraw = { receipt: true, editor: true };
    const quiet = { receipt: true, editor: false };
    const row = h('div', {
      class: 'grocery-row',
      ondragover: e => {
        if (dragged?.el !== el) return;
        e.preventDefault();
        const box = row.getBoundingClientRect();
        row.dataset.drop = e.clientY < box.top + box.height / 2 ? 'before' : 'after';
      },
      ondragleave: () => { delete row.dataset.drop; },
      ondrop: e => {
        if (dragged?.el !== el) return;
        e.preventDefault();
        const items = el.items.slice();
        const [moved] = items.splice(dragged.index, 1);
        let to = index + (row.dataset.drop === 'after' ? 1 : 0);
        if (dragged.index < to) to--;
        items.splice(to, 0, moved);
        dragged = null;
        ui.update({ items }, redraw);
      },
    },
      h('span', {
        class: 'grip', draggable: true, title: 'Drag to reorder',
        ondragstart: e => {
          dragged = { el, index };
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', item.text);
          e.dataTransfer.setDragImage(row, 10, 10);
        },
        ondragend: () => { dragged = null; },
      }, '\u2807'),
      h('select', {
        'aria-label': 'Shape',
        onchange: e => { item.shape = e.target.value; ui.update({}, { receipt: true, editor: true }); },
      }, ...Object.entries(SHAPES).map(([key, shape]) =>
        h('option', { value: key, selected: shape === shapeOf(item) }, `${shape.glyph} ${shape.label}`))),
      h('input', {
        type: 'text', value: item.text, placeholder: 'Item', 'aria-label': 'Item',
        oninput: e => { item.text = e.target.value; ui.update({}, quiet); },
      }),
      h('button', {
        type: 'button', title: 'Remove item',
        onclick: () => ui.update({ items: el.items.filter(other => other !== item) }, redraw),
      }, '\u00d7'));
    return row;
  }

  register({
    type: 'grocery',
    label: 'Grocery list',
    hint: 'Items with a shape',
    create: () => ({ cased: true, items: [{ shape: 'square', text: 'Milk' }, { shape: 'square', text: 'Eggs' }] }),

    // Lists without "cased" were always printed in capitals.
    migrate(el) {
      if (!el.cased) el.items.forEach(item => { item.text = item.text.toUpperCase(); });
      el.cased = true;
    },

    render(el, ctx, host) {
      for (const item of el.items) {
        const node = h('div', { class: 'el-text' });
        fillText(node, `${shapeOf(item).glyph} ${item.text}`, ctx);
        fitLine(node, ctx);
        host.append(node);
      }
      if (!el.items.length) host.append(h('span', { class: 'el-pill' }, 'Empty grocery list'));
    },

    edit(el, ctx, ui) {
      return [
        h('div', { class: 'grocery' }, ...el.items.map((item, index) => groceryRow(el, index, ui))),
        h('button', {
          type: 'button',
          onclick: () => {
            const last = el.items[el.items.length - 1];
            ui.update({ items: [...el.items, { shape: last ? last.shape : 'square', text: '' }] },
              { receipt: true, editor: true });
          },
        }, 'Add item'),
        el.items.some(item => shapeOf(item) === SHAPES.custom) && !ctx.custom ? missingNote() : null,
      ];
    },

    encode(el, ctx) {
      const lines = el.items.flatMap(item =>
        wrap(item.text, ctx.columns - 2).map((part, n) => `${n ? ' ' : shapeOf(item).glyph} ${part}`));
      return encodeLines(lines, ctx);
    },
  });

  register({
    type: 'custom',
    label: 'Custom character',
    hint: 'Draw a 6 \u00d7 8 character',
    create: () => ({ cols: [0x7e, 0x42, 0x42, 0x42, 0x7e, 0x00] }),

    render(el, ctx, host) {
      ctx.custom = el.cols;
      host.append(h('span', { class: 'el-pill' }, glyphImage(el.cols), ' Custom character defined'));
    },

    edit(el, ctx, ui) {
      return [
        glyphGrid(el, ui),
        h('div', { class: 'glyph-tools' }, ...GLYPH_TOOLS.map(([text, title, change]) =>
          h('button', {
            type: 'button', title, 'aria-label': title,
            onclick: () => ui.update({ cols: change(el.cols) }, { receipt: true, editor: true }),
          }, text))),
        h('p', { class: 'hint' },
          'The printer holds one custom character. This one applies to everything below it, ' +
          'until another Custom character element replaces it. Does not print by itself.'),
      ];
    },

    encode(el, ctx) {
      ctx.custom = el.cols;
      return [[0x95, ...el.cols]];
    },
  });

  // ---- Control code -------------------------------------------------------

  // 154 (bit mapped graphics) is left to the Image element.
  const CODES = [
    { code: 8, name: 'Line spacing off (rows join up)' },
    { code: 10, name: 'Line feed' },
    { code: 13, name: 'Carriage return' },
    { code: 15, name: 'Standard character mode' },
    { code: 16, name: 'Tab to column', param: 'column' },
    { code: 17, name: 'Upper/lower case set', apply: c => { c.lowercase = true; } },
    { code: 18, name: 'Reverse field on' },
    { code: 20, name: 'Back space' },
    { code: 21, name: '32 column, undocumented alternate', apply: c => { c.columns = 32; } },
    { code: 22, name: '40 column, undocumented alternate (garbled in testing)', apply: c => { c.columns = 40; } },
    { code: 129, name: '32 column, plus adjustment', apply: c => { c.columns = 32; } },
    { code: 130, name: '32 column, minus adjustment', apply: c => { c.columns = 32; } },
    { code: 131, name: '40 column, plus adjustment', apply: c => { c.columns = 40; } },
    { code: 132, name: '40 column, minus adjustment', apply: c => { c.columns = 40; } },
    { code: 141, name: 'Shift carriage return' },
    { code: 145, name: 'Upper case/graphics set', apply: c => { c.lowercase = false; } },
    { code: 146, name: 'Reverse field off' },
    { code: 149, name: 'Define custom character', param: 'bytes' },
    { code: 150, name: 'Print custom character' },
    { code: 151, name: '24 column', apply: c => { c.columns = 24; } },
    { code: 152, name: '32 column', apply: c => { c.columns = 32; } },
    { code: 153, name: '40 column', apply: c => { c.columns = 40; } },
    { code: 155, name: 'Double height for this line' },
  ];
  const codeDef = code => CODES.find(c => c.code === Number(code)) || CODES[0];

  function controlBytes(el) {
    const def = codeDef(el.code);
    if (def.param === 'column') {
      const col = Math.min(99, Math.max(0, Math.trunc(el.column) || 0));
      return [def.code, ...petscii(String(col).padStart(2, '0'), false)];
    }
    if (def.param === 'bytes') {
      const values = el.bytes.trim().split(/[\s,]+/).map(Number);
      if (values.length !== 6 || values.some(v => !Number.isInteger(v) || v < 0 || v > 255)) {
        throw new Error('Define custom character needs six numbers from 0 to 255');
      }
      return [def.code, ...values];
    }
    return [def.code];
  }

  register({
    type: 'control',
    label: 'Control code',
    hint: 'Mode, columns, tab',
    create: () => ({ code: 152, column: 4, bytes: '28 34 65 65 54 34' }),

    render(el, ctx, host) {
      const def = codeDef(el.code);
      def.apply?.(ctx);
      const extra = def.param === 'column' ? ` ${el.column}` : '';
      host.append(h('span', { class: 'el-pill' }, `CHR$(${def.code}) ${def.name}${extra}`));
    },

    edit(el, ctx, ui) {
      const def = codeDef(el.code);
      const nodes = [
        field('Code', h('select', {
          onchange: e => ui.update({ code: Number(e.target.value) }, { receipt: true, editor: true }),
        }, ...CODES.map(c => h('option', { value: c.code, selected: c.code === def.code }, `${c.code}  ${c.name}`)))),
      ];
      const quiet = { receipt: true, editor: false };
      if (def.param === 'column') {
        nodes.push(field('Column', h('input', {
          type: 'number', min: 0, max: 39, value: el.column,
          oninput: e => ui.update({ column: Number(e.target.value) }, quiet),
        })));
      }
      if (def.param === 'bytes') {
        nodes.push(field('Six column values, decimal, bit 0 = top row', h('input', {
          type: 'text', value: el.bytes,
          oninput: e => ui.update({ bytes: e.target.value }, quiet),
        })));
      }
      nodes.push(h('p', { class: 'hint' }, 'Does not print by itself. Shown on the receipt as a marker only.'));
      return nodes;
    },

    encode(el, ctx) {
      codeDef(el.code).apply?.(ctx);
      return [controlBytes(el)];
    },
  });

  // ---- Paper feed ---------------------------------------------------------

  register({
    type: 'feed',
    label: 'Paper feed',
    hint: 'Blank lines',
    create: () => ({ lines: 3 }),

    render(el, ctx, host) {
      const node = h('div', { class: 'el-feed' }, `feed × ${el.lines}`);
      node.style.height = `calc(var(--dot) * ${10 * el.lines})`;
      host.append(node);
    },

    edit(el, ctx, ui) {
      return [field('Blank lines', h('input', {
        type: 'number', min: 1, max: 40, value: el.lines,
        oninput: e => ui.update(
          { lines: Math.min(40, Math.max(1, Math.trunc(e.target.value) || 1)) },
          { receipt: true, editor: false }),
      }))];
    },

    encode: el => Array.from({ length: el.lines }, () => [0x0d]),
  });

  // ---- Image --------------------------------------------------------------

  const ROW_BYTES = DOTS / 8;

  // Returns one 18-byte row per dot line, bit 7 = leftmost dot.
  function rasterize(el) {
    const gray = Float32Array.from(fromBase64(el.gray));
    if (el.invert) for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
    const rows = [];
    for (let y = 0; y < el.height; y++) {
      const row = new Uint8Array(ROW_BYTES);
      for (let x = 0; x < DOTS; x++) {
        const i = y * DOTS + x;
        const dark = gray[i] < el.threshold;
        if (dark) row[x >> 3] |= 0x80 >> (x & 7);
        if (el.dither) {
          const err = gray[i] - (dark ? 0 : 255);
          if (x < DOTS - 1) gray[i + 1] += err * 7 / 16;
          if (x > 0) gray[i + DOTS - 1] += err * 3 / 16;
          gray[i + DOTS] += err * 5 / 16;
          if (x < DOTS - 1) gray[i + DOTS + 1] += err / 16;
        }
      }
      rows.push(row);
    }
    return rows;
  }

  async function loadGray(file) {
    const bitmap = await createImageBitmap(file);
    const height = Math.max(1, Math.min(1200, Math.round(bitmap.height * DOTS / bitmap.width)));
    const canvas = h('canvas', { width: DOTS, height });
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, DOTS, height);
    g.drawImage(bitmap, 0, 0, DOTS, height);
    const rgba = g.getImageData(0, 0, DOTS, height).data;
    const gray = new Uint8Array(DOTS * height);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    }
    return { gray: toBase64(gray), height };
  }

  register({
    type: 'image',
    label: 'Image',
    hint: '144 dot bitmap',
    create: () => ({ gray: '', height: 0, threshold: 128, dither: true, invert: false }),

    render(el, ctx, host) {
      const box = h('div', { class: 'el-image' });
      if (!el.gray) {
        box.append(h('div', { class: 'placeholder' }, 'No image chosen'));
      } else {
        const canvas = h('canvas', { width: DOTS, height: el.height });
        const g = canvas.getContext('2d');
        const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink');
        g.fillStyle = ink;
        rasterize(el).forEach((row, y) => {
          for (let x = 0; x < DOTS; x++) {
            if (row[x >> 3] & (0x80 >> (x & 7))) g.fillRect(x, y, 1, 1);
          }
        });
        box.append(canvas);
      }
      host.append(box);
    },

    edit(el, ctx, ui) {
      const quiet = { receipt: true, editor: false };
      return [
        field('Picture file', h('input', {
          type: 'file', accept: 'image/*',
          onchange: async e => {
            const file = e.target.files[0];
            if (file) ui.update(await loadGray(file), { receipt: true, editor: true });
          },
        })),
        field('Threshold', h('input', {
          type: 'range', min: 1, max: 255, value: el.threshold,
          oninput: e => ui.update({ threshold: Number(e.target.value) }, quiet),
        })),
        checkbox('Dither', el.dither, v => ui.update({ dither: v }, quiet)),
        checkbox('Invert', el.invert, v => ui.update({ invert: v }, quiet)),
        h('p', { class: 'hint' }, el.gray
          ? `${DOTS} × ${el.height} dots, sent as ${el.height} bit mapped lines.`
          : `Scaled to the full ${DOTS} dot width.`),
      ];
    },

    encode: el => (el.gray ? rasterize(el).map(row => [0x9a, ...row]) : []),
  });

  // ---- Raw bytes ----------------------------------------------------------

  function parseHex(text) {
    const tokens = text.trim().split(/[\s,]+/).filter(Boolean);
    return tokens.map(t => {
      if (!/^[0-9a-f]{1,2}$/i.test(t)) throw new Error(`Raw bytes: "${t}" is not a hex byte`);
      return parseInt(t, 16);
    });
  }

  register({
    type: 'raw',
    label: 'Raw bytes',
    hint: 'Hex, for experiments',
    create: () => ({ hex: '0E' }),

    render(el, ctx, host) {
      host.append(h('span', { class: 'el-pill' }, `RAW ${el.hex || '(empty)'}`));
    },

    edit(el, ctx, ui) {
      return [
        field('Hex bytes, separated by spaces', h('textarea', {
          rows: 3, value: el.hex,
          oninput: e => ui.update({ hex: e.target.value }, { receipt: true, editor: false }),
        })),
        h('p', { class: 'hint' }, `Sent exactly as written, up to ${MAX_FRAME} bytes. Add 0D to print the line.`),
      ];
    },

    encode: el => [parseHex(el.hex)],
  });
})();
