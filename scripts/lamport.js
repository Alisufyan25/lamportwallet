// Lamport key tools (run on the owner's computer, never on the blockchain)
// Uses ethers v6: npm install ethers
const { ethers } = require("ethers");

/** Make a new one-time Lamport key pair. */
function generateKey() {
  const priv = []; // priv[i] = [secretA, secretB]
  const pub = [];  // pub[i]  = [hash(secretA), hash(secretB)]
  for (let i = 0; i < 256; i++) {
    const a = ethers.hexlify(ethers.randomBytes(32));
    const b = ethers.hexlify(ethers.randomBytes(32));
    priv.push([a, b]);
    pub.push([ethers.keccak256(a), ethers.keccak256(b)]);
  }
  return { priv, pub, pubKeyHash: pubKeyHashOf(pub) };
}

/** One 32-byte fingerprint of the whole public key (this is what the contract stores). */
function pubKeyHashOf(pub) {
  return ethers.keccak256(ethers.concat(pub.flat()));
}

/** Sign a 32-byte message hash. Returns the two arrays the contract expects. */
function sign(msgHash, key) {
  const bits = BigInt(msgHash);
  const sig = [];
  const otherHalf = [];
  for (let i = 0; i < 256; i++) {
    const bit = Number((bits >> BigInt(255 - i)) & 1n);
    sig.push(key.priv[i][bit]);           // reveal the secret the bit picks
    otherHalf.push(key.pub[i][1 - bit]);  // give the hash of the one we keep hidden
  }
  return { sig, otherHalf };
}

module.exports = { generateKey, pubKeyHashOf, sign };
