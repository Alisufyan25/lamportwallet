/* =========================================================
   LamportWallet engine
   One engine for both the Chrome extension (runs in the background
   service worker) and the web app (runs in the page).
   - Secrets (12-word phrase, imported keys, Lamport keys) are encrypted
     with your password: PBKDF2 (200,000 rounds) + AES-256-GCM.
   - Accounts follow MetaMask's path m/44'/60'/0'/0/i, so Ganache's
     12 words give the same accounts as Ganache.
   ========================================================= */
"use strict";
(function (root) {
  const E = root.ethers;
  const MERKLE = root.MERKLE;
  const ZERO = E.ZeroHash;
  const te = new TextEncoder(), td = new TextDecoder();
  const hex = (u8) => E.hexlify(u8);
  const unhex = (h) => E.getBytes(h);
  const now = () => Date.now();
  const lower = (a) => (a || "").toLowerCase();
  const err = (code, message) => Object.assign(new Error(message), { code });

  const DEFAULT_NETWORKS = [
    { chainId: 1337, name: "Ganache", rpc: "http://127.0.0.1:7545", local: true },
    { chainId: 31337, name: "Hardhat", rpc: "http://127.0.0.1:8545", local: true },
  ];
  const HD_PATH = (i) => `m/44'/60'/0'/0/${i}`;

  /* ---------------- password encryption ---------------- */
  async function deriveRaw(password, salt) {
    const base = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 200000, hash: "SHA-256" }, base, 256);
    return new Uint8Array(bits);
  }
  async function aes(raw) { return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); }
  async function encrypt(obj, raw) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(raw), te.encode(JSON.stringify(obj))));
    return { iv: hex(iv), ct: hex(ct) };
  }
  async function decrypt(box, raw) {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unhex(box.iv) }, await aes(raw), unhex(box.ct));
    return JSON.parse(td.decode(pt));
  }

  /* ---------------- Lamport + Merkle (same maths as the contract) ---------------- */
  function keyFromPriv(priv) {
    const pub = priv.map(([a, b]) => [E.keccak256(a), E.keccak256(b)]);
    return { priv, pub, pubKeyHash: E.keccak256(E.concat(pub.flat())) };
  }
  function genKey() {
    const priv = [];
    for (let i = 0; i < 256; i++) priv.push([hex(E.randomBytes(32)), hex(E.randomBytes(32))]);
    return keyFromPriv(priv);
  }
  function lamportSign(h, key) {
    const bits = BigInt(h), sig = [], otherHalf = [];
    for (let i = 0; i < 256; i++) {
      const bit = Number((bits >> BigInt(255 - i)) & 1n);
      sig.push(key.priv[i][bit]);
      otherHalf.push(key.pub[i][1 - bit]);
    }
    return { sig, otherHalf };
  }
  const leafHash = (i, pkh) => E.solidityPackedKeccak256(["bytes1", "uint256", "bytes32"], ["0x00", i, pkh]);
  const nodeHash = (l, r) => E.solidityPackedKeccak256(["bytes1", "bytes32", "bytes32"], ["0x01", l, r]);
  function buildTree(keys, depth) {
    const levels = [keys.map((k, i) => leafHash(i, k.pubKeyHash))];
    while (levels.at(-1).length > 1) {
      const b = levels.at(-1), up = [];
      for (let i = 0; i < b.length; i += 2) up.push(nodeHash(b[i], b[i + 1]));
      levels.push(up);
    }
    return { depth, keys, levels, root: levels.at(-1)[0] };
  }
  function proofFor(tree, index) {
    const p = [];
    let i = index;
    for (let l = 0; l < tree.depth; l++) { p.push(tree.levels[l][i ^ 1]); i >>= 1; }
    return p;
  }
  const pause = () => new Promise((r) => setTimeout(r, 0));
  async function makeTree(depth, onKey) {
    const keys = [];
    for (let i = 0; i < 2 ** depth; i++) { keys.push(genKey()); onKey?.(i + 1); await pause(); }
    return buildTree(keys, depth);
  }
  async function treeFromPrivs(privs, depth) {
    const keys = [];
    for (let i = 0; i < privs.length; i++) { keys.push(keyFromPriv(privs[i])); if (i % 4 === 3) await pause(); }
    return buildTree(keys, depth);
  }

  /* ---------------- the engine ---------------- */
  class Engine {
    /**
     * @param store   persistent storage {get,set,remove} (async)
     * @param session storage cleared when the browser closes {get,set,remove} (async)
     * @param hooks   { openApproval(), notify(origin, event, data) }
     */
    constructor(store, session, hooks = {}) {
      this.store = store;
      this.session = session;
      this.hooks = hooks;
      this.cache = { secrets: null, signers: {} };
      this.approvals = new Map();   // id -> {id, origin, kind, request, resolve, reject}
      this.tasks = new Map();       // long jobs (vault create/send) -> progress for the UI
      this.seq = 1;
    }

    /* ----- helpers ----- */
    async meta() {
      return (await this.store.get("meta")) || {
        accounts: [], selected: null, networks: DEFAULT_NETWORKS, chainId: 1337,
        sites: {}, autoLock: 30, hdCount: 0, vaults: {},
      };
    }
    async saveMeta(m) { await this.store.set("meta", m); }
    async network() { const m = await this.meta(); return m.networks.find((n) => n.chainId === m.chainId) || m.networks[0]; }
    async provider() {
      const n = await this.network();
      if (!this._prov || this._provKey !== n.rpc + n.chainId) {
        this._prov = new E.JsonRpcProvider(n.rpc, n.chainId, { staticNetwork: E.Network.from(n.chainId), cacheTimeout: -1 });
        this._provKey = n.rpc + n.chainId;
      }
      return this._prov;
    }
    async rawKey() {
      const s = await this.session.get("unlock");
      if (!s) return null;
      const m = await this.meta();
      if (m.autoLock && now() - s.at > m.autoLock * 60000) { await this.lock(); return null; }
      s.at = now();
      await this.session.set("unlock", s);
      return unhex(s.key);
    }
    async secrets() {
      if (this.cache.secrets) return this.cache.secrets;
      const raw = await this.rawKey();
      if (!raw) throw err(4100, "The wallet is locked.");
      const box = await this.store.get("vault");
      this.cache.secrets = await decrypt(box, raw);
      return this.cache.secrets;
    }
    async saveSecrets(sec) {
      const raw = await this.rawKey();
      const salt = (await this.store.get("vault")).salt;
      await this.store.set("vault", { salt, ...(await encrypt(sec, raw)) });
      this.cache.secrets = sec;
    }
    async signer(address) {
      address = lower(address || (await this.meta()).selected);
      const m = await this.meta();
      const acc = m.accounts.find((a) => lower(a.address) === address);
      if (!acc) throw err(4100, "Unknown account.");
      const prov = await this.provider();
      let w = this.cache.signers[address];
      if (!w) {
        const sec = await this.secrets();
        w = acc.kind === "hd"
          ? E.HDNodeWallet.fromPhrase(sec.phrase, undefined, HD_PATH(acc.index))
          : new E.Wallet(sec.imported[address]);
        this.cache.signers[address] = w;
      }
      return w.connect(prov);
    }
    async isUnlocked() { return !!(await this.rawKey()); }

    /* ----- status for the UI ----- */
    async state() {
      const m = await this.meta();
      const initialized = !!(await this.store.get("vault"));
      return {
        initialized, unlocked: initialized && (await this.isUnlocked()),
        accounts: m.accounts, selected: m.selected, chainId: m.chainId,
        network: m.networks.find((n) => n.chainId === m.chainId), networks: m.networks,
        sites: m.sites, autoLock: m.autoLock,
        pending: [...this.approvals.values()].map((a) => ({ id: a.id, origin: a.origin, kind: a.kind })),
      };
    }

    /* ----- create / restore / lock ----- */
    async create(password) {
      if (!password || password.length < 8) throw err(-1, "Use at least 8 characters for the password.");
      const phrase = E.Wallet.createRandom().mnemonic.phrase;
      await this._init(phrase, password);
      return { phrase };
    }
    async restore(phrase, password) {
      phrase = String(phrase).trim().toLowerCase().split(/\s+/).join(" ");
      if (!E.Mnemonic.isValidMnemonic(phrase)) throw err(-1, "That is not a valid 12-word phrase. Check the spelling and the order.");
      if (!password || password.length < 8) throw err(-1, "Use at least 8 characters for the password.");
      await this._init(phrase, password);
      return true;
    }
    async _init(phrase, password) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const raw = await deriveRaw(password, salt);
      await this.store.set("vault", { salt: hex(salt), ...(await encrypt({ phrase, imported: {}, lamport: {} }, raw)) });
      await this.session.set("unlock", { key: hex(raw), at: now() });
      const m = await this.meta();
      Object.assign(m, { accounts: [], selected: null, hdCount: 0, sites: {}, vaults: {} });
      await this.saveMeta(m);
      this.cache = { secrets: null, signers: {} };
      await this.addAccount();
    }
    async unlock(password) {
      const box = await this.store.get("vault");
      if (!box) throw err(-1, "No wallet yet.");
      const raw = await deriveRaw(password, unhex(box.salt));
      try { this.cache.secrets = await decrypt(box, raw); } catch { throw err(-1, "Wrong password."); }
      await this.session.set("unlock", { key: hex(raw), at: now() });
      await this._emitAccounts();
      return true;
    }
    async lock() {
      await this.session.remove("unlock");
      this.cache = { secrets: null, signers: {} };
      for (const a of this.approvals.values()) a.reject(err(4001, "The wallet was locked."));
      this.approvals.clear();
      await this._emitAccounts();
      return true;
    }
    async checkPassword(password) {
      const box = await this.store.get("vault");
      const raw = await deriveRaw(password, unhex(box.salt));
      try { return await decrypt(box, raw); } catch { throw err(-1, "Wrong password."); }
    }
    async revealPhrase(password) { return (await this.checkPassword(password)).phrase; }
    async exportKey(address, password) {
      const sec = await this.checkPassword(password);
      const m = await this.meta();
      const acc = m.accounts.find((a) => lower(a.address) === lower(address));
      if (!acc) throw err(-1, "Unknown account.");
      return acc.kind === "hd" ? E.HDNodeWallet.fromPhrase(sec.phrase, undefined, HD_PATH(acc.index)).privateKey : sec.imported[lower(address)];
    }
    async reset() {
      await this.lock();
      await this.store.remove("vault");
      await this.store.remove("meta");
      return true;
    }
    async setAutoLock(minutes) { const m = await this.meta(); m.autoLock = Number(minutes); await this.saveMeta(m); return true; }

    /* ----- accounts ----- */
    async addAccount(name) {
      const sec = await this.secrets();
      const m = await this.meta();
      const index = m.hdCount;
      const w = E.HDNodeWallet.fromPhrase(sec.phrase, undefined, HD_PATH(index));
      m.accounts.push({ address: w.address, name: name || `Account ${m.accounts.length + 1}`, kind: "hd", index });
      m.hdCount = index + 1;
      m.selected = w.address;
      await this.saveMeta(m);
      await this._emitAccounts();
      return w.address;
    }
    async importAccount(privateKey, name) {
      let w;
      try { w = new E.Wallet(privateKey.trim().startsWith("0x") ? privateKey.trim() : "0x" + privateKey.trim()); }
      catch { throw err(-1, "That is not a valid private key (64 hex characters)."); }
      const m = await this.meta();
      if (m.accounts.some((a) => lower(a.address) === lower(w.address))) throw err(-1, "This account is already in the wallet.");
      const sec = await this.secrets();
      sec.imported[lower(w.address)] = w.privateKey;
      await this.saveSecrets(sec);
      m.accounts.push({ address: w.address, name: name || `Imported ${m.accounts.filter((a) => a.kind === "imported").length + 1}`, kind: "imported" });
      m.selected = w.address;
      await this.saveMeta(m);
      await this._emitAccounts();
      return w.address;
    }
    async rename(address, name) {
      const m = await this.meta();
      const a = m.accounts.find((x) => lower(x.address) === lower(address));
      if (a && name) a.name = String(name).slice(0, 24);
      await this.saveMeta(m);
      return true;
    }
    async select(address) {
      const m = await this.meta();
      if (!m.accounts.some((a) => lower(a.address) === lower(address))) throw err(-1, "Unknown account.");
      m.selected = m.accounts.find((a) => lower(a.address) === lower(address)).address;
      await this.saveMeta(m);
      await this._emitAccounts();
      return true;
    }

    /* ----- networks ----- */
    async setNetwork(chainId) {
      const m = await this.meta();
      if (!m.networks.some((n) => n.chainId === Number(chainId))) throw err(4902, "Unknown network.");
      m.chainId = Number(chainId);
      await this.saveMeta(m);
      this._prov = null;
      this.hooks.notify?.(null, "chainChanged", "0x" + m.chainId.toString(16));
      return true;
    }
    async addNetwork({ name, rpc, chainId }) {
      if (!name || !rpc) throw err(-1, "Enter a name and an RPC address.");
      let real;
      try {
        const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }), signal: ctl.signal });
        clearTimeout(tm);
        real = Number((await r.json()).result);
        if (!real) throw 0;
      } catch { throw err(-1, "Could not reach that RPC address."); }
      if (chainId && Number(chainId) !== real) throw err(-1, `That network says its chain ID is ${real}, not ${chainId}.`);
      const m = await this.meta();
      if (m.networks.some((n) => n.chainId === real)) throw err(-1, `A network with chain ID ${real} is already added.`);
      m.networks.push({ chainId: real, name: String(name).slice(0, 24), rpc, local: /127\.0\.0\.1|localhost/.test(rpc) });
      await this.saveMeta(m);
      return real;
    }
    async removeNetwork(chainId) {
      const m = await this.meta();
      if (m.networks.length <= 1) throw err(-1, "Keep at least one network.");
      m.networks = m.networks.filter((n) => n.chainId !== Number(chainId));
      if (m.chainId === Number(chainId)) m.chainId = m.networks[0].chainId;
      await this.saveMeta(m);
      this._prov = null;
      return true;
    }
    async ping() {
      try { const p = await this.provider(); const b = await p.getBlockNumber(); return { ok: true, block: b }; }
      catch (e) { return { ok: false, error: e.shortMessage || e.message }; }
    }

    /* ----- balances, sending, history ----- */
    async balance(address) {
      const p = await this.provider();
      return (await p.getBalance(address || (await this.meta()).selected)).toString();
    }
    async balances() {
      const m = await this.meta(), p = await this.provider();
      const out = {};
      await Promise.all(m.accounts.map(async (a) => { try { out[a.address] = (await p.getBalance(a.address)).toString(); } catch { out[a.address] = null; } }));
      return out;
    }
    async estimate({ from, to, value, data }) {
      const p = await this.provider();
      from = from || (await this.meta()).selected;
      const tx = { from, to: to || undefined, value: value ? BigInt(value) : 0n, data: data || "0x" };
      const [gas, fee] = await Promise.all([p.estimateGas(tx), p.getFeeData()]);
      const price = fee.maxFeePerGas || fee.gasPrice || 0n;
      return { gasLimit: gas.toString(), gasPrice: price.toString(), fee: (gas * price).toString() };
    }
    async sendTx({ from, to, value, data, gas, origin, label }) {
      const w = await this.signer(from);
      const tx = await w.sendTransaction({
        to: to || undefined, value: value ? BigInt(value) : 0n, data: data || "0x",
        gasLimit: gas ? BigInt(gas) : undefined,
      });
      await this._record(w.address, {
        hash: tx.hash, from: w.address, to: to || null, value: (value ? BigInt(value) : 0n).toString(),
        time: now(), status: "pending", kind: label?.kind || (to ? (data && data !== "0x" ? "contract" : "send") : "deploy"),
        title: label?.title || null, origin: origin || null,
      });
      this._watch(tx.hash, w.address);
      return tx.hash;
    }
    async send({ to, valueEth }) {
      if (!E.isAddress(to)) throw err(-1, "That is not a valid address.");
      let v;
      try { v = E.parseEther(String(valueEth)); } catch { throw err(-1, "Check the amount."); }
      if (v <= 0n) throw err(-1, "Enter an amount above 0.");
      return this.sendTx({ to, value: v.toString() });
    }
    async faucet(amountEth = "10") {
      const n = await this.network();
      if (!n.local) throw err(-1, "Free test ETH is only for local test networks (Ganache, Hardhat).");
      const p = await this.provider(), to = (await this.meta()).selected;
      const accs = await p.send("eth_accounts", []);
      if (!accs.length) throw err(-1, "This network has no unlocked test account to give ETH.");
      const s = await p.getSigner(accs[0]);
      const tx = await s.sendTransaction({ to, value: E.parseEther(String(amountEth)) });
      await this._record(to, { hash: tx.hash, from: accs[0], to, value: E.parseEther(String(amountEth)).toString(), time: now(), status: "pending", kind: "receive", title: "Test ETH from the network" });
      this._watch(tx.hash, to);
      return tx.hash;
    }
    histKey(address, chainId) { return `hist:${chainId}:${lower(address)}`; }
    async _record(address, item) {
      const { chainId } = await this.meta();
      const k = this.histKey(address, chainId);
      const list = (await this.store.get(k)) || [];
      if (!list.some((x) => x.hash === item.hash)) list.unshift(item);
      await this.store.set(k, list.slice(0, 200));
    }
    async _update(address, hash, patch) {
      const { chainId } = await this.meta();
      const k = this.histKey(address, chainId);
      const list = (await this.store.get(k)) || [];
      const it = list.find((x) => x.hash === hash);
      if (it) Object.assign(it, patch);
      await this.store.set(k, list);
    }
    async _watch(hash, address) {
      try {
        const p = await this.provider();
        const rc = await p.waitForTransaction(hash, 1, 120000);
        await this._update(address, hash, rc ? { status: rc.status === 1 ? "done" : "failed", block: rc.blockNumber, gasUsed: rc.gasUsed.toString(), contract: rc.contractAddress || null } : { status: "unknown" });
      } catch { await this._update(address, hash, { status: "unknown" }); }
    }
    async history(address) {
      const m = await this.meta();
      address = address || m.selected;
      const n = await this.network();
      // local test chains: look for incoming payments in new blocks
      if (n.local) {
        try {
          const p = await this.provider();
          const last = (await this.store.get(`scan:${n.chainId}:${lower(address)}`)) ?? -1;
          const tip = await p.getBlockNumber();
          const from = Math.max(last + 1, tip - 400);
          for (let b = from; b <= tip; b++) {
            const blk = await p.getBlock(b, true);
            for (const tx of blk?.prefetchedTransactions || []) {
              if (lower(tx.to) === lower(address) && lower(tx.from) !== lower(address) && tx.value > 0n) {
                await this._record(address, { hash: tx.hash, from: tx.from, to: tx.to, value: tx.value.toString(), time: blk.timestamp * 1000, status: "done", block: b, kind: "receive" });
              }
            }
          }
          await this.store.set(`scan:${n.chainId}:${lower(address)}`, tip);
        } catch { /* network down: show what we have */ }
      }
      const list = (await this.store.get(this.histKey(address, n.chainId))) || [];
      return list.sort((a, b) => b.time - a.time);
    }

    /* ----- connected sites ----- */
    async sites() { return (await this.meta()).sites; }
    async disconnect(origin) {
      const m = await this.meta();
      delete m.sites[origin];
      await this.saveMeta(m);
      this.hooks.notify?.(origin, "accountsChanged", []);
      return true;
    }
    async _emitAccounts() {
      const m = await this.meta();
      const unlocked = await this.isUnlocked();
      for (const origin of Object.keys(m.sites)) this.hooks.notify?.(origin, "accountsChanged", unlocked ? await this._accountsFor(origin) : []);
    }
    async _accountsFor(origin) {
      const m = await this.meta();
      const allowed = (m.sites[origin]?.accounts || []).map(lower);
      if (!allowed.length || !(await this.isUnlocked())) return [];
      const sel = lower(m.selected);
      const list = m.accounts.filter((a) => allowed.includes(lower(a.address))).map((a) => a.address);
      return list.sort((a, b) => (lower(a) === sel ? -1 : lower(b) === sel ? 1 : 0));
    }

    /* ----- approvals (connect, send transaction, sign message) ----- */
    _ask(origin, kind, request) {
      return new Promise((resolve, reject) => {
        const id = String(this.seq++);
        this.approvals.set(id, { id, origin, kind, request, resolve, reject, at: now() });
        this.hooks.openApproval?.(id);
      });
    }
    async approvalInfo(id) {
      const a = id ? this.approvals.get(String(id)) : [...this.approvals.values()][0];
      if (!a) return null;
      const info = { id: a.id, origin: a.origin, kind: a.kind, request: a.request };
      if (a.kind === "tx") {
        const t = a.request;
        info.describe = this._describeTx(t);
        try { info.estimate = await this.estimate(t); } catch (e) { info.estimateError = e.shortMessage || e.message; }
        try { info.balance = await this.balance(t.from); } catch { /* ignore */ }
      }
      return info;
    }
    _describeTx(t) {
      const size = t.data && t.data !== "0x" ? (t.data.length - 2) / 2 : 0;
      if (!t.to) {
        if (MERKLE && t.data?.startsWith(MERKLE.bytecode.slice(0, 200))) return { title: "Create a quantum-safe wallet", detail: "Deploys a MerkleLamportWallet contract", size };
        return { title: "Create a contract", detail: `${size.toLocaleString()} bytes of code`, size };
      }
      if (size === 0) return { title: "Send ETH", detail: "", size };
      try {
        const iface = new E.Interface(MERKLE.abi);
        const p = iface.parseTransaction({ data: t.data });
        if (p?.name === "sendWithSignature") return { title: "Quantum-safe payment", detail: `Lamport signature, ${(size / 1024).toFixed(1)} KB of signature data`, size, args: { to: p.args[0], amount: p.args[1].toString() } };
        if (p) return { title: `Call ${p.name}`, detail: "", size };
      } catch { /* not our contract */ }
      return { title: "Contract interaction", detail: `${size.toLocaleString()} bytes of data`, size };
    }
    async resolveApproval(id, ok, extra = {}) {
      const a = this.approvals.get(String(id));
      if (!a) return false;
      this.approvals.delete(String(id));
      if (!ok) { a.reject(err(4001, "You rejected the request.")); return true; }
      try {
        if (a.kind === "connect") {
          const m = await this.meta();
          const accounts = extra.accounts?.length ? extra.accounts : [m.selected];
          m.sites[a.origin] = { accounts, at: now() };
          await this.saveMeta(m);
          a.resolve(await this._accountsFor(a.origin));
        } else if (a.kind === "tx") {
          const d = this._describeTx(a.request);
          a.resolve(await this.sendTx({ ...a.request, origin: a.origin, label: { title: d.title, kind: a.request.to ? "contract" : "deploy" } }));
        } else if (a.kind === "sign") {
          const w = await this.signer(a.request.address);
          const msg = a.request.message;
          a.resolve(await w.signMessage(E.isHexString(msg) ? E.getBytes(msg) : msg));
        } else if (a.kind === "addChain") {
          const id2 = await this.addNetwork(a.request);
          await this.setNetwork(id2);
          a.resolve(null);
        }
      } catch (e) { a.reject(err(e.code || -32603, e.shortMessage || e.message)); }
      return true;
    }
    rejectAll(origin) { for (const a of [...this.approvals.values()]) if (!origin || a.origin === origin) { this.approvals.delete(a.id); a.reject(err(4001, "You rejected the request.")); } }

    /* ----- requests from websites (EIP-1193) ----- */
    async dapp(origin, method, params = []) {
      const m = await this.meta();
      const accounts = await this._accountsFor(origin);
      switch (method) {
        case "eth_chainId": return "0x" + m.chainId.toString(16);
        case "net_version": return String(m.chainId);
        case "eth_accounts": return accounts;
        case "eth_requestAccounts":
          if (accounts.length) return accounts;
          if (!(await this.store.get("vault"))) throw err(4100, "Set up LamportWallet first: open it from the toolbar.");
          return this._ask(origin, "connect", {});
        case "wallet_requestPermissions":
          await this.dapp(origin, "eth_requestAccounts");
          return [{ parentCapability: "eth_accounts" }];
        case "wallet_getPermissions":
          return accounts.length ? [{ parentCapability: "eth_accounts" }] : [];
        case "wallet_revokePermissions": await this.disconnect(origin); return null;
        case "eth_sendTransaction": {
          const t = params[0] || {};
          if (!accounts.length) throw err(4100, "Connect this site to LamportWallet first.");
          const from = t.from || accounts[0];
          if (!accounts.map(lower).includes(lower(from))) throw err(4100, "That account is not connected to this site.");
          return this._ask(origin, "tx", { from, to: t.to || null, value: t.value ? BigInt(t.value).toString() : "0", data: t.data || t.input || "0x", gas: t.gas || t.gasLimit || null });
        }
        case "personal_sign": {
          if (!accounts.length) throw err(4100, "Connect this site to LamportWallet first.");
          const [message, address] = E.isAddress(params[0]) ? [params[1], params[0]] : params;
          return this._ask(origin, "sign", { message, address: address || accounts[0] });
        }
        case "wallet_switchEthereumChain": {
          const id = Number(params[0]?.chainId);
          if (!m.networks.some((n) => n.chainId === id)) throw err(4902, "LamportWallet does not know this network. Add it first.");
          await this.setNetwork(id);
          return null;
        }
        case "wallet_addEthereumChain": {
          const p = params[0] || {};
          return this._ask(origin, "addChain", { name: p.chainName, rpc: p.rpcUrls?.[0], chainId: Number(p.chainId) });
        }
        case "eth_sign": case "eth_signTransaction": case "eth_signTypedData": case "eth_signTypedData_v3": case "eth_signTypedData_v4":
          throw err(4200, `LamportWallet does not support ${method}.`);
        default: {
          // read-only calls go straight to the network
          const p = await this.provider();
          return p.send(method, params);
        }
      }
    }

    /* ----- quantum-safe vaults (MerkleLamportWallet contracts) ----- */
    async vaults() {
      const m = await this.meta();
      return (m.vaults[m.chainId] || []);
    }
    async _vaultKeys(addr) {
      const sec = await this.secrets();
      const { chainId } = await this.meta();
      return sec.lamport?.[`${chainId}:${lower(addr)}`] || null;
    }
    async _saveVaultKeys(addr, rec) {
      const sec = await this.secrets();
      const { chainId } = await this.meta();
      sec.lamport = sec.lamport || {};
      sec.lamport[`${chainId}:${lower(addr)}`] = rec;
      await this.saveSecrets(sec);
    }
    async vaultInfo(addr) {
      const p = await this.provider();
      const c = new E.Contract(addr, MERKLE.abi, p);
      const [bal, root, depth, keyIndex, nonce] = await Promise.all([p.getBalance(addr), c.root(), c.depth(), c.keyIndex(), c.nonce()]);
      const total = 2 ** Number(depth);
      let haveKeys = false;
      const rec = await this._vaultKeys(addr);
      if (rec) {
        const t = await treeFromPrivs(rec.privs, rec.depth);
        haveKeys = t.root === root;
        if (!haveKeys && rec.pending) {
          const pt = await treeFromPrivs(rec.pending, rec.depth);
          if (pt.root === root) { await this._saveVaultKeys(addr, { depth: rec.depth, privs: rec.pending, pending: null }); haveKeys = true; }
        }
      }
      return { address: addr, balance: bal.toString(), root, depth: Number(depth), keyIndex: Number(keyIndex), nonce: Number(nonce), total, left: total - Number(keyIndex), haveKeys };
    }
    task(kind) {
      const id = `${kind}-${this.seq++}`;
      const t = { id, kind, step: 0, label: "", done: false, error: null, result: null, n: 0, of: 0 };
      this.tasks.set(id, t);
      return t;
    }
    progress(id) { const t = this.tasks.get(id); return t ? { ...t } : null; }
    startVaultCreate(depth, depositEth, name) {
      const t = this.task("create");
      (async () => {
        try {
          depth = Number(depth);
          const value = E.parseEther(String(depositEth || "0"));
          t.step = 1; t.of = 2 ** depth; t.label = "Making single-use keys";
          const tree = await makeTree(depth, (k) => { t.n = k; });
          t.step = 2; t.label = "Building the key tree"; await new Promise((r) => setTimeout(r, 500));
          t.step = 3; t.label = "Saving the master fingerprint on the blockchain";
          const w = await this.signer();
          const f = new E.ContractFactory(MERKLE.abi, MERKLE.bytecode, w);
          const c = await f.deploy(tree.root, depth, { value });
          const dtx = c.deploymentTransaction();
          const addr = await c.getAddress();
          await this._saveVaultKeys(addr, { depth, privs: tree.keys.map((k) => k.priv), pending: null });
          await this._record(w.address, { hash: dtx.hash, from: w.address, to: null, value: value.toString(), time: now(), status: "pending", kind: "deploy", title: "Created a quantum vault" });
          const rc = await dtx.wait();
          await this._update(w.address, dtx.hash, { status: "done", block: rc.blockNumber, gasUsed: rc.gasUsed.toString(), contract: addr });
          const m = await this.meta();
          m.vaults[m.chainId] = [...(m.vaults[m.chainId] || []), { address: addr, name: name || `Vault ${(m.vaults[m.chainId] || []).length + 1}`, created: now() }];
          await this.saveMeta(m);
          t.step = 4; t.label = "Ready"; t.result = { address: addr, block: rc.blockNumber, root: tree.root };
        } catch (e) { t.error = e.shortMessage || e.message; }
        t.done = true;
      })();
      return t.id;
    }
    startVaultSend(addr, to, amountEth) {
      const t = this.task("vsend");
      (async () => {
        try {
          if (!E.isAddress(to)) throw new Error("That is not a valid address.");
          const amount = E.parseEther(String(amountEth));
          const info = await this.vaultInfo(addr);
          if (!info.haveKeys) throw new Error("This wallet doesn’t have the keys for this vault. Import its key backup first.");
          if (amount <= 0n || amount > BigInt(info.balance)) throw new Error("The vault doesn’t have that much ETH.");
          const rec = await this._vaultKeys(addr);
          const tree = await treeFromPrivs(rec.privs, rec.depth);
          const idx = info.keyIndex, isLast = idx === info.total - 1;
          let nextTree = null, newRoot = ZERO;
          t.step = 1; t.label = `Signing with single-use key #${idx}`; t.keyIndex = idx;
          if (isLast) {
            t.label = "Last key: making a fresh key set";
            nextTree = await makeTree(info.depth);
            newRoot = nextTree.root;
            await this._saveVaultKeys(addr, { depth: info.depth, privs: rec.privs, pending: nextTree.keys.map((k) => k.priv) });
          }
          const w = await this.signer();
          const c = new E.Contract(addr, MERKLE.abi, w);
          const h = await c.messageHash(to, amount, newRoot);
          const { sig, otherHalf } = lamportSign(h, tree.keys[idx]);
          t.hash = h;
          await new Promise((r) => setTimeout(r, 400));
          t.step = 2; t.label = `Adding the Merkle proof (${info.depth} partner codes)`;
          const proof = proofFor(tree, idx);
          await new Promise((r) => setTimeout(r, 400));
          t.step = 3; t.label = "The blockchain checks the signature and the proof";
          const tx = await c.sendWithSignature(to, amount, newRoot, sig, otherHalf, proof);
          await this._record(w.address, { hash: tx.hash, from: w.address, to: addr, value: "0", time: now(), status: "pending", kind: "vault", title: `Vault paid ${E.formatEther(amount)} ETH (key #${idx})` });
          const rc = await tx.wait();
          await this._update(w.address, tx.hash, { status: "done", block: rc.blockNumber, gasUsed: rc.gasUsed.toString() });
          if (nextTree) await this._saveVaultKeys(addr, { depth: info.depth, privs: nextTree.keys.map((k) => k.priv), pending: null });
          t.step = 4; t.label = "Paid"; t.result = { block: rc.blockNumber, gas: rc.gasUsed.toString(), keyIndex: idx, switched: !!nextTree };
        } catch (e) { t.error = (e.reason || e.shortMessage || e.message || String(e)).replace(/^execution reverted:?\s*/i, ""); }
        t.done = true;
      })();
      return t.id;
    }
    async vaultDeposit(addr, amountEth) {
      return this.sendTx({ to: addr, value: E.parseEther(String(amountEth)).toString(), label: { kind: "send", title: "Added money to a vault" } });
    }
    async vaultBackup(addr) {
      const rec = await this._vaultKeys(addr);
      if (!rec) throw err(-1, "No keys for this vault in the wallet.");
      const { chainId } = await this.meta();
      return { format: "lamportwallet-merkle-backup", version: 1, wallet: addr, chainId: String(chainId), ...rec };
    }
    async vaultImport(addr, data, name) {
      if (!E.isAddress(addr)) throw err(-1, "That is not a valid vault address.");
      const p = await this.provider();
      const c = new E.Contract(addr, MERKLE.abi, p);
      let root;
      try { root = await c.root(); await c.depth(); } catch { throw err(-1, "There is no quantum vault at this address on this network."); }
      if (data) {
        let privs, depth, pending = null;
        if (Array.isArray(data.privs)) { privs = data.privs; depth = data.depth; pending = data.pending || null; }
        else if (Array.isArray(data.keys)) { privs = data.keys.map((k) => k.priv); depth = data.depth; }
        if (!privs) throw err(-1, "This file has no key tree in it.");
        const t = await treeFromPrivs(privs, depth);
        const pt = pending ? await treeFromPrivs(pending, depth) : null;
        if (t.root === root) await this._saveVaultKeys(addr, { depth, privs, pending: null });
        else if (pt && pt.root === root) await this._saveVaultKeys(addr, { depth, privs: pending, pending: null });
        else throw err(-1, "These keys are not this vault’s current keys.");
      }
      const m = await this.meta();
      const list = m.vaults[m.chainId] || [];
      if (!list.some((v) => lower(v.address) === lower(addr))) list.push({ address: E.getAddress(addr), name: name || `Vault ${list.length + 1}`, created: now() });
      m.vaults[m.chainId] = list;
      await this.saveMeta(m);
      return true;
    }
    async vaultRemove(addr) {
      const m = await this.meta();
      m.vaults[m.chainId] = (m.vaults[m.chainId] || []).filter((v) => lower(v.address) !== lower(addr));
      await this.saveMeta(m);
      return true;
    }
  }

  /* ---------------- storage adapters ---------------- */
  const chromeArea = (area) => ({
    get: async (k) => (await area.get(k))[k],
    set: (k, v) => area.set({ [k]: v }),
    remove: (k) => area.remove(k),
  });
  const webArea = (ls, prefix) => ({
    get: async (k) => { const v = ls.getItem(prefix + k); return v == null ? undefined : JSON.parse(v); },
    set: async (k, v) => ls.setItem(prefix + k, JSON.stringify(v)),
    remove: async (k) => ls.removeItem(prefix + k),
  });

  root.LWEngine = { Engine, chromeArea, webArea, DEFAULT_NETWORKS };
})(typeof self !== "undefined" ? self : window);
