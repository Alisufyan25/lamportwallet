// Full demo: deploy the wallet, fund it, pay with a Lamport signature, show an attack failing.
// Run:  npx hardhat run scripts/demo.js --network ganache
const fs = require("fs");
const { ethers } = require("hardhat");
const { generateKey, sign } = require("./lamport");

async function main() {
  const signers = await ethers.getSigners();
  if (signers.length < 3) {
    throw new Error("Need 3 accounts. Paste your Ganache MNEMONIC (12 words) into hardhat.config.js, then try again.");
  }
  const [relayer, receiver, attacker] = signers;
  const fmt = (x) => ethers.formatEther(x) + " ETH";

  // 1. Owner makes the first two one-time keys (kept OFF the blockchain)
  const key0 = generateKey();
  const key1 = generateKey();
  fs.mkdirSync("keys", { recursive: true });
  fs.writeFileSync("keys/key0.json", JSON.stringify(key0));
  fs.writeFileSync("keys/key1.json", JSON.stringify(key1));
  console.log("1. Made Lamport keys. Contract will only store:", key0.pubKeyHash);

  // 2. Deploy with 5 ETH inside
  const F = await ethers.getContractFactory("LamportWallet");
  const wallet = await F.deploy(key0.pubKeyHash, { value: ethers.parseEther("5") });
  await wallet.waitForDeployment();
  console.log("2. Wallet deployed at", await wallet.getAddress(), "with", fmt(await ethers.provider.getBalance(wallet)));

  // 3. Owner signs "pay 1 ETH to receiver, next key = key1"
  const amount = ethers.parseEther("1");
  const h = await wallet.messageHash(receiver.address, amount, key1.pubKeyHash);
  const { sig, otherHalf } = sign(h, key0);
  console.log("3. Signed message hash:", h);

  // 4. Attacker copies the signature and tries to send the money to himself
  try {
    await wallet.connect(attacker).sendWithSignature(attacker.address, amount, key1.pubKeyHash, sig, otherHalf);
    console.log("4. !!! attack worked (should never happen)");
  } catch (e) {
    console.log("4. Attacker tried to redirect the money -> REJECTED (bad signature)");
  }

  // 5. Relayer submits the real payment (relayer only pays gas)
  const before = await ethers.provider.getBalance(receiver.address);
  const receipt = await (await wallet.sendWithSignature(receiver.address, amount, key1.pubKeyHash, sig, otherHalf)).wait();
  const after = await ethers.provider.getBalance(receiver.address);
  console.log("5. Payment done. Receiver got", fmt(after - before), "| gas used:", receipt.gasUsed.toString());
  console.log("   Wallet now uses key1:", (await wallet.pubKeyHash()) === key1.pubKeyHash, "| nonce:", (await wallet.nonce()).toString());

  // 6. Same signature sent again (replay attack)
  try {
    await wallet.sendWithSignature(receiver.address, amount, key1.pubKeyHash, sig, otherHalf);
    console.log("6. !!! replay worked (should never happen)");
  } catch (e) {
    console.log("6. Replay attack (same signature again) -> REJECTED");
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
