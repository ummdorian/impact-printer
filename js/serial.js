// Web Serial link to the bridge. Frame: <length> <bytes>; reply is one character.
ImpactPrinter.link = (() => {
  // The bridge waits up to 30 s per byte while the printer is busy.
  const REPLY_TIMEOUT_MS = 45000;

  let port = null;
  let reader = null;
  let writer = null;
  let inbox = [];
  let waiter = null;
  let onchange = () => {};

  const supported = 'serial' in navigator;

  function drop() {
    port = reader = writer = null;
    inbox = [];
    if (waiter) waiter.reject(new Error('Printer disconnected'));
    onchange();
  }

  async function pump() {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        inbox.push(...value);
        if (waiter && inbox.length) waiter.resolve(inbox.shift());
      }
    } catch (e) {
      // falls through to drop()
    }
    drop();
  }

  function readByte() {
    if (inbox.length) return Promise.resolve(inbox.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => waiter.reject(new Error('No reply from the bridge')), REPLY_TIMEOUT_MS);
      const settle = fn => value => {
        clearTimeout(timer);
        waiter = null;
        fn(value);
      };
      waiter = { resolve: settle(resolve), reject: settle(reject) };
    });
  }

  async function connect() {
    const chosen = await navigator.serial.requestPort();
    await chosen.open({ baudRate: 9600 });
    port = chosen;
    writer = port.writable.getWriter();
    reader = port.readable.getReader();
    pump();
    onchange();
  }

  async function disconnect() {
    if (!port) return;
    const [p, r, w] = [port, reader, writer];
    try { await r.cancel(); } catch (e) {}
    try { r.releaseLock(); } catch (e) {}
    try { w.releaseLock(); } catch (e) {}
    try { await p.close(); } catch (e) {}
  }

  async function sendFrame(bytes) {
    inbox = [];
    await writer.write(Uint8Array.of(bytes.length, ...bytes));
    return String.fromCharCode(await readByte());
  }

  return {
    supported,
    connect,
    disconnect,
    sendFrame,
    get connected() { return port !== null; },
    set onchange(fn) { onchange = fn; },
  };
})();
