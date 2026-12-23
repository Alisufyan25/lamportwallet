const { expect } = require("chai");
const { ethers } = require("hardhat");
const { generateKey, sign } = require("../scripts/lamport");

describe("LamportWallet", function () {
  let wallet, relayer, receiver, attacker, key0, key1, key2;
  const ONE = ethers.parseEther("1");

  beforeEach(async () => {
    [relayer, receiver, attacker] = await ethers.getSigners();
    key0 = generateKey();
    key1 = generateKey();
    key2 = generateKey();
    const F = await ethers.getContractFactory("LamportWallet");
    wallet = await F.deploy(key0.pubKeyHash, { value: ethers.parseEther("5") });
  });

  async function pay(key, to, amount, nextKey, from = relayer) {
    const h = await wallet.messageHash(to, amount, nextKey.pubKeyHash);
    const { sig, otherHalf } = sign(h, key);
    return { h, sig, otherHalf, tx: wallet.connect(from).sendWithSignature(to, amount, nextKey.pubKeyHash, sig, otherHalf) };
  }

  it("sends money with a valid Lamport signature and rotates the key", async () => {
    const before = await ethers.provider.getBalance(receiver.address);
    const { tx } = await pay(key0, receiver.address, ONE, key1);
    const receipt = await (await tx).wait();
    console.log("      gas used for one Lamport payment:", receipt.gasUsed.toString());
    expect(await ethers.provider.getBalance(receiver.address)).to.equal(before + ONE);
    expect(await wallet.pubKeyHash()).to.equal(key1.pubKeyHash);
    expect(await wallet.nonce()).to.equal(1n);
  });

  it("works again with the next key", async () => {
    await (await (await pay(key0, receiver.address, ONE, key1)).tx).wait();
    await (await (await pay(key1, receiver.address, ONE, key2)).tx).wait();
    expect(await wallet.nonce()).to.equal(2n);
  });

  it("rejects a changed amount (signature does not match)", async () => {
    const h = await wallet.messageHash(receiver.address, ONE, key1.pubKeyHash);
    const { sig, otherHalf } = sign(h, key0);
    await expect(
      wallet.sendWithSignature(receiver.address, ONE * 2n, key1.pubKeyHash, sig, otherHalf)
    ).to.be.revertedWith("bad signature");
  });

  it("rejects a changed receiver (attacker tries to redirect money)", async () => {
    const h = await wallet.messageHash(receiver.address, ONE, key1.pubKeyHash);
    const { sig, otherHalf } = sign(h, key0);
    await expect(
      wallet.sendWithSignature(attacker.address, ONE, key1.pubKeyHash, sig, otherHalf)
    ).to.be.revertedWith("bad signature");
  });

  it("rejects a replayed signature", async () => {
    const { sig, otherHalf } = await pay(key0, receiver.address, ONE, key1).then(async (p) => { await (await p.tx).wait(); return p; });
    // Same transaction sent again: blocked (key already rotated and nonce changed)
    await expect(
      wallet.sendWithSignature(receiver.address, ONE, key1.pubKeyHash, sig, otherHalf)
    ).to.be.reverted;
    // Attacker reuses the old signature but picks their own next key: still blocked
    await expect(
      wallet.sendWithSignature(receiver.address, ONE, key2.pubKeyHash, sig, otherHalf)
    ).to.be.revertedWith("bad signature");
  });

  it("rejects a signature made with the wrong key", async () => {
    const { tx } = await pay(key2, receiver.address, ONE, key1);
    await expect(tx).to.be.revertedWith("bad signature");
  });

  it("refuses to keep the same key", async () => {
    const { tx } = await pay(key0, receiver.address, ONE, key0);
    await expect(tx).to.be.revertedWith("need a new key");
  });

  it("compares gas with a normal ECDSA transfer", async () => {
    const r = await (await relayer.sendTransaction({ to: receiver.address, value: ONE })).wait();
    console.log("      gas used for a normal ECDSA transfer:", r.gasUsed.toString());
  });
});
