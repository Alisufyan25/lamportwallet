/* =========================================================
   LamportWallet DApp (version 2: Merkle tree of single-use keys)
   All Lamport keys are made and kept in this browser.
   The connected account (Ganache / MetaMask) only carries payments and pays the fee.
   ========================================================= */
"use strict";
(() => {
  const E = window.ethers;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ZERO = E.ZeroHash;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));
  const tick = () => new Promise((r) => setTimeout(r, 0));

  const state = {
    provider: null, signer: null, account: null, chainId: null, mode: null, accounts: [],
    wallet: null, addr: null, depth: 0, root: null, keyIndex: 0, nonce: 0n, balance: 0n,
    tree: null,     // the key tree whose master fingerprint is on chain (null if this browser lacks the keys)
    last: null,     // the last payment we signed: reused by "Try to hack it"
    shownBalance: 0,
  };

  /* ---------------- helpers ---------------- */
  const short = (h, a = 6, b = 4) => (h ? `${h.slice(0, a + 2)}…${h.slice(-b)}` : "");
  const fmtEth = (wei) => Number(E.formatEther(wei)).toLocaleString(undefined, { maximumFractionDigits: 4 });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function why(e) {
    const m = e?.reason || e?.revert?.args?.[0] || e?.info?.error?.data?.message || e?.info?.error?.message || e?.shortMessage || e?.message || String(e);
    return String(m).replace(/^execution reverted:?\s*/i, "").replace(/^VM Exception while processing transaction: reverted with reason string '(.*)'$/, "$1");
  }
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  };
  const memKeys = {};

  function toast(kind, title, detail = "", ms = 4500) {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.innerHTML = `<i></i><div><b></b><small></small></div>`;
    el.querySelector("b").textContent = title;
    el.querySelector("small").textContent = detail;
    $("#toasts").appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, ms);
  }
  const tip = $("#tooltip");
  function showTip(html, x, y) { tip.innerHTML = html; tip.hidden = false; tip.style.left = Math.min(x + 14, innerWidth - 300) + "px"; tip.style.top = y + 14 + "px"; }
  function hideTip() { tip.hidden = true; }
  function busy(btn, on) { btn.classList.toggle("busy", on); btn.disabled = on; }

  /* ---------------- glossary pop-ups (plain-language help) ---------------- */
  const GLOSS = {
    ecdsa: ["ECDSA (today’s lock)", "The math lock that Bitcoin and Ethereum wallets use today. A strong quantum computer could break it and spend your money.", "Elliptic Curve Digital Signature Algorithm"],
    quantum: ["Quantum computer", "A new kind of computer that can solve some math problems, like the one behind ECDSA, far faster than normal computers.", "Shor’s algorithm breaks ECDSA and RSA"],
    hashing: ["Hashing", "Turning any data into a short fixed code, like a fingerprint. You can’t work backwards from the code, even with a quantum computer.", "keccak256, 32 bytes"],
    onekey: ["Single-use key", "256 pairs of secrets. Signing shows one secret from each pair, so a key may sign only one payment. Then it is used up.", "Lamport one-time signature"],
    root: ["Master fingerprint", "One short code made by hashing all your keys together in a tree. The blockchain stores only this, and it stands for every key.", "Merkle root, 32 bytes"],
    signature: ["Signature", "The secrets your key shows for this exact payment. If anyone changes the receiver or amount, the signature stops matching.", "Lamport signature: 256 revealed secrets"],
    proof: ["Proof", "A few codes showing that your key is one of the keys under your master fingerprint.", "Merkle proof: one sibling hash per tree level"],
    fee: ["Network fee", "The small cost the blockchain charges to run a payment. It is paid by the connected Ganache or MetaMask account.", "Gas"],
    burned: ["Used up", "A key that has already signed a payment. The wallet will never accept it again.", "Key index has moved past it"],
  };
  const pop = $("#pop");
  function openPop(t) {
    const g = GLOSS[t.dataset.term];
    if (!g) return;
    $("#popTitle").textContent = g[0];
    $("#popText").textContent = g[1];
    $("#popTech").textContent = "Technical name: " + g[2];
    pop.hidden = false;
    const r = t.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12));
    let top = r.bottom + 12;
    if (top + h > innerHeight - 8) top = r.top - h - 12;
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    pop.style.setProperty("--ax", Math.max(12, Math.min(r.left + r.width / 2 - left - 6, w - 24)) + "px");
  }
  const closePop = () => (pop.hidden = true);

  /* ---------------- Lamport + Merkle (same maths as scripts/lamport.js and scripts/merkle.js) ---------------- */
  function genKey() {
    const priv = [];
    for (let i = 0; i < 256; i++) priv.push([E.hexlify(E.randomBytes(32)), E.hexlify(E.randomBytes(32))]);
    return keyFromPriv(priv);
  }
  function keyFromPriv(priv) {
    const pub = priv.map(([a, b]) => [E.keccak256(a), E.keccak256(b)]);
    return { priv, pub, pubKeyHash: E.keccak256(E.concat(pub.flat())) };
  }
  function sign(msgHash, key) {
    const bits = BigInt(msgHash), sig = [], otherHalf = [], pattern = [];
    for (let i = 0; i < 256; i++) {
      const bit = Number((bits >> BigInt(255 - i)) & 1n);
      sig.push(key.priv[i][bit]);
      otherHalf.push(key.pub[i][1 - bit]);
      pattern.push(bit);
    }
    return { sig, otherHalf, pattern };
  }
  const leafHash = (i, pkh) => E.solidityPackedKeccak256(["bytes1", "uint256", "bytes32"], ["0x00", i, pkh]);
  const nodeHash = (l, r) => E.solidityPackedKeccak256(["bytes1", "bytes32", "bytes32"], ["0x01", l, r]);
  function buildTree(keys, depth) {
    const levels = [keys.map((k, i) => leafHash(i, k.pubKeyHash))];
    while (levels.at(-1).length > 1) {
      const below = levels.at(-1), up = [];
      for (let i = 0; i < below.length; i += 2) up.push(nodeHash(below[i], below[i + 1]));
      levels.push(up);
    }
    return { depth, keys, levels, root: levels.at(-1)[0] };
  }
  async function makeTree(depth, onKey) {
    const n = 2 ** depth, keys = [];
    for (let i = 0; i < n; i++) {
      keys.push(genKey());
      onKey?.(i + 1, n);
      await tick();
    }
    return buildTree(keys, depth);
  }
  async function treeFromPrivs(privs, depth) {
    const keys = [];
    for (let i = 0; i < privs.length; i++) { keys.push(keyFromPriv(privs[i])); if (i % 4 === 3) await tick(); }
    return buildTree(keys, depth);
  }
  function proofFor(tree, index) {
    const proof = [];
    let i = index;
    for (let l = 0; l < tree.depth; l++) { proof.push(tree.levels[l][i ^ 1]); i >>= 1; }
    return proof;
  }

  // What the smart contract computes, done here too so the screen can show the real values
  const bitsOf = (h) => { const b = BigInt(h); return Array.from({ length: 256 }, (_, i) => Number((b >> BigInt(255 - i)) & 1n)); };
  function msgHashLocal(nonce, to, amount, newRoot) {
    return E.solidityPackedKeccak256(["address", "uint256", "uint256", "address", "uint256", "bytes32"], [state.addr, state.chainId, nonce, to, amount, newRoot]);
  }
  function contractView({ nonce, to, amount, newRoot, sig, otherHalf, proof, keyIndex }) {
    const h = msgHashLocal(nonce, to, amount, newRoot), bits = bitsOf(h), pub = [];
    for (let i = 0; i < 256; i++) {
      const revealed = E.keccak256(sig[i]);
      pub.push(...(bits[i] === 0 ? [revealed, otherHalf[i]] : [otherHalf[i], revealed]));
    }
    const pkh = E.keccak256(E.concat(pub));
    const path = [leafHash(keyIndex, pkh)];
    for (let j = 0; j < proof.length; j++) {
      const n = path[j];
      path.push(((keyIndex >> j) & 1) === 0 ? nodeHash(n, proof[j]) : nodeHash(proof[j], n));
    }
    return { h, bits, pkh, path, rootCalc: path.at(-1) };
  }

  /* ---------------- key storage in the browser ---------------- */
  const keyName = (addr) => "lw2:keys:" + addr.toLowerCase();
  function saveKeys(addr, tree, pending) {
    const rec = { depth: tree.depth, privs: tree.keys.map((k) => k.priv), pending: pending ? pending.keys.map((k) => k.priv) : null };
    memKeys[addr.toLowerCase()] = rec;
    if (!store.set(keyName(addr), rec)) toast("err", "Keys not saved in this browser", "Storage is full or blocked. Download a key backup now.");
  }
  function loadKeyRecord(addr) { return store.get(keyName(addr)) || memKeys[addr.toLowerCase()] || null; }

  /* ---------------- connection ---------------- */
  async function connect(mode, quiet = false) {
    try {
      if (mode === "mm" || mode === "lw") {
        // "lw" = our own LamportWallet: the Chrome extension if installed, otherwise the web app in another tab
        const eth = mode === "lw" ? (window.lamportwallet || window.lamportwalletWeb) : window.ethereum;
        if (!eth) throw new Error(mode === "lw" ? "LamportWallet is not available. Install the extension or open /wallet/ in another tab." : "MetaMask is not installed in this browser.");
        state.provider = new E.BrowserProvider(eth, undefined, { cacheTimeout: -1 });
        if (quiet) { const acc = await state.provider.send("eth_accounts", []); if (!acc.length) return false; }
        else await state.provider.send("eth_requestAccounts", []);
        state.signer = await state.provider.getSigner();
        state.accounts = [];
        eth.on?.("accountsChanged", () => location.reload());
        eth.on?.("chainChanged", () => location.reload());
      } else {
        state.provider = new E.JsonRpcProvider($("#rpc").value.trim(), undefined, { cacheTimeout: -1 });
        state.signer = await state.provider.getSigner(0);
        state.accounts = (await state.provider.listAccounts()).map((s) => s.address);
      }
      state.mode = mode;
      state.account = await state.signer.getAddress();
      state.chainId = (await state.provider.getNetwork()).chainId;
      store.set("lw2:conn", { mode, rpc: $("#rpc").value.trim() });
      onConnected();
      if (!quiet) toast("ok", "Connected", `Network ${state.chainId}, account ${short(state.account)}`);
      return true;
    } catch (e) {
      state.provider = state.signer = null;
      if (!quiet) toast("err", "Could not connect", mode === "rpc" ? `Is Ganache open on ${$("#rpc").value}? (${why(e)})` : why(e));
      return false;
    }
  }
  async function onConnected() {
    $("#netChip").classList.add("on");
    $("#netText").textContent = `Network ${state.chainId}, ${short(state.account, 4, 4)}`;
    $("#btnConnect").textContent = "Change";
    $(".is-done-when-connected").classList.add("done");
    $("#btnCreate").disabled = false;
    $("#btnOpen").disabled = false;
    $("#createHint").textContent = "Your secret keys are made in this browser. Only the master fingerprint goes on the blockchain.";
    renderPickAccounts();
    const lastAddr = store.get("lw2:last:" + state.chainId);
    if (lastAddr && !state.wallet) await openWallet(lastAddr, null, true);
  }

  /* ---------------- open / create wallet ---------------- */
  async function openWallet(addr, file, quiet = false) {
    try {
      if (!E.isAddress(addr)) throw new Error("That is not a valid wallet address.");
      addr = E.getAddress(addr);
      if ((await state.provider.getCode(addr)) === "0x") throw new Error("There is no wallet at this address on this network.");
      const c = new E.Contract(addr, MERKLE.abi, state.signer);
      try { await c.depth(); } catch { throw new Error("This is not a version 2 wallet. For a version 1 wallet, use the classic page."); }
      state.wallet = c;
      state.addr = addr;
      if (file) await importKeyFile(file);
      await refresh(true);
      store.set("lw2:last:" + state.chainId, addr);
      document.body.classList.add("has-wallet");
      $("#onboard").classList.add("hidden");
      $("#dash").classList.remove("hidden");
      if (!quiet) toast("ok", "Wallet opened", short(addr));
      return true;
    } catch (e) {
      state.wallet = null;
      if (!quiet) toast("err", "Could not open the wallet", why(e));
      return false;
    }
  }

  async function importKeyFile(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch { throw new Error("The key file can’t be read."); }
    let privs = null, pending = null, depth = null;
    if (Array.isArray(data.privs)) { privs = data.privs; pending = data.pending || null; depth = data.depth; }
    else if (Array.isArray(data.keys)) { privs = data.keys.map((k) => k.priv); depth = data.depth; } // keys/tree*.json from demo-merkle.js
    if (!privs || !depth) throw new Error("This file has no key tree in it.");
    const tree = await treeFromPrivs(privs, depth);
    const pendTree = pending ? await treeFromPrivs(pending, depth) : null;
    const onChain = await state.wallet.root();
    if (tree.root === onChain || (pendTree && pendTree.root === onChain)) {
      saveKeys(state.addr, tree.root === onChain ? tree : pendTree, null);
      toast("ok", "Keys loaded", "They match the master fingerprint on the blockchain.");
    } else {
      toast("err", "These are not this wallet’s current keys", "If you ran demo-merkle.js, try keys/tree2.json.", 7000);
    }
  }

  // ----- creating a wallet, played live on the build stage -----
  async function createWallet(ev) {
    ev.preventDefault();
    const btn = $("#btnCreate");
    const depth = Number($("input[name=depth]:checked").value), n = 2 ** depth;
    let value;
    try { value = E.parseEther($("#depFirst").value || "0"); } catch { $("#depFirst").classList.add("bad"); return; }
    $("#depFirst").classList.remove("bad");
    busy(btn, true);
    const done = $("#bDone"), S = stages.build;
    done.classList.add("hidden");
    $("#buildModal").showModal();
    const id = S.begin(["Make keys", "Fingerprints", "Build the tree", "Save on blockchain"]);
    try {
      S.step(0);
      S.say(`<b>Making ${n} single-use keys.</b> Each key is 256 pairs of random secrets, made right here in your browser.`);
      const mk = LW.Scenes.makeKeys(S, n);
      const tree = await makeTree(depth, (k) => {
        mk.addKey(k - 1);
        if (k === n || k % 4 === 0) S.say(`<b>Making ${n} single-use keys.</b> ${k} of ${n} done: ${(k * 512).toLocaleString()} random secrets so far.`);
      });
      await S.wait(700, id);
      S.step(1);
      S.say(`<b>Fingerprint each key.</b> All 512 secrets of a key are hashed into one short code (shown under each key). The tree is built from these codes.`);
      mk.showPrints(tree.keys);
      await S.wait(2600, id);
      S.step(2);
      S.say(`<b>Join the codes into a tree.</b> Codes are hashed together in pairs, again and again, until one is left.`);
      await LW.Scenes.growTree(S, id, {
        depth, levels: tree.levels, root: tree.root,
        onLevel: (L, cnt) => S.say(L < depth
          ? `<b>Join the codes into a tree.</b> Level ${L}: pairs hashed together, ${cnt * 2} codes became ${cnt}.`
          : `<b>One code is left: your master fingerprint.</b> It stands for all ${n} keys.`),
      });
      S.step(3);
      S.say(`<b>Save it on the blockchain.</b> Only the 32-byte master fingerprint goes into your new wallet. The secrets never leave this browser.`);
      const f = new E.ContractFactory(MERKLE.abi, MERKLE.bytecode, state.signer);
      const r = await LW.Scenes.save(S, id, {
        root: tree.root, n,
        deploy: async () => {
          const c = await f.deploy(tree.root, depth, { value });
          await c.waitForDeployment();
          const rc = await c.deploymentTransaction().wait();
          return { block: rc.blockNumber, addr: await c.getAddress() };
        },
      });
      saveKeys(r.addr, tree, null);
      await openWallet(r.addr, null, true);
      S.finish("ok");
      S.say(`<b>Your wallet is ready.</b> ${fmtEth(value)} ETH inside, protected by ${n} single-use keys. Saved in block ${r.block}.`);
      done.textContent = "Open my wallet";
      done.classList.remove("hidden");
      done.focus();
    } catch (e) {
      if (e !== LW.Stage.ABORT) {
        S.finish("bad");
        S.say(`<b>The wallet was not created.</b> ${why(e)}`);
        toast("err", "The wallet was not created", why(e), 7000);
        done.textContent = "Close";
        done.classList.remove("hidden");
      }
    }
    busy(btn, false);
  }

  /* ---------------- dashboard ---------------- */
  async function refresh(loadKeys = false) {
    const w = state.wallet;
    const [bal, root, depth, keyIndex, nonce] = await Promise.all([
      state.provider.getBalance(state.addr), w.root(), w.depth(), w.keyIndex(), w.nonce(),
    ]);
    Object.assign(state, { balance: bal, root, depth: Number(depth), keyIndex: Number(keyIndex), nonce });
    if (loadKeys || !state.tree || state.tree.root !== root) await resolveKeys();

    const total = 2 ** state.depth, left = total - state.keyIndex;
    countUp($("#sBal"), Number(E.formatEther(bal)));
    $("#sKeys").textContent = left;
    $("#sKeysOf").textContent = ` of ${total}`;
    $("#ringFill").style.strokeDashoffset = String(163.4 * (1 - left / total));
    $("#sNonce").textContent = nonce.toString();
    const rootBtn = $("#sRoot"); rootBtn.textContent = short(root, 10, 8); rootBtn.dataset.copy = root;
    const addrBtn = $("#wAddr"); addrBtn.textContent = "Wallet address: " + state.addr; addrBtn.dataset.copy = state.addr;
    const ks = $("#sKeyState");
    ks.className = "keystate " + (state.tree ? "ok" : "bad");
    ks.textContent = state.tree ? "Your secret keys are in this browser" : "Secret keys missing in this browser";

    const card = $("#safeCard");
    card.classList.toggle("warn", !state.tree);
    if (state.tree) {
      $("#safeTitle").textContent = "Your money is protected";
      $("#safeText").textContent = `${fmtEth(bal)} ETH is guarded by ${total} single-use keys made only from hashing. ${plural(left, "payment is", "payments are")} left before the wallet switches to fresh keys by itself.`;
    } else {
      $("#safeTitle").textContent = "Keys missing in this browser";
      $("#safeText").textContent = "The money is still safe, but to send it you need your secret keys. Use “Switch wallet”, then open this wallet with your key backup file.";
    }
    $("#treeDashCaption").textContent = state.keyIndex === total - 1
      ? "This is the last key. Your next payment will also switch the wallet to a fresh set of keys."
      : `Key #${state.keyIndex} (glowing) signs your next payment. ${left} of ${total} keys are ready.`;
    renderTrees();
    renderKeyline();
    $("#attackNeedPay").classList.toggle("hidden", !!state.last);
    loadHistory().catch(() => {});
  }

  async function resolveKeys() {
    state.tree = null;
    const rec = loadKeyRecord(state.addr);
    if (!rec) return;
    if (rec.privs) {
      const t = await treeFromPrivs(rec.privs, rec.depth);
      if (t.root === state.root) { state.tree = t; return; }
    }
    if (rec.pending) { // the key-switching payment went through, but the page closed before we stored it
      const p = await treeFromPrivs(rec.pending, rec.depth);
      if (p.root === state.root) { state.tree = p; saveKeys(state.addr, p, null); }
    }
  }

  function countUp(el, to) {
    const from = state.shownBalance, start = performance.now(), dur = reduced ? 0 : 800;
    state.shownBalance = to;
    const fmt = (v) => v.toLocaleString(undefined, { maximumFractionDigits: 4 });
    if (!dur || from === to) { el.textContent = fmt(to); return; }
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------------- the key tree drawing ---------------- */
  function treeSVG(selectable, pid, o = { depth: state.depth, keyIndex: state.keyIndex, root: state.root }) {
    const depth = o.depth, n = 2 ** depth, W = [0, 420, 520, 640, 900, 1000][depth] || 1000, padX = 34;
    const sp = (W - 2 * padX) / n;
    const leaf = Math.max(16, Math.min(34, sp - 8));
    const gap = depth <= 2 ? 86 : depth <= 4 ? 70 : 60;
    const top = 40;
    const yOf = (L) => top + (depth - L) * gap;
    const xOf = (L, i) => padX + (i * 2 ** L + 2 ** L / 2) * sp;
    const H = yOf(0) + leaf / 2 + 18;
    const g = (L) => (0.35 + n * 0.035 + L * 0.26).toFixed(2) + "s"; // grow timing per level
    let edges = "", nodes = "", leaves = "";
    for (let L = 0; L < depth; L++) {
      for (let i = 0; i < n >> L; i++) {
        const y1 = yOf(L) - (L === 0 ? leaf / 2 : 6), y2 = yOf(L + 1) + (L + 1 === depth ? 11 : 6);
        edges += `<path class="t-edge" pathLength="1" style="--g:${g(L)}" data-l="${L}" data-i="${i}" d="M${xOf(L, i).toFixed(1)} ${y1}L${xOf(L + 1, i >> 1).toFixed(1)} ${y2}"/>`;
      }
    }
    for (let L = 1; L < depth; L++) {
      for (let i = 0; i < n >> L; i++) nodes += `<circle class="t-node" style="--g:${g(L)}" data-l="${L}" data-i="${i}" cx="${xOf(L, i).toFixed(1)}" cy="${yOf(L)}" r="6"/>`;
    }
    const rx = xOf(depth, 0), ry = yOf(depth);
    nodes += `<circle class="t-root" style="--g:${g(depth)}" data-l="${depth}" data-i="0" cx="${rx}" cy="${ry}" r="11"/>
      <text class="t-root-label" style="--g:${g(depth)}" x="${rx + 20}" y="${ry - 2}">Master fingerprint</text>
      <text class="t-root-hash" style="--g:${g(depth)}" x="${rx + 20}" y="${ry + 13}">${short(o.root, 8, 6)}</text>`;
    for (let i = 0; i < n; i++) {
      const cls = i < o.keyIndex ? "used" : i === o.keyIndex ? "next" : "free";
      const x = xOf(0, i) - leaf / 2, y = yOf(0) - leaf / 2;
      const status = cls === "used" ? "used up" : cls === "next" ? "signs next" : "ready";
      leaves += `<g class="t-leaf ${cls}" style="--i:${i}" data-i="${i}" ${selectable ? `tabindex="0" role="button" aria-label="Key ${i}, ${status}"` : 'aria-hidden="true"'}>
        <rect class="halo" x="${x}" y="${y}" width="${leaf}" height="${leaf}" rx="5"/>
        <rect x="${x}" y="${y}" width="${leaf}" height="${leaf}" rx="5"${cls === "used" ? ` style="fill:url(#hatch-${pid})"` : ""}/>
        <text x="${x + leaf / 2}" y="${y + leaf / 2 + 4}">${n <= 16 ? "#" + i : i}</text></g>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tree of ${n} single-use keys, ${n - o.keyIndex} ready">
      <defs><pattern id="hatch-${pid}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="#102F57"/><line x1="0" y1="0" x2="0" y2="6" stroke="#7F98B3" stroke-width="1.4"/></pattern></defs>
      ${edges}${nodes}${leaves}</svg>`;
  }

  function renderTrees() {
    $("#treeDash").innerHTML = treeSVG(false, "dash");
    $("#treeKeys").innerHTML = treeSVG(true, "keys");
    wireLeaves($("#treeKeys"));
    wireLeaves($("#treeDash"), true);
  }
  function wireLeaves(wrap, tipOnly = false) {
    $$(".t-leaf", wrap).forEach((gEl) => {
      const i = Number(gEl.dataset.i);
      gEl.addEventListener("mousemove", (e) => showTip(leafTip(i), e.clientX, e.clientY));
      gEl.addEventListener("mouseleave", hideTip);
      if (tipOnly) { gEl.addEventListener("click", () => { hideTip(); setView("keys"); selectLeaf(i); }); return; }
      gEl.addEventListener("click", () => selectLeaf(i));
      gEl.addEventListener("focus", () => selectLeaf(i));
      gEl.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectLeaf(i); } });
    });
  }
  function leafTip(i) {
    const st = i < state.keyIndex ? "Used up" : i === state.keyIndex ? "Signs your next payment" : "Ready";
    return `<b>Key #${i}</b>: ${st}${state.tree ? `<br><code>${short(state.tree.levels[0][i], 8, 6)}</code>` : ""}`;
  }
  function selectLeaf(i) {
    $$("#treeKeys .t-leaf").forEach((gEl) => gEl.classList.toggle("selected", Number(gEl.dataset.i) === i));
    const st = i < state.keyIndex ? ["used", "Used up"] : i === state.keyIndex ? ["next", "Signs next"] : ["free", "Ready"];
    const d = $("#keyDetail");
    if (!state.tree) {
      d.innerHTML = `<h2>Key #${i}</h2><span class="badge ${st[0]}">${st[1]}</span><p class="hint">This browser doesn’t have your secret keys, so the codes can’t be shown. Open the wallet with your key backup file.</p>`;
      return;
    }
    const k = state.tree.keys[i], proof = proofFor(state.tree, i);
    const story = i < state.keyIndex ? "This key already signed a payment. The wallet will never accept it again."
      : i === state.keyIndex ? "This key will sign your next payment, then it will be used up."
      : `This key is waiting. It will sign payment number ${i + 1} in this tree.`;
    d.innerHTML = `<h2>Key #${i}</h2><span class="badge ${st[0]}">${st[1]}</span>
      <p class="key-story">${story}</p>
      <dl>
        <div><dt>Key fingerprint (from its 512 secrets)</dt><dd>${k.pubKeyHash}</dd></div>
        <div><dt>Its code in the tree (position ${i} + fingerprint)</dt><dd>${state.tree.levels[0][i]}</dd></div>
        <div><dt>Proof codes sent with a payment: ${proof.length}</dt><dd>${proof.map((p) => short(p, 6, 4)).join("<br>")}</dd></div>
        <div><dt>Where the secrets are</dt><dd>Only in this browser</dd></div>
      </dl>
      <button class="btn primary wide" type="button" id="btnProof">Show its proof</button>`;
    $("#btnProof").addEventListener("click", () => showProof(i));
    highlightPath($("#treeKeys"), i);
  }
  function clearPath(wrap) {
    $$(".on, .sib", wrap).forEach((el) => { el.classList.remove("on", "sib"); el.style.removeProperty("--d"); });
  }
  function highlightPath(wrap, idx) {
    clearPath(wrap);
    void wrap.offsetWidth;
    for (let L = 0; L < state.depth; L++) {
      const ci = idx >> L, d = L * 0.32;
      const edge = $(`.t-edge[data-l="${L}"][data-i="${ci}"]`, wrap);
      if (edge) { edge.style.setProperty("--len", 1); edge.style.setProperty("--d", d + "s"); edge.classList.add("on"); }
      const parent = $(`[data-l="${L + 1}"][data-i="${ci >> 1}"]`, wrap);
      if (parent) { parent.style.setProperty("--d", d + 0.28 + "s"); parent.classList.add("on"); }
      const sib = L === 0 ? $(`.t-leaf[data-i="${ci ^ 1}"]`, wrap) : $(`.t-node[data-l="${L}"][data-i="${ci ^ 1}"]`, wrap);
      if (sib) sib.classList.add("sib");
    }
  }

  /* ---------------- send money ---------------- */
  function renderPickAccounts() {
    const box = $("#pickAccounts");
    const list = state.accounts.filter((x) => x.toLowerCase() !== state.account?.toLowerCase()).slice(0, 4);
    box.innerHTML = list.map((x) => `<button type="button" data-a="${x}" title="${x}">Ganache account ${state.accounts.indexOf(x)}</button>`).join("");
    $$("button", box).forEach((b) => b.addEventListener("click", () => {
      $("#payTo").value = b.dataset.a; $("#payTo").classList.remove("bad");
      $$("button", box).forEach((x) => x.classList.toggle("picked", x === b));
    }));
  }
  function renderKeyline() {
    const el = $("#keyline"), total = 2 ** state.depth;
    if (!state.tree) { el.className = "keyline warn"; el.textContent = "This browser doesn’t have your secret keys. Open the wallet with your key backup file to send money."; return; }
    const last = state.keyIndex === total - 1, after = total - state.keyIndex - 1;
    el.className = "keyline" + (last ? " warn" : "");
    el.innerHTML = last
      ? `Uses <b>key #${state.keyIndex}</b>, your last one. This payment will also switch the wallet to a fresh set of ${total} keys.`
      : `Uses <b>key #${state.keyIndex}</b> of ${total}. After this, ${plural(after, "payment is", "payments are")} left before new keys are needed.`;
    $$(".k-num").forEach((s) => (s.textContent = "#" + state.keyIndex));
  }
  // ----- sending money, played live on the send stage -----
  const SEND_STEPS = ["Write", "Code", "Sign", "Prove", "Blockchain check", "Paid"];
  async function sendPayment(ev) {
    ev.preventDefault();
    const btn = $("#btnSend"), toEl = $("#payTo"), amtEl = $("#payAmt");
    const to = toEl.value.trim();
    let amount;
    toEl.classList.toggle("bad", !E.isAddress(to));
    try { amount = E.parseEther(amtEl.value); amtEl.classList.toggle("bad", amount <= 0n || amount > state.balance); } catch { amtEl.classList.add("bad"); }
    if (!E.isAddress(to)) { toast("err", "Check who gets the money", "Enter a full 0x… address, or tap a Ganache account."); return; }
    if (amtEl.classList.contains("bad")) { toast("err", "Check the amount", `Your wallet has ${fmtEth(state.balance)} ETH.`); return; }
    if (!state.tree) { toast("err", "Secret keys missing", "Open the wallet with your key backup file first."); return; }

    busy(btn, true);
    const S = stages.send, idx = state.keyIndex, total = 2 ** state.depth, isLast = idx === total - 1, tree = state.tree;
    const nonce = state.nonce, depth = state.depth;
    window.scrollTo({ top: $("#stageSend").getBoundingClientRect().top + scrollY - 90, behavior: reduced ? "auto" : "smooth" });
    const id = S.begin(SEND_STEPS);
    try {
      let nextTree = null, newRoot = ZERO;
      if (isLast) {
        S.say(`<b>This is your last key.</b> Making a fresh set of ${total} keys first, so the wallet can keep going.`);
        nextTree = await makeTree(depth);
        newRoot = nextTree.root;
        saveKeys(state.addr, tree, nextTree); // keep the new keys safe BEFORE anything is sent
      }
      const h = await state.wallet.messageHash(to, amount, newRoot);
      const { sig, otherHalf, pattern } = sign(h, tree.keys[idx]);
      const proof = proofFor(tree, idx);
      const cv = contractView({ nonce, to, amount, newRoot, sig, otherHalf, proof, keyIndex: idx });
      const [fromBefore, toBefore] = await Promise.all([state.provider.getBalance(state.addr), state.provider.getBalance(to)]);
      const data = {
        idx, depth, total, isLast, nonce, to, amount, newRoot, h, pattern, proof,
        path: tree.levels.map((lv, L) => lv[idx >> L]), rootStored: state.root, cv,
        fromBefore, toBefore, nextRoot: nextTree?.root,
      };
      // the real transaction starts now; the screen keeps explaining while it travels
      const txP = state.wallet.sendWithSignature(to, amount, newRoot, sig, otherHalf, proof).then((tx) => tx.wait());
      txP.catch(() => {});
      data.tx = () => txP;
      const rc = await playSend(S, id, data);
      state.last = { to, amount, newRoot, sig, otherHalf, proof, key: tree.keys[idx], idx, h, nonce };
      if (nextTree) { state.tree = nextTree; saveKeys(state.addr, nextTree, null); }
      data.rc = rc;
      data.tx = null;
      lastSend = data;
      $("#stageSend .st-replay").disabled = false;
      await refresh();
      toast("ok", "Money sent", `${fmtEth(amount)} ETH to ${short(to)}. Block ${rc.blockNumber}.`);
    } catch (e) {
      if (e !== LW.Stage.ABORT) {
        S.finish("bad");
        S.say(`<b>Payment not sent.</b> ${why(e)}`);
        toast("err", "Payment not sent", why(e), 7000);
        refresh().catch(() => {});
      }
    }
    busy(btn, false);
  }

  // The six scenes of a payment. Used live (with the real transaction) and for "Replay".
  async function playSend(S, id, d) {
    const F = (v) => fmtEth(v);
    S.step(0);
    S.say(`<b>Write the payment.</b> These six details are locked together by the signature, so nobody can change them later.`);
    await LW.Scenes.write(S, id, { fields: [
      ["From wallet", short(state.addr, 8, 6)], ["Network", String(state.chainId)], ["Payment number", String(d.nonce)],
      ["To", short(d.to, 8, 6)], ["Amount", `${F(d.amount)} ETH`], ["Next key set", d.newRoot === ZERO ? "no change" : short(d.newRoot)],
    ] });
    S.step(1);
    S.say(`<b>Turn it into a code.</b> The hash machine turns the payment into 256 digits of 0 and 1: <b>${short(d.h, 8, 6)}</b>. Change any detail and about half the digits flip.`);
    await LW.Scenes.hash(S, id, { h: d.h, bits: d.pattern });
    S.step(2);
    S.say(`<b>Sign with key #${d.idx}.</b> Each 0 reveals secret A (blue), each 1 reveals secret B (orange). 256 secrets are shown; the other 256 stay hidden forever.`);
    await LW.Scenes.sign(S, id, { bits: d.pattern, keyTitle: `Key #${d.idx}`, keySub: "256 pairs of secrets", countLabel: "secrets revealed" });
    S.step(3);
    S.say(`<b>Prove the key is yours.</b> Key #${d.idx}’s code climbs your key tree. At each level one partner code is sent along.`);
    await LW.Scenes.prove(S, id, {
      depth: d.depth, keyIndex: d.idx, position: d.idx, path: d.path, proof: d.proof, rootStored: d.rootStored,
      on: (L, partner, result) => S.say(L === "top"
        ? `<b>It reaches the top:</b> the same master fingerprint that is stored on the blockchain. So key #${d.idx} really belongs to this wallet.`
        : `<b>Level ${L + 1}:</b> hash(this code + partner ${short(partner, 4, 3)}) = <b>${short(result, 4, 3)}</b>.`),
    });
    S.step(4);
    S.say(`<b>The blockchain checks everything itself.</b> The smart contract repeats every step. If anything had been changed, it would refuse.`);
    const rows = [
      { q: `Is key #${d.idx} the next unused key?`, a: `Yes: ${plural(d.idx, "key", "keys")} used before it` },
      { q: "Rebuild the key’s fingerprint from the 256 secrets", a: short(d.cv.pkh, 10, 8) },
      { q: `Climb ${d.depth} levels with the ${d.depth} partner codes`, a: "reached " + short(d.cv.rootCalc, 10, 8) },
      { q: "Same as the stored master fingerprint?", a: d.cv.rootCalc === d.rootStored ? "Yes, identical" : "No", ok: d.cv.rootCalc === d.rootStored },
      d.tx
        ? { q: "Record it in a new block", wait: d.tx, a: (rc) => `Block ${rc.blockNumber}, fee ${Number(rc.gasUsed).toLocaleString()} gas`, fail: (e) => "Refused: " + why(e) }
        : { q: "Record it in a new block", a: `Block ${d.rc.blockNumber}, fee ${Number(d.rc.gasUsed).toLocaleString()} gas` },
    ];
    const ok = await LW.Scenes.verify(S, id, { rows });
    if (!ok) throw new Error(rows.find((r) => r.ok === false)?.a || "Refused by the blockchain");
    const rc = rows[4].result || d.rc;
    S.step(5);
    S.say(`<b>Paid.</b> ${F(d.amount)} ETH moved to the receiver. Key #${d.idx} is now used up and can never sign again.${d.isLast ? ` It was the last one, so the wallet switched to a fresh set of ${d.total} keys.` : ""}`);
    await LW.Scenes.pay(S, id, {
      fromBefore: F(d.fromBefore), fromAfter: F(d.fromBefore - d.amount),
      toBefore: F(d.toBefore), toAfter: F(d.toBefore + d.amount), amount: F(d.amount),
      depth: d.depth, keyIndex: d.idx,
      note: d.isLast ? "Last key used: a fresh key set is now active" : `Key #${d.idx} used up, key #${d.idx + 1} signs next`,
    });
    S.finish("ok");
    S.say(`<b>Done.</b> ${F(d.amount)} ETH sent in block ${rc.blockNumber}, signed with key #${d.idx}. Press <b>Replay</b> to watch it again.`);
    return rc;
  }
  let lastSend = null;

  /* ---------------- add money ---------------- */
  async function deposit(ev) {
    ev.preventDefault();
    const btn = $("#btnDeposit");
    let value;
    try { value = E.parseEther($("#depAmt").value); if (value <= 0n) throw 0; } catch { $("#depAmt").classList.add("bad"); return; }
    $("#depAmt").classList.remove("bad");
    busy(btn, true);
    try {
      await (await state.signer.sendTransaction({ to: state.addr, value })).wait();
      await refresh();
      toast("ok", "Money added", `${fmtEth(value)} ETH is now in your wallet.`);
    } catch (e) { toast("err", "Money not added", why(e)); }
    busy(btn, false);
  }

  /* ---------------- try to hack it ---------------- */
  const attacker = () => E.Wallet.createRandom().address;
  const fakeRoot = () => E.hexlify(E.randomBytes(32));
  const PLAIN_REASON = { "bad signature": "the signature doesn’t match", "new root must differ": "the key set can’t be replaced like that", "last key: set a new root": "the last key must bring new keys" };

  // Build the thief's forged call for one test
  async function forgery(kind) {
    const L = state.last, nonce = state.nonce, k = state.keyIndex;
    if (kind !== "outsider" && !L) throw new Error("NEEDPAY");
    const base = L ? { to: L.to, amount: L.amount, newRoot: L.newRoot, sig: L.sig, otherHalf: L.otherHalf, proof: L.proof } : null;
    const fake = { nonce, keyIndex: k };
    let info = {};
    switch (kind) {
      case "redirect": { const t = attacker(); Object.assign(fake, base, { to: t }); info = { changed: 3, oldValue: short(L.to, 8, 6), newValue: short(t, 8, 6) }; break; }
      case "amount": Object.assign(fake, base, { amount: L.amount * 2n }); info = { changed: 4, oldValue: `${fmtEth(L.amount)} ETH`, newValue: `${fmtEth(L.amount * 2n)} ETH` }; break;
      case "replay": Object.assign(fake, base); info = { changed: 2, oldValue: String(L.nonce), newValue: `${nonce} (the wallet has moved on)` }; break;
      case "root": { const r = fakeRoot(); Object.assign(fake, base, { newRoot: r }); info = { changed: 5, oldValue: L.newRoot === ZERO ? "no change" : short(L.newRoot), newValue: short(r) + " (thief’s)" }; break; }
      case "burned": case "outsider": {
        const to = attacker(), amount = E.parseEther("0.1");
        const h = await state.wallet.messageHash(to, amount, ZERO);
        const key = kind === "burned" ? L.key : genKey();
        const s2 = sign(h, key);
        const proof = kind === "burned" ? L.proof : (state.tree ? proofFor(state.tree, k) : Array.from({ length: state.depth }, fakeRoot));
        Object.assign(fake, { to, amount, newRoot: ZERO, sig: s2.sig, otherHalf: s2.otherHalf, proof });
        info = { fresh: true, usedKey: kind === "burned" ? L.idx : null };
        break;
      }
    }
    const call = () => state.wallet.sendWithSignature.staticCall(fake.to, fake.amount, fake.newRoot, fake.sig, fake.otherHalf, fake.proof);
    return { fake, info, call };
  }
  async function verdictOf(call) {
    try { await call(); return { blocked: false, reason: "accepted" }; }
    catch (e) { const r = why(e); return { blocked: true, reason: r, plain: PLAIN_REASON[r] || r }; }
  }
  function markCard(card, v) {
    const out = $(".verdict", card);
    card.classList.remove("blocked", "broke", "shake");
    void card.offsetWidth;
    if (v.blocked) {
      card.classList.add("shake", "blocked");
      out.innerHTML = `<span class="ok"><svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>Blocked: ${v.plain}</span><small>Blockchain said: ${v.reason}</small>`;
    } else {
      card.classList.add("broke");
      out.innerHTML = `<span class="no">The blockchain accepted it. This should never happen.</span>`;
    }
    updateScore();
  }
  function needPay(card) {
    $(".verdict", card).innerHTML = `<span class="no">Send one payment first.</span>`;
    $("#attackNeedPay").classList.remove("hidden");
  }

  // Watch one test, played on the stage with real data
  async function watchAttack(card) {
    const kind = card.dataset.attack, title = $("h3", card).textContent, btn = $("button", card);
    let f;
    try { f = await forgery(kind); } catch (e) { if (e.message === "NEEDPAY") { needPay(card); return; } throw e; }
    const S = stages.attack, L = state.last;
    $$(".attack").forEach((c) => c.classList.toggle("running", c === card));
    busy(btn, true);
    window.scrollTo({ top: $("#stageAttack").getBoundingClientRect().top + scrollY - 90, behavior: reduced ? "auto" : "smooth" });
    const id = S.begin(["The trick", "New code", "The secrets", "Blockchain check"]);
    try {
      const cv = contractView(f.fake);
      const verdictP = verdictOf(f.call);
      const fields = [["From wallet", short(state.addr, 8, 6)], ["Network", String(state.chainId)], ["Payment number", String(f.fake.nonce)],
        ["To", short(f.fake.to, 8, 6)], ["Amount", `${fmtEth(f.fake.amount)} ETH`], ["Next key set", f.fake.newRoot === ZERO ? "no change" : short(f.fake.newRoot)]];
      S.step(0);
      if (f.info.fresh) {
        S.say(kind === "burned"
          ? `<b>${title}.</b> The thief stole all secrets of key #${f.info.usedKey}, which was already used, and writes his own payment to himself.`
          : `<b>${title}.</b> The thief makes his own brand-new key and writes a payment to himself.`);
        await LW.Scenes.write(S, id, { fields, envLabel: "Thief’s payment" });
      } else {
        S.say(`<b>${title}.</b> The thief copies your last signed payment and changes one detail: <b>${fields[f.info.changed][0]}</b>.`);
        await LW.Scenes.write(S, id, { fields, changed: f.info.changed, oldValue: f.info.oldValue, newValue: f.info.newValue, envLabel: "Changed payment" });
      }
      S.step(1);
      if (f.info.fresh) {
        S.say(`<b>New code.</b> His payment gets its own 256-digit code: <b>${short(cv.h, 8, 6)}</b>.`);
        await LW.Scenes.hash(S, id, { h: cv.h, bits: cv.bits });
      } else {
        const changed = cv.bits.filter((b, i) => b !== bitsOf(L.h)[i]).length;
        S.say(`<b>One change, a totally new code.</b> ${changed} of the 256 digits are now different (red).`);
        await LW.Scenes.hash(S, id, { h: cv.h, bits: cv.bits, oldBits: bitsOf(L.h) });
      }
      S.step(2);
      if (f.info.fresh) {
        S.say(kind === "burned"
          ? `<b>He signs with stolen key #${f.info.usedKey}.</b> The secrets are real, so the signature itself looks fine…`
          : `<b>He signs with his own key.</b> The signature is valid for his key…`);
        await LW.Scenes.sign(S, id, { bits: cv.bits, keyTitle: kind === "burned" ? `Key #${f.info.usedKey}` : "Thief’s key", keySub: kind === "burned" ? "stolen, already used up" : "not in your tree", countLabel: "secrets revealed" });
      } else {
        const wrong = cv.bits.filter((b, i) => b !== bitsOf(L.h)[i]).length;
        S.say(`<b>He only has the secrets you showed for the original payment.</b> Green squares still fit. The ${wrong} red squares now need the other secret, which he doesn’t have.`);
        await LW.Scenes.sign(S, id, { bits: cv.bits, reveal: bitsOf(L.h), keyTitle: "Old signature", keySub: "copied by the thief", countLabel: "secrets he is missing" });
      }
      S.step(3);
      S.say(`<b>The blockchain checks it,</b> exactly like a real payment.`);
      const rows = kind === "burned"
        ? [
            { q: "Rebuild the key’s fingerprint from the secrets", a: short(cv.pkh, 10, 8) + " (stolen key #" + f.info.usedKey + ")" },
            { q: `Is it the next unused key, #${state.keyIndex}?`, a: `No: key #${f.info.usedKey} was used up before`, ok: false },
          ]
        : [
            { q: "Rebuild the key’s fingerprint from the secrets", a: short(cv.pkh, 10, 8) + (kind === "outsider" ? " (thief’s key)" : " (not one of your keys)") },
            { q: `Climb ${state.depth} levels with the partner codes`, a: "reached " + short(cv.rootCalc, 10, 8) },
            { q: "Same as the stored master fingerprint?", a: `No: stored is ${short(state.root, 6, 4)}`, ok: cv.rootCalc === state.root },
          ];
      await LW.Scenes.verify(S, id, { rows });
      const v = await S.hold(verdictP, id);
      S.say(v.blocked ? `<b>Blocked.</b> The blockchain refused: ${v.plain}. Your money is safe.` : `<b>Warning:</b> the blockchain accepted it.`);
      await LW.Scenes.verdict(S, id, v);
      S.finish(v.blocked ? "ok" : "bad");
      markCard(card, v);
      lastAttack = card;
      $("#stageAttack .st-replay").disabled = false;
    } catch (e) {
      if (e !== LW.Stage.ABORT) { S.finish("bad"); S.say(`<b>The test could not run.</b> ${why(e)}`); }
    }
    card.classList.remove("running");
    busy(btn, false);
  }
  let lastAttack = null;

  function updateScore() {
    const n = $$(".attack.blocked").length, total = $$(".attack").length;
    $("#sbFill").style.strokeDashoffset = String(94.25 * (1 - n / total));
    $("#attackScore").textContent = n ? `${n} of ${total} attacks blocked` : "No tests run yet";
    $("#scoreboard").classList.toggle("all", n === total);
  }
  // Run all six quickly, without the animation
  async function runAll() {
    const btn = $("#btnRunAll");
    busy(btn, true);
    for (const card of $$(".attack")) {
      card.classList.add("running");
      await sleep(250);
      try { const f = await forgery(card.dataset.attack); markCard(card, await verdictOf(f.call)); }
      catch (e) { if (e.message === "NEEDPAY") needPay(card); }
      card.classList.remove("running");
    }
    busy(btn, false);
    if ($$(".attack.blocked").length === $$(".attack").length) toast("ok", "All 6 attacks blocked", "Copied or changed signatures never work.");
  }

  // ----- My keys: watch the proof for one key -----
  async function showProof(i) {
    if (!state.tree) return;
    const S = stages.keys, tree = state.tree;
    window.scrollTo({ top: $("#stageKeys").getBoundingClientRect().top + scrollY - 90, behavior: reduced ? "auto" : "smooth" });
    const id = S.begin(["Your key", "Climb the tree", "Compare"]);
    try {
      S.step(0);
      S.say(`<b>Key #${i}.</b> Its code in the tree is <b>${short(tree.levels[0][i], 4, 3)}</b>. To prove it belongs to this wallet, only ${state.depth} partner codes are needed.`);
      await LW.Scenes.prove(S, id, {
        depth: state.depth, keyIndex: state.keyIndex, position: i, path: tree.levels.map((lv, L) => lv[i >> L]), proof: proofFor(tree, i), rootStored: state.root,
        on: (L, partner, result) => {
          if (L === "top") { S.step(2); S.say(`<b>Same as the master fingerprint stored on the blockchain.</b> That is why the blockchain accepts key #${i} without ever storing the key itself.`); }
          else { S.step(1); S.say(`<b>Level ${L + 1}:</b> hash(this code + partner ${short(partner, 4, 3)}) = <b>${short(result, 4, 3)}</b>.`); }
        },
      });
      S.finish("ok");
      lastProof = i;
      $("#stageKeys .st-replay").disabled = false;
    } catch (e) { if (e !== LW.Stage.ABORT) { S.finish("bad"); S.say(why(e)); } }
  }
  let lastProof = null;

  /* ---------------- history ---------------- */
  async function loadHistory() {
    const w = state.wallet;
    const [dep, sent, roots] = await Promise.all([
      w.queryFilter(w.filters.Deposited(), 0),
      w.queryFilter(w.filters.Sent(), 0),
      w.queryFilter(w.filters.RootChanged(), 0),
    ]);
    const rows = [
      ...dep.map((e) => ({ e, cls: "dep", title: `Money added from ${short(e.args.from)}`, amt: `+${fmtEth(e.args.amount)} ETH`, dir: "in" })),
      ...sent.map((e) => ({ e, cls: "pay", title: `Paid ${short(e.args.to)} using key #${e.args.keyIndex}`, amt: `−${fmtEth(e.args.amount)} ETH`, dir: "out" })),
      ...roots.map((e) => ({ e, cls: "root", title: "Switched to a fresh set of keys", amt: short(e.args.newRoot, 6, 4), dir: "" })),
    ].sort((x, y) => y.e.blockNumber - x.e.blockNumber || y.e.index - x.e.index);
    const f = $("#histFilters [aria-selected=true]")?.dataset.f || "all";
    $("#timeline").innerHTML = rows.length
      ? rows.map((r, i) => `<li class="${r.cls}${f !== "all" && f !== r.cls ? " filtered" : ""}" style="--d:${Math.min(i, 10) * 45}ms"><span class="t-title">${r.title}</span><span class="t-amt ${r.dir}">${r.amt}</span><span class="t-meta">Block ${r.e.blockNumber}, receipt ${short(r.e.transactionHash)}</span></li>`).join("")
      : `<li><span class="empty">Nothing yet. Add money or send a payment to see it here.</span></li>`;
  }

  /* ---------------- how it works ---------------- */
  let prevBits = null;
  function renderPlay() {
    const h = E.keccak256(E.toUtf8Bytes($("#playMsg").value));
    $("#playHash").textContent = h;
    const bits = BigInt(h);
    const first = Array.from({ length: 16 }, (_, i) => Number((bits >> BigInt(255 - i)) & 1n));
    $("#playBits").innerHTML = first.map((b, i) => {
      const flipped = prevBits && prevBits[i] !== b ? " flipped" : "";
      return `<div class="pb${flipped}"><b>${b}</b><span class="${b ? "" : "a"}">${b ? "" : "A"}</span><span class="${b ? "b" : ""}">${b ? "B" : ""}</span></div>`;
    }).join("");
    prevBits = first;
  }
  const COST = [
    ["Normal wallet (ECDSA)", 21000, "ecdsa"],
    ["One key at a time (v1)", 677400, ""],
    ["Key tree, 4 keys", 680260, "merkle"],
    ["Key tree, 16 keys", 681740, "merkle"],
    ["Key tree, 256 keys", 687040, "merkle"],
    ["Key tree, 1,024 keys", 689750, "merkle"],
  ];
  function renderCost(grow) {
    const max = Math.max(...COST.map((c) => c[1]));
    $("#costBars").innerHTML = COST.map(([l, gg, c]) => `<div class="bar-row ${c}"><span class="lbl">${l}</span><span class="bar-track"><span class="bar-fill" data-w="${(gg / max) * 100}"></span></span><span class="val">${gg.toLocaleString()}</span></div>`).join("");
    if (grow) requestAnimationFrame(() => requestAnimationFrame(() => $$("#costBars .bar-fill").forEach((b) => (b.style.width = b.dataset.w + "%"))));
  }

  /* ---------------- pages (hash router with smooth page changes) ---------------- */
  const VIEWS = ["wallet", "send", "keys", "attack", "history", "learn"];
  let currentView = null;
  function setView(name, animate = true) {
    if (!VIEWS.includes(name)) name = "wallet";
    if (name === currentView) return;
    const apply = () => {
      currentView = name;
      $$(".view").forEach((v) => v.classList.toggle("active", v.dataset.view === name));
      $$(".nav-link").forEach((x) => {
        const on = x.dataset.view === name;
        x.classList.toggle("active", on);
        if (on) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current");
      });
      moveIndicator(name);
      if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
      if (name === "learn") renderCost(true);
      if (name === "send" && state.wallet) renderKeyline();
      window.scrollTo({ top: 0 });
      closePop();
    };
    if (animate && document.startViewTransition && !reduced) {
      document.documentElement.classList.add("vt");
      document.startViewTransition(apply);
    } else apply();
  }
  function moveIndicator(name) {
    const link = $(`.nav-link[data-view="${name}"]`), ind = $("#navIndicator");
    if (link && ind) { ind.style.height = link.offsetHeight + "px"; ind.style.transform = `translateY(${link.offsetTop - 20}px)`; }
  }

  /* ---------------- backup, copy ---------------- */
  function backup() {
    const rec = loadKeyRecord(state.addr);
    if (!rec) { toast("err", "Nothing to back up", "This browser doesn’t have this wallet’s keys."); return; }
    const data = { format: "lamportwallet-merkle-backup", version: 1, wallet: state.addr, chainId: String(state.chainId), ...rec };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = `lamport-keys-${state.addr.slice(0, 8)}.json`;
    a.click();
    toast("ok", "Key backup downloaded", "Anyone with this file can spend from the wallet. Keep it private.");
  }
  async function copy(btn) {
    const v = btn.dataset.copy;
    if (!v) return;
    try { await navigator.clipboard.writeText(v); } catch { const t = document.createElement("textarea"); t.value = v; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
    btn.classList.add("copied"); setTimeout(() => btn.classList.remove("copied"), 900);
    toast("ok", "Copied", short(v, 10, 8), 1800);
  }

  /* ---------------- live stages ---------------- */
  const stages = {};
  const STAGE_ICON = `<svg viewBox="0 0 120 90" aria-hidden="true"><circle cx="60" cy="12" r="6"/><path d="M60 18v10M60 28l-30 22M60 28l30 22M30 50l-14 24M30 50l14 24M90 50l-14 24M90 50l14 24"/><rect x="9" y="74" width="14" height="14" rx="3"/><rect x="37" y="74" width="14" height="14" rx="3"/><rect x="69" y="74" width="14" height="14" rx="3"/><rect x="97" y="74" width="14" height="14" rx="3"/></svg>`;
  function initStages() {
    $$(".stage").forEach((el) => {
      el.innerHTML = `
        <div class="stage-top"><span class="stage-title">${el.dataset.title}</span><span class="live-badge"><i></i>LIVE</span><ol class="stage-steps"></ol></div>
        <div class="stage-screen">
          <svg class="stage-svg" viewBox="0 0 960 480" role="img" aria-label="${el.dataset.title}: animated, step by step"></svg>
          ${el.dataset.idleTitle ? `<div class="stage-idle">${STAGE_ICON}<b>${el.dataset.idleTitle}</b><p>${el.dataset.idle}</p></div>` : ""}
        </div>
        <div class="stage-bottom">
          <p class="stage-cap" aria-live="polite"></p>
          <div class="stage-row">
            <button class="st-btn st-pause" type="button" aria-label="Pause"><svg class="i-pause" viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg><svg class="i-play" viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg></button>
            <div class="stage-progress"><span></span></div>
            <div class="st-speed" role="group" aria-label="Speed"><button type="button" data-s="0.5" aria-pressed="false">0.5×</button><button type="button" data-s="1" aria-pressed="true">1×</button><button type="button" data-s="2" aria-pressed="false">2×</button></div>
            <button class="st-btn st-replay" type="button" disabled><svg viewBox="0 0 24 24"><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"/></svg>Replay</button>
          </div>
        </div>`;
    });
    stages.send = new LW.Stage($("#stageSend"));
    stages.keys = new LW.Stage($("#stageKeys"));
    stages.attack = new LW.Stage($("#stageAttack"));
    stages.build = new LW.Stage($("#stageBuild"));
    stages.send.setSteps(SEND_STEPS);
    stages.keys.setSteps(["Your key", "Climb the tree", "Compare"]);
    stages.attack.setSteps(["The trick", "New code", "The secrets", "Blockchain check"]);
    stages.build.setSteps(["Make keys", "Fingerprints", "Build the tree", "Save on blockchain"]);
    stages.send.say("Fill in the payment on the left, then press <b>Sign and send</b>.");
    stages.keys.say("Tap a key in the tree above, then press <b>Show its proof</b>.");
    stages.attack.say("Pick a test below and press <b>Watch this test</b>.");
    stages.send.onReplay = async () => {
      if (!lastSend) return;
      const S = stages.send, id = S.begin(SEND_STEPS);
      try { await playSend(S, id, lastSend); } catch (e) { if (e !== LW.Stage.ABORT) S.say(why(e)); }
    };
    stages.attack.onReplay = () => lastAttack && watchAttack(lastAttack);
    stages.keys.onReplay = () => lastProof != null && showProof(lastProof);
  }

  /* ---------------- wire everything ---------------- */
  function init() {
    initStages();
    renderPlay();
    renderCost(false);
    $("#playMsg").addEventListener("input", renderPlay);

    $("#btnConnect").addEventListener("click", () => $("#connectModal").showModal());
    $("#netChip").addEventListener("click", () => $("#connectModal").showModal());
    for (const [id, mode] of [["#optLW", "lw"], ["#optMM", "mm"], ["#optRPC", "rpc"]]) {
      const btn = $(id);
      btn.addEventListener("click", async () => {
        busy(btn, true);
        const ok = await connect(mode);
        busy(btn, false);
        if (ok) $("#connectModal").close();
      });
    }
    $("#formCreate").addEventListener("submit", createWallet);
    $("#bDone").addEventListener("click", () => { $("#buildModal").close(); if (state.wallet) setView("wallet"); });
    $("#formOpen").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const btn = $("#btnOpen"); busy(btn, true);
      await openWallet($("#addrOpen").value.trim(), $("#keyFile").files[0] || null);
      busy(btn, false);
    });
    $("#formDeposit").addEventListener("submit", deposit);
    $("#formSend").addEventListener("submit", sendPayment);
    $("#btnBackup").addEventListener("click", backup);
    $("#btnClose").addEventListener("click", () => {
      state.wallet = null; state.tree = null; state.last = null;
      if (state.chainId) store.set("lw2:last:" + state.chainId, null);
      document.body.classList.remove("has-wallet");
      $("#dash").classList.add("hidden"); $("#onboard").classList.remove("hidden");
    });
    $$(".copy").forEach((b) => b.addEventListener("click", () => copy(b)));
    $$(".attack").forEach((card) => $("button", card).addEventListener("click", () => watchAttack(card)));
    $("#btnRunAll").addEventListener("click", runAll);
    $$("#histFilters button").forEach((b) => b.addEventListener("click", () => {
      $$("#histFilters button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      const f = b.dataset.f;
      $$("#timeline li").forEach((li) => li.classList.toggle("filtered", f !== "all" && !li.classList.contains(f)));
    }));
    ["#payTo", "#payAmt", "#depFirst", "#depAmt"].forEach((s) => $(s).addEventListener("input", (e) => e.target.classList.remove("bad")));

    // glossary pop-ups
    document.addEventListener("click", (e) => {
      const t = e.target.closest(".term");
      if (t) { e.preventDefault(); e.stopPropagation(); if (!pop.hidden && $("#popTitle").textContent === GLOSS[t.dataset.term]?.[0]) closePop(); else openPop(t); return; }
      if (!e.target.closest("#pop")) closePop();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePop(); });
    addEventListener("scroll", closePop, { passive: true });

    addEventListener("hashchange", () => setView(location.hash.slice(1)));
    addEventListener("resize", () => moveIndicator(currentView || "wallet"));
    setView(location.hash.slice(1) || "wallet", false);

    const conn = store.get("lw2:conn");
    if (conn) {
      if (conn.rpc) $("#rpc").value = conn.rpc;
      connect(conn.mode, true);
    }
  }
  init();
})();
