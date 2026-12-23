const { expect } = require("chai");
const { ethers } = require("hardhat");
const { generateKey, sign } = require("../scripts/lamport");
const { makeKeyTree, proofFor } = require("../scripts/merkle");

describe("MerkleLamportWallet (many keys, one root)", function () {
  const DEPTH = 2; // 4 keys, small so tests are fast
  const ONE = ethers.parseEther("1");
  const ZERO = ethers.ZeroHash;
  let wallet, tree, relayer, receiver, attacker;

  beforeEach(async () => {
    [relayer, receiver, attacker] = await ethers.getSigners();
    tree = makeKeyTree(DEPTH);
    const F = await ethers.getContractFactory("MerkleLamportWallet");
    wallet = await F.deploy(tree.root, DEPTH, { value: ethers.parseEther("10") });
  });

  // sign with key `index` of `t` and build the call arguments
  async function signPay(t, index, to, amount, newRoot = ZERO) {
    const h = await wallet.messageHash(to, amount, newRoot);
    const { sig, otherHalf } = sign(h, t.keys[index]);
    return [to, amount, newRoot, sig, otherHalf, proofFor(t, index)];
  }

  it("stores only the root and reports 4 keys", async () => {
    expect(await wallet.root()).to.equal(tree.root);
    expect(await wallet.keysLeft()).to.equal(4n);
  });

  it("pays 3 times in a row with keys 0, 1, 2 (no new key needed each time)", async () => {
    const before = await ethers.provider.getBalance(receiver.address);
    for (let i = 0; i < 3; i++) {
      const rc = await (await wallet.sendWithSignature(...(await signPay(tree, i, receiver.address, ONE)))).wait();
      if (i === 0) console.log("      gas used for one Merkle-Lamport payment:", rc.gasUsed.toString());
    }
    expect(await ethers.provider.getBalance(receiver.address)).to.equal(before + ONE * 3n);
    expect(await wallet.keyIndex()).to.equal(3n);
    expect(await wallet.keysLeft()).to.equal(1n);
    expect(await wallet.root()).to.equal(tree.root);
  });

  it("rejects a used key (key 0 again after it was used)", async () => {
    await (await wallet.sendWithSignature(...(await signPay(tree, 0, receiver.address, ONE)))).wait();
    await expect(wallet.sendWithSignature(...(await signPay(tree, 0, receiver.address, ONE))))
      .to.be.revertedWith("bad signature");
  });

  it("rejects a key that is not in the tree", async () => {
    const outsider = { ...tree, keys: [generateKey()] };
    const h = await wallet.messageHash(receiver.address, ONE, ZERO);
    const { sig, otherHalf } = sign(h, outsider.keys[0]);
    await expect(wallet.sendWithSignature(receiver.address, ONE, ZERO, sig, otherHalf, proofFor(tree, 0)))
      .to.be.revertedWith("bad signature");
  });

  it("rejects a proof of the wrong length", async () => {
    const args = await signPay(tree, 0, receiver.address, ONE);
    args[5] = args[5].slice(0, 1);
    await expect(wallet.sendWithSignature(...args)).to.be.revertedWith("bad signature");
  });

  it("rejects a changed receiver or amount", async () => {
    const args = await signPay(tree, 0, receiver.address, ONE);
    await expect(wallet.sendWithSignature(attacker.address, ...args.slice(1))).to.be.revertedWith("bad signature");
    await expect(wallet.sendWithSignature(args[0], ONE * 2n, ...args.slice(2))).to.be.revertedWith("bad signature");
  });

  it("rejects a replay of the same payment", async () => {
    const args = await signPay(tree, 0, receiver.address, ONE);
    await (await wallet.sendWithSignature(...args)).wait();
    await expect(wallet.sendWithSignature(...args)).to.be.revertedWith("bad signature");
  });

  it("forces the last key to set a new tree, then keeps working with the new tree", async () => {
    for (let i = 0; i < 3; i++) await (await wallet.sendWithSignature(...(await signPay(tree, i, receiver.address, ONE)))).wait();
    // last key without a new root: refused, so the wallet can never get locked
    await expect(wallet.sendWithSignature(...(await signPay(tree, 3, receiver.address, ONE))))
      .to.be.revertedWith("last key: set a new root");
    // last key that sets the new root: works
    const tree2 = makeKeyTree(DEPTH);
    await (await wallet.sendWithSignature(...(await signPay(tree, 3, receiver.address, ONE, tree2.root)))).wait();
    expect(await wallet.root()).to.equal(tree2.root);
    expect(await wallet.keyIndex()).to.equal(0n);
    // first key of the new tree works
    await (await wallet.sendWithSignature(...(await signPay(tree2, 0, receiver.address, ONE)))).wait();
    expect(await wallet.nonce()).to.equal(5n);
  });

  it("rejects an attacker who tries to put in his own new root", async () => {
    const args = await signPay(tree, 0, receiver.address, ONE); // signed with newRoot = 0
    const evilTree = makeKeyTree(DEPTH);
    args[2] = evilTree.root;
    await expect(wallet.sendWithSignature(...args)).to.be.revertedWith("bad signature");
  });
});
