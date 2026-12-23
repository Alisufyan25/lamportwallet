/* LamportWallet: bridge between the web page (inpage.js) and the extension (background.js). */
(() => {
  let port = null;
  const pending = new Set();
  const toPage = (m) => window.postMessage({ target: "lw-inpage", ...m }, location.origin);
  function getPort() {
    if (port) return port;
    port = chrome.runtime.connect({ name: "lw-page" });
    port.onMessage.addListener((m) => { if (m.id != null) pending.delete(m.id); toPage(m); });
    port.onDisconnect.addListener(() => {
      port = null;
      for (const id of pending) toPage({ id, error: { code: 4900, message: "LamportWallet restarted. Please try again." } });
      pending.clear();
    });
    return port;
  }
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.target !== "lw-content") return;
    pending.add(e.data.id);
    try { getPort().postMessage({ id: e.data.id, method: e.data.method, params: e.data.params }); }
    catch { port = null; getPort().postMessage({ id: e.data.id, method: e.data.method, params: e.data.params }); }
  });
  getPort(); // listen for accountsChanged / chainChanged
})();
