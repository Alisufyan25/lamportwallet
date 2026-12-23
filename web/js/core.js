/* LamportWallet web page: shared helpers, the Merkle tree drawing and the workflow player.
   The page only shows things. All keys, signing and blockchain work happen in the Python backend. */
"use strict";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a, x = 6, y = 4) => (a ? `${a.slice(0, x + 2)}…${a.slice(-y)}` : "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ethNum(wei) { try { return Number(BigInt(wei || 0)) / 1e18; } catch { return 0; } }
function fmtEth(wei, dp = 4) {
  if (ethNum(wei) < 1) dp = Math.max(dp, 6);   // small Sepolia amounts need more digits
  return ethNum(wei).toLocaleString("en-US", { maximumFractionDigits: dp });
}
function fmtWhen(s) {
  const d = new Date(String(s).replace(" ", "T"));
  return isNaN(d) ? s : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/* ---------- talking to the Python backend ---------- */
async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", "X-LW": "1" }, body: JSON.stringify(body) };
  let res;
  try { res = await fetch("/api/" + path, opt); }
  catch { throw new Error("Can't reach the Python backend. If you run it on your computer, check that  python backend/app.py  is still running."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error ${res.status}`);
    err.locked = !!data.locked;
    if (err.locked) window.dispatchEvent(new Event("lw-locked"));
    throw err;
  }
  return data;
}

/* ---------- icons ---------- */
const ICONS = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  vault: '<rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12.5" r="3.2"/><path d="M12 9.3V8M12 17v-1.3M15.2 12.5h1.3M7.5 12.5h1.3M7 20v1.5M17 20v1.5"/>',
  shield: '<path d="M12 3l8 3v6c0 4.6-3.4 8.2-8 9-4.6-.8-8-4.4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  db: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13"/><path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5M8 7h7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  recv: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  drop: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  prev: '<path d="M18 6l-8 6 8 6zM6 6v12"/>',
  next: '<path d="M6 6l8 6-8 6zM18 6v12"/>',
  replay: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.6"/><path d="M4 4v4.6h4.6"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l9-9M16 6l3 3M14 8l2 2"/>',
  tree: '<circle cx="12" cy="5" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="18" cy="12" r="2"/><path d="M11 6.5L7 10.5M13 6.5l4 4M6 14v3M18 14v3"/><rect x="4" y="17" width="4" height="4" rx="1"/><rect x="16" y="17" width="4" height="4" rx="1"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  thief: '<circle cx="12" cy="8" r="4"/><path d="M8 7.5h8"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  chain: '<rect x="3" y="8" width="8" height="8" rx="2"/><rect x="13" y="8" width="8" height="8" rx="2"/><path d="M11 12h2"/>',
};
const icon = (n, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ""}</svg>`;
const TICK = '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>';
const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#0b5d44"/><path d="M16 9v4M16 13l-6 5M16 13l6 5" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/><circle cx="16" cy="8" r="2.4" fill="#fff"/><rect x="6.5" y="18.5" width="7" height="6" rx="1.4" fill="#a9cfbf"/><rect x="18.5" y="18.5" width="7" height="6" rx="1.4" fill="#a9cfbf"/></svg>`;

/* Account picture made from the address */
function avatar(addr) {
  const h = (addr || "0x0").toLowerCase().slice(2).padEnd(40, "0");
  const hue = parseInt(h.slice(0, 3), 16) % 360;
  const bg = `hsl(${hue} 30% 92%)`, fg = `hsl(${hue} 42% 38%)`, fg2 = `hsl(${(hue + 40) % 360} 38% 58%)`;
  let cells = "";
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) {
    const v = parseInt(h[3 + y * 3 + x], 16) % 3;
    if (!v) continue;
    const c = v === 1 ? fg : fg2;
    cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="${c}"/>`;
    if (x < 2) cells += `<rect x="${4 - x}" y="${y}" width="1" height="1" fill="${c}"/>`;
  }
  return `<span class="ava"><svg viewBox="-0.5 -0.5 6 6" shape-rendering="crispEdges"><rect x="-0.5" y="-0.5" width="6" height="6" fill="${bg}"/>${cells}</svg></span>`;
}

/* ---------- small UI pieces ---------- */
function toast(title, detail = "", kind = "ok", ms = 3800) {
  const box = $("#toasts");
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.innerHTML = `<i></i><div>${esc(title)}${detail ? `<small>${esc(detail)}</small>` : ""}</div>`;
  box.appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, ms);
}
function copyText(text) {
  navigator.clipboard?.writeText(text).then(() => toast("Copied", short(text, 10, 8)), () => toast("Copy this", text));
}
function copyBtn(text, label) { return `<button class="copy" type="button" data-copy="${esc(text)}" title="Copy">${esc(label || short(text))}${icon("copy")}</button>`; }
document.addEventListener("click", (e) => { const b = e.target.closest("[data-copy]"); if (b) copyText(b.dataset.copy); });

async function busy(btn, fn) {
  btn.classList.add("busy"); btn.disabled = true;
  try { return await fn(); }
  finally { btn.classList.remove("busy"); btn.disabled = false; }
}

function drawer(title, bodyHtml, footHtml = "") {
  const veil = document.createElement("div"); veil.className = "veil";
  const d = document.createElement("aside"); d.className = "drawer"; d.setAttribute("role", "dialog"); d.setAttribute("aria-label", title);
  d.innerHTML = `<div class="drawer-head"><h2>${esc(title)}</h2><button class="iconbtn" type="button" data-close aria-label="Close">${icon("x")}</button></div>
    <div class="drawer-body">${bodyHtml}</div>${footHtml ? `<div class="drawer-foot">${footHtml}</div>` : ""}`;
  document.body.append(veil, d);
  const onKey = (e) => e.key === "Escape" && close();
  function close() { document.removeEventListener("keydown", onKey); d.classList.add("out"); veil.remove(); setTimeout(() => d.remove(), 200); }
  veil.addEventListener("click", close);
  $("[data-close]", d).addEventListener("click", close);
  document.addEventListener("keydown", onKey);
  setTimeout(() => $("input, textarea", d)?.focus(), 60);
  return { el: d, close, body: $(".drawer-body", d), foot: $(".drawer-foot", d) };
}

function countTo(el, from, to, ms = 900, dp = 4) {
  if (Math.max(from, to) < 1) dp = 6;
  const t0 = performance.now();
  const f = (v) => v.toLocaleString("en-US", { maximumFractionDigits: dp });
  const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3; el.textContent = f(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

function ring(left, total) {
  const off = 138.2 * (1 - left / total);
  return `<svg class="ring" viewBox="0 0 54 54"><circle class="tr" cx="27" cy="27" r="22"/><circle class="fl" cx="27" cy="27" r="22" style="stroke-dashoffset:${off}"/><text x="27" y="27">${left}</text></svg>`;
}

/* ---------- the Merkle tree drawing ----------
   levels[0] = leaves (bottom), levels[last] = [root] (top). */
function treeSVG(levels, opt = {}) {
  const n = levels[0].length, depth = levels.length - 1;
  const W = Math.max(n * 46, 380), rowH = opt.rowH || (n > 16 ? 62 : 72), top = 34;
  const H = top + depth * rowH + 40;
  const leafW = Math.min(36, W / n - 8), leafH = 26;
  const pos = (l, j) => {
    const span = W / (n >> l);
    return { x: span * (j + 0.5), y: top + (depth - l) * rowH };
  };
  const k = opt.keyIndex ?? -1;
  const showHash = opt.hashes !== false && n <= 16;
  let edges = "", nodes = "";
  for (let l = 0; l < depth; l++) {
    for (let j = 0; j < levels[l].length; j++) {
      const a = pos(l, j), b = pos(l + 1, j >> 1);
      const d = opt.animate ? `style="--d:${(l + 1) * 260 + j * 15}ms"` : "";
      edges += `<path id="e-${l}-${j}" class="edge${opt.animate ? " draw" : ""}" pathLength="1" ${d} d="M${a.x} ${a.y - (l === 0 ? leafH / 2 : 7)} L${b.x} ${b.y + 7}"/>`;
    }
  }
  levels.forEach((level, l) => level.forEach((hash, j) => {
    const p = pos(l, j);
    const d = opt.animate ? `style="--d:${l * 260 + j * 15}ms"` : "";
    const g = opt.animate ? " grow" : "";
    if (l === 0) {
      const cls = j < k ? " used" : j === k ? " next" : "";
      nodes += `<g id="n-0-${j}" class="leaf${cls}${opt.click ? " click" : ""}${g}" data-i="${j}" ${d}>
        <rect x="${p.x - leafW / 2}" y="${p.y - leafH / 2}" width="${leafW}" height="${leafH}" rx="5"/>
        <text x="${p.x}" y="${p.y}">${j}</text><title>Key #${j}: ${hash}</title></g>`;
    } else {
      const isRoot = l === depth;
      nodes += `<g id="n-${l}-${j}" class="node${isRoot ? " root" : ""}${g}" ${d}><circle cx="${p.x}" cy="${p.y}" r="${isRoot ? 9 : 6.5}"/>
        ${showHash && !isRoot ? `<text x="${p.x}" y="${p.y - 11}">${hash.slice(2, 6)}</text>` : ""}<title>${hash}</title></g>`;
    }
  }));
  const r = pos(depth, 0);
  const label = opt.rootLabel === false ? "" : `<text class="rootlabel" x="${r.x}" y="${r.y - 16}">Root ${levels[depth][0].slice(0, 8)}…</text>`;
  return `<svg class="tree" viewBox="0 0 ${W} ${H}" role="img" aria-label="Merkle tree of ${n} one-time keys">${edges}${nodes}${label}</svg>`;
}
/* light up the path from leaf `idx` to the root, up to `upTo` levels */
function markPath(svg, idx, upTo = 99, withSiblings = true) {
  const depth = $$(".node, .leaf", svg).reduce((m, g) => Math.max(m, +g.id.split("-")[1]), 0);
  $$(".on, .sib, .pick", svg).forEach((x) => x.classList.remove("on", "sib", "pick"));
  svg.querySelector(`#n-0-${idx}`)?.classList.add("pick");
  for (let l = 0; l < Math.min(depth, upTo); l++) {
    const j = idx >> l;
    svg.querySelector(`#e-${l}-${j}`)?.classList.add("on");
    svg.querySelector(`#n-${l + 1}-${j >> 1}`)?.classList.add("on");
    if (withSiblings) svg.querySelector(`#n-${l}-${j ^ 1}`)?.classList.add("sib");
  }
}

/* ---------- the workflow player ----------
   Plays a list of chapters like a video: each chapter draws its scene with the REAL data
   that came back from Python. Pause, change speed, jump to a chapter or replay. */
class Player {
  constructor({ title, subtitle = "", chapters, onClose }) {
    Object.assign(this, { title, subtitle, chapters, onClose });
    this.speed = 1; this.paused = false; this.token = 0; this.cur = 0;
  }
  open() {
    this.veil = document.createElement("div"); this.veil.className = "veil";
    this.box = document.createElement("div"); this.box.className = "dialog player"; this.box.setAttribute("role", "dialog");
    this.box.innerHTML = `
      <div class="pl-head"><div style="flex:1;min-width:0"><h2>${esc(this.title)}</h2>${this.subtitle ? `<p class="muted small">${esc(this.subtitle)}</p>` : ""}</div>
        <button class="iconbtn" type="button" data-x aria-label="Close">${icon("x")}</button></div>
      <div class="pl-chap">${this.chapters.map((c, i) => `<button type="button" data-c="${i}"><i></i>${i + 1}. ${esc(c.name)}</button>`).join("")}</div>
      <div class="pl-stage"></div>
      <div class="pl-cap" aria-live="polite"></div>
      <div class="pl-ctrl">
        <button class="iconbtn" type="button" data-prev title="Previous step">${icon("prev")}</button>
        <button class="iconbtn" type="button" data-play title="Pause">${icon("pause")}</button>
        <button class="iconbtn" type="button" data-next title="Next step">${icon("next")}</button>
        <div class="bar"><i></i></div>
        <div class="speed">${[0.5, 1, 2].map((s) => `<button type="button" data-s="${s}" class="${s === 1 ? "on" : ""}">${s}×</button>`).join("")}</div>
        <button class="btn line sm" type="button" data-replay>${icon("replay")}Replay</button>
      </div>`;
    document.body.append(this.veil, this.box);
    this.stage = $(".pl-stage", this.box); this.cap = $(".pl-cap", this.box);
    $("[data-x]", this.box).onclick = () => this.close();
    $("[data-play]", this.box).onclick = () => this.toggle();
    $("[data-prev]", this.box).onclick = () => this.go(Math.max(0, this.cur - 1));
    $("[data-next]", this.box).onclick = () => this.go(Math.min(this.chapters.length - 1, this.cur + 1));
    $("[data-replay]", this.box).onclick = () => this.go(0);
    $$("[data-c]", this.box).forEach((b) => (b.onclick = () => this.go(+b.dataset.c)));
    $$("[data-s]", this.box).forEach((b) => (b.onclick = () => this.setSpeed(+b.dataset.s)));
    this.onKey = (e) => { if (e.key === "Escape") this.close(); if (e.key === " " && e.target === document.body) { e.preventDefault(); this.toggle(); } };
    document.addEventListener("keydown", this.onKey);
    this.go(0);
    return this;
  }
  setSpeed(s) {
    this.speed = s;
    this.stage.style.setProperty("--k", String(1 / s));
    $$("[data-s]", this.box).forEach((b) => b.classList.toggle("on", +b.dataset.s === s));
  }
  toggle(force) {
    this.paused = force ?? !this.paused;
    this.box.classList.toggle("pl-paused", this.paused);
    $("[data-play]", this.box).innerHTML = this.paused ? icon("play") : icon("pause");
    $("[data-play]", this.box).title = this.paused ? "Play" : "Pause";
  }
  async go(i) {
    const token = ++this.token;
    this.toggle(false);
    for (let c = i; c < this.chapters.length; c++) {
      if (token !== this.token) return;
      this.cur = c; this.part = 0;
      $$("[data-c]", this.box).forEach((b, x) => { b.className = x < c ? "done" : x === c ? "now" : ""; $("i", b).style.width = x < c ? "100%" : "0"; });
      this.stage.innerHTML = "";
      const scene = document.createElement("div"); scene.className = "scene";
      this.stage.appendChild(scene);
      this.cap.innerHTML = "";
      try { await this.chapters[c].run(this, scene); await this.wait(900); }
      catch (e) { if (e === Player.STOP) return; console.error(e); this.say(`Could not show this step: ${esc(e.message)}`); return; }
    }
    if (token !== this.token) return;
    $$("[data-c]", this.box).forEach((b) => { b.className = "done"; $("i", b).style.width = "100%"; });
    $(".bar i", this.box).style.width = "100%";
    this.toggle(true);
    $("[data-play]", this.box).onclick = () => this.go(0);
    $("[data-play]", this.box).title = "Play again";
    $("[data-play]", this.box).innerHTML = icon("replay");
  }
  /* wait for ms (scaled by speed, frozen while paused). Stops if the user jumps. */
  wait(ms) {
    const token = this.token, len = this.chapters[this.cur].len || 8000;
    return new Promise((resolve, reject) => {
      let left = ms, last = performance.now();
      const tick = () => {
        if (token !== this.token || !this.box?.isConnected) return reject(Player.STOP);
        const now = performance.now(), dt = now - last; last = now;
        if (!this.paused) {
          left -= dt * this.speed; this.part += dt * this.speed;
          const f = Math.min(1, this.part / len);
          const chip = $$("[data-c] i", this.box)[this.cur]; if (chip) chip.style.width = `${f * 100}%`;
          $(".bar i", this.box).style.width = `${((this.cur + f) / this.chapters.length) * 100}%`;
        }
        if (left <= 0) resolve(); else setTimeout(tick, 40);
      };
      tick();
    });
  }
  say(html) { this.cap.innerHTML = `<span>${html}</span>`; }
  close() { this.token++; document.removeEventListener("keydown", this.onKey); this.veil.remove(); this.box.remove(); this.onClose?.(); }
}
Player.STOP = Symbol("stop");
