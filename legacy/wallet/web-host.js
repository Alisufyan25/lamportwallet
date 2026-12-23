/* Web app host: the engine runs right here in the page.
   The DApp (same site) talks to it through a BroadcastChannel (see provider-web.js). */
(() => {
  const { Engine, webArea } = window.LWEngine;
  const ch = new BroadcastChannel("lamportwallet-web");
  const baseTitle = document.title;
  const engine = new Engine(webArea(localStorage, "lw:"), webArea(sessionStorage, "lws:"), {
    openApproval(id) {
      document.title = "Approve a request · LamportWallet";
      window.focus();
      window.LW_HOST.onApproval?.(id);
    },
    notify(origin, event, data) { ch.postMessage({ dir: "to-dapp", origin, event, data }); },
  });
  const UI_METHODS = new Set([
    "state", "create", "restore", "unlock", "lock", "revealPhrase", "exportKey", "reset", "setAutoLock",
    "addAccount", "importAccount", "rename", "select", "setNetwork", "addNetwork", "removeNetwork", "ping",
    "balance", "balances", "estimate", "send", "faucet", "history", "sites", "disconnect",
    "approvalInfo", "resolveApproval", "vaults", "vaultInfo", "startVaultCreate", "startVaultSend", "progress",
    "vaultDeposit", "vaultBackup", "vaultImport", "vaultRemove",
  ]);
  window.LW_HOST = {
    mode: "web",
    isTab: true,
    call: async (method, args) => {
      if (!UI_METHODS.has(method)) throw new Error("Unknown method");
      const r = await engine[method](...(args || []));
      if (method === "resolveApproval") document.title = baseTitle;
      return r;
    },
  };
  ch.onmessage = async (e) => {
    const m = e.data;
    if (m?.dir !== "to-wallet") return;
    if (m.method === "lw_ping") return ch.postMessage({ dir: "to-dapp", id: m.id, origin: m.origin, result: "pong" });
    try { ch.postMessage({ dir: "to-dapp", id: m.id, origin: m.origin, result: await engine.dapp(m.origin, m.method, m.params || []) }); }
    catch (err) { ch.postMessage({ dir: "to-dapp", id: m.id, origin: m.origin, error: { code: err.code || -32603, message: err.shortMessage || err.message } }); }
  };
})();
