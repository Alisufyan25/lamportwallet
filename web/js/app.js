/* LamportWallet web page: screens and navigation. */
"use strict";

const S = { status: null, accounts: [], selected: null, names: {} };
const root = $("#app");

/* ======================= start ======================= */
async function boot() {
  try { S.status = await api("status"); }
  catch (e) { root.innerHTML = `<div class="gate-form"><div><h1>Backend not running</h1><p class="muted">${esc(e.message)}</p></div></div>`; return; }
  if (await bringBack()) S.status = await api("status");
  if (!S.status.setup) return gateSetup();
  if (!S.status.unlocked) return gateUnlock();
  await loadAccounts();
  shell();
  route();
  keepCopy();
}
window.addEventListener("lw-locked", () => { $$(".veil, .drawer, .dialog").forEach((x) => x.remove()); gateUnlock(); });
window.addEventListener("hashchange", () => { if ($(".shell")) route(); });

async function loadAccounts() {
  const r = await api("accounts");
  S.accounts = r.accounts; S.selected = r.selected;
  S.names = Object.fromEntries(S.accounts.map((a) => [a.address.toLowerCase(), a.name]));
  try { (await api("vaults")).vaults.forEach((v) => (S.names[v.address.toLowerCase()] = v.name)); } catch { /* offline */ }
}
const netName = () => S.status?.network?.name || "the blockchain";
const isLive = () => !!S.status?.live;
const small = () => !S.status?.network?.local;          // Sepolia test ETH is scarce, so suggest small amounts
const txLink = (hash) => (S.status.network.explorer ? `<a href="${S.status.network.explorer}/tx/${hash}" target="_blank" rel="noopener">See it on Etherscan</a>` : "");

/* Live website: the free host forgets its files when it restarts, so keep an encrypted copy in this browser */
const COPY = "lamportwallet-backup";
async function keepCopy() {
  if (!isLive()) return;
  try { localStorage.setItem(COPY, JSON.stringify(await api("backup"))); } catch { /* storage full or blocked */ }
}
async function bringBack() {
  let saved = null;
  try { saved = localStorage.getItem(COPY); } catch { /* */ }
  if (!isLive() || S.status.setup || !saved) return false;
  try { await api("backup", JSON.parse(saved)); return true; } catch { return false; }
}
const acct = () => S.accounts.find((a) => a.address === S.selected) || S.accounts[0];
const nm = (addr) => (addr ? S.names[addr.toLowerCase()] || short(addr) : "");

/* ======================= setup / unlock screens ======================= */
function gateArt() {
  const fake = (n) => Array.from({ length: n }, (_, i) => "0x" + ((i + 7) * 2654435761 % 4294967296).toString(16).padStart(8, "0"));
  const levels = [fake(8), fake(4), fake(2), fake(1)];
  return `<section class="gate-art">
    <div class="brand">${LOGO}<span>LamportWallet</span></div>
    <div><h1>A wallet that quantum computers can't open.</h1>
      <p>Your money is protected by one-time Lamport keys. Their fingerprints are joined in a Merkle tree, and only its root is stored on the blockchain.</p>
      ${treeSVG(levels, { hashes: false, rootLabel: false, animate: true })}</div>
    <p class="small">${isLive() ? `Student project on the ${esc(netName())} test network. Test ETH has no real value.` : "Python backend · SQLite database · Solidity smart contract"}</p>
  </section>`;
}
function netWarning() {
  const n = S.status.network;
  if (n.ok) return `<p class="small faint">Blockchain: ${esc(n.name)}${isLive() ? "" : ` at ${esc(n.rpc)}`} · block ${n.block}</p>`;
  if (isLive()) return `<div class="note warn">The Sepolia network is not answering right now. Please wait a minute and refresh the page.</div>`;
  return `<div class="note warn">Nothing is running at <b>${esc(n.rpc)}</b>. Open Ganache first, or change the address:
    <div class="row-btns" style="margin-top:8px"><input class="input" id="rpc" value="${esc(n.rpc)}" style="flex:1;height:36px"><button class="btn line sm" id="rpcSave" type="button">Save</button></div></div>`;
}
function wireNet(el) {
  $("#rpcSave", el)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    try { await api("network", { rpc: $("#rpc", el).value }); toast("Connected to the blockchain"); boot(); }
    catch (x) { toast(x.message, "", "err"); }
  }));
}

function gateSetup(mode = "create") {
  root.innerHTML = `<div class="gate">${gateArt()}<section class="gate-form"><div class="page">
    <div><h1>Set up your wallet</h1><p class="muted" style="margin-top:6px">Make a new wallet, or bring one back with its 12 words.</p></div>
    <div class="seg" role="tablist"><button type="button" data-m="create" class="${mode === "create" ? "on" : ""}">New wallet</button><button type="button" data-m="restore" class="${mode === "restore" ? "on" : ""}">I have 12 words</button></div>
    <div id="form"></div>${netWarning()}</div></section></div>`;
  $$(".seg button", root).forEach((b) => b.addEventListener("click", () => gateSetup(b.dataset.m)));
  wireNet(root);
  const f = $("#form", root);
  if (mode === "create") {
    f.innerHTML = `
      <label class="field">Password<input type="password" id="p1" autocomplete="new-password"><span class="hint">8 characters or more. It locks your keys in the database.</span></label>
      <label class="field">Type it again<input type="password" id="p2" autocomplete="new-password"><span class="err" id="perr"></span></label>
      <label class="check" style="margin:14px 0"><input type="checkbox" id="ok"><span>I understand nobody can get this password back for me.</span></label>
      <button class="btn primary wide" id="go" type="button">Create wallet</button>`;
    $("#go", f).addEventListener("click", (e) => busy(e.currentTarget, async () => {
      if ($("#p1", f).value !== $("#p2", f).value) return ($("#perr", f).textContent = "The two passwords are different.");
      if (!$("#ok", f).checked) return ($("#perr", f).textContent = "Please tick the box first.");
      try { const r = await api("setup/create", { password: $("#p1", f).value }); showWords(r.phrase); }
      catch (x) { $("#perr", f).textContent = x.message; }
    }));
  } else {
    f.innerHTML = `
      <label class="field">Your 12 words<textarea id="ph" spellcheck="false" placeholder="word1 word2 word3 …"></textarea>
        <span class="hint">${isLive() ? "Use only the words of a test wallet. Never type the words of a wallet that holds real money." : "For testing: copy the MNEMONIC from the top of Ganache. You get all Ganache accounts with their ETH."}</span></label>
      <label class="field">New password<input type="password" id="p1" autocomplete="new-password"></label>
      <label class="field">Type it again<input type="password" id="p2" autocomplete="new-password"><span class="err" id="perr"></span></label>
      <button class="btn primary wide" id="go" type="button" style="margin-top:16px">Restore wallet</button>`;
    $("#go", f).addEventListener("click", (e) => busy(e.currentTarget, async () => {
      if ($("#p1", f).value !== $("#p2", f).value) return ($("#perr", f).textContent = "The two passwords are different.");
      try { await api("setup/restore", { phrase: $("#ph", f).value, password: $("#p1", f).value }); toast("Wallet restored"); boot(); }
      catch (x) { $("#perr", f).textContent = x.message; }
    }));
  }
}
function showWords(phrase) {
  const f = $(".gate-form > div", root);
  f.innerHTML = `<div class="page" style="display:grid;gap:18px">
    <div><h1>Your 12 secret words</h1><p class="muted" style="margin-top:6px">They are the master key of all your accounts. Write them on paper in this order and keep them safe.</p></div>
    <div class="words blur" id="w">${phrase.split(" ").map((w, i) => `<div><b>${i + 1}</b>${esc(w)}</div>`).join("")}
      <button class="reveal" type="button" id="rv">${icon("eye")}Show my words<span class="small faint">Check that nobody is watching</span></button></div>
    <div class="note warn">Never type these words into a website or send them to anyone.</div>
    <button class="btn primary wide" id="done" type="button" disabled>I wrote them down</button></div>`;
  $("#rv", f).addEventListener("click", () => { $("#w", f).classList.remove("blur"); $("#rv", f).remove(); $("#done", f).disabled = false; });
  $("#done", f).addEventListener("click", boot);
}
function gateUnlock() {
  root.innerHTML = `<div class="gate">${gateArt()}<section class="gate-form"><div class="page">
    <div><h1>Welcome back</h1><p class="muted" style="margin-top:6px">Enter your password to unlock your wallet.</p></div>
    <label class="field">Password<input type="password" id="pw" autocomplete="current-password"><span class="err" id="err"></span></label>
    <button class="btn primary wide" id="go" type="button">Unlock</button>
    <button class="btn line wide" id="forgot" type="button">Forgot it? Restore with your 12 words</button>
    ${netWarning()}</div></section></div>`;
  wireNet(root);
  const go = () => busy($("#go", root), async () => {
    try { await api("unlock", { password: $("#pw", root).value }); boot(); }
    catch (x) { $("#err", root).textContent = x.message; $("#pw", root).select(); }
  });
  $("#go", root).addEventListener("click", go);
  $("#pw", root).addEventListener("keydown", (e) => e.key === "Enter" && go());
  $("#forgot", root).addEventListener("click", () => gateSetup("restore"));
  setTimeout(() => $("#pw", root)?.focus(), 50);
}

/* ======================= app shell ======================= */
const NAV = [["home", "Home", "home"], ["vaults", "Quantum vaults", "vault"], ["security", "Security test", "shield"], ["records", "Database records", "db"], ["how", "How it works", "book"], ["settings", "Settings", "gear"]];
function shell() {
  root.innerHTML = `<div class="shell">
    <aside class="side"><div class="brand">${LOGO}<span>LamportWallet</span></div>
      <nav class="nav">${NAV.map(([id, label, ic]) => `<a href="#/${id}" data-nav="${id}">${icon(ic)}<span>${label}</span></a>`).join("")}</nav>
      <div class="side-foot"><span><b>Backend</b> Python · Flask</span><span><b>Database</b> SQLite</span><span><b>Contract</b> MerkleLamportWallet</span></div></aside>
    <main class="main"><div class="topbar"><div class="title" id="ptitle"></div>
      <button class="netchip" id="net" type="button"><span class="dot"></span><span id="netText">…</span></button>
      <button class="acctbtn" id="acct" type="button"></button>
      <button class="iconbtn" id="lock" type="button" title="Lock" aria-label="Lock">${icon("lock")}</button></div>
      <div id="view"></div></main></div>`;
  $("#lock").addEventListener("click", async () => { await api("lock", {}); gateUnlock(); });
  $("#acct").addEventListener("click", accountsDrawer);
  $("#net").addEventListener("click", () => (location.hash = "#/settings"));
  paintTop();
}
function paintTop() {
  const a = acct();
  $("#acct").innerHTML = `${avatar(a.address)}<span>${esc(a.name)}</span>${icon("chev")}`;
  const n = S.status.network;
  $("#net").className = `netchip ${n.ok ? "ok" : "bad"}`;
  $("#netText").textContent = n.ok ? `${n.name} · block ${n.block}` : "Blockchain offline";
}
function setTitle(h, p = "") { $("#ptitle").innerHTML = `<h1>${h}</h1>${p ? `<p>${p}</p>` : ""}`; }
async function refreshNet() { try { S.status.network = await api("network"); paintTop(); } catch { /* */ } }

function route() {
  const [page, arg] = location.hash.replace(/^#\/?/, "").split("/");
  const id = page || "home";
  $$("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === (id === "vault" ? "vaults" : id)));
  const view = $("#view");
  view.innerHTML = "";
  const page$ = document.createElement("div"); page$.className = "page"; view.appendChild(page$);
  const pages = { home: pageHome, vaults: pageVaults, vault: () => pageVault(page$, arg), security: pageSecurity, records: pageRecords, how: pageHow, settings: pageSettings };
  (pages[id] || pageHome)(page$, arg);
  refreshNet();
}
function slowNote() {
  if (!S.status.network.local) toast("Waiting for the next block", "Sepolia adds a block about every 12 seconds.", "ok", 9000);
}
function offline(el, e) {
  el.innerHTML = `<div class="panel"><div class="empty">${icon("chain")}<b>Can't read the blockchain</b><span>${esc(e.message)}</span>
    <span class="small">${isLive() ? "The public Sepolia network is busy. Wait a few seconds." : `Start Ganache, or check the address in <a href="#/settings">Settings</a>.`}</span><button class="btn line sm" type="button" onclick="route()">Try again</button></div></div>`;
}

/* ======================= Home ======================= */
async function pageHome(el) {
  const a = acct();
  setTitle("Home", "Your account, its balance and history");
  el.innerHTML = `<div class="grid2"><div class="stack">
      <section class="panel hero">
        <div class="hero-top">${avatar(a.address)}<div class="ident"><b>${esc(a.name)}</b>${copyBtn(a.address)}</div></div>
        <div><div class="label">Available balance</div><div class="amount"><span class="big" id="bal">…</span><span class="unit">ETH</span></div></div>
        <div class="row-btns"><button class="btn primary" id="bSend" type="button">${icon("send")}Send</button>
          <button class="btn line" id="bRecv" type="button">${icon("recv")}Receive</button>
          <button class="btn line" id="bDrop" type="button">${icon("drop")}Get ${S.status.faucet ? S.status.faucet + " " : ""}test ETH</button></div>
      </section>
      <section class="panel"><div class="panel-head"><h2>Activity</h2><p>Saved in the SQLite database</p></div><div class="list" id="act"><div class="empty">Loading…</div></div></section>
    </div><div class="stack">
      <section class="panel"><div class="panel-head"><h2>Quantum vaults</h2><a href="#/vaults" class="small">See all</a></div><div id="vs" class="list"></div></section>
      <section class="panel"><h3>Where is my money stored?</h3>
        <p class="muted small" style="margin-top:8px">Your balance is <b>not</b> in our database. It is stored on the blockchain (${esc(netName())}), which keeps a record of every address and its ETH. This page asks the blockchain every time it opens.</p>
        <p class="muted small" style="margin-top:8px">The SQLite database only keeps your encrypted keys, names and payment history. <a href="#/records">See what is inside</a>.</p></section>
    </div></div>`;
  $("#bSend", el).onclick = () => sendDrawer();
  $("#bRecv", el).onclick = () => receiveDrawer();
  $("#bDrop", el).onclick = (e) => busy(e.currentTarget, async () => {
    slowNote();
    try { const r = await api("faucet", {}); toast(`${r.amount} test ETH received`, `Block #${r.block}`); route(); keepCopy(); }
    catch (x) { toast("No test ETH", x.message, "err", 7000); }
  });
  let h;
  try { h = await api("home"); } catch (e) { return offline($("#act", el), e); }
  countTo($("#bal", el), 0, ethNum(h.balance), 800);
  $("#act", el).innerHTML = h.activity.length ? h.activity.map((r, i) => actRow(r, a.address, i)).join("")
    : `<div class="empty">${icon("doc")}<b>No payments yet</b><span class="small">Get test ETH first, then send a payment or create a vault.</span></div>`;
  $$(".lrow", $("#act", el)).forEach((b, i) => (b.onclick = () => txDrawer(h.activity[i])));
  try {
    const vs = (await api("vaults")).vaults.filter((v) => v.found);
    $("#vs", el).innerHTML = vs.length ? vs.slice(0, 4).map((v, i) => vaultRow(v, i, true)).join("")
      : `<div class="empty">${icon("vault")}<b>No vault yet</b><span class="small">A vault keeps ETH behind one-time Lamport keys.</span><a class="btn soft sm" href="#/vaults">Create a vault</a></div>`;
  } catch { /* */ }
}
const KIND = {
  send: ["Sent", "send"], receive: ["Received", "recv"], faucet: ["Test ETH", "drop"], vault_create: ["Created a vault", "vault"],
  vault_deposit: ["Added money to a vault", "vault"], vault_send: ["Quantum-safe payment", "shield"], contract: ["Contract call", "doc"],
};
function actRow(r, me, i) {
  const mine = (x) => x && x.toLowerCase() === me.toLowerCase();
  let title, incoming = false, amt = BigInt(r.amount_wei || 0), ic = "send";
  if (r.kind === "vault_send") {
    incoming = mine(r.to_addr);
    title = incoming ? `Received from vault ${nm(r.from_addr)}` : `Vault ${nm(r.from_addr)} paid ${nm(r.to_addr)}`;
    ic = "shield";
    if (!incoming && !mine(r.from_addr)) amt = 0n;
  } else if (r.kind === "vault_create") { title = `Created vault ${nm(r.to_addr)}`; ic = "vault"; }
  else if (r.kind === "vault_deposit") { title = `Added money to ${nm(r.to_addr)}`; ic = "vault"; }
  else if (r.kind === "contract") { title = r.to_addr ? `Called contract ${nm(r.to_addr)}` : "Created a contract"; ic = "doc"; }
  else if (mine(r.to_addr) && !mine(r.from_addr)) { incoming = true; title = r.kind === "faucet" ? "Free test ETH" : `Received from ${nm(r.from_addr)}`; ic = r.kind === "faucet" ? "drop" : "recv"; }
  else if (mine(r.to_addr) && mine(r.from_addr)) { title = "Sent to yourself"; }
  else { title = `Sent to ${nm(r.to_addr)}`; }
  const cls = r.kind === "vault_send" ? "q" : incoming ? "in" : "";
  return `<button class="lrow" type="button" style="--d:${i * 35}ms"><span class="ic ${cls}">${icon(ic)}</span>
    <span><div class="t1">${esc(title)}</div><div class="t2">${fmtWhen(r.created_at)} · block #${r.block ?? "–"}${r.key_index != null ? ` · key #${r.key_index}` : ""}</div></span>
    <span class="amt ${incoming ? "in" : ""}">${amt > 0n ? `${incoming ? "+" : "−"}${fmtEth(amt)} ETH` : `<small>fee only</small>`}</span></button>`;
}
function txDrawer(r) {
  drawer("Payment details", `
    <div>${KIND[r.kind] ? `<span class="tag green">${KIND[r.kind][0]}</span>` : ""} <span class="tag">${r.status === "done" ? "Confirmed" : esc(r.status)}</span></div>
    <div>
      <div class="kv"><span>Amount</span><span class="num">${fmtEth(r.amount_wei, 8)} ETH</span></div>
      <div class="kv"><span>From</span><span>${esc(nm(r.from_addr))}<br>${copyBtn(r.from_addr)}</span></div>
      <div class="kv"><span>To</span><span>${esc(nm(r.to_addr))}<br>${copyBtn(r.to_addr)}</span></div>
      ${r.payer && r.payer !== r.from_addr ? `<div class="kv"><span>Fee paid by</span><span>${esc(nm(r.payer))}</span></div>` : ""}
      ${r.key_index != null ? `<div class="kv"><span>Lamport key used</span><span>#${r.key_index}</span></div>` : ""}
      <div class="kv"><span>Block</span><span>#${r.block ?? "–"}</span></div>
      <div class="kv"><span>Gas used</span><span class="num">${(r.gas_used || 0).toLocaleString()}</span></div>
      <div class="kv"><span>Time</span><span>${esc(r.created_at)}</span></div>
      <div class="kv"><span>Transaction</span><span>${copyBtn(r.tx_hash, short(r.tx_hash, 10, 8))}<br>${txLink(r.tx_hash)}</span></div>
    </div>
    ${r.detail?.sig ? `<div class="note">This payment carried a Lamport signature of 256 secrets and a Merkle proof of ${r.detail.proof.length} hashes. It is public now, and the Security test tries to reuse it.</div>` : ""}`);
}

/* ---------- send & receive ---------- */
function sendDrawer(pre = {}) {
  const others = S.accounts.filter((a) => a.address !== S.selected);
  const d = drawer("Send ETH", `
    <div class="pick on">${avatar(S.selected)}<span><b>From ${esc(acct().name)}</b><small id="fromBal">Balance …</small></span></div>
    <label class="field">To<input id="to" placeholder="0x… address" spellcheck="false" value="${esc(pre.to || "")}"><span class="err" id="eTo"></span></label>
    ${others.length ? `<div class="chips">${others.map((a) => `<button type="button" data-a="${a.address}">${esc(a.name)}</button>`).join("")}</div>` : ""}
    <label class="field">Amount<div class="affix"><input id="amt" inputmode="decimal" placeholder="0.0" value="${esc(pre.amount || "")}"><span>ETH</span></div><span class="err" id="eAmt"></span></label>
    <div id="review"></div>`,
    `<button class="btn line" type="button" data-close2>Cancel</button><button class="btn primary" type="button" id="next">Review</button>`);
  const b = d.el;
  api("accounts").then((r) => { const me = r.accounts.find((x) => x.address === S.selected); $("#fromBal", b).textContent = `Balance ${fmtEth(me?.balance)} ETH`; }).catch(() => {});
  $$("[data-a]", b).forEach((x) => (x.onclick = () => { $("#to", b).value = x.dataset.a; }));
  $("[data-close2]", b).onclick = d.close;
  let ready = false;
  ["#to", "#amt"].forEach((s) => $(s, b).addEventListener("input", () => { ready = false; $("#next", b).textContent = "Review"; $("#review", b).innerHTML = ""; }));
  $("#next", b).onclick = (e) => busy(e.currentTarget, async () => {
    $("#eTo", b).textContent = $("#eAmt", b).textContent = "";
    const to = $("#to", b).value.trim(), amount = $("#amt", b).value.trim();
    if (!ready) {
      try {
        const p = await api("send/preview", { to, amount });
        $("#review", b).innerHTML = `<div class="panel" style="padding:16px">
          <div class="kv"><span>To</span><span>${esc(nm(p.to))}</span></div>
          <div class="kv"><span>Amount</span><span class="num">${fmtEth(p.amount, 6)} ETH</span></div>
          <div class="kv"><span>Network fee</span><span class="num">${fmtEth(p.fee, 6)} ETH</span></div>
          <div class="kv total"><span>Total</span><span class="num">${fmtEth(p.total, 6)} ETH</span></div></div>
          ${p.enough ? "" : `<div class="note bad">Your balance is not enough for this.</div>`}`;
        ready = p.enough;
        if (ready) $("#next", b).textContent = "Confirm and send";
      } catch (x) { (/address/i.test(x.message) ? $("#eTo", b) : $("#eAmt", b)).textContent = x.message; }
      return;
    }
    slowNote();
    try { const t = await api("send", { to, amount }); keepCopy(); d.close(); await loadAccounts(); playSend(t, S.names); setTimeout(route, 300); }
    catch (x) { toast("Not sent", x.message, "err"); }
  });
}
function receiveDrawer() {
  const a = acct();
  drawer("Receive ETH", `<div class="who" style="padding:10px 0">${avatar(a.address)}<b>${esc(a.name)}</b></div>
    <p class="muted">Share this address. Anyone on ${esc(S.status.network.name)} can send ETH to it.</p>
    <div class="hashbox" style="font-size:15px">${a.address}</div>
    <button class="btn primary wide" type="button" data-copy="${a.address}">${icon("copy")}Copy address</button>`);
}
async function accountsDrawer() {
  await loadAccounts().catch(() => {});
  const d = drawer("Your accounts", `<div class="pick-list">${S.accounts.map((a) => `<button class="pick ${a.address === S.selected ? "on" : ""}" type="button" data-a="${a.address}">${avatar(a.address)}
      <span><b>${esc(a.name)}</b><small>${short(a.address)}${a.kind === "imported" ? " · imported" : ""}</small></span><span class="num small">${a.balance != null ? fmtEth(a.balance) + " ETH" : "–"}</span></button>`).join("")}</div>
    <p class="small faint">All accounts come from your 12 words (path m/44'/60'/0'/0/n), like MetaMask and Ganache.</p>`,
    `<button class="btn line" type="button" id="imp">Import a key</button><button class="btn primary" type="button" id="add">${icon("plus")}Add account</button>`);
  $$("[data-a]", d.el).forEach((b) => (b.onclick = async () => { await api("accounts/select", { address: b.dataset.a }); S.selected = b.dataset.a; d.close(); paintTop(); route(); }));
  $("#add", d.el).onclick = (e) => busy(e.currentTarget, async () => { const r = await api("accounts", {}); await api("accounts/select", { address: r.address }); await loadAccounts(); d.close(); paintTop(); route(); toast("New account added"); keepCopy(); });
  $("#imp", d.el).onclick = () => { d.close(); location.hash = "#/settings"; };
}

/* ======================= Vaults ======================= */
function vaultRow(v, i, compact) {
  const bars = Array.from({ length: v.total }, (_, k) => `<i class="${k < v.keyIndex ? "u" : k === v.keyIndex ? "n" : ""}"></i>`).join("");
  return `<a class="vrow" href="#/vault/${v.address}" style="--d:${i * 50}ms${compact ? ";grid-template-columns:54px minmax(0,1fr) auto" : ""}">${ring(v.left, v.total)}
    <span><div style="font-weight:600">${esc(v.name)}</div><div class="small faint">${v.left} of ${v.total} payments left · ${short(v.address)}</div></span>
    ${compact ? "" : `<span class="keysbar">${bars}</span>`}
    <span class="num" style="font-weight:500;text-align:right">${fmtEth(v.balance)} ETH</span></a>`;
}
async function pageVaults(el) {
  setTitle("Quantum vaults", "ETH that only one-time Lamport keys can move");
  el.innerHTML = `<section class="panel"><div class="panel-head"><h2>Your vaults</h2><button class="btn primary" id="new" type="button">${icon("plus")}New vault</button></div><div class="list" id="list"><div class="empty">Loading…</div></div></section>
    <section class="panel"><h3>What is a vault?</h3><p class="muted" style="margin-top:8px;max-width:720px">A vault is a small smart contract that holds ETH. It does not accept a normal signature. To pay, Python signs with the next <b>one-time Lamport key</b> and adds a <b>Merkle proof</b> that the key belongs to the vault. Lamport keys use only hashing, which quantum computers cannot break.</p></section>`;
  $("#new", el).onclick = newVaultDrawer;
  let vs;
  try { vs = (await api("vaults")).vaults; } catch (e) { return offline($("#list", el), e); }
  const found = vs.filter((v) => v.found);
  $("#list", el).innerHTML = found.length ? found.map((v, i) => vaultRow(v, i)).join("")
    : `<div class="empty">${icon("vault")}<b>No vaults on ${esc(S.status.network.name)} yet</b><span class="small">Create one: Python makes the keys, builds the tree, and your account puts the root on the blockchain.</span></div>`;
  if (vs.length > found.length) $("#list", el).insertAdjacentHTML("beforeend", `<p class="small faint" style="padding-top:10px">${vs.length - found.length} older vault(s) are missing from the blockchain (the test network was probably restarted).</p>`);
}
function newVaultDrawer() {
  const d = drawer("New quantum vault", `
    <label class="field">Name<input id="nm" placeholder="Savings" maxlength="28"></label>
    <div class="field">How many payments before new keys are needed?
      <div class="choice" id="depth">${[[2, 4], [3, 8], [4, 16], [5, 32]].map(([dp, n]) => `<button type="button" data-d="${dp}" class="${dp === 3 ? "on" : ""}"><b>${n}</b><small>keys</small></button>`).join("")}</div>
      <span class="hint">Each key works for one payment. After the last one, the wallet makes a fresh set by itself.</span></div>
    <label class="field">Money to put in<div class="affix"><input id="dep" inputmode="decimal" value="${small() ? "0.005" : "2"}"><span>ETH</span></div><span class="hint">Taken from ${esc(acct().name)}, which also pays the fee.</span></label>
    <div class="note">The secret keys are made in Python and saved <b>encrypted</b> in the database. Only the 32-byte root goes on the blockchain.</div>`,
    `<button class="btn line" type="button" data-c2>Cancel</button><button class="btn primary" type="button" id="go">Create vault</button>`);
  let depth = 3;
  $$("#depth button", d.el).forEach((b) => (b.onclick = () => { depth = +b.dataset.d; $$("#depth button", d.el).forEach((x) => x.classList.toggle("on", x === b)); }));
  $("[data-c2]", d.el).onclick = d.close;
  $("#go", d.el).onclick = (e) => busy(e.currentTarget, async () => {
    slowNote();
    try {
      const t = await api("vaults", { name: $("#nm", d.el).value, depth, deposit: $("#dep", d.el).value || "0" });
      keepCopy();
      d.close(); S.names[t.address.toLowerCase()] = t.name || "Quantum vault";
      playCreate(t, () => (location.hash = `#/vault/${t.address}`));
    } catch (x) { toast("Vault not created", x.message, "err"); }
  });
}

async function pageVault(el, address) {
  setTitle("Quantum vault");
  el.innerHTML = `<div class="panel"><div class="empty">Loading…</div></div>`;
  let v;
  try { v = await api(`vaults/${address}`); } catch (e) { return offline(el, e); }
  setTitle(esc(v.name), `Vault contract ${short(v.address, 8, 6)} · key tree ${v.treeNo}`);
  el.innerHTML = `
    <section class="panel"><div class="vhead"><div>
        <a href="#/vaults" class="small" style="display:inline-flex;align-items:center;gap:4px;text-decoration:none">${icon("back")}All vaults</a>
        <div class="label muted small" style="margin-top:12px">Vault balance</div>
        <div class="amount"><span class="big" id="vb">0</span><span class="unit">ETH</span></div>
        <div class="stats"><div><span>Payments left</span><b>${v.left} of ${v.total}</b></div><div><span>Next key</span><b>#${v.keyIndex}</b></div>
          <div><span>Payments made</span><b>${v.payments}</b></div><div><span>Address</span><b>${copyBtn(v.address)}</b></div></div></div>
      <div class="row-btns"><button class="btn primary" id="pay" type="button">${icon("send")}Send from vault</button><button class="btn line" id="add" type="button">${icon("plus")}Add money</button>
        <a class="btn line" href="#/security/${v.address}">${icon("shield")}Security test</a></div></div></section>
    <section class="panel"><div class="panel-head"><h2>Key tree</h2><p>Click a key to see its proof</p></div>
      <div class="treebox">${treeSVG(v.levels, { keyIndex: v.keyIndex, click: true, animate: true })}</div>
      <div class="legend"><span><i style="background:var(--line2);border:1px solid var(--line)"></i>Used</span><span><i style="background:var(--green)"></i>Signs next</span><span><i style="background:var(--green-50);border:1px solid var(--green-m)"></i>Not used yet</span><span><i style="background:var(--amber-50);border:1px dashed var(--amber)"></i>Proof partner</span></div>
      <div id="proof"></div>
      ${v.rootMatches ? `<div class="note" style="margin-top:14px">${icon("check")} The root made from your keys matches the root saved in the contract: <span class="mono">${short(v.root, 10, 8)}</span></div>` : `<div class="note bad" style="margin-top:14px">The keys in this wallet do not match the contract's root.</div>`}
    </section>
    <section class="panel"><div class="panel-head"><h2>Vault history</h2><p>${v.trees.length} key tree(s) so far</p></div><div class="list" id="vh"></div></section>`;
  countTo($("#vb", el), 0, ethNum(v.balance), 700);
  $("#pay", el).onclick = () => vaultSendDrawer(v);
  $("#add", el).onclick = () => depositDrawer(v);
  $("#vh", el).innerHTML = v.activity.length ? v.activity.map((r, i) => actRow(r, v.address, i)).join("") : `<div class="empty small">No payments yet.</div>`;
  $$("#vh .lrow", el).forEach((b, i) => (b.onclick = () => txDrawer(v.activity[i])));
  const svg = $(".tree", el);
  $$(".leaf", svg).forEach((g) => g.addEventListener("click", async () => {
    const i = +g.dataset.i;
    const p = await api(`vaults/${v.address}/proof/${i}`).catch((e) => toast(e.message, "", "err"));
    if (!p) return;
    markPath(svg, i);
    $("#proof", el).innerHTML = `<div class="panel" style="margin-top:16px;padding:18px;background:var(--bg)">
      <div class="panel-head" style="margin-bottom:8px"><h3>Proof for key #${i} <span class="tag ${p.status === "used" ? "" : "green"}">${{ used: "Used", next: "Signs next", unused: "Not used yet" }[p.status]}</span></h3></div>
      <div class="kv"><span>Key fingerprint</span><span class="mono small">${short(p.keyHash, 12, 10)}</span></div>
      <div class="kv"><span>Leaf = hash(0x00, ${i}, fingerprint)</span><span class="mono small">${short(p.leaf, 12, 10)}</span></div>
      ${p.steps.map((s) => `<div class="kv"><span>Level ${s.level}: partner on the ${s.siblingSide} ${short(s.sibling, 6, 4)}</span><span class="mono small">${short(s.node, 12, 10)}</span></div>`).join("")}
      <div class="kv total"><span>${p.match ? "Reaches the saved root" : "Does not reach the root"}</span><span>${p.match ? `<span class="tag green">${icon("check")} Match</span>` : `<span class="tag red">No match</span>`}</span></div></div>`;
  }));
}
function vaultSendDrawer(v) {
  const d = drawer(`Send from ${v.name}`, `
    <label class="field">To<input id="to" placeholder="0x… address" spellcheck="false"><span class="err" id="eTo"></span></label>
    <div class="chips">${S.accounts.map((a) => `<button type="button" data-a="${a.address}">${esc(a.name)}</button>`).join("")}</div>
    <label class="field">Amount<div class="affix"><input id="amt" inputmode="decimal" value="${small() ? "0.001" : "0.5"}"><span>ETH</span></div><span class="hint">The vault holds ${fmtEth(v.balance)} ETH</span></label>
    <div class="note">Signed with one-time key <b>#${v.keyIndex}</b> of ${v.total}. ${v.left === 1 ? "It is the <b>last key</b>, so a fresh tree is made and its root is put into this payment." : `${v.left - 1} payments will be left after this one.`}</div>
    <p class="small faint">${esc(acct().name)} sends the transaction and pays the fee (590,000 gas or more, because checking a Lamport signature is a lot of hashing).</p>`,
    `<button class="btn line" type="button" data-c2>Cancel</button><button class="btn primary" type="button" id="go">Sign and send</button>`);
  $$("[data-a]", d.el).forEach((b) => (b.onclick = () => { $("#to", d.el).value = b.dataset.a; }));
  $("[data-c2]", d.el).onclick = d.close;
  $("#go", d.el).onclick = (e) => busy(e.currentTarget, async () => {
    slowNote();
    try { const t = await api(`vaults/${v.address}/send`, { to: $("#to", d.el).value.trim(), amount: $("#amt", d.el).value.trim() }); keepCopy(); d.close(); playVaultSend(t, route); }
    catch (x) { $("#eTo", d.el).textContent = x.message; }
  });
}
function depositDrawer(v) {
  const d = drawer(`Add money to ${v.name}`, `<label class="field">Amount<div class="affix"><input id="amt" inputmode="decimal" value="${small() ? "0.001" : "1"}"><span>ETH</span></div><span class="hint">From ${esc(acct().name)}. Anyone can add money; only the Lamport keys can take it out.</span></label>`,
    `<button class="btn line" type="button" data-c2>Cancel</button><button class="btn primary" type="button" id="go">Add money</button>`);
  $("[data-c2]", d.el).onclick = d.close;
  $("#go", d.el).onclick = (e) => busy(e.currentTarget, async () => {
    slowNote();
    try { const r = await api(`vaults/${v.address}/deposit`, { amount: $("#amt", d.el).value }); d.close(); toast("Money added", `Block #${r.block}`); route(); keepCopy(); }
    catch (x) { toast("Not added", x.message, "err"); }
  });
}

/* ======================= Security test ======================= */
async function pageSecurity(el, address) {
  setTitle("Security test", "Try to steal from a vault and watch the contract stop it");
  el.innerHTML = `<div class="grid2"><section class="panel"><div class="panel-head"><h2>Choose a vault</h2></div><div class="list" id="list"><div class="empty">Loading…</div></div></section>
    <section class="panel"><h2>The tests</h2><div class="list" style="margin-top:8px">${[
      ["Honest payment", "A correct one, to prove real payments still work"], ["Replay", "Send an old signature again"], ["Change the amount", "Ask for more after signing"],
      ["Change the receiver", "Send the money to the thief"], ["Made-up key", "Sign with a key that is not in the tree"], ["Used key", "Sign with a key that was already used"],
      ["Too much", "Ask for more ETH than the vault has"]].map(([a, b], i) => `<div style="padding:9px 0;border-bottom:1px solid var(--line2)"><b>${i}. ${a}</b><div class="small muted">${b}</div></div>`).join("")}</div>
      <p class="small faint" style="margin-top:10px">Every test is a dry run: the blockchain says “yes” or “no” without sending anything, so no ETH moves and no gas is paid.</p></section></div>`;
  let vs;
  try { vs = (await api("vaults")).vaults.filter((v) => v.found); } catch (e) { return offline($("#list", el), e); }
  $("#list", el).innerHTML = vs.length ? vs.map((v, i) => `<div class="vrow" style="--d:${i * 50}ms;grid-template-columns:54px minmax(0,1fr) auto;cursor:default">${ring(v.left, v.total)}
      <span><b>${esc(v.name)}</b><div class="small faint">${fmtEth(v.balance)} ETH · ${v.payments} payments made</div></span>
      <button class="btn ${v.address === address ? "primary" : "line"} sm" type="button" data-v="${v.address}">${icon("shield")}Run the tests</button></div>`).join("")
    : `<div class="empty">${icon("vault")}<b>Create a vault first</b><a class="btn soft sm" href="#/vaults">Go to vaults</a></div>`;
  $$("[data-v]", el).forEach((b) => (b.onclick = (e) => busy(e.currentTarget, async () => {
    try { const t = await api(`vaults/${b.dataset.v}/attacks`, {}); playAttacks(t, vs.find((v) => v.address === b.dataset.v).name); }
    catch (x) { toast("Test failed", x.message, "err"); }
  })));
}

/* ======================= Database records ======================= */
async function pageRecords(el, tab = "activity") {
  setTitle("Database records", "What the SQLite file keeps, and what it does not");
  let r;
  try { r = await api("records"); } catch (e) { return offline(el, e); }
  const info = {
    activity: "Every payment this wallet made or saw, with its block and gas. The amounts here are history; the live balance always comes from the blockchain.",
    vaults: "The vault contracts you created on each network.",
    key_trees: "One row per set of Lamport keys. The seed that makes all 512 secrets of every key is stored encrypted with AES-GCM.",
    accounts: "Account names and addresses. Their private keys are not stored; they are made from your 12 words when needed.",
    secret: "Your 12 words and imported keys, in one encrypted record. Without your password this is unreadable.",
    contacts: "Saved addresses with names.",
    settings: "The blockchain address, selected account and the last block the wallet scanned.",
  };
  el.innerHTML = `<div class="grid2" style="grid-template-columns:minmax(0,1fr)"><section class="panel">
      <div class="panel-head"><div><h2>lamportwallet.db</h2><p class="mono small">${esc(r.file)} · ${(r.size / 1024).toFixed(0)} KB</p></div></div>
      <div class="note" style="margin-bottom:16px">Balances are <b>not</b> in this database. They live on the blockchain; the wallet asks ${esc(netName())} for them every time.</div>
      <div class="tabs">${Object.keys(r.tables).map((k) => `<button type="button" data-t="${k}" class="${k === tab ? "on" : ""}">${k}<small>${r.tables[k].length}</small></button>`).join("")}</div>
      <p class="muted small" style="margin:12px 0" id="tinfo"></p><div class="tablewrap" id="tbl"></div></section></div>`;
  const show = (k) => {
    $$(".tabs button", el).forEach((b) => b.classList.toggle("on", b.dataset.t === k));
    $("#tinfo", el).textContent = info[k] || "";
    const rows = r.tables[k];
    if (!rows.length) return ($("#tbl", el).innerHTML = `<div class="empty small">This table is empty.</div>`);
    const cols = Object.keys(rows[0]);
    $("#tbl", el).innerHTML = `<table class="data"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${cols.map((c) => {
      let v = row[c]; const isHash = typeof v === "string" && /^0x[0-9a-fA-F]{16,}/.test(v);
      if (c === "amount_wei" && v != null) v = `${fmtEth(v, 6)} ETH`;
      return `<td class="${isHash ? "h" : ""}" title="${esc(row[c])}">${esc(isHash ? short(v, 8, 6) : v ?? "")}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table>`;
  };
  $$(".tabs button", el).forEach((b) => (b.onclick = () => show(b.dataset.t)));
  show(tab);
}

/* ======================= How it works ======================= */
function pageHow(el) {
  setTitle("How it works", "The whole project in simple words");
  el.innerHTML = `<section class="panel"><div class="prose">
    <h2 style="margin-top:0">The problem</h2>
    <p>Normal Ethereum accounts are protected by <b>ECDSA</b> signatures. A big enough quantum computer could work out the private key from the public key (Shor's algorithm) and take the money.</p>
    <h2>The idea: Lamport signatures</h2>
    <ol><li>A Lamport key is 256 pairs of random secrets.</li><li>The public key is the hash of every secret.</li>
      <li>To sign, hash the message into 256 bits. For each bit reveal one secret of its pair: bit 0 → first, bit 1 → second.</li>
      <li>Anyone hashes the revealed secrets and compares them with the public key.</li></ol>
    <p>Only hashing is used, and quantum computers can't undo hashes in a useful way. The catch: a key may sign <b>only once</b>.</p>
    <h2>Many keys: the Merkle tree</h2>
    <p>One key = one payment, so a vault gets many keys. Their fingerprints are the leaves of a tree. Neighbours are hashed together up to a single <b>root</b>. Only the root (32 bytes) is saved in the contract. Each payment brings a short <b>proof</b>: the partner hash at each level. This is the same idea as <b>SPHINCS+ (NIST FIPS 205)</b>, in a simple form.</p>
    <div class="treebox" style="margin:6px 0">${treeSVG([Array.from({ length: 8 }, (_, i) => "0x" + (i * 2654435761).toString(16)), ["0xa", "0xb", "0xc", "0xd"], ["0xe", "0xf"], ["0x1234abcd"]], { keyIndex: 3, hashes: false })}</div>
    <h2>Who does what</h2>
    <table class="compare"><tr><th>Part</th><th>Job</th></tr>
      <tr><td>Python backend (Flask)</td><td>Makes keys from your 12 words, makes Lamport keys and the Merkle tree, signs payments, builds proofs, talks to the blockchain with web3.py.</td></tr>
      <tr><td>SQLite database</td><td>Keeps the encrypted 12 words and key seeds, account names, vaults and payment history.</td></tr>
      <tr><td>Blockchain (${esc(netName())})</td><td>Keeps every balance and runs the contract.</td></tr>
      <tr><td>Smart contract (Solidity)</td><td>Holds the vault's ETH, the root, the next key number and the payment number. Checks every signature and proof.</td></tr>
      <tr><td>This web page</td><td>Shows everything and plays each step. It never sees a secret key.</td></tr></table>
    <h2>Normal account vs quantum vault</h2>
    <table class="compare"><tr><th></th><th>Normal account</th><th>Quantum vault</th></tr>
      <tr><td>Signature</td><td>ECDSA, 65 bytes</td><td>Lamport, 16 KB with the hidden halves</td></tr>
      <tr><td>Safe from quantum computers</td><td>No</td><td>Yes (hash based)</td></tr>
      <tr><td>Gas per payment</td><td>21,000 (more for the first payment to a new address)</td><td>590,000 to 680,000 on Ganache and Hardhat, more on Sepolia</td></tr>
      <tr><td>Key reuse</td><td>Same key forever</td><td>New key every payment</td></tr></table>
  </div></section>`;
}

/* ======================= Settings ======================= */
async function pageSettings(el) {
  setTitle("Settings");
  await loadAccounts().catch(() => {});
  el.innerHTML = `<div class="grid2"><div class="stack">
    ${isLive() ? `<section class="panel"><h2>Blockchain</h2><p class="muted small" style="margin-top:6px">${esc(netName())} public test network, chain ID ${S.status.network.chainId}, block ${S.status.network.block}. It is fixed on the live website.</p></section>` : `<section class="panel"><h2>Blockchain</h2><p class="muted small" style="margin:6px 0 14px">Ganache shows its address at the top: RPC SERVER, usually http://127.0.0.1:7545.</p>
      <div class="row-btns"><input class="input" id="rpc" value="${esc(S.status.network.rpc)}" style="flex:1"><button class="btn primary" id="rpcSave" type="button">Connect</button></div>
      <p class="small faint" style="margin-top:10px">${S.status.network.ok ? `Connected: ${esc(S.status.network.name)}, chain ID ${S.status.network.chainId}, block ${S.status.network.block}` : "Not connected."}</p></section>`}
    <section class="panel"><div class="panel-head"><h2>Accounts</h2><button class="btn line sm" id="add" type="button">${icon("plus")}Add account</button></div>
      <div class="list">${S.accounts.map((a) => `<div class="lrow" style="cursor:default;grid-template-columns:36px minmax(0,1fr) auto">${avatar(a.address)}
        <span><input class="input" value="${esc(a.name)}" data-rename="${a.address}" style="height:34px;max-width:240px"><div class="t2">${a.address}</div></span>
        <button class="btn line sm" type="button" data-key="${a.address}">Private key</button></div>`).join("")}</div>
      <h3 style="margin-top:18px">Import an account</h3><p class="muted small" style="margin:4px 0 10px">Paste a private key, for example from Ganache (the key icon next to an account).</p>
      <div class="row-btns"><input class="input" id="pk" type="password" placeholder="0x…" style="flex:1"><button class="btn line" id="imp" type="button">Import</button></div></section>
  </div><div class="stack">
    <section class="panel"><h2>Security</h2>
      <div class="kv"><span>Lock automatically after</span><span><select class="input" id="auto" style="height:36px;width:auto">${[5, 15, 30, 60, 0].map((m) => `<option value="${m}" ${S.status.autoLock === m ? "selected" : ""}>${m ? m + " minutes" : "Never"}</option>`).join("")}</select></span></div>
      <div class="row-btns" style="margin-top:12px"><button class="btn line" id="words" type="button">${icon("eye")}Show my 12 words</button><button class="btn line" id="lockNow" type="button">${icon("lock")}Lock now</button></div></section>
    <section class="panel"><h2>Remove wallet</h2><p class="muted small" style="margin:6px 0 12px">${isLive() ? "Deletes your wallet from this website and this browser." : "Deletes the database file."} You can only come back with your 12 words, and vault keys are lost.</p>
      <button class="btn danger" id="reset" type="button">Remove wallet</button></section>
  </div></div>`;
  if ($("#rpcSave", el)) $("#rpcSave", el).onclick = (e) => busy(e.currentTarget, async () => {
    try { S.status.network = await api("network", { rpc: $("#rpc", el).value }); paintTop(); toast("Connected", `${S.status.network.name}, block ${S.status.network.block}`); route(); }
    catch (x) { toast("Not connected", x.message, "err"); }
  });
  $$("[data-rename]", el).forEach((i) => i.addEventListener("change", async () => { await api("accounts/rename", { address: i.dataset.rename, name: i.value }); await loadAccounts(); paintTop(); toast("Name saved"); keepCopy(); }));
  $("#add", el).onclick = (e) => busy(e.currentTarget, async () => { await api("accounts", {}); toast("Account added"); route(); keepCopy(); });
  $("#imp", el).onclick = (e) => busy(e.currentTarget, async () => {
    try { await api("accounts/import", { privateKey: $("#pk", el).value }); toast("Account imported"); route(); keepCopy(); } catch (x) { toast("Not imported", x.message, "err"); }
  });
  $("#auto", el).onchange = async (e) => { await api("auto-lock", { minutes: +e.target.value }); S.status.autoLock = +e.target.value; toast("Saved"); };
  $("#lockNow", el).onclick = async () => { await api("lock", {}); gateUnlock(); };
  $("#words", el).onclick = () => passwordDrawer("Your 12 words", "Enter your password. Make sure nobody is watching.", async (pw) => {
    const r = await api("reveal", { password: pw });
    return `<div class="words">${r.phrase.split(" ").map((w, i) => `<div><b>${i + 1}</b>${esc(w)}</div>`).join("")}</div>`;
  });
  $$("[data-key]", el).forEach((b) => (b.onclick = () => passwordDrawer("Private key", "Anyone with this key controls the account. Never share it.", async (pw) => {
    const r = await api("export-key", { address: b.dataset.key, password: pw });
    return `<div class="note warn">Keep this private.</div><div class="hashbox">${r.key}</div>`;
  })));
  $("#reset", el).onclick = () => {
    const d = drawer("Remove wallet?", `<div class="note bad">This deletes lamportwallet.db: your encrypted keys, vault keys and history. Money on the blockchain stays there, but you need your 12 words to reach it, and vault money is lost without the vault keys.</div>
      <label class="field">Type REMOVE to confirm<input id="cf"></label>`, `<button class="btn danger" type="button" id="go">Remove wallet</button>`);
    $("#go", d.el).onclick = async () => { try { await api("reset", { confirm: $("#cf", d.el).value.trim() }); d.close(); try { localStorage.removeItem(COPY); } catch { /* */ } boot(); } catch (x) { toast(x.message, "", "err"); } };
  };
}
function passwordDrawer(title, text, reveal) {
  const d = drawer(title, `<p class="muted">${esc(text)}</p><label class="field">Password<input type="password" id="pw"><span class="err" id="err"></span></label><div id="out"></div>`,
    `<button class="btn primary" type="button" id="go">Show</button>`);
  $("#go", d.el).onclick = (e) => busy(e.currentTarget, async () => {
    try { $("#out", d.el).innerHTML = await reveal($("#pw", d.el).value); $("#pw", d.el).closest(".field").remove(); $("#go", d.el).classList.add("hidden"); }
    catch (x) { $("#err", d.el).textContent = x.message; }
  });
}

boot();
