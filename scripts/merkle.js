// Merkle tree of Lamport keys (runs on the owner's computer)
const { ethers } = require("ethers");
const { generateKey } = require("./lamport");

/** Leaf = hash(0x00, position, key fingerprint). Same as the contract's leafHash(). */
function leafHash(index, pubKeyHash) {
  return ethers.solidityPackedKeccak256(["bytes1", "uint256", "bytes32"], ["0x00", index, pubKeyHash]);
}

/** Inner node = hash(0x01, left, right). Same as the contract. */
function nodeHash(left, right) {
  return ethers.solidityPackedKeccak256(["bytes1", "bytes32", "bytes32"], ["0x01", left, right]);
}

/** Make 2^depth one-time keys and the Merkle tree over them. */
function makeKeyTree(depth) {
  const count = 2 ** depth;
  const keys = Array.from({ length: count }, () => generateKey());
  const levels = [keys.map((k, i) => leafHash(i, k.pubKeyHash))];
  while (levels[levels.length - 1].length > 1) {
    const below = levels[levels.length - 1];
    const up = [];
    for (let i = 0; i < below.length; i += 2) up.push(nodeHash(below[i], below[i + 1]));
    levels.push(up);
  }
  return { depth, keys, levels, root: levels[levels.length - 1][0] };
}

/** Sibling hashes from leaf `index` up to the root. */
function proofFor(tree, index) {
  const proof = [];
  let i = index;
  for (let level = 0; level < tree.depth; level++) {
    proof.push(tree.levels[level][i ^ 1]);
    i >>= 1;
  }
  return proof;
}

module.exports = { leafHash, nodeHash, makeKeyTree, proofFor };
