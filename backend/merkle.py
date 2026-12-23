"""
Merkle tree of Lamport keys.

One Lamport key can sign only once, so a vault gets MANY keys.
We put the fingerprints of all keys at the bottom of a tree (the leaves),
hash pairs together level by level, and only the ROOT (32 bytes) goes on the
blockchain. To use key #k we show a short PROOF: the partner hash at each level.
The contract climbs the tree with it and checks it reaches the saved root.

  leaf = keccak256(0x00 | key number | key fingerprint)
  node = keccak256(0x01 | left child | right child)
The 0x00 / 0x01 prefixes keep leaves and inner nodes from being mixed up.
"""
from eth_utils import keccak
from lamport import LamportKey


def leaf_hash(index: int, public_key_hash: bytes) -> bytes:
    return keccak(b"\x00" + index.to_bytes(32, "big") + public_key_hash)


def node_hash(left: bytes, right: bytes) -> bytes:
    return keccak(b"\x01" + left + right)


def build_tree(seed: bytes, depth: int):
    """Make 2^depth keys from the seed and build every level of the tree.
    levels[0] = leaves, levels[-1] = [root]."""
    count = 2 ** depth
    key_hashes = [LamportKey(seed, k).public_key_hash() for k in range(count)]
    levels = [[leaf_hash(k, key_hashes[k]) for k in range(count)]]
    while len(levels[-1]) > 1:
        below = levels[-1]
        levels.append([node_hash(below[i], below[i + 1]) for i in range(0, len(below), 2)])
    return key_hashes, levels


def proof_for(levels, index: int):
    """Partner hashes from the leaf up to (not including) the root."""
    proof = []
    for level in levels[:-1]:
        proof.append(level[index ^ 1])
        index //= 2
    return proof


def climb(leaf: bytes, index: int, proof):
    """Walk up like the contract does. Returns every step so the screen can show it."""
    steps, node = [], leaf
    for level, sibling in enumerate(proof):
        if (index >> level) & 1 == 0:      # we are the LEFT child
            node = node_hash(node, sibling)
            side = "right"
        else:                              # we are the RIGHT child
            node = node_hash(sibling, node)
            side = "left"
        steps.append({"level": level + 1, "sibling": sibling, "siblingSide": side, "node": node})
    return node, steps
