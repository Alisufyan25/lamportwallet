/* LamportWallet extension: background service worker.
   Runs the wallet engine, answers the popup, and handles requests from websites. */
importScripts("ethers.umd.min.js", "contracts.js", "engine.js");
const { Engine, chromeArea } = self.LWEngine;

const pagePorts = new Set();        // { port, origin }
let approvalWindowId = null;

const engine = new Engine(chromeArea(chrome.storage.local), chromeArea(chrome.storage.session), {
  async openApproval(id) {
    if (approvalWindowId != null) {
      try { await chrome.windows.update(approvalWindowId, { focused: true }); return; } catch { approvalWindowId = null; }
    }
    const win = await chrome.windows.create({ url: chrome.runtime.getURL(`popup.html#approval=${id}`), type: "popup", width: 380, height: 660, focused: true });
    approvalWindowId = win.id;
  },
  notify(origin, event, data) {
    for (const p of pagePorts) if (!origin || p.origin === origin) { try { p.port.postMessage({ event, data }); } catch { /* closed tab */ } }
  },
});

chrome.windows.onRemoved.addListener((id) => {
  if (id === approvalWindowId) { approvalWindowId = null; engine.rejectAll(); }
});

// Methods the popup may call (never reachable from websites)
const UI_METHODS = new Set([
  "state", "create", "restore", "unlock", "lock", "revealPhrase", "exportKey", "reset", "setAutoLock",
  "addAccount", "importAccount", "rename", "select", "setNetwork", "addNetwork", "removeNetwork", "ping",
  "balance", "balances", "estimate", "send", "faucet", "history", "sites", "disconnect",
  "approvalInfo", "resolveApproval", "vaults", "vaultInfo", "startVaultCreate", "startVaultSend", "progress",
  "vaultDeposit", "vaultBackup", "vaultImport", "vaultRemove",
]);
const EXT_ORIGIN = chrome.runtime.getURL("");

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg?.ui || !sender.url?.startsWith(EXT_ORIGIN)) return false;   // only our own pages
  if (!UI_METHODS.has(msg.method)) { sendResponse({ ok: false, e: "Unknown method" }); return false; }
  Promise.resolve()
    .then(() => engine[msg.method](...(msg.args || [])))
    .then((r) => sendResponse({ ok: true, r }), (e) => sendResponse({ ok: false, e: e.shortMessage || e.message, code: e.code }));
  return true;
});

// Websites talk to us through content.js
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "lw-page" || !port.sender?.url) return;
  const origin = new URL(port.sender.url).origin;
  const entry = { port, origin };
  pagePorts.add(entry);
  port.onDisconnect.addListener(() => pagePorts.delete(entry));
  port.onMessage.addListener(async (m) => {
    try {
      const result = await engine.dapp(origin, m.method, m.params || []);
      port.postMessage({ id: m.id, result });
    } catch (e) {
      port.postMessage({ id: m.id, error: { code: e.code || -32603, message: e.shortMessage || e.message } });
    }
  });
});
