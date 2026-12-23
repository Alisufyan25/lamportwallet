/* =========================================================
   Live workflow stage
   Every real action (create wallet, send money, prove a key, hack attempts)
   is played here step by step, using the wallet's REAL data:
   real hash codes, real 0/1 digits, real tree codes, real block numbers.
   ========================================================= */
"use strict";
(() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ABORT = Symbol("stage-abort");
  const short = (h, a = 6, b = 4) => (h ? `${h.slice(0, a + 2)}…${h.slice(-b)}` : "");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* ---------------- the Stage component ---------------- */
  class Stage {
    constructor(el) {
      this.el = el;
      this.svg = el.querySelector(".stage-svg");
      this.cap = el.querySelector(".stage-cap");
      this.chips = el.querySelector(".stage-steps");
      this.bar = el.querySelector(".stage-progress span");
      this.idleEl = el.querySelector(".stage-idle");
      this.speed = 1;
      this.paused = false;
      this.run = 0;
      this.onReplay = null;
      el.style.setProperty("--k", 1);
      el.querySelector(".st-pause")?.addEventListener("click", () => this.togglePause());
      el.querySelectorAll(".st-speed button").forEach((b) => b.addEventListener("click", () => {
        this.speed = Number(b.dataset.s);
        el.style.setProperty("--k", 1 / this.speed);
        el.querySelectorAll(".st-speed button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      }));
      el.querySelector(".st-replay")?.addEventListener("click", () => this.onReplay?.());
    }
    togglePause(force) {
      this.paused = force ?? !this.paused;
      this.el.classList.toggle("paused", this.paused);
      const b = this.el.querySelector(".st-pause");
      if (b) b.setAttribute("aria-label", this.paused ? "Play" : "Pause");
    }
    setSteps(names) {
      this.names = names;
      this.chips.innerHTML = names.map((n, i) => `<li data-i="${i}"><span>${i + 1}</span>${esc(n)}</li>`).join("");
    }
    begin(names) {
      this.run++;
      this.togglePause(false);
      if (names) this.setSteps(names);
      this.idleEl?.classList.add("hidden");
      this.el.classList.add("live");
      this.el.classList.remove("ok", "bad");
      this.bar.style.width = "0%";
      this.clear();
      return this.run;
    }
    check(id) { if (id !== this.run) throw ABORT; }
    async wait(ms, id) {
      if (reduced) ms = Math.min(ms, 250);
      let left = ms, last = performance.now();
      while (left > 0) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        if (!this.paused) left -= (now - last) * this.speed;
        last = now;
        if (id !== undefined) this.check(id);
      }
    }
    // wait for a real promise (e.g. a transaction) while the animation keeps running
    async hold(promise, id) {
      let done = false, val, err;
      promise.then((v) => { done = true; val = v; }, (e) => { done = true; err = e; });
      while (!done) { await this.wait(120); this.check(id); }
      if (err) throw err;
      return val;
    }
    step(i) {
      [...this.chips.children].forEach((li, k) => li.className = k < i ? "done" : k === i ? "now" : "");
      this.bar.style.width = ((i + 1) / this.names.length) * 100 + "%";
    }
    finish(kind = "ok") {
      [...this.chips.children].forEach((li) => (li.className = kind === "bad" ? li.className : "done"));
      this.bar.style.width = "100%";
      this.el.classList.add(kind);
      this.el.classList.remove("live");
    }
    say(text) {
      this.cap.classList.remove("in");
      void this.cap.offsetWidth;
      this.cap.innerHTML = text;
      this.cap.classList.add("in");
    }
    clear() {
      this.svg.innerHTML = DEFS;
    }
    add(markup) {
      this.svg.insertAdjacentHTML("beforeend", markup);
      return this.svg.lastElementChild;
    }
    $(sel) { return this.svg.querySelector(sel); }
    setText(sel, t) { const n = this.$(sel); if (n) n.textContent = t; }
  }
  Stage.ABORT = ABORT;

  /* ---------------- SVG drawing helpers ---------------- */
  const DEFS = `<defs>
    <marker id="arw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#A9BED3"/></marker>
    <marker id="arwA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#F2A93B"/></marker>
    <pattern id="stHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#102F57"/><line x1="0" y1="0" x2="0" y2="6" stroke="#7F98B3" stroke-width="1.4"/></pattern>
  </defs>`;
  const A = (cls, d = 0, extra = "") => `class="${cls}" style="--d:${d}s;${extra}"`;
  const T = (x, y, s, cls = "s-t", anchor = "start", extra = "") => `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}" ${extra}>${esc(s)}</text>`;

  function fieldCard(x, y, label, value, d, cls = "") {
    return `<g ${A("g-in-l " + cls, d)}>
      <rect x="${x}" y="${y}" width="300" height="54" rx="10" class="s-card"/>
      ${T(x + 16, y + 21, label, "s-lbl")}
      ${T(x + 16, y + 42, value, "s-val")}
    </g>`;
  }
  function envelope(x, y, w, h, label, d = 0, cls = "g-pop") {
    return `<g ${A(cls, d)}>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" class="s-env"/>
      <path d="M${x + 2} ${y + 4}L${x + w / 2} ${y + h * 0.5}L${x + w - 2} ${y + 4}" class="s-env-v"/>
      ${label ? T(x + w / 2, y + h + 26, label, "s-t", "middle") : ""}
    </g>`;
  }
  function check(x, y, r = 14) { return `<circle cx="${x}" cy="${y}" r="${r}" class="s-okc"/><path d="M${x - r * .42} ${y + 1}l${r * .3} ${r * .3}l${r * .55} ${-r * .6}" class="s-mk"/>`; }
  function cross(x, y, r = 14) { return `<circle cx="${x}" cy="${y}" r="${r}" class="s-noc"/><path d="M${x - r * .35} ${y - r * .35}l${r * .7} ${r * .7}M${x + r * .35} ${y - r * .35}l${-r * .7} ${r * .7}" class="s-mk"/>`; }
  function spinner(x, y) { return `<circle cx="${x}" cy="${y}" r="11" class="s-spin"/>`; }
  function person(x, y, label, cls = "s-person") {
    return `<circle cx="${x}" cy="${y - 30}" r="20" class="${cls}"/><path d="M${x - 34} ${y + 36}q0-42 34-42q34 0 34 42z" class="${cls}"/>${T(x, y + 62, label, "s-t", "middle")}`;
  }
  function walletIcon(x, y, w = 150, h = 120) {
    const cx = x + w * .4, cy = y + h / 2, r = Math.min(w, h) * .28;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" class="s-box"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" class="s-line"/><path d="M${cx} ${cy - r}v${2 * r}M${cx - r} ${cy}h${2 * r}" class="s-line"/>`;
  }
  function coin(x, y, r = 16) { return `<circle cx="${x}" cy="${y}" r="${r}" class="s-coin"/><text x="${x}" y="${y + 5}" class="s-coin-t" text-anchor="middle">Ξ</text>`; }
  function gear(cx, cy, r) {
    let teeth = "";
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; teeth += `<rect x="${cx - 6}" y="${cy - r - 9}" width="12" height="14" rx="2" transform="rotate(${(a * 180) / Math.PI} ${cx} ${cy})" class="s-gear"/>`; }
    return `<g class="g-spin" style="transform-origin:${cx}px ${cy}px">${teeth}<circle cx="${cx}" cy="${cy}" r="${r}" class="s-gear"/><circle cx="${cx}" cy="${cy}" r="${r * .38}" class="s-gear-hole"/></g>`;
  }
  function blockBox(x, y, w, h, title) {
    return `<g class="g-pop" style="--d:0s">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" class="s-chain"/>
      <rect x="${x}" y="${y}" width="${w}" height="44" rx="16" class="s-chain-h"/>
      <rect x="${x}" y="${y + 28}" width="${w}" height="16" class="s-chain-h"/>
      ${T(x + 20, y + 29, title, "s-chain-t")}
    </g>`;
  }
  function chainIcon(x, y) {
    return `<g class="g-pop" style="--d:0s">${[0, 1, 2].map((i) => `<rect x="${x + i * 62}" y="${y}" width="48" height="36" rx="7" class="s-blk"/>`).join("")}
      <path d="M${x + 48} ${y + 18}h14M${x + 110} ${y + 18}h14" class="s-thin"/></g>`;
  }

  /* tree geometry on the stage */
  function treeGeo(depth, x0, x1, yTop, yLeaf) {
    const n = 2 ** depth, sp = (x1 - x0) / n;
    const X = (L, i) => x0 + (i * 2 ** L + 2 ** L / 2) * sp;
    const Y = (L) => yLeaf - (L / depth) * (yLeaf - yTop);
    const leaf = Math.max(14, Math.min(34, sp - 6));
    return { n, sp, X, Y, leaf };
  }
  function treeBase(g, depth, keyIndex, opts = {}) {
    let s = "";
    for (let L = 0; L < depth; L++) for (let i = 0; i < g.n >> L; i++) {
      s += `<path id="e-${L}-${i}" d="M${g.X(L, i)} ${g.Y(L) - (L ? 7 : g.leaf / 2)}L${g.X(L + 1, i >> 1)} ${g.Y(L + 1) + 7}" class="s-edge"/>`;
    }
    for (let L = 1; L <= depth; L++) for (let i = 0; i < g.n >> L; i++) {
      s += `<circle id="n-${L}-${i}" cx="${g.X(L, i)}" cy="${g.Y(L)}" r="${L === depth ? 12 : 7}" class="${L === depth ? "s-rootn" : "s-node"}"/>`;
    }
    for (let i = 0; i < g.n; i++) {
      const used = keyIndex != null && i < keyIndex, next = i === keyIndex;
      s += `<g id="lf-${i}" class="s-leafg${used ? " used" : ""}${next ? " next" : ""}">
        <rect x="${g.X(0, i) - g.leaf / 2}" y="${g.Y(0) - g.leaf / 2}" width="${g.leaf}" height="${g.leaf}" rx="5" class="s-leaf"${used ? ' style="fill:url(#stHatch)"' : ""}/>
        ${g.n <= 16 ? T(g.X(0, i), g.Y(0) + 4, "#" + i, "s-leaf-t", "middle") : ""}</g>`;
    }
    return `<g class="g-fade" style="--d:0s">${s}</g>`;
  }
  function hashTag(x, y, text, cls = "s-tag", anchor = "middle", d = 0) {
    const w = text.length * 7.6 + 14;
    const rx = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
    return `<g ${A("g-pop " + cls, d)}><rect x="${rx}" y="${y - 15}" width="${w}" height="22" rx="6" class="s-tag-bg"/>${T(rx + w / 2, y + 1, text, "s-tag-t", "middle")}</g>`;
  }

  /* ================= SCENES ================= */
  const Scenes = {};

  /* ---------- 1. Write the payment ---------- */
  Scenes.write = async (S, id, d) => {
    S.clear();
    d.fields.forEach(([l, v], i) => S.add(fieldCard(40, 30 + i * 70, l, v, i * 0.22, d.changed === i ? "s-changed" : "")));
    await S.wait(d.fields.length * 220 + 500, id);
    if (d.changed != null) {
      // show the thief's change on one card
      const y = 30 + d.changed * 70;
      S.add(`<g ${A("g-pop", 0)}><rect x="36" y="${y - 4}" width="308" height="62" rx="12" class="s-redring"/></g>`);
      S.add(`<g ${A("g-in-r", .1)}><rect x="600" y="340" width="300" height="86" rx="12" class="s-badbox"/>${T(616, 364, "Changed by the thief", "s-lbl-d")}${T(616, 388, "was: " + d.oldValue, "s-strike-d")}${T(616, 412, "now: " + d.newValue, "s-val-d")}</g>`);
      await S.wait(1600, id);
    }
    S.add(envelope(600, 120, 260, 150, d.envLabel || "One payment", 0));
    for (let i = 0; i < d.fields.length; i++) {
      S.add(`<path d="M340 ${57 + i * 70}C460 ${57 + i * 70} 470 195 596 195" pathLength="1" ${A(`s-flow g-draw${d.changed === i ? " bad" : ""}`, i * 0.08)} marker-end="url(#arw)"/>`);
    }
    await S.wait(2000, id);
  };

  /* ---------- 2. Hash it ---------- */
  Scenes.hash = async (S, id, d) => {
    S.clear();
    S.add(envelope(30, 200, 150, 92, "Payment", 0));
    S.add(`<g ${A("g-pop", .3)}><rect x="240" y="150" width="230" height="190" rx="18" class="s-box"/>${gear(355, 230, 42)}${T(355, 316, "Hash machine", "s-t", "middle")}</g>`);
    S.add(`<path d="M182 246H236" pathLength="1" ${A("s-flow g-draw", .6)} marker-end="url(#arw)"/>`);
    await S.wait(1300, id);
    S.add(`<path d="M472 246H520" pathLength="1" ${A("s-flow g-draw", 0)} marker-end="url(#arw)"/>`);
    S.add(hashTag(735, 40, "code " + short(d.h, 10, 8), "s-tag-a", "middle", .2));
    await S.wait(600, id);
    // 256 digits, row by row
    const x0 = 535, y0 = 78, cw = 25, ch = 24.5;
    for (let r = 0; r < 16; r++) {
      let row = "";
      for (let c = 0; c < 16; c++) {
        const i = r * 16 + c, b = d.bits[i], diff = d.oldBits && d.oldBits[i] !== b;
        row += `<text x="${x0 + c * cw + cw / 2}" y="${y0 + r * ch + 17}" text-anchor="middle" class="s-bit${b ? " one" : ""}${diff ? " diff" : ""}">${b}</text>`;
      }
      S.add(`<g ${A("g-fade", 0)}>${row}</g>`);
      await S.wait(90, id);
    }
    if (d.oldBits) {
      const n = d.bits.filter((b, i) => b !== d.oldBits[i]).length;
      S.add(`<g ${A("g-up", 0)}>${T(40, 420, `${n} of 256 digits changed`, "s-bad-big")}${T(40, 446, "because one detail was changed", "s-t2")}</g>`);
      await S.wait(2200, id);
    } else {
      S.add(`<g ${A("g-up", 0)}>${T(40, 420, "256 digits", "s-big")}${T(40, 446, "Same payment, same code. Any change: a new code.", "s-t2")}</g>`);
      await S.wait(1800, id);
    }
  };

  /* ---------- 3. Sign: reveal secrets ---------- */
  Scenes.sign = async (S, id, d) => {
    S.clear();
    // key card
    S.add(`<g ${A("g-in-l", 0)}>
      <rect x="30" y="70" width="270" height="300" rx="18" class="s-box"/>
      ${T(165, 112, d.keyTitle, "s-big", "middle")}
      ${T(165, 138, d.keySub, "s-t2", "middle")}
      ${Array.from({ length: 8 }, (_, r) => `<rect x="95" y="${160 + r * 22}" width="52" height="16" rx="4" class="s-sa"/><rect x="183" y="${160 + r * 22}" width="52" height="16" rx="4" class="s-sb"/>`).join("")}
      ${T(121, 355, "A", "s-at", "middle")}${T(209, 355, "B", "s-bt", "middle")}
    </g>`);
    await S.wait(700, id);
    const x0 = 440, y0 = 32, cs = 24, gap = 2;
    let cells = "";
    for (let i = 0; i < 256; i++) {
      const r = i >> 4, c = i & 15, b = d.bits[i];
      let cls = b ? "s-cb" : "s-ca";
      if (d.reveal) cls = d.bits[i] === d.reveal[i] ? "s-cok" : "s-cbad";
      cells += `<rect x="${x0 + c * (cs + gap)}" y="${y0 + r * (cs + gap)}" width="${cs}" height="${cs}" rx="4" class="${cls} g-cell" style="--d:${((r + c) * 0.045).toFixed(3)}s"/>`;
    }
    S.add(`<g>${cells}</g>`);
    const counter = S.add(`<g ${A("g-up", .2)}>${T(30, 420, "0", "s-big", "start", 'id="sigCount"')}${T(30, 446, d.countLabel, "s-t2")}</g>`);
    // count up while the wave runs
    const total = d.reveal ? d.bits.filter((b, i) => b !== d.reveal[i]).length : 256;
    for (let k = 1; k <= 20; k++) { await S.wait(80, id); S.setText("#sigCount", String(Math.round((total * k) / 20))); }
    await S.wait(d.reveal ? 2400 : 1600, id);
    void counter;
  };

  /* ---------- 4. Prove: climb the key tree ---------- */
  Scenes.prove = async (S, id, d) => {
    // d.path[L] = the code at level L on the way up (0 = the key's leaf, depth = top)
    // d.proof[L] = the partner code sent for level L
    S.clear();
    const g = treeGeo(d.depth, 30, 640, 60, 410);
    S.add(treeBase(g, d.depth, d.keyIndex));
    S.add(`<g ${A("g-fade", 0)}><rect x="668" y="20" width="270" height="440" rx="16" class="s-panel"/>${T(688, 52, "Proof codes", "s-t")}</g>`);
    await S.wait(700, id);
    let ci = d.position;
    S.$(`#lf-${ci}`)?.classList.add("on");
    S.add(hashTag(g.X(0, ci), g.Y(0) + g.leaf / 2 + 24, short(d.path[0], 4, 3), "s-tag-a", "middle"));
    await S.wait(900, id);
    const ok = d.path[d.depth] === d.rootStored;
    for (let L = 0; L < d.depth; L++) {
      const sib = ci ^ 1, parent = ci >> 1;
      d.on?.(L, d.proof[L], d.path[L + 1]);
      (L === 0 ? S.$(`#lf-${sib}`) : S.$(`#n-${L}-${sib}`))?.classList.add("sib");
      S.add(`<g ${A("g-in-r", 0)}><rect x="684" y="${72 + L * 64}" width="238" height="54" rx="10" class="s-card"/>${T(698, 92 + L * 64, `Level ${L + 1} partner code`, "s-lbl")}${T(698, 113 + L * 64, short(d.proof[L], 8, 6), "s-val")}</g>`);
      await S.wait(650, id);
      S.$(`#e-${L}-${ci}`)?.classList.add("on");
      S.$(`#e-${L}-${sib}`)?.classList.add("on2");
      await S.wait(450, id);
      S.$(`#n-${L + 1}-${parent}`)?.classList.add(L + 1 === d.depth && !ok ? "onbad" : "on");
      if (L + 1 < d.depth && (g.n >> (L + 1)) <= 8) S.add(hashTag(g.X(L + 1, parent) + 12, g.Y(L + 1) - 14, short(d.path[L + 1], 4, 3), ok ? "s-tag-a" : "s-tag-bad", "start"));
      ci = parent;
      await S.wait(700, id);
    }
    S.add(hashTag(g.X(d.depth, 0) + 20, g.Y(d.depth) + 5, short(d.path[d.depth], 6, 4), ok ? "s-tag-a" : "s-tag-bad", "start"));
    d.on?.("top", ok);
    await S.wait(700, id);
    const by = Math.min(392, 72 + d.depth * 64 + 10);
    S.add(`<g ${A("g-up", 0)}><rect x="684" y="${by}" width="238" height="58" rx="10" class="${ok ? "s-okbox" : "s-badbox"}"/>
      ${T(698, by + 24, ok ? "Same as the stored" : "Not the stored", "s-lbl-d")}
      ${T(698, by + 45, "master fingerprint " + (ok ? "✓" : "✗"), "s-val-d")}</g>`);
    await S.wait(1800, id);
    return ok;
  };

  /* ---------- 5. Blockchain check (real contract call happening meanwhile) ---------- */
  Scenes.verify = async (S, id, d) => {
    S.clear();
    S.add(`<g ${A("g-fade", 0)}>${walletIcon(30, 170, 150, 120)}${T(105, 318, "Your browser", "s-t", "middle")}</g>`);
    S.add(blockBox(360, 26, 570, 432, "Smart contract on the blockchain"));
    S.add(`<g ${A("g-fly", .4, "--tx:230px;--o:0")}>${envelope(190, 200, 100, 62, "", 0, "")}</g>`);
    await S.wait(1400, id);
    let y = 100, failed = false;
    for (const row of d.rows) {
      S.add(`<g ${A("g-in-r", 0)}>${T(400, y, row.q, "s-q")}</g>`);
      const sp = S.add(`<g>${spinner(905, y - 6)}</g>`);
      if (row.wait) {
        try { row.result = await S.hold(row.wait(), id); }
        catch (e) { if (e === ABORT) throw e; row.ok = false; row.a = row.fail ? row.fail(e) : String(e.message || e); }
      } else await S.wait(row.t || 800, id);
      sp.remove();
      if (typeof row.a === "function") row.a = row.a(row.result);
      S.add(`<g ${A("g-pop", 0)}>${row.ok === false ? cross(905, y - 6) : check(905, y - 6)}</g>`);
      S.add(`<g ${A("g-fade", 0)}>${T(400, y + 22, row.a || "", row.ok === false ? "s-ans bad" : "s-ans")}</g>`);
      if (row.ok === false) { failed = true; break; }
      y += 66;
      await S.wait(350, id);
    }
    await S.wait(900, id);
    return !failed;
  };

  /* ---------- verdict banner for attacks (drawn inside the blockchain box) ---------- */
  Scenes.verdict = async (S, id, d) => {
    const ok = d.blocked;
    S.add(`<g ${A("g-pop", 0)}>
      <rect x="390" y="352" width="510" height="88" rx="14" class="${ok ? "s-okbox" : "s-badbox"}"/>
      <path d="M432 368l22 9v16c0 12-9 21-22 24-13-3-22-12-22-24v-16z" class="s-shield-d"/>
      ${T(470, 388, ok ? "Blocked: " + d.plain : "Accepted: this should never happen", "s-lbl-d")}
      ${T(470, 414, "Blockchain said: " + d.reason, "s-val-d")}
    </g>`);
    await S.wait(2200, id);
  };

  /* ---------- 6. Pay ---------- */
  Scenes.pay = async (S, id, d) => {
    S.clear();
    S.add(`<g ${A("g-in-l", 0)}>${walletIcon(40, 120, 170, 130)}${T(125, 280, "Your wallet", "s-t", "middle")}${T(125, 312, d.fromBefore + " ETH", "s-big", "middle", 'id="balFrom"')}</g>`);
    S.add(`<g ${A("g-in-r", 0)}>${person(830, 180, "Receiver")}${T(830, 312, d.toBefore + " ETH", "s-big", "middle", 'id="balTo"')}</g>`);
    S.add(`<path d="M230 185H760" ${A("s-track", 0)}/>`);
    await S.wait(700, id);
    S.add(`<g ${A("g-fly2", 0, "--tx:540px")}>${coin(230, 185, 20)}</g>`);
    S.add(`<g ${A("g-up", .2)}>${T(495, 160, "−" + d.amount + " ETH  →", "s-amt", "middle")}</g>`);
    await S.wait(1500, id);
    S.setText("#balFrom", d.fromAfter + " ETH");
    S.setText("#balTo", d.toAfter + " ETH");
    S.add(`<g ${A("g-pop", 0)}>${T(830, 100, "+" + d.amount + " ETH", "s-good-big", "middle")}</g>`);
    await S.wait(600, id);
    // key used up in a mini tree
    const g = treeGeo(d.depth, 330, 630, 360, 440);
    S.add(treeBase(g, d.depth, d.keyIndex));
    await S.wait(500, id);
    S.$(`#lf-${d.keyIndex}`)?.classList.add("burn");
    S.add(`<g ${A("g-up", .3)}>${T(480, 345, d.note, "s-t", "middle")}</g>`);
    await S.wait(2400, id);
  };

  /* ---------- Build: make keys ---------- */
  Scenes.makeKeys = (S, n) => {
    S.clear();
    const cols = Math.min(n, 16), rows = Math.ceil(n / cols);
    const w = 860 / cols, size = Math.min(48, w - 8), hgt = Math.min(70, 300 / rows);
    const pos = (i) => [50 + (i % cols) * w + (w - size) / 2, 90 + Math.floor(i / cols) * hgt];
    S.add(`<g ${A("g-fade", 0)}>${T(480, 50, "Each key = 256 pairs of random secrets (512 secrets)", "s-t", "middle")}</g>`);
    return {
      addKey(i) {
        const [x, y] = pos(i);
        S.add(`<g id="mk-${i}" ${A("g-pop", 0)}><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="8" class="s-keytile"/>${size >= 30 ? T(x + size / 2, y + size / 2 + 5, "#" + i, "s-leaf-t", "middle") : ""}</g>`);
      },
      showPrints(keys) {
        keys.forEach((k, i) => {
          const [x, y] = pos(i);
          if (n <= 16) S.add(`<g ${A("g-fade", i * 0.05)}>${T(x + size / 2, y + size + 18, k.pubKeyHash.slice(2, 6), "s-mono-s", "middle")}</g>`);
          S.$(`#mk-${i} rect`)?.classList.add("printed");
        });
      },
    };
  };

  /* ---------- Build: grow the tree level by level ---------- */
  Scenes.growTree = async (S, id, d) => {
    S.clear();
    const g = treeGeo(d.depth, 40, 920, 70, 400);
    let edges = "", nodes = "", leaves = "";
    for (let i = 0; i < g.n; i++) leaves += `<g id="lf-${i}" class="s-leafg g-pop" style="--d:${(i * 0.03).toFixed(2)}s"><rect x="${g.X(0, i) - g.leaf / 2}" y="${g.Y(0) - g.leaf / 2}" width="${g.leaf}" height="${g.leaf}" rx="5" class="s-leaf"/>${g.n <= 16 ? T(g.X(0, i), g.Y(0) + 4, "#" + i, "s-leaf-t", "middle") : ""}</g>`;
    S.add(`<g>${leaves}</g>`);
    await S.wait(700, id);
    for (let L = 0; L < d.depth; L++) {
      edges = ""; nodes = "";
      const cnt = g.n >> (L + 1);
      for (let i = 0; i < (g.n >> L); i++) edges += `<path d="M${g.X(L, i)} ${g.Y(L) - (L ? 7 : g.leaf / 2)}L${g.X(L + 1, i >> 1)} ${g.Y(L + 1) + 7}" pathLength="1" class="s-edge g-draw"/>`;
      for (let i = 0; i < cnt; i++) {
        const top = L + 1 === d.depth;
        nodes += `<circle cx="${g.X(L + 1, i)}" cy="${g.Y(L + 1)}" r="${top ? 14 : 7}" class="${top ? "s-rootn on" : "s-node"} g-pop" style="--d:.35s"/>`;
        if (cnt <= 8 && !top) nodes += `<g class="g-fade" style="--d:.5s">${T(g.X(L + 1, i), g.Y(L + 1) - 14, d.levels[L + 1][i].slice(2, 6), "s-mono-s", "middle")}</g>`;
      }
      S.add(`<g>${edges}${nodes}</g>`);
      d.onLevel?.(L + 1, cnt);
      await S.wait(1100, id);
    }
    S.add(hashTag(g.X(d.depth, 0) + 24, g.Y(d.depth) + 5, "master fingerprint " + short(d.root, 6, 4), "s-tag-a", "start"));
    await S.wait(1200, id);
  };

  /* ---------- Build: save the master fingerprint on chain ---------- */
  Scenes.save = async (S, id, d) => {
    S.clear();
    S.add(`<g ${A("g-pop", 0)}><circle cx="160" cy="240" r="40" class="s-rootn on"/>${T(160, 310, "master fingerprint", "s-t", "middle")}${T(160, 334, short(d.root, 6, 4), "s-mono", "middle")}</g>`);
    S.add(chainIcon(600, 120));
    S.add(`<g ${A("g-fade", .2)}>${T(693, 100, "Blockchain", "s-t", "middle")}</g>`);
    await S.wait(800, id);
    S.add(`<g ${A("g-fly", 0, "--tx:533px;--ty:-102px;--s:.4")}><circle cx="160" cy="240" r="40" class="s-rootn on"/></g>`);
    S.add(`<g>${spinner(693, 240)}</g>`);
    S.add(`<g ${A("g-fade", 0)}>${T(693, 280, "Waiting for the next block…", "s-t2", "middle", 'id="saveMsg"')}</g>`);
    const r = await S.hold(d.deploy(), id);
    S.svg.querySelector(".s-spin")?.parentNode.remove();
    S.setText("#saveMsg", "");
    S.add(`<g ${A("g-pop", 0)}>${check(693, 240, 22)}</g>`);
    S.add(`<g ${A("g-up", 0)}>${T(693, 300, `Saved in block ${r.block}`, "s-good-big", "middle")}${T(693, 330, `32 bytes stand for all ${d.n} keys`, "s-t2", "middle")}</g>`);
    await S.wait(1600, id);
    return r;
  };

  window.LW = { Stage, Scenes, short };
})();
