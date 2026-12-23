/* Provider for pages on the same site as the LamportWallet web app (e.g. the DApp).
   Works when the web app (/wallet/) is open in another tab. */
(() => {
  if (window.lamportwalletWeb) return;
  const ch = new BroadcastChannel("lamportwallet-web");
  const listeners = {}, waiting = new Map();
  let seq = 0;
  const emit = (ev, d) => (listeners[ev] || []).slice().forEach((fn) => { try { fn(d); } catch (e) { console.error(e); } });
  ch.onmessage = (e) => {
    const m = e.data;
    if (m?.dir !== "to-dapp" || (m.origin && m.origin !== location.origin)) return;
    if (m.event) return emit(m.event, m.data);
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    clearTimeout(w.t);
    if (m.error) w.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
    else w.resolve(m.result);
  };
  function send(method, params, timeout) {
    return new Promise((resolve, reject) => {
      const id = `${Date.now()}-${++seq}`, w = { resolve, reject };
      if (timeout) w.t = setTimeout(() => { waiting.delete(id); reject(Object.assign(new Error("The LamportWallet web app is not open. Open /wallet/ in another tab and unlock it."), { code: 4900 })); }, timeout);
      waiting.set(id, w);
      ch.postMessage({ dir: "to-wallet", id, origin: location.origin, method, params: params || [] });
    });
  }
  window.lamportwalletWeb = {
    isLamportWallet: true,
    isWebApp: true,
    async request({ method, params } = {}) { await send("lw_ping", [], 1500); return send(method, params); },
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return this; },
    removeListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); return this; },
  };
})();
