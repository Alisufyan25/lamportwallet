// Measures gas for one payment for different tree sizes.
// Run:  npx hardhat run scripts/gas-by-depth.js
const { ethers } = require("hardhat");
const { sign } = require("./lamport");
const { makeKeyTree, proofFor } = require("./merkle");

async function main() {
  const [, receiver] = await ethers.getSigners();
  const F = await ethers.getContractFactory("MerkleLamportWallet");
  console.log("depth | keys | payment gas | proof size");
  for (const depth of [2, 4, 6, 8, 10]) {
    const tree = makeKeyTree(depth);
    const w = await F.deploy(tree.root, depth, { value: ethers.parseEther("1") });
    const amount = ethers.parseEther("0.1");
    const h = await w.messageHash(receiver.address, amount, ethers.ZeroHash);
    const { sig, otherHalf } = sign(h, tree.keys[0]);
    const rc = await (await w.sendWithSignature(receiver.address, amount, ethers.ZeroHash, sig, otherHalf, proofFor(tree, 0))).wait();
    console.log(`${depth} | ${2 ** depth} | ${rc.gasUsed} | ${depth * 32} bytes`);
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
