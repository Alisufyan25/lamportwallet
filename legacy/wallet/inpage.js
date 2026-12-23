/* LamportWallet provider for web pages (EIP-1193 + EIP-6963).
   Pages use window.lamportwallet (and window.ethereum when no other wallet is installed). */
(() => {
  if (window.lamportwallet) return;
  const listeners = {};
  const waiting = new Map();
  let seq = 0;
  const emit = (ev, data) => (listeners[ev] || []).slice().forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.target !== "lw-inpage") return;
    const m = e.data;
    if (m.event) {
      if (m.event === "chainChanged") provider.chainId = m.data;
      if (m.event === "accountsChanged") provider.selectedAddress = m.data[0] || null;
      emit(m.event, m.data);
      return;
    }
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
    else w.resolve(m.result);
  });
  const provider = {
    isLamportWallet: true,
    isMetaMask: false,
    chainId: null,
    selectedAddress: null,
    request({ method, params } = {}) {
      return new Promise((resolve, reject) => {
        const id = `lw${++seq}`;
        waiting.set(id, { resolve, reject });
        window.postMessage({ target: "lw-content", id, method, params: params || [] }, location.origin);
      }).then((r) => {
        if (method === "eth_chainId") provider.chainId = r;
        if ((method === "eth_requestAccounts" || method === "eth_accounts") && Array.isArray(r)) provider.selectedAddress = r[0] || null;
        return r;
      });
    },
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return provider; },
    once(ev, fn) { const w = (d) => { provider.removeListener(ev, w); fn(d); }; return provider.on(ev, w); },
    removeListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); return provider; },
    off(ev, fn) { return provider.removeListener(ev, fn); },
    enable() { return provider.request({ method: "eth_requestAccounts" }); },
    isConnected() { return true; },
  };
  window.lamportwallet = provider;
  if (!window.ethereum) window.ethereum = provider;

  // EIP-6963: let pages discover LamportWallet next to other wallets
  const icon = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0B2545"/><path d="M16 7v6M16 13l-7 6M16 13l7 6M9 19l-3 6M9 19l3 6M23 19l-3 6M23 19l3 6" stroke="#F2A93B" stroke-width="2" fill="none" stroke-linecap="round"/></svg>');
  const info = Object.freeze({ uuid: crypto.randomUUID(), name: "LamportWallet", icon, rdns: "io.codvex.lamportwallet" });
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
  provider.request({ method: "eth_chainId" }).then((c) => emit("connect", { chainId: c })).catch(() => {});
})();
