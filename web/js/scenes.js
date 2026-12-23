/* The workflows, played step by step like a video.
   Every number on screen is real: it came back from the Python backend for this action. */
"use strict";

const nameOr = (addr, name) => name || short(addr);
const stepTitle = (n, text) => `<div class="sc-title"><span class="stepno">${n}</span>${esc(text)}</div>`;
const whoHtml = (addr, label, balId) => `<div class="who">${avatar(addr)}<b>${esc(label)}</b><span class="mono small faint">${short(addr)}</span>${balId ? `<span class="bal" id="${balId}"></span>` : ""}</div>`;
const vaultWho = (label, balId) => `<div class="who"><span class="box">${icon("vault")}</span><b>${esc(label)}</b>${balId ? `<span class="bal" id="${balId}"></span>` : ""}</div>`;

/* ================= normal ETH payment ================= */
function playSend(t, names) {
  const toName = names[t.to.toLowerCase()] || short(t.to);
  const fromName = names[t.from.toLowerCase()] || short(t.from);
  new Player({
    title: `Sending ${fmtEth(t.amount)} ETH to ${toName}`,
    subtitle: "A normal payment from your account",
    chapters: [
      { name: "Check", len: 5000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(1, "Python checks the payment")}
          <div class="sc-row">${whoHtml(t.from, fromName)}<div class="wire"></div>${whoHtml(t.to, toName)}</div>
          <div class="cheque">
            <div class="kv" style="--d:0ms"><span>Amount</span><span class="num">${fmtEth(t.amount, 6)} ETH</span></div>
            <div class="kv" style="--d:300ms"><span>Network fee</span><span class="num">${fmtEth(t.fee, 6)} ETH</span></div>
            <div class="kv total" style="--d:600ms"><span>Total</span><span class="num">${fmtEth(BigInt(t.amount) + BigInt(t.fee), 6)} ETH</span></div>
          </div>`;
        p.say(`You send <b>${fmtEth(t.amount)} ETH</b> to <b>${esc(toName)}</b>. The network fee pays the computers that add it to the blockchain.`);
        await p.wait(4000);
      } },
      { name: "Sign", len: 5000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(2, "Sign with your account key")}
          <div class="sc-row"><div class="funnel">
            <div class="hashbox">Payment details</div><div class="arrow">${icon("recv")}</div>
            <div class="hashbox g">${icon("key")} Signed by your account key (ECDSA), inside Python</div></div></div>`;
        p.say("Python signs the payment with your account key. The key is made from your 12 words and never leaves the backend.");
        await p.wait(3500);
        p.say("Normal accounts use <b>ECDSA</b> signatures. A big quantum computer could break ECDSA one day. That is why vaults use <b>Lamport</b> keys instead.");
        await p.wait(3500);
      } },
      { name: "Blockchain", len: 4500, run: async (p, s) => {
        s.innerHTML = `${stepTitle(3, "The blockchain adds it to a block")}
          <div class="sc-row"><div class="blockcard"><span class="bn">Block</span><b>#${t.block}</b>
            <span class="small muted">Gas used ${t.gas.toLocaleString()}</span><span class="mono small faint">${short(t.hash, 10, 8)}</span></div></div>`;
        p.say(`The payment is saved forever in block <b>#${t.block}</b>. A normal ETH payment always uses 21,000 gas.`);
        await p.wait(4000);
      } },
      { name: "Balances", len: 5000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(4, "The money moves")}
          <div class="sc-row">${whoHtml(t.from, fromName, "bf")}<div class="wire"><div class="coin">Ξ</div><div class="label">${fmtEth(t.amount)} ETH</div></div>${whoHtml(t.to, toName, "bt")}</div>`;
        $("#bf", s).textContent = fmtEth(t.before.from); $("#bt", s).textContent = fmtEth(t.before.to);
        await p.wait(1700);
        countTo($("#bf", s), ethNum(t.before.from), ethNum(t.after.from)); countTo($("#bt", s), ethNum(t.before.to), ethNum(t.after.to));
        p.say(`Done. The balances you see are read from the blockchain, not from our database.`);
        await p.wait(3000);
      } },
    ],
  }).open();
}

/* ================= create a quantum vault ================= */
function playCreate(t, onClose) {
  const n = t.keys;
  new Player({
    title: `Creating “${t.name || "Quantum vault"}”`,
    subtitle: `${n} one-time Lamport keys under one Merkle root`,
    onClose,
    chapters: [
      { name: "Make keys", len: 9000, run: async (p, s) => {
        const k = t.sampleKey;
        s.innerHTML = `${stepTitle(1, `Python makes ${n} one-time keys`)}
          <div class="sc-row" style="flex-direction:column;gap:22px">
            <div class="pairs">
              <div class="pair" style="--d:0ms"><span>Secret 0</span><span class="s show">${k.secret0}</span><span class="s">hash → ${k.public0}</span></div>
              <div class="pair" style="--d:300ms"><span>Secret 1</span><span class="s show">${k.secret1}</span><span class="s">hash → ${k.public1}</span></div>
            </div>
            <div class="keytiles">${Array.from({ length: n }, (_, i) => `<div style="--d:${600 + i * 60}ms">#${i}</div>`).join("")}</div>
          </div>`;
        p.say(`Each key is <b>256 pairs of random secrets</b> (512 numbers). The public part is the hash of each secret. Here are the first two secrets of key #0.`);
        await p.wait(4500);
        p.say(`Python made <b>${n} keys</b> = ${(n * 512).toLocaleString()} secrets in ${t.seconds} seconds. They are saved encrypted in the SQLite database.`);
        await p.wait(4000);
      } },
      { name: "Fingerprints", len: 6000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(2, "One fingerprint for each key")}
          <div class="sc-row"><div class="keytiles">${t.keyHashes.map((h, i) => `<div style="--d:${i * 70}ms">#${i}<small>${h.slice(2, 8)}</small></div>`).join("")}</div></div>`;
        p.say("All 512 public hashes of a key are hashed together into <b>one 32-byte fingerprint</b>. Now each key is small.");
        await p.wait(5000);
      } },
      { name: "Build tree", len: 9000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(3, "Build the Merkle tree")}<div class="sc-row"><div style="width:100%">${treeSVG(t.levels, { animate: true })}</div></div>`;
        p.say("Each fingerprint becomes a leaf at the bottom. Two neighbours are hashed into one parent, again and again…");
        await p.wait(4000);
        p.say(`…until only <b>one hash</b> is left at the top: the <b>root</b> ${t.root.slice(0, 10)}…`);
        await p.wait(4000);
      } },
      { name: "Save root", len: 8000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(4, "Only the root goes on the blockchain")}
          <div class="sc-row"><div class="hashbox g">Root<br>${short(t.root, 12, 10)}</div>
          <div class="wire"><div class="coin">#</div><div class="label">32 bytes</div></div>
          <div class="blockcard"><span class="bn">New contract in block #${t.tx.block}</span><b class="mono" style="font-size:15px">${short(t.address, 8, 6)}</b><span class="small muted">Gas ${t.tx.gas.toLocaleString()}</span></div></div>
          <div class="checks"><div class="chk" id="same"><span class="tick">${TICK}</span>Root saved in the contract is the same as Python's root</div></div>`;
        p.say("Your account deploys the <b>MerkleLamportWallet</b> contract and gives it the root. The keys themselves never go online.");
        await p.wait(3500);
        $("#same", s).classList.add(t.onChainRoot === t.root ? "ok" : "no");
        await p.wait(3000);
      } },
      { name: "Ready", len: 5000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(5, "Your vault is ready")}
          <div class="sc-row"><div class="stats" style="justify-content:center">
            <div><span>Holds</span><b>${fmtEth(t.deposit)} ETH</b></div><div><span>Payments before new keys</span><b>${n}</b></div>
            <div><span>Contract</span><b class="mono" style="font-size:16px">${short(t.address)}</b></div></div></div>
          <div class="sc-row" style="flex:0"><span class="stamp ok">${icon("shield")} Quantum-safe vault created</span></div>`;
        p.say(`Each payment will use the next key: #0, #1, #2… When all ${n} are used, the wallet switches to a fresh tree by itself.`);
        await p.wait(4500);
      } },
    ],
  }).open();
}

/* ================= quantum-safe payment from a vault ================= */
function playVaultSend(t, onClose) {
  const toName = t.toName || short(t.to);
  const bits = t.bits;
  new Player({
    title: `Quantum-safe payment: ${fmtEth(t.amount)} ETH to ${toName}`,
    subtitle: `Signed with one-time key #${t.keyIndex} of ${t.total}`,
    onClose,
    chapters: [
      { name: "Write", len: 9000, run: async (p, s) => {
        const m = t.message;
        s.innerHTML = `${stepTitle(1, "Write the payment message")}
          <div class="cheque">
            ${[["Vault (this contract)", short(m.vault, 8, 6)], ["Network (chain ID)", m.chainId], ["Payment number (nonce)", m.nonce],
               ["Pay to", `${esc(toName)} · ${short(m.to)}`], ["Amount", `${fmtEth(m.amount, 6)} ETH`],
               ["New root", /^0x0+$/.test(m.newRoot) ? "none (keep the same keys)" : short(m.newRoot, 8, 6)]]
              .map(([a, b], i) => `<div class="kv" style="--d:${i * 380}ms"><span>${a}</span><span class="mono">${b}</span></div>`).join("")}
          </div>`;
        p.say("Python writes the exact message that the contract will check: which vault, which network, payment number, who gets paid and how much.");
        await p.wait(4500);
        p.say(`The <b>payment number (${m.nonce})</b> changes after every payment, so an old signature can never be sent again.`);
        await p.wait(4000);
      } },
      { name: "Fingerprint", len: 9000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(2, "Turn the message into 256 bits")}
          <div class="sc-row" style="flex-direction:column;gap:14px">
            <div class="hashline" style="max-width:640px"><div class="typed">${t.packed.slice(0, 74)}…</div></div>
            <div class="arrow faint">${icon("recv")} keccak256</div>
            <div class="hashbox g">${t.hash}</div>
            <div class="bits">${[...bits].map((b, i) => `<i class="b${b}" style="--d:${1400 + i * 6}ms"></i>`).join("")}</div>
          </div>`;
        p.say("All the message bytes are hashed with <b>keccak256</b> into a 32-byte fingerprint. Change even one letter and the fingerprint is completely different.");
        await p.wait(4500);
        p.say(`32 bytes = <b>256 bits</b>. Dark squares are 1, light squares are 0. The first bits are ${bits.slice(0, 8)}…`);
        await p.wait(4000);
      } },
      { name: "Sign", len: 11000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(3, `Sign with one-time key #${t.keyIndex}`)}
          <div class="sc-row" style="flex-direction:column;gap:16px">
            <div class="pairs">
              <div class="pair"><span></span><span class="small faint">Secret for 0</span><span class="small faint">Secret for 1</span></div>
              ${t.revealed.map((r, i) => `<div class="pair" style="--d:${i * 500}ms"><span>Bit ${r.i}: <b>${r.bit}</b></span>
                <span class="s ${r.bit === 0 ? "show" : "hide"}">${r.bit === 0 ? r.secret : "hidden"}</span>
                <span class="s ${r.bit === 1 ? "show" : "hide"}">${r.bit === 1 ? r.secret : "hidden"}</span></div>`).join("")}
            </div>
            <div class="small muted">…and the same for all 256 bits</div>
          </div>`;
        p.say(`Key #${t.keyIndex} has two secrets for every bit. If the bit is <b>0</b> we show the first secret, if it is <b>1</b> we show the second. The other one stays hidden.`);
        await p.wait(5500);
        p.say(`256 revealed secrets = the <b>Lamport signature</b> (${t.sizes.signatureKB} KB with the hidden halves' hashes). Showing half the secrets is why <b>each key works only once</b>.`);
        await p.wait(5000);
      } },
      { name: "Prove", len: 12000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(4, `Prove key #${t.keyIndex} is in the tree`)}
          <div class="sc-row"><div style="width:100%">${treeSVG(t.levels, { keyIndex: t.keyIndex })}</div></div>
          <div class="hashline" id="climb" style="text-align:center;min-height:20px"></div>`;
        const svg = $("svg", s);
        markPath(svg, t.keyIndex, 0);
        p.say(`The contract only knows the root. So we send a <b>proof</b>: the partner hash at each level (orange). With them it can climb from key #${t.keyIndex} to the top.`);
        await p.wait(4000);
        for (const st of t.steps) {
          markPath(svg, t.keyIndex, st.level);
          $("#climb", s).textContent = `Level ${st.level}: hash(${st.siblingSide === "right" ? "me + partner" : "partner + me"}) = ${st.node.slice(0, 18)}…`;
          await p.wait(1800);
        }
        p.say(`The climb ends at <b>${t.computedRoot.slice(0, 10)}…</b> and the root saved on the blockchain is <b>${t.chainRoot.slice(0, 10)}…</b>. They are the same.`);
        await p.wait(4000);
      } },
      { name: "Contract checks", len: 9000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(5, "The smart contract checks everything")}
          <div class="sc-row" style="flex-direction:column;gap:18px"><div class="checks">${t.checks.map((c, i) => `<div class="chk" id="c${i}"><span class="tick">${TICK}</span>${esc(c.name)}</div>`).join("")}</div>
          <div class="small muted">Gas used for the whole check: ${t.tx.gas.toLocaleString()} (a normal payment uses 21,000)</div></div>`;
        p.say("The Solidity contract repeats the same hashing on the blockchain. It does not trust Python, it checks.");
        for (let i = 0; i < t.checks.length; i++) { await p.wait(1500); $(`#c${i}`, s).classList.add(t.checks[i].ok ? "ok" : "no"); }
        await p.wait(2500);
      } },
      { name: "Pay", len: 7000, run: async (p, s) => {
        s.innerHTML = `${stepTitle(6, "The vault pays")}
          <div class="sc-row">${vaultWho("Vault", "bv")}<div class="wire"><div class="coin">Ξ</div><div class="label">${fmtEth(t.amount)} ETH</div></div>${whoHtml(t.to, toName, "bt")}</div>
          <p class="small muted" style="text-align:center">Saved in block <b>#${t.tx.block}</b> · <span class="mono">${short(t.tx.hash, 10, 8)}</span></p>`;
        $("#bv", s).textContent = fmtEth(t.before.vault); $("#bt", s).textContent = fmtEth(t.before.to);
        await p.wait(1700);
        countTo($("#bv", s), ethNum(t.before.vault), ethNum(t.after.vault)); countTo($("#bt", s), ethNum(t.before.to), ethNum(t.after.to));
        p.say(`All checks passed, so the contract sends <b>${fmtEth(t.amount)} ETH</b>. Your account only paid the network fee.`);
        await p.wait(4500);
      } },
      { name: "Key used up", len: 9000, run: async (p, s) => {
        const after = t.switched ? t.newTree : t.levels;
        s.innerHTML = `${stepTitle(7, t.switched ? "Last key used: switch to fresh keys" : `Key #${t.keyIndex} is used up`)}
          <div class="sc-row"><div style="width:100%" id="tw">${treeSVG(t.levels, { keyIndex: t.keyIndex + 1 })}</div></div>`;
        if (t.switched) {
          p.say(`That was the <b>last key</b> of this tree. Its signed message also carried a <b>new root</b>, so the contract switched to a fresh tree…`);
          await p.wait(4000);
          $("#tw", s).innerHTML = treeSVG(after, { keyIndex: 0, animate: true });
          p.say(`…with ${t.total} brand-new keys. Key #0 of the new tree signs next.`);
          await p.wait(5000);
        } else {
          p.say(`Key #${t.keyIndex} is crossed out forever. The next payment must use <b>key #${t.keyIndexAfter}</b>. ${t.leftAfter} payments are left before new keys are needed.`);
          await p.wait(5500);
        }
      } },
    ],
  }).open();
}

/* ================= security test (attacks) ================= */
function playAttacks(t, vaultName, onClose) {
  const real = t.results.filter((r) => !r.skipped);
  const chapters = real.map((r, i) => ({
    name: { honest: "Honest", replay: "Replay", amount: "Amount", receiver: "Receiver", fake: "Fake key", used: "Used key", balance: "Too much" }[r.id] || `Test ${i}`,
    len: 7000,
    run: async (p, s) => {
      const honest = r.id === "honest";
      s.innerHTML = `${stepTitle(i + 1, r.title)}
        <div class="sc-row" style="flex:none;padding:14px 0 22px">
          <div class="who"><span class="box" style="background:${honest ? "var(--green)" : "var(--red)"}">${icon(honest ? "user" : "thief")}</span><b>${honest ? "You" : "Thief"}</b></div>
          <div class="wire"><div class="coin">${honest ? "✓" : "?"}</div></div>
          ${vaultWho(vaultName)}
        </div>
        <div class="cheque"><div class="kv"><span>What was changed</span><span>${esc(r.changed)}</span></div>
          <div class="kv"><span>Asked to send</span><span class="num">${fmtEth(r.amount)} ETH to ${r.to.toLowerCase() === t.thief.toLowerCase() ? "the thief" : "you"}</span></div></div>
        <div class="sc-row" style="flex:0;min-height:60px;margin-top:12px" id="verdict"></div>`;
      p.say(honest ? "First a correct payment, to show the vault does accept real ones. This is only a test: nothing is sent." : `The thief tries: <b>${esc(r.title.toLowerCase())}</b>.`);
      await p.wait(3500);
      $("#verdict", s).innerHTML = r.accepted
        ? `<span class="stamp ok">${icon("check")} Accepted</span>`
        : `<span class="stamp no">${icon("x")} Blocked: ${esc(r.reason)}</span>`;
      p.say(r.accepted ? "The contract accepts it, because everything is correct."
        : explainBlock(r));
      await p.wait(4000);
    },
  }));
  const blocked = real.filter((r) => r.id !== "honest" && !r.accepted).length;
  const attacks = real.filter((r) => r.id !== "honest").length;
  chapters.push({ name: "Result", len: 6000, run: async (p, s) => {
    s.innerHTML = `${stepTitle(chapters.length, "Result")}
      <div class="verdict-list">${t.results.map((r, i) => `<div class="vl" style="--d:${i * 200}ms"><span>${esc(r.title)}</span>
        ${r.skipped ? `<span class="tag">Skipped</span>` : r.accepted ? `<span class="tag green">Accepted</span>` : `<span class="tag red">Blocked</span>`}</div>`).join("")}</div>`;
    p.say(`<b>${blocked} of ${attacks}</b> attacks were blocked by the contract. All tests were dry runs: no money moved and no gas was spent.`);
    await p.wait(5000);
  } });
  new Player({ title: "Security test", subtitle: `Trying to steal from “${vaultName}”`, chapters, onClose }).open();
}
function explainBlock(r) {
  return {
    replay: "The payment number has changed since then, so the old signature no longer matches the message.",
    amount: "The signature was made for the small amount. A different amount gives a different fingerprint, so the revealed secrets don't fit.",
    receiver: "The receiver is part of the signed message. Changing it breaks the signature.",
    fake: "The made-up key is not a leaf of the vault's tree, so the climb does not reach the saved root.",
    used: "The contract only accepts the next key in order. An old key sits at a different place in the tree.",
    balance: "The signature is correct, but the vault does not have that much ETH.",
  }[r.id] || `Blocked: ${esc(r.reason)}`;
}
