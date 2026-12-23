/* =========================================================
   LamportWallet UI (shared by the extension popup and the web app)
   Talks to the engine through window.LW_HOST.call(method, args).
   ========================================================= */
"use strict";
(() => {
  const E = window.ethers;
  const host = window.LW_HOST;
  const api = (m, ...a) => host.call(m, a);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (a, x = 6, y = 4) => (a ? `${a.slice(0, x + 2)}…${a.slice(-y)}` : "");
  const fmt = (wei, d = 4) => { try { return Number(E.formatEther(BigInt(wei))).toLocaleString(undefined, { maximumFractionDigits: d }); } catch { return "–"; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lower = (a) => (a || "").toLowerCase();

  /* ---------------- icons ---------------- */
  const I = {
    send: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    recv: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
    drop: '<svg viewBox="0 0 24 24"><path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/></svg>',
    vault: '<svg viewBox="0 0 24 24"><circle cx="12" cy="4.5" r="2"/><path d="M12 6.5v3M12 9.5l-6 4.5M12 9.5l6 4.5"/><rect x="3" y="15" width="6" height="5" rx="1.2"/><rect x="15" y="15" width="6" height="5" rx="1.2"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    menu: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    chev: '<svg class="chev" viewBox="0 0 12 12"><path d="M2 4l4 4 4-4"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
    tick: '<svg class="tick" viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    key: '<svg viewBox="0 0 24 24"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/></svg>',
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>',
    net: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="6" rx="1.5"/><rect x="4" y="14" width="16" height="6" rx="1.5"/><path d="M8 7h.01M8 17h.01"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
    expand: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    contract: '<svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/></svg>',
    file: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  };
  const BRAND = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="8" r="3.2"/><path d="M20 11v5M20 16l-9 7M20 16l9 7M11 23l-4 8M11 23l4 8M29 23l-4 8M29 23l4 8"/><rect x="4.5" y="31" width="5" height="5" rx="1.2"/><rect x="12.5" y="31" width="5" height="5" rx="1.2"/><rect x="22.5" y="31" width="5" height="5" rx="1.2"/><rect x="30.5" y="31" width="5" height="5" rx="1.2"/></svg>';

  /* account picture made from the address (like MetaMask's jazzicon) */
  function blockie(addr) {
    const h = E.keccak256(E.toUtf8Bytes(lower(addr)));
    const b = E.getBytes(h);
    const hue = (b[0] * 360) / 256, hue2 = (hue + 140 + b[1] / 3) % 360;
    const c1 = `hsl(${hue} 70% 58%)`, c2 = `hsl(${hue2} 75% 60%)`, bg = `hsl(${hue} 45% 22%)`;
    let cells = "";
    for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) {
      const v = b[2 + y * 3 + x] % 3;
      if (!v) continue;
      const col = v === 1 ? c1 : c2;
      cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="${col}"/>`;
      if (x < 2) cells += `<rect x="${4 - x}" y="${y}" width="1" height="1" fill="${col}"/>`;
    }
    return `<span class="blockie"><svg viewBox="0 0 5 5" shape-rendering="crispEdges"><rect width="5" height="5" fill="${bg}"/>${cells}</svg></span>`;
  }

  /* ---------------- shell ---------------- */
  const root = $("#lw");
  root.innerHTML = `
    <header class="top hidden" id="top">
      <button class="pill" id="netPill" type="button"><span class="dot" id="netDot"></span><span id="netName">Network</span>${I.chev}</button>
      <span class="spacer"></span>
      <button class="icon-btn" id="btnLock" type="button" title="Lock" aria-label="Lock">${I.lock}</button>
      <button class="icon-btn" id="btnMenu" type="button" title="Menu" aria-label="Menu">${I.menu}</button>
    </header>
    <main class="stage" id="stage"></main>
    <div class="toasts" id="toasts" aria-live="polite"></div>`;
  let st = null, current = null, homeTab = "activity", pollTimer = null;

  function toast(kind, title, detail = "", ms = 3500) {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.innerHTML = `<i></i><div><b>${esc(title)}</b>${detail ? `<small>${esc(detail)}</small>` : ""}</div>`;
    $("#toasts").appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, ms);
  }
  const msg = (e) => String(e?.message || e).replace(/^Error:\s*/, "");
  function busy(b, on) { b.classList.toggle("busy", on); b.disabled = on; }

  // show a new screen with a slide transition
  function show(html, dir = "r", mount) {
    clearInterval(pollTimer);
    const stage = $("#stage");
    const el = document.createElement("section");
    el.className = `screen enter-${dir}`;
    el.innerHTML = html;
    stage.innerHTML = "";
    stage.appendChild(el);
    $$(".back", el).forEach((b) => b.addEventListener("click", () => home("l")));
    mount?.(el);
    current = el;
    return el;
  }
  function sheet(html, mount) {
    const veil = document.createElement("div"), sh = document.createElement("div");
    veil.className = "veil"; sh.className = "sheet";
    sh.innerHTML = `<span class="grab"></span>${html}`;
    root.append(veil, sh);
    const onKey = (e) => e.key === "Escape" && close();
    const close = () => { document.removeEventListener("keydown", onKey); sh.classList.add("out"); veil.remove(); setTimeout(() => sh.remove(), 220); };
    veil.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    mount?.(sh, close);
    return close;
  }
  function copy(text, btn) {
    navigator.clipboard?.writeText(text).catch(() => {});
    if (btn) { btn.classList.add("copied"); setTimeout(() => btn.classList.remove("copied"), 900); }
    toast("ok", "Copied", short(text, 10, 8), 1600);
  }
  function countUp(el, to) {
    const from = Number(el.dataset.v || 0), t0 = performance.now();
    el.dataset.v = to;
    const f = (v) => v.toLocaleString(undefined, { maximumFractionDigits: 4 });
    if (from === to) { el.textContent = f(to); return; }
    const step = (t) => { const k = Math.min(1, (t - t0) / 700), e = 1 - (1 - k) ** 3; el.textContent = f(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const back = (label = "Back") => `<button class="back" type="button">${I.back}${label}</button>`;
  const acctOf = (addr) => st.accounts.find((a) => lower(a.address) === lower(addr));
  const nameOf = (addr) => acctOf(addr)?.name || short(addr);
  const isLocal = () => !!st.network?.local;

  async function refreshState() {
    st = await api("state");
    const top = $("#top");
    top.classList.toggle("hidden", !(st.initialized && st.unlocked));
    $("#netName").textContent = st.network?.name || "Network";
    return st;
  }
  async function checkNet() {
    const r = await api("ping");
    $("#netDot").className = "dot " + (r.ok ? "ok" : "bad");
    $("#netPill").title = r.ok ? `${st.network.name}: block ${r.block}` : `Can’t reach ${st.network.rpc}`;
    return r;
  }

  /* ================= onboarding ================= */
  const heroArt = `<svg class="hero-art" viewBox="0 0 150 120" aria-hidden="true">
      <path class="ln" pathLength="1" d="M75 22L40 58M75 22L110 58M40 58L22 96M40 58L58 96M110 58L92 96M110 58L128 96" style="animation-delay:.3s"/>
      <circle class="rt" cx="75" cy="20" r="11" style="animation-delay:.9s"/>
      <circle class="nd" cx="40" cy="58" r="7" style="animation-delay:.6s"/><circle class="nd" cx="110" cy="58" r="7" style="animation-delay:.65s"/>
      ${[22, 58, 92, 128].map((x, i) => `<rect class="nd" x="${x - 10}" y="92" width="20" height="20" rx="4" style="animation-delay:${0.1 + i * 0.08}s"/>`).join("")}
    </svg>`;
  function welcome() {
    show(`
      <div class="hero">${heroArt}<h1>LamportWallet</h1><p class="muted">Your own crypto wallet, with quantum-safe vaults built in.</p></div>
      <div class="feature-list">
        <div>${I.key}<span>Your keys stay in this browser, locked with your password</span></div>
        <div>${I.globe}<span>Connect to websites and approve every payment yourself</span></div>
        <div>${I.vault}<span>Quantum-safe vaults signed with single-use Lamport keys</span></div>
      </div>
      <button class="btn primary wide" id="goCreate" type="button">Create a new wallet</button>
      <button class="btn ghost wide" id="goRestore" type="button">I already have a 12-word phrase</button>`, "up", (el) => {
      $("#goCreate", el).addEventListener("click", createPassword);
      $("#goRestore", el).addEventListener("click", () => restore(false));
    });
  }
  function createPassword() {
    show(`
      <button class="back" type="button" id="b0">${I.back}Back</button>
      <div class="dots"><i class="on"></i><i></i><i></i></div>
      <h1>Create a password</h1>
      <p class="muted small">It unlocks LamportWallet on this browser only. It is not sent anywhere.</p>
      <label class="field">New password (8 or more characters)<input type="password" id="pw1" autocomplete="new-password"></label>
      <label class="field">Type it again<input type="password" id="pw2" autocomplete="new-password"><span class="err" id="pwErr"></span></label>
      <label class="check"><input type="checkbox" id="pwOk"><span>I understand LamportWallet can’t recover this password for me.</span></label>
      <button class="btn primary wide" id="mk" type="button" disabled>Create wallet</button>`, "r", (el) => {
      $("#b0", el).replaceWith($("#b0", el).cloneNode(true));
      $("#b0", el).addEventListener("click", () => welcome());
      const upd = () => { $("#mk", el).disabled = !($("#pw1", el).value.length >= 8 && $("#pw1", el).value === $("#pw2", el).value && $("#pwOk", el).checked); $("#pwErr", el).textContent = $("#pw2", el).value && $("#pw1", el).value !== $("#pw2", el).value ? "The two passwords are different." : ""; };
      ["#pw1", "#pw2", "#pwOk"].forEach((s) => $(s, el).addEventListener("input", upd));
      $("#mk", el).addEventListener("click", async (e) => {
        busy(e.currentTarget, true);
        try { const r = await api("create", $("#pw1", el).value); await refreshState(); showPhrase(r.phrase); }
        catch (x) { toast("err", "Could not create the wallet", msg(x)); busy($("#mk", el), false); }
      });
    });
  }
  function phraseGrid(words, blur) {
    return `<div class="phrase${blur ? " blur" : ""}" id="phrase">${words.map((w, i) => `<div><b>${i + 1}.</b>${esc(w)}</div>`).join("")}
      ${blur ? `<button class="reveal" id="reveal" type="button">${I.eye}Tap to reveal your words<small class="muted">Make sure nobody is watching</small></button>` : ""}</div>`;
  }
  function showPhrase(phrase) {
    const words = phrase.split(" ");
    show(`
      <div class="dots"><i class="on"></i><i class="on"></i><i></i></div>
      <h1>Your secret 12 words</h1>
      <p class="muted small">These words are the master key to all your accounts. Write them on paper, in order, and keep them safe. Anyone who has them can take your money.</p>
      ${phraseGrid(words, true)}
      <div class="warnbox">Never type these words into a website or share them with anyone, not even “support”.</div>
      <button class="btn primary wide" id="wrote" type="button" disabled>I wrote them down</button>
      <button class="btn ghost wide" id="later" type="button">Remind me later</button>`, "r", (el) => {
      $("#reveal", el).addEventListener("click", () => { $("#phrase", el).classList.remove("blur"); $("#reveal", el).remove(); $("#wrote", el).disabled = false; });
      $("#wrote", el).addEventListener("click", () => quiz(words));
      $("#later", el).addEventListener("click", () => { toast("info", "Wallet ready", "You can see your 12 words later in the menu."); home(); });
    });
  }
  function quiz(words) {
    const pick = [...Array(12).keys()].sort(() => Math.random() - 0.5).slice(0, 3).sort((a, b) => a - b);
    const qs = pick.map((i) => {
      const others = words.filter((_, k) => k !== i).sort(() => Math.random() - 0.5).slice(0, 2);
      return { i, opts: [words[i], ...others].sort(() => Math.random() - 0.5) };
    });
    show(`
      <div class="dots"><i class="on"></i><i class="on"></i><i class="on"></i></div>
      <h1>Check your words</h1>
      <p class="muted small">Pick the right word for each number.</p>
      <div class="quiz">${qs.map((q, n) => `<div class="q"><b>Word #${q.i + 1}</b><div class="opts" data-q="${n}">${q.opts.map((o) => `<button type="button" data-w="${esc(o)}">${esc(o)}</button>`).join("")}</div></div>`).join("")}</div>
      <button class="btn primary wide" id="qDone" type="button" disabled>Finish</button>`, "r", (el) => {
      const ans = {};
      $$(".opts", el).forEach((box) => box.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        const q = qs[Number(box.dataset.q)];
        $$("button", box).forEach((x) => x.classList.remove("sel", "wrong"));
        if (b.dataset.w === words[q.i]) { b.classList.add("sel"); ans[box.dataset.q] = true; }
        else { b.classList.add("wrong"); ans[box.dataset.q] = false; }
        $("#qDone", el).disabled = !(Object.values(ans).filter(Boolean).length === 3);
      }));
      $("#qDone", el).addEventListener("click", () => { toast("ok", "Wallet ready", "Your 12 words are confirmed."); home(); });
    });
  }
  function restore(replacing) {
    show(`
      <button class="back" type="button" id="b0">${I.back}Back</button>
      <h1>Restore with your 12 words</h1>
      ${replacing ? `<div class="warnbox">This replaces the wallet on this browser. Accounts you imported with a private key and vault keys will be removed unless you have backups.</div>` : ""}
      <label class="field">12-word phrase<textarea id="ph" spellcheck="false" placeholder="word1 word2 word3 …"></textarea></label>
      <div class="infobox">Tip for testing: copy the <b>MNEMONIC</b> words at the top of Ganache to get all its test accounts with their ETH.</div>
      <label class="field">New password (8 or more characters)<input type="password" id="pw1" autocomplete="new-password"></label>
      <label class="field">Type it again<input type="password" id="pw2" autocomplete="new-password"></label>
      <button class="btn primary wide" id="rs" type="button">Restore wallet</button>`, "r", (el) => {
      $("#b0", el).replaceWith($("#b0", el).cloneNode(true));
      $("#b0", el).addEventListener("click", () => (st.initialized ? unlock() : welcome()));
      $("#rs", el).addEventListener("click", async (e) => {
        if ($("#pw1", el).value !== $("#pw2", el).value) { toast("err", "The two passwords are different"); return; }
        busy(e.currentTarget, true);
        try { await api("restore", $("#ph", el).value, $("#pw1", el).value); await refreshState(); toast("ok", "Wallet restored", `${st.accounts.length} account ready`); home(); }
        catch (x) { toast("err", "Could not restore", msg(x)); busy($("#rs", el), false); }
      });
    });
  }
  function unlock() {
    show(`
      <div class="hero">${heroArt}<h1>Welcome back</h1><p class="muted">Enter your password to unlock.</p></div>
      <label class="field">Password<input type="password" id="pw" autocomplete="current-password"><span class="err" id="err"></span></label>
      <button class="btn primary wide" id="un" type="button">Unlock</button>
      <button class="btn ghost wide" id="forgot" type="button">Forgot password? Restore with your 12 words</button>`, "up", (el) => {
      const go = async () => {
        const b = $("#un", el); busy(b, true);
        try { await api("unlock", $("#pw", el).value); await refreshState(); await afterUnlock(); }
        catch (x) { $("#err", el).textContent = msg(x); $("#pw", el).select(); busy(b, false); }
      };
      $("#un", el).addEventListener("click", go);
      $("#pw", el).addEventListener("keydown", (e) => e.key === "Enter" && go());
      $("#forgot", el).addEventListener("click", () => restore(true));
      setTimeout(() => $("#pw", el)?.focus(), 50);
    });
  }
  async function afterUnlock() {
    if (st.pending?.length) return approval(st.pending[0].id);
    home("up");
  }

  /* ================= home ================= */
  async function home(dir = "up") {
    await refreshState();
    if (!st.initialized) return welcome();
    if (!st.unlocked) return unlock();
    if (st.pending?.length && host.isApprovalWindow) return approval(st.pending[0].id);
    const sel = st.selected;
    const el = show(`
      <div class="acct">
        <button class="acct-btn" id="acctBtn" type="button">${blockie(sel)}<span><span class="acct-name">${esc(nameOf(sel))}${I.chev}</span></span></button>
        <span class="spacer"></span>
        <button class="addr-copy" id="addrCopy" type="button" title="Copy address">${short(sel)}${I.copy}</button>
      </div>
      <div class="balance"><div class="num"><span id="bal" data-v="0">…</span> <small>ETH</small></div><div class="sub" id="balSub">${esc(st.network?.name || "")}</div></div>
      <div class="actions">
        <button class="act" id="aSend" type="button"><span class="act-ic">${I.send}</span>Send</button>
        <button class="act" id="aRecv" type="button"><span class="act-ic">${I.recv}</span>Receive</button>
        <button class="act" id="aDrop" type="button" ${isLocal() ? "" : "disabled"}><span class="act-ic">${I.drop}</span>Test ETH</button>
        <button class="act vault" id="aVault" type="button"><span class="act-ic">${I.vault}</span>Vault</button>
      </div>
      <div class="tabs${homeTab === "vaults" ? " second" : ""}" role="tablist">
        <button type="button" role="tab" data-t="activity" aria-selected="${homeTab === "activity"}">Activity</button>
        <button type="button" role="tab" data-t="vaults" aria-selected="${homeTab === "vaults"}">Quantum vaults</button>
        <span class="ink"></span>
      </div>
      <div id="tabBody"><div class="list"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div></div>`, dir, (el) => {
      $("#acctBtn", el).addEventListener("click", accountsSheet);
      $("#addrCopy", el).addEventListener("click", (e) => copy(sel, e.currentTarget));
      $("#aSend", el).addEventListener("click", () => sendForm());
      $("#aRecv", el).addEventListener("click", receive);
      $("#aDrop", el).addEventListener("click", async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { await api("faucet", "10"); toast("ok", "10 test ETH on the way", "From the network’s own test account"); setTimeout(loadHome, 1200); }
        catch (x) { toast("err", "No test ETH", msg(x)); }
        b.disabled = false;
      });
      $("#aVault", el).addEventListener("click", () => { homeTab = "vaults"; switchTab(el); });
      $$(".tabs button", el).forEach((b) => b.addEventListener("click", () => { homeTab = b.dataset.t; switchTab(el); }));
    });
    checkNet();
    await loadHome(el);
    pollTimer = setInterval(() => current === el && loadHome(el, true), 5000);
  }
  function switchTab(el) {
    $(".tabs", el).classList.toggle("second", homeTab === "vaults");
    $$(".tabs button", el).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.t === homeTab)));
    loadHome(el);
  }
  async function loadHome(el = current, quiet = false) {
    if (!el || !$("#bal", el)) return;
    try {
      const bal = await api("balance", st.selected);
      countUp($("#bal", el), Number(E.formatEther(BigInt(bal))));
      $("#balSub", el).textContent = st.network?.name;
    } catch { $("#bal", el).textContent = "–"; $("#balSub", el).textContent = `Can’t reach ${st.network?.name}. Is it running?`; }
    const body = $("#tabBody", el);
    if (homeTab === "activity") {
      let list = [];
      try { list = await api("history", st.selected); } catch { /* offline */ }
      if (current !== el || homeTab !== "activity") return;
      body.innerHTML = list.length ? `<div class="list">${list.slice(0, 30).map((t, i) => txRow(t, quiet ? 0 : i)).join("")}</div>`
        : `<div class="empty">${I.clock}<b>No activity yet</b><span class="small">${isLocal() ? "Tap “Test ETH” to get some ETH, then send a payment." : "Receive or send ETH to see it here."}</span></div>`;
      $$(".item", body).forEach((b, i) => b.addEventListener("click", () => txSheet(list[i])));
    } else {
      let vs = [];
      try { vs = await api("vaults"); } catch { /* */ }
      const infos = await Promise.all(vs.map((v) => api("vaultInfo", v.address).catch(() => null)));
      if (current !== el || homeTab !== "vaults") return;
      body.innerHTML = `<div class="list">${vs.map((v, i) => vaultRow(v, infos[i], quiet ? 0 : i)).join("")}</div>
        ${vs.length ? "" : `<div class="empty">${I.vault}<b>No quantum vaults yet</b><span class="small">A vault holds ETH that only single-use Lamport keys can move. Quantum computers can’t break them.</span></div>`}
        <div class="row" style="margin-top:10px"><button class="btn primary" id="vNew" type="button">${I.plus}New vault</button><button class="btn ghost" id="vImp" type="button">Add existing</button></div>`;
      $$(".item", body).forEach((b, i) => b.addEventListener("click", () => vaultDetail(vs[i].address)));
      $("#vNew", body).addEventListener("click", vaultCreate);
      $("#vImp", body).addEventListener("click", vaultImport);
    }
  }
  function txRow(t, i) {
    const mine = lower(t.from) === lower(st.selected);
    const kind = t.kind || (mine ? "send" : "receive");
    const isIn = kind === "receive";
    const icon = isIn ? `<span class="ic in">${I.recv}</span>` : kind === "vault" || kind === "deploy" ? `<span class="ic q">${I.vault}</span>` : kind === "contract" ? `<span class="ic">${I.contract}</span>` : `<span class="ic out">${I.send}</span>`;
    const title = t.title || (isIn ? `Received from ${nameOf(t.from)}` : kind === "deploy" ? "Created a contract" : kind === "contract" ? "Contract interaction" : `Sent to ${nameOf(t.to)}`);
    const when = new Date(t.time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const status = t.status === "pending" ? `<span class="pending-dot"></span><span class="st-pending">Pending</span>` : t.status === "failed" ? `<span class="st-failed">Failed</span>` : "";
    const v = BigInt(t.value || 0);
    return `<button class="item" type="button" style="--d:${i * 40}ms">${icon}<span class="mid"><span class="t1">${esc(title)}</span><span class="t2">${status || when}${t.origin ? ` · ${esc(new URL(t.origin).host)}` : ""}</span></span>
      <span class="amt ${isIn ? "in" : "out"}">${v > 0n ? `${isIn ? "+" : "−"}${fmt(v)} ETH` : ""}</span></button>`;
  }
  function vaultRow(v, info, i) {
    if (!info) return `<button class="item" type="button" style="--d:${i * 40}ms"><span class="ic q">${I.vault}</span><span class="mid"><span class="t1">${esc(v.name)}</span><span class="t2">Can’t read this vault right now</span></span></button>`;
    const off = 100.5 * (1 - info.left / info.total);
    return `<button class="item vault" type="button" style="--d:${i * 40}ms">
      <svg class="ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" class="tr"/><circle cx="20" cy="20" r="16" class="fl" style="stroke-dashoffset:${off}"/></svg>
      <span class="mid"><span class="t1">${esc(v.name)}</span><span class="t2">${info.left} of ${info.total} payments left${info.haveKeys ? "" : " · keys missing"}</span></span>
      <span class="amt">${fmt(info.balance)} ETH<small class="muted">${short(v.address, 4, 4)}</small></span></button>`;
  }
  function txSheet(t) {
    sheet(`<h2>Transaction</h2>
      <div class="card">
        <div class="kv"><span>Status</span><span class="st-${t.status}">${{ pending: "Pending", done: "Confirmed", failed: "Failed", unknown: "Unknown" }[t.status] || t.status}</span></div>
        ${t.block != null ? `<div class="kv"><span>Block</span><span>${t.block}</span></div>` : ""}
        <div class="kv"><span>From</span><span class="mono">${short(t.from, 8, 6)}</span></div>
        <div class="kv"><span>To</span><span class="mono">${t.to ? short(t.to, 8, 6) : "New contract"}</span></div>
        ${t.contract ? `<div class="kv"><span>Contract made</span><span class="mono">${short(t.contract, 8, 6)}</span></div>` : ""}
        <div class="kv"><span>Amount</span><span>${fmt(t.value || 0, 6)} ETH</span></div>
        ${t.gasUsed ? `<div class="kv"><span>Network fee (gas used)</span><span>${Number(t.gasUsed).toLocaleString()}</span></div>` : ""}
        ${t.origin ? `<div class="kv"><span>Asked by</span><span>${esc(t.origin)}</span></div>` : ""}
        <div class="kv"><span>Time</span><span>${new Date(t.time).toLocaleString()}</span></div>
      </div>
      <button class="btn ghost wide" id="cpH" type="button">${I.copy}Copy transaction hash</button>`, (sh, close) => {
      $("#cpH", sh).addEventListener("click", () => { copy(t.hash); close(); });
    });
  }

  /* ---------- sheets: accounts, networks, menu ---------- */
  async function accountsSheet() {
    const bals = await api("balances").catch(() => ({}));
    sheet(`<h2>Your accounts</h2>
      <div class="list">${st.accounts.map((a) => `<button class="opt${lower(a.address) === lower(st.selected) ? " sel" : ""}" type="button" data-a="${a.address}">${blockie(a.address)}<span class="mid"><b>${esc(a.name)}</b><div class="t2">${short(a.address)} · ${bals[a.address] != null ? fmt(bals[a.address]) + " ETH" : "–"}${a.kind === "imported" ? " · imported" : ""}</div></span>${lower(a.address) === lower(st.selected) ? I.tick : ""}</button>`).join("")}</div>
      <button class="btn ghost wide" id="addA" type="button">${I.plus}Add a new account</button>
      <button class="btn ghost wide" id="impA" type="button">${I.key}Import an account (private key)</button>`, (sh, close) => {
      $$("[data-a]", sh).forEach((b) => b.addEventListener("click", async () => { await api("select", b.dataset.a); close(); home("l"); }));
      $("#addA", sh).addEventListener("click", async () => { await api("addAccount"); close(); toast("ok", "New account added"); home("r"); });
      $("#impA", sh).addEventListener("click", () => { close(); importAccount(); });
    });
  }
  function importAccount() {
    show(`${back()}<h1>Import an account</h1>
      <p class="muted small">Paste a private key, for example from Ganache (key icon next to an account). Imported accounts are not covered by your 12 words.</p>
      <label class="field">Private key<input id="pk" type="password" spellcheck="false" placeholder="0x…"></label>
      <label class="field">Name (optional)<input id="nm" placeholder="Ganache account"></label>
      <button class="btn primary wide" id="go" type="button">Import</button>`, "r", (el) => {
      $("#go", el).addEventListener("click", async (e) => {
        busy(e.currentTarget, true);
        try { await api("importAccount", $("#pk", el).value, $("#nm", el).value); toast("ok", "Account imported"); home("l"); }
        catch (x) { toast("err", "Could not import", msg(x)); busy($("#go", el), false); }
      });
    });
  }
  async function networkSheet() {
    sheet(`<h2>Networks</h2>
      <div class="list">${st.networks.map((n) => `<button class="opt${n.chainId === st.chainId ? " sel" : ""}" type="button" data-c="${n.chainId}"><span class="ic">${I.net}</span><span class="mid"><b>${esc(n.name)}</b><div class="t2">Chain ${n.chainId} · ${esc(n.rpc)}</div></span>${n.chainId === st.chainId ? I.tick : ""}</button>`).join("")}</div>
      <button class="btn ghost wide" id="addN" type="button">${I.plus}Add a network</button>`, (sh, close) => {
      $$("[data-c]", sh).forEach((b) => b.addEventListener("click", async () => { await api("setNetwork", Number(b.dataset.c)); close(); toast("info", "Network changed", st.networks.find((n) => n.chainId === Number(b.dataset.c)).name); home("l"); }));
      $("#addN", sh).addEventListener("click", () => { close(); addNetwork(); });
    });
  }
  function addNetwork() {
    show(`${back()}<h1>Add a network</h1>
      <label class="field">Name<input id="nn" placeholder="My Ganache"></label>
      <label class="field">RPC address<input id="nr" placeholder="http://127.0.0.1:7545" spellcheck="false"></label>
      <label class="field">Chain ID (optional, checked automatically)<input id="nc" inputmode="numeric" placeholder="1337"></label>
      <button class="btn primary wide" id="go" type="button">Add and switch</button>`, "r", (el) => {
      $("#go", el).addEventListener("click", async (e) => {
        busy(e.currentTarget, true);
        try { const id = await api("addNetwork", { name: $("#nn", el).value, rpc: $("#nr", el).value.trim(), chainId: $("#nc", el).value ? Number($("#nc", el).value) : undefined }); await api("setNetwork", id); toast("ok", "Network added"); home("l"); }
        catch (x) { toast("err", "Could not add the network", msg(x)); busy($("#go", el), false); }
      });
    });
  }
  function menuSheet() {
    sheet(`<h2>Menu</h2>
      <button class="menu-btn" data-m="acct" type="button">${I.user}Account details</button>
      <button class="menu-btn" data-m="sites" type="button">${I.globe}Connected sites</button>
      <button class="menu-btn" data-m="nets" type="button">${I.net}Networks</button>
      <button class="menu-btn" data-m="phrase" type="button">${I.eye}Show my 12 words</button>
      <button class="menu-btn" data-m="auto" type="button">${I.clock}Auto-lock</button>
      ${host.expand ? `<button class="menu-btn" data-m="expand" type="button">${I.expand}Open in a full tab</button>` : ""}
      <button class="menu-btn" data-m="lock" type="button">${I.lock}Lock now</button>
      <button class="menu-btn" data-m="reset" type="button" style="color:var(--coral)">${I.trash}Remove wallet from this browser</button>`, (sh, close) => {
      $$("[data-m]", sh).forEach((b) => b.addEventListener("click", async () => {
        close();
        const m = b.dataset.m;
        if (m === "acct") accountDetails();
        if (m === "sites") sitesScreen();
        if (m === "nets") networkSheet();
        if (m === "phrase") revealPhrase();
        if (m === "auto") autoLock();
        if (m === "expand") host.expand();
        if (m === "lock") { await api("lock"); await refreshState(); unlock(); }
        if (m === "reset") resetWallet();
      }));
    });
  }
  function passwordGate(title, text, onOk) {
    show(`${back()}<h1>${esc(title)}</h1><p class="muted small">${esc(text)}</p>
      <label class="field">Password<input type="password" id="pw"></label>
      <button class="btn primary wide" id="go" type="button">Continue</button><div id="out"></div>`, "r", (el) => {
      $("#go", el).addEventListener("click", async (e) => {
        busy(e.currentTarget, true);
        try { await onOk($("#pw", el).value, $("#out", el)); $("#go", el).remove(); $("#pw", el).closest(".field").remove(); }
        catch (x) { toast("err", msg(x)); busy($("#go", el), false); }
      });
    });
  }
  function revealPhrase() {
    passwordGate("Your 12 words", "Enter your password to see them. Never share them.", async (pw, out) => {
      const p = await api("revealPhrase", pw);
      out.innerHTML = phraseGrid(p.split(" "), false);
    });
  }
  function accountDetails() {
    const a = acctOf(st.selected);
    show(`${back()}<div class="recv">${blockie(a.address)}<h1>${esc(a.name)}</h1></div>
      <label class="field">Name<input id="nm" value="${esc(a.name)}" maxlength="24"></label>
      <button class="btn ghost wide" id="sv" type="button">Save name</button>
      <div class="addr-box">${a.address}</div>
      <button class="btn ghost wide" id="pk" type="button">${I.key}Show private key</button>`, "r", (el) => {
      $("#sv", el).addEventListener("click", async () => { await api("rename", a.address, $("#nm", el).value); await refreshState(); toast("ok", "Name saved"); });
      $("#pk", el).addEventListener("click", () => passwordGate("Private key", "Anyone with this key controls this account. Never share it.", async (pw, out) => {
        const k = await api("exportKey", a.address, pw);
        out.innerHTML = `<div class="warnbox">Keep this private.</div><div class="addr-box">${k}</div>`;
      }));
    });
  }
  async function sitesScreen() {
    await refreshState();
    const sites = Object.entries(st.sites || {});
    show(`${back()}<h1>Connected sites</h1><p class="muted small">These websites can see your address and ask you to approve payments.</p>
      <div class="list">${sites.length ? sites.map(([o, s]) => `<div class="site"><span class="fav">${esc(new URL(o).host[0].toUpperCase())}</span><span class="mid" style="flex:1;min-width:0"><b>${esc(new URL(o).host)}</b><div class="small muted">${s.accounts.map((x) => esc(nameOf(x))).join(", ")}</div></span><button class="btn danger" data-o="${esc(o)}" type="button">Disconnect</button></div>`).join("") : `<div class="empty">${I.globe}<b>No connected sites</b></div>`}</div>`, "r", (el) => {
      $$("[data-o]", el).forEach((b) => b.addEventListener("click", async () => { await api("disconnect", b.dataset.o); toast("ok", "Disconnected"); sitesScreen(); }));
    });
  }
  function autoLock() {
    show(`${back()}<h1>Auto-lock</h1><p class="muted small">Lock the wallet after this many minutes without use.</p>
      <div class="list">${[5, 15, 30, 60, 0].map((m) => `<button class="opt${st.autoLock === m ? " sel" : ""}" data-m="${m}" type="button"><span class="mid"><b>${m ? `${m} minutes` : "Never (not safe)"}</b></span>${st.autoLock === m ? I.tick : ""}</button>`).join("")}</div>`, "r", (el) => {
      $$("[data-m]", el).forEach((b) => b.addEventListener("click", async () => { await api("setAutoLock", Number(b.dataset.m)); await refreshState(); toast("ok", "Saved"); autoLock(); }));
    });
  }
  function resetWallet() {
    show(`${back()}<h1>Remove this wallet?</h1>
      <div class="warnbox">This deletes the wallet from this browser. You can only get it back with your 12 words. Vault keys and imported accounts are lost unless you backed them up.</div>
      <label class="field">Type REMOVE to confirm<input id="cf"></label>
      <button class="btn danger wide" id="go" type="button">Remove wallet</button>`, "r", (el) => {
      $("#go", el).addEventListener("click", async () => {
        if ($("#cf", el).value.trim() !== "REMOVE") { toast("err", "Type REMOVE to confirm"); return; }
        await api("reset"); await refreshState(); welcome();
      });
    });
  }

  /* ================= send & receive ================= */
  function receive() {
    show(`${back()}<div class="recv">${blockie(st.selected)}<h1>${esc(nameOf(st.selected))}</h1>
      <p class="muted small">Share this address to receive ETH on ${esc(st.network.name)}.</p>
      <div class="addr-box" id="ab">${st.selected}</div>
      <button class="btn primary wide" id="cp" type="button">${I.copy}Copy address</button></div>`, "r", (el) => {
      $("#cp", el).addEventListener("click", () => copy(st.selected));
    });
  }
  function sendForm(pre = {}) {
    const others = st.accounts.filter((a) => lower(a.address) !== lower(st.selected));
    show(`${back()}<h1>Send ETH</h1>
      <div class="site">${blockie(st.selected)}<span><b>From ${esc(nameOf(st.selected))}</b><div class="small muted" id="fb">Balance …</div></span></div>
      <label class="field">To<input id="to" placeholder="0x… address" spellcheck="false" value="${esc(pre.to || "")}"><span class="err" id="toErr"></span></label>
      ${others.length ? `<div class="opts" style="display:flex;gap:6px;flex-wrap:wrap">${others.map((a) => `<button class="pill" type="button" data-a="${a.address}">${esc(a.name)}</button>`).join("")}</div>` : ""}
      <label class="field">Amount<span class="input-row"><input id="amt" inputmode="decimal" placeholder="0.0" value="${esc(pre.amount || "")}"><span class="tag">ETH <button type="button" id="max">Max</button></span></span><span class="err" id="amtErr"></span></label>
      <button class="btn primary wide" id="next" type="button">Continue</button>`, "r", async (el) => {
      let bal = 0n;
      api("balance", st.selected).then((b) => { bal = BigInt(b); $("#fb", el).textContent = `Balance ${fmt(b)} ETH`; });
      $$("[data-a]", el).forEach((b) => b.addEventListener("click", () => { $("#to", el).value = b.dataset.a; }));
      $("#max", el).addEventListener("click", async () => {
        try { const est = await api("estimate", { to: $("#to", el).value || st.selected, value: "1" }); const v = bal - BigInt(est.fee) * 2n; $("#amt", el).value = v > 0n ? E.formatEther(v) : "0"; } catch { /* */ }
      });
      $("#next", el).addEventListener("click", async (e) => {
        const to = $("#to", el).value.trim();
        $("#toErr", el).textContent = E.isAddress(to) ? "" : "Enter a full 0x address (42 characters).";
        let v = 0n;
        try { v = E.parseEther($("#amt", el).value || "0"); } catch { /* */ }
        $("#amtErr", el).textContent = v > 0n ? (v > bal ? "That is more than your balance." : "") : "Enter an amount above 0.";
        if (!E.isAddress(to) || v <= 0n || v > bal) return;
        busy(e.currentTarget, true);
        try { const est = await api("estimate", { to, value: v.toString() }); confirmSend(to, v, est); }
        catch (x) { toast("err", "Can’t estimate the fee", msg(x)); busy($("#next", el), false); }
      });
    });
  }
  function flowRow(fromAddr, toLabel, toAddr) {
    return `<div class="flow"><div class="who">${blockie(fromAddr)}<span>${esc(nameOf(fromAddr))}</span></div>
      <svg class="arrow" viewBox="0 0 40 16"><path d="M2 8h34M30 3l6 5-6 5"/></svg>
      <div class="who">${toAddr ? blockie(toAddr) : `<span class="ic q">${I.contract}</span>`}<span>${esc(toLabel)}</span></div></div>`;
  }
  function confirmSend(to, v, est) {
    const total = v + BigInt(est.fee);
    show(`<button class="back" type="button" id="b0">${I.back}Edit</button><h1>Confirm payment</h1>
      ${flowRow(st.selected, acctOf(to) ? nameOf(to) : short(to), to)}
      <div class="card">
        <div class="kv big"><span>Amount</span><span>${fmt(v, 6)} ETH</span></div>
        <div class="kv"><span>Network fee (estimate)</span><span>${fmt(est.fee, 6)} ETH</span></div>
        <div class="kv total"><span>Total</span><span>${fmt(total, 6)} ETH</span></div>
      </div>
      <div class="row"><button class="btn ghost" id="no" type="button">Cancel</button><button class="btn primary" id="yes" type="button">Confirm</button></div>`, "r", (el) => {
      $("#b0", el).replaceWith($("#b0", el).cloneNode(true));
      $("#b0", el).addEventListener("click", () => sendForm({ to, amount: E.formatEther(v) }));
      $("#no", el).addEventListener("click", () => home("l"));
      $("#yes", el).addEventListener("click", async (e) => {
        busy(e.currentTarget, true);
        let hash;
        try { hash = await api("send", { to, valueEth: E.formatEther(v) }); }
        catch (x) { toast("err", "Not sent", msg(x)); busy($("#yes", el), false); return; }
        sending(hash, `${fmt(v, 6)} ETH to ${acctOf(to) ? nameOf(to) : short(to)}`);
      });
    });
  }
  async function sending(hash, label) {
    const el = show(`<h1>Sending</h1><p class="muted">${esc(label)}</p>
      <div class="prog"><ol>
        <li class="done"><span class="pip"></span><div><b>Signed in your wallet</b><small>With your account key</small></div></li>
        <li class="now" id="s2"><span class="pip"></span><div><b>Sent to the network</b><small class="mono">${short(hash, 10, 8)}</small></div></li>
        <li id="s3"><span class="pip"></span><div><b>Confirmed in a block</b><small id="s3t">Waiting…</small></div></li>
      </ol></div>
      <div id="fin"></div>`, "r");
    for (let i = 0; i < 120; i++) {
      await sleep(700);
      const list = await api("history", st.selected).catch(() => []);
      const t = list.find((x) => x.hash === hash);
      if (t && t.status !== "pending") {
        $("#s2", el).className = "done";
        $("#s3", el).className = t.status === "done" ? "done" : "fail";
        $("#s3t", el).textContent = t.status === "done" ? `Block ${t.block}` : "Failed";
        $("#fin", el).innerHTML = `<div class="done-art"><svg class="seal${t.status === "done" ? "" : " bad"}" viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="r"/><path d="M26 41l9 9 19-20" class="c"/></svg><h2>${t.status === "done" ? "Sent" : "The payment failed"}</h2></div><button class="btn primary wide" id="ok" type="button">Done</button>`;
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
        $("#ok", el).addEventListener("click", () => home("l"));
        return;
      }
    }
  }

  /* ================= quantum vaults ================= */
  function vaultCreate() {
    show(`${back()}<h1>New quantum vault</h1>
      <p class="muted small">A vault is a smart contract that only moves ETH with a single-use Lamport signature plus a Merkle proof. Your current account pays the network fee.</p>
      <label class="field">Name<input id="nm" placeholder="Savings"></label>
      <div class="field">Payments before new keys are needed
        <div class="row" id="seg">${[[2, 4], [3, 8], [4, 16]].map(([d, n]) => `<button class="btn ${d === 3 ? "primary" : "ghost"}" type="button" data-d="${d}">${n}</button>`).join("")}</div></div>
      <label class="field">Money to put in<span class="input-row"><input id="dep" inputmode="decimal" value="2"><span class="tag">ETH</span></span></label>
      <div class="infobox">The single-use keys are made here and saved inside your wallet, locked with your password. Only a 32-byte master fingerprint goes on the blockchain.</div>
      <button class="btn primary wide" id="go" type="button">Create vault</button>`, "r", (el) => {
      let depth = 3;
      $$("#seg button", el).forEach((b) => b.addEventListener("click", () => { depth = Number(b.dataset.d); $$("#seg button", el).forEach((x) => x.className = `btn ${x === b ? "primary" : "ghost"}`); }));
      $("#go", el).addEventListener("click", async () => {
        const id = await api("startVaultCreate", depth, $("#dep", el).value || "0", $("#nm", el).value.trim());
        vaultCreating(id, 2 ** depth);
      });
    });
  }
  async function vaultCreating(id, n) {
    const el = show(`<h1>Building your vault</h1>
      <div class="prog"><ol>
        <li id="c1"><span class="pip"></span><div><b>Making single-use keys</b><small id="c1t">0 of ${n}</small><div class="keygrid">${Array.from({ length: n }, () => "<i></i>").join("")}</div></div></li>
        <li id="c2"><span class="pip"></span><div><b>Building the key tree</b><small>Pairs of key codes hashed up to one master fingerprint</small></div></li>
        <li id="c3"><span class="pip"></span><div><b>Saving it on the blockchain</b><small>Deploying the vault contract</small></div></li>
        <li id="c4"><span class="pip"></span><div><b>Ready</b><small id="c4t"></small></div></li>
      </ol></div><div id="fin"></div>`, "r");
    for (;;) {
      await sleep(250);
      const t = await api("progress", id);
      if (!t) break;
      [1, 2, 3, 4].forEach((k) => { $(`#c${k}`, el).className = k < t.step || (t.done && !t.error) ? "done" : k === t.step ? (t.error ? "fail" : "now") : ""; });
      $("#c1t", el).textContent = `${t.n} of ${n} (${(t.n * 512).toLocaleString()} secrets)`;
      $$(".keygrid i", el).forEach((g, i) => g.classList.toggle("on", i < t.n));
      if (t.done) {
        if (t.error) { $("#fin", el).innerHTML = `<div class="warnbox">${esc(t.error)}</div><button class="btn ghost wide" id="ok" type="button">Back</button>`; }
        else {
          $("#c4t", el).textContent = `Block ${t.result.block}`;
          $("#fin", el).innerHTML = `<div class="done-art"><svg class="seal" viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="r"/><path d="M26 41l9 9 19-20" class="c"/></svg><h2>Vault ready</h2><p class="muted small mono">${short(t.result.address, 8, 6)}</p></div><button class="btn primary wide" id="ok" type="button">Open vault</button>`;
        }
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
        $("#ok", el).addEventListener("click", () => (t.error ? home("l") : vaultDetail(t.result.address)));
        break;
      }
    }
  }
  async function vaultDetail(addr) {
    const vs = await api("vaults");
    const v = vs.find((x) => lower(x.address) === lower(addr)) || { name: "Vault", address: addr };
    const el = show(`${back()}<div class="recv"><span class="ic q" style="width:56px;height:56px">${I.vault}</span><h1>${esc(v.name)}</h1><button class="addr-copy" id="cp" type="button">${short(addr, 8, 6)}${I.copy}</button></div>
      <div class="balance"><div class="num"><span id="vb" data-v="0">…</span> <small>ETH</small></div><div class="sub"><span class="badge q">${I.shield.replace("<svg", '<svg width="12" height="12" style="fill:none;stroke:currentColor;stroke-width:2"')}Quantum-safe</span></div></div>
      <div class="card" id="vi"><div class="skel"></div></div>
      <div class="row"><button class="btn primary" id="vs" type="button">${I.send}Send</button><button class="btn ghost" id="vd" type="button">${I.plus}Add money</button></div>
      <div class="row"><button class="btn ghost" id="vbk" type="button">${I.file}Back up keys</button><button class="btn ghost" id="vrm" type="button">Remove</button></div>`, "r", (el) => {
      $("#cp", el).addEventListener("click", (e) => copy(addr, e.currentTarget));
    });
    let info;
    try { info = await api("vaultInfo", addr); }
    catch (x) { $("#vi", el).innerHTML = `<div class="warnbox">${esc(msg(x))}</div>`; return; }
    countUp($("#vb", el), Number(E.formatEther(BigInt(info.balance))));
    const off = 100.5 * (1 - info.left / info.total);
    $("#vi", el).innerHTML = `
      <div class="vault"><svg class="ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" class="tr"/><circle cx="20" cy="20" r="16" class="fl" style="stroke-dashoffset:${off}"/></svg>
        <div><b>${info.left} of ${info.total} payments left</b><div class="small muted">Next payment uses single-use key #${info.keyIndex}</div></div></div>
      <div class="kv"><span>Master fingerprint</span><span class="mono">${short(info.root, 6, 4)}</span></div>
      <div class="kv"><span>Payments made</span><span>${info.nonce}</span></div>
      <div class="kv"><span>Keys in this wallet</span><span>${info.haveKeys ? '<span class="badge ok">Yes</span>' : '<span class="badge w">Missing</span>'}</span></div>`;
    $("#vs", el).disabled = !info.haveKeys;
    $("#vs", el).addEventListener("click", () => vaultSend(addr, info));
    $("#vd", el).addEventListener("click", () => vaultDeposit(addr));
    $("#vbk", el).addEventListener("click", async () => {
      try {
        const data = await api("vaultBackup", addr);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
        a.download = `lamport-keys-${addr.slice(0, 8)}.json`;
        a.click();
        toast("ok", "Key backup downloaded", "Anyone with this file can spend from the vault.");
      } catch (x) { toast("err", msg(x)); }
    });
    $("#vrm", el).addEventListener("click", async () => { await api("vaultRemove", addr); toast("info", "Removed from the list", "The vault still exists on the blockchain."); homeTab = "vaults"; home("l"); });
  }
  function vaultDeposit(addr) {
    show(`${back()}<h1>Add money to the vault</h1>
      <label class="field">Amount<span class="input-row"><input id="amt" inputmode="decimal" value="1"><span class="tag">ETH</span></span></label>
      <button class="btn primary wide" id="go" type="button">Add money</button>`, "r", (el) => {
      $("#go", el).addEventListener("click", async (e) => {
        busy(e.currentTarget, true);
        try { const h = await api("vaultDeposit", addr, $("#amt", el).value); sending(h, `${$("#amt", el).value} ETH into the vault`); }
        catch (x) { toast("err", "Not sent", msg(x)); busy($("#go", el), false); }
      });
    });
  }
  function vaultSend(addr, info) {
    const others = st.accounts;
    show(`<button class="back" type="button" id="b0">${I.back}Back</button><h1>Send from vault</h1>
      <label class="field">To<input id="to" placeholder="0x… address" spellcheck="false"></label>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${others.map((a) => `<button class="pill" type="button" data-a="${a.address}">${esc(a.name)}</button>`).join("")}</div>
      <label class="field">Amount<span class="input-row"><input id="amt" inputmode="decimal" value="0.5"><span class="tag">ETH</span></span><span class="small muted">Vault balance ${fmt(info.balance)} ETH</span></label>
      <div class="infobox">Signed with single-use key <b>#${info.keyIndex}</b> of ${info.total}. ${info.left === 1 ? "It is the last one, so the wallet will also switch the vault to a fresh set of keys." : `${info.left - 1} payments will be left.`} Your account “${esc(nameOf(st.selected))}” pays the network fee (about 0.7 million gas).</div>
      <button class="btn primary wide" id="go" type="button">Sign and send</button>`, "r", (el) => {
      $("#b0", el).replaceWith($("#b0", el).cloneNode(true));
      $("#b0", el).addEventListener("click", () => vaultDetail(addr));
      $$("[data-a]", el).forEach((b) => b.addEventListener("click", () => { $("#to", el).value = b.dataset.a; }));
      $("#go", el).addEventListener("click", async () => {
        const to = $("#to", el).value.trim(), amt = $("#amt", el).value;
        if (!E.isAddress(to)) { toast("err", "Enter a full 0x address"); return; }
        const id = await api("startVaultSend", addr, to, amt);
        vaultSending(id, addr, `${amt} ETH to ${acctOf(to) ? nameOf(to) : short(to)}`);
      });
    });
  }
  async function vaultSending(id, addr, label) {
    const el = show(`<h1>Quantum-safe payment</h1><p class="muted">${esc(label)}</p>
      <div class="prog"><ol>
        <li id="v1"><span class="pip"></span><div><b>Sign with a single-use key</b><small id="v1t">Revealing 256 of 512 secrets</small><div class="sigwave" id="wave">${Array.from({ length: 64 }, () => "<i></i>").join("")}</div></div></li>
        <li id="v2"><span class="pip"></span><div><b>Attach the Merkle proof</b><small>Partner codes up to the master fingerprint</small></div></li>
        <li id="v3"><span class="pip"></span><div><b>Blockchain checks signature and proof</b><small>Your account sends it and pays the fee</small></div></li>
        <li id="v4"><span class="pip"></span><div><b>Paid</b><small id="v4t"></small></div></li>
      </ol></div><div id="fin"></div>`, "r");
    let waved = false;
    for (;;) {
      await sleep(250);
      const t = await api("progress", id);
      if (!t) break;
      [1, 2, 3, 4].forEach((k) => { $(`#v${k}`, el).className = k < t.step || (t.done && !t.error) ? "done" : k === t.step ? (t.error ? "fail" : "now") : ""; });
      if (t.keyIndex != null) $("#v1t", el).textContent = `Key #${t.keyIndex}: 256 secrets revealed, 256 stay hidden`;
      if (t.hash && !waved) {
        waved = true;
        const bits = BigInt(t.hash);
        $$("#wave i", el).forEach((g, i) => { g.className = (bits >> BigInt(255 - i)) & 1n ? "b" : "a"; g.style.setProperty("--d", `${i * 12}ms`); });
      }
      if (t.done) {
        if (t.error) $("#fin", el).innerHTML = `<div class="warnbox">${esc(t.error)}</div><button class="btn ghost wide" id="ok" type="button">Back</button>`;
        else {
          $("#v4t", el).textContent = `Block ${t.result.block}, ${Number(t.result.gas).toLocaleString()} gas${t.result.switched ? ", switched to fresh keys" : ""}`;
          $("#fin", el).innerHTML = `<div class="done-art"><svg class="seal" viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="r"/><path d="M26 41l9 9 19-20" class="c"/></svg><h2>Paid, quantum-safe</h2><p class="muted small">Key #${t.result.keyIndex} is now used up.</p></div><button class="btn primary wide" id="ok" type="button">Back to vault</button>`;
        }
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
        $("#ok", el).addEventListener("click", () => vaultDetail(addr));
        break;
      }
    }
  }
  function vaultImport() {
    const popupMode = host.mode === "ext" && !host.isTab;
    show(`${back()}<h1>Add an existing vault</h1>
      <p class="muted small">For example a vault made on the DApp page. To send from it, also give its key backup file.</p>
      <label class="field">Vault address<input id="va" placeholder="0x…" spellcheck="false"></label>
      ${popupMode ? `<div class="infobox">Choosing a file closes this small pop-up. Open the wallet in a full tab to add a key file.</div><button class="btn ghost wide" id="tab" type="button">${I.expand}Open in a full tab</button>`
        : `<label class="field">Key backup file (optional)<input type="file" id="vf" accept=".json"></label>`}
      <label class="field">Name<input id="nm" placeholder="DApp vault"></label>
      <button class="btn primary wide" id="go" type="button">Add vault</button>`, "r", (el) => {
      $("#tab", el)?.addEventListener("click", () => host.expand());
      $("#go", el).addEventListener("click", async (e) => {
        busy(e.currentTarget, true);
        try {
          const f = $("#vf", el)?.files?.[0];
          const data = f ? JSON.parse(await f.text()) : null;
          await api("vaultImport", $("#va", el).value.trim(), data, $("#nm", el).value.trim());
          toast("ok", "Vault added", data ? "Keys loaded" : "Add its key file later to send");
          homeTab = "vaults"; home("l");
        } catch (x) { toast("err", "Could not add the vault", msg(x)); busy($("#go", el), false); }
      });
    });
  }

  /* ================= approvals from websites ================= */
  async function approval(id) {
    const a = await api("approvalInfo", id);
    if (!a) { if (host.isApprovalWindow) host.closeWindow?.(); return home(); }
    const site = (() => { try { return new URL(a.origin).host; } catch { return a.origin; } })();
    const siteCard = `<div class="site"><span class="fav">${esc(site[0]?.toUpperCase() || "?")}</span><span><b>${esc(site)}</b><div class="small muted">${esc(a.origin)}</div></span></div>`;
    let body = "", okLabel = "Approve";
    if (a.kind === "connect") {
      okLabel = "Connect";
      body = `<h1>Connect to this site?</h1>${siteCard}
        <p class="muted small">Choose the accounts this site may use:</p>
        <div class="list">${st.accounts.map((x) => `<label class="opt${lower(x.address) === lower(st.selected) ? " sel" : ""}">${blockie(x.address)}<span class="mid"><b>${esc(x.name)}</b><div class="t2">${short(x.address)}</div></span><input type="checkbox" value="${x.address}" ${lower(x.address) === lower(st.selected) ? "checked" : ""}></label>`).join("")}</div>
        <div class="card small"><div>${I.eye.replace("<svg", '<svg width="16" height="16" style="fill:none;stroke:var(--mint);stroke-width:2;vertical-align:-3px"')} See your address and balance</div><div>${I.send.replace("<svg", '<svg width="16" height="16" style="fill:none;stroke:var(--mint);stroke-width:2;vertical-align:-3px"')} Ask you to approve payments (you decide every time)</div></div>`;
    } else if (a.kind === "tx") {
      const r = a.request, d = a.describe || {};
      okLabel = "Confirm";
      const fee = a.estimate ? BigInt(a.estimate.fee) : null, value = BigInt(r.value || 0);
      const quantum = d.title === "Quantum-safe payment" || d.title === "Create a quantum-safe wallet";
      body = `<p class="ap-kind">${esc(site)} asks you to approve</p><h1>${esc(d.title || "Transaction")}</h1>
        ${quantum ? `<span class="badge q">Quantum-safe contract</span>` : ""}
        ${flowRow(r.from, r.to ? short(r.to) : "New contract", r.to)}
        <div class="card">
          ${d.args ? `<div class="kv"><span>Vault pays</span><span>${fmt(d.args.amount, 6)} ETH to ${short(d.args.to)}</span></div>` : ""}
          <div class="kv big"><span>You send</span><span>${fmt(value, 6)} ETH</span></div>
          <div class="kv"><span>Network fee (estimate)</span><span>${fee != null ? fmt(fee, 6) + " ETH" : "can’t estimate"}</span></div>
          ${fee != null ? `<div class="kv total"><span>Total</span><span>${fmt(value + fee, 6)} ETH</span></div>` : ""}
          ${d.detail ? `<div class="small muted">${esc(d.detail)}</div>` : ""}
        </div>
        ${a.estimateError ? `<div class="warnbox">This will probably fail: ${esc(a.estimateError)}</div>` : ""}
        ${a.balance != null && fee != null && BigInt(a.balance) < value + fee ? `<div class="warnbox">Your balance (${fmt(a.balance)} ETH) is not enough.</div>` : ""}`;
    } else if (a.kind === "sign") {
      okLabel = "Sign";
      let text = a.request.message;
      try { if (E.isHexString(text)) text = E.toUtf8String(text); } catch { /* keep hex */ }
      body = `<p class="ap-kind">${esc(site)} asks you to sign a message</p><h1>Sign this message?</h1>${siteCard}
        <div class="card"><div class="mono small" style="white-space:pre-wrap;word-break:break-word;max-height:160px;overflow:auto">${esc(text)}</div></div>
        <p class="small muted">Signing proves you own ${esc(nameOf(a.request.address))}. It costs nothing and moves no money.</p>`;
    } else if (a.kind === "addChain") {
      body = `<h1>Add a network?</h1>${siteCard}<div class="card"><div class="kv"><span>Name</span><span>${esc(a.request.name)}</span></div><div class="kv"><span>RPC</span><span class="mono">${esc(a.request.rpc)}</span></div><div class="kv"><span>Chain ID</span><span>${a.request.chainId}</span></div></div>`;
    }
    show(`${body}<div class="row" style="margin-top:auto"><button class="btn ghost" id="no" type="button">Reject</button><button class="btn primary" id="yes" type="button">${okLabel}</button></div>`, "up", (el) => {
      $$("label.opt", el).forEach((l) => l.addEventListener("change", () => l.classList.toggle("sel", $("input", l).checked)));
      const done = async (ok) => {
        const extra = a.kind === "connect" ? { accounts: $$("input[type=checkbox]:checked", el).map((x) => x.value) } : {};
        if (ok && a.kind === "connect" && !extra.accounts.length) { toast("err", "Pick at least one account"); return; }
        busy($(ok ? "#yes" : "#no", el), true);
        await api("resolveApproval", a.id, ok, extra);
        toast(ok ? "ok" : "info", ok ? (a.kind === "tx" ? "Confirmed and sent" : a.kind === "connect" ? "Connected" : "Done") : "Rejected");
        await refreshState();
        if (st.pending?.length) return approval(st.pending[0].id);
        if (host.isApprovalWindow) { await sleep(500); host.closeWindow?.(); }
        home("l");
      };
      $("#no", el).addEventListener("click", () => done(false));
      $("#yes", el).addEventListener("click", () => done(true));
    });
  }

  /* ---------------- top bar + boot ---------------- */
  $("#netPill").addEventListener("click", networkSheet);
  $("#btnMenu").addEventListener("click", menuSheet);
  $("#btnLock").addEventListener("click", async () => { await api("lock"); await refreshState(); unlock(); });
  host.onApproval = async (id) => { await refreshState(); if (st.unlocked) approval(id); else unlock(); };

  (async function boot() {
    await refreshState();
    if (!st.initialized) return welcome();
    if (!st.unlocked) return unlock();
    const want = (location.hash.match(/approval=(\w+)/) || [])[1];
    if (want || st.pending?.length) return approval(want || st.pending[0].id);
    home();
  })();
  window.LW_UI = { home, approval, get state() { return st; } };
})();
