// Demo of version 2: many one-time keys under ONE Merkle root.
// Run:  npx hardhat run scripts/demo-merkle.js --network ganache
const fs = require("fs");
const { ethers } = require("hardhat");
const { sign } = require("./lamport");
const { makeKeyTree, proofFor } = require("./merkle");

async function main() {
  const signers = await ethers.getSigners();
  if (signers.length < 3) throw new Error("Need 3 accounts. Paste your Ganache MNEMONIC into hardhat.config.js.");
  const [relayer, receiver, attacker] = signers;
  const DEPTH = 2; // 4 keys, so the demo reaches the "last key" rule quickly
  const one = ethers.parseEther("1");
  const ZERO = ethers.ZeroHash;

  // 1. Make 4 one-time keys and their Merkle tree (offline)
  const tree = makeKeyTree(DEPTH);
  fs.mkdirSync("keys", { recursive: true });
  fs.writeFileSync("keys/tree1.json", JSON.stringify(tree));
  console.log(`1. Made ${2 ** DEPTH} Lamport keys. Contract will store only the Merkle root: ${tree.root}`);

  // 2. Deploy
  const F = await ethers.getContractFactory("MerkleLamportWallet");
  const w = await F.deploy(tree.root, DEPTH, { value: ethers.parseEther("10") });
  await w.waitForDeployment();
  console.log("2. Wallet deployed at", await w.getAddress(), "| keys left:", (await w.keysLeft()).toString());

  async function pay(t, index, to, amount, newRoot = ZERO, from = relayer) {
    const h = await w.messageHash(to, amount, newRoot);
    const { sig, otherHalf } = sign(h, t.keys[index]);
    return { args: [to, amount, newRoot, sig, otherHalf, proofFor(t, index)], send: () => w.connect(from).sendWithSignature(to, amount, newRoot, sig, otherHalf, proofFor(t, index)) };
  }

  // 3. Three payments with keys 0, 1, 2: no new key needed each time
  let last;
  for (let i = 0; i < 3; i++) {
    last = await pay(tree, i, receiver.address, one);
    const rc = await (await last.send()).wait();
    console.log(`3.${i + 1} Paid 1 ETH with key #${i} + Merkle proof | gas ${rc.gasUsed} | keys left: ${await w.keysLeft()}`);
  }

  // 4. Attacks
  try { await w.connect(attacker).sendWithSignature(attacker.address, ...last.args.slice(1)); console.log("4. !!! attack worked"); }
  catch { console.log("4. Attacker copied a signature and changed the receiver -> REJECTED"); }
  try { await w.sendWithSignature(...last.args); console.log("   !!! replay worked"); }
  catch { console.log("   Replay of the same payment -> REJECTED"); }

  // 5. Last key without a new tree: refused, so the wallet can never be locked
  try { await (await pay(tree, 3, receiver.address, one)).send(); console.log("5. !!! should have been refused"); }
  catch { console.log("5. Last key without a new tree -> REFUSED (last key: set a new root)"); }

  // 6. Last key sets a NEW tree of 4 fresh keys
  const tree2 = makeKeyTree(DEPTH);
  fs.writeFileSync("keys/tree2.json", JSON.stringify(tree2));
  await (await (await pay(tree, 3, receiver.address, one, tree2.root)).send()).wait();
  console.log("6. Last key paid AND switched to a new tree | new root:", tree2.root.slice(0, 18) + "... | keys left:", (await w.keysLeft()).toString());

  // 7. First key of the new tree works
  await (await (await pay(tree2, 0, receiver.address, one)).send()).wait();
  console.log("7. Paid with key #0 of the new tree | total payments (nonce):", (await w.nonce()).toString());
  console.log("   Wallet balance now:", ethers.formatEther(await ethers.provider.getBalance(w)), "ETH");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
