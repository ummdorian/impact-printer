const ImpactPrinter = (() => {
  const DOTS = 144;
  // Must match MAX_FRAME in printer_bridge.ino.
  const MAX_FRAME = 120;

  // Stands for the printer's one custom character inside text.
  const CUSTOM_MARK = '\u25a3';

  const types = new Map();

  /**
   * Adds an element type. def = {
   *   type, label, hint,
   *   create()               -> initial properties
   *   render(el, ctx, host, ui) -> draw the preview into host; may change ctx
   *   edit(el, ctx, ui)      -> array of nodes for the right-hand panel
   *                             ui.update(patch, {receipt, editor}) saves
   *                             and redraws the named sides
   *   encode(el, ctx)        -> array of byte arrays; may change ctx
   *   migrate(el)            -> optional; upgrades an element saved by an older version
   * }
   * Each byte array is kept whole within one frame, so a code and its
   * parameters must share one. ctx is the printer state at that element.
   */
  function register(def) {
    types.set(def.type, def);
  }

  function newContext() {
    return { columns: 24, lowercase: false, custom: null };
  }

  function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children.filter(c => c != null));
    return node;
  }

  function field(label, control, inline = false) {
    const text = h('span', {}, label);
    return h('label', { class: inline ? 'field inline' : 'field' },
      ...(inline ? [control, text] : [text, control]));
  }

  // In the upper/lower set PETSCII puts lower case at 41-5A and upper at C1-DA.
  function petscii(text, lowercase) {
    const out = [];
    for (const ch of text) {
      const c = ch.charCodeAt(0);
      if (ch === CUSTOM_MARK) out.push(0x96);
      else if (c >= 0x61 && c <= 0x7a) out.push(c - 0x20);
      else if (c >= 0x41 && c <= 0x5a) out.push(lowercase ? c + 0x80 : c);
      else if (c >= 0x20 && c <= 0x5f) out.push(c);
      else out.push(0x3f);
    }
    return out;
  }

  function encode(elements) {
    const ctx = newContext();
    const chunks = [];
    for (const el of elements) {
      const def = types.get(el.type);
      if (!def) continue;
      for (const chunk of def.encode(el, ctx)) {
        if (chunk.length > MAX_FRAME) {
          throw new Error(`${def.label}: ${chunk.length} bytes will not fit in one frame`);
        }
        if (chunk.length) chunks.push(chunk);
      }
    }
    return chunks;
  }

  function pack(chunks) {
    const frames = [];
    let frame = [];
    for (const chunk of chunks) {
      if (frame.length + chunk.length > MAX_FRAME) {
        frames.push(frame);
        frame = [];
      }
      frame.push(...chunk);
    }
    if (frame.length) frames.push(frame);
    return frames;
  }

  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function fromBase64(text) {
    return Uint8Array.from(atob(text), c => c.charCodeAt(0));
  }

  return { DOTS, MAX_FRAME, CUSTOM_MARK, types, register, newContext, h, field, petscii, encode, pack, hex, toBase64, fromBase64 };
})();
