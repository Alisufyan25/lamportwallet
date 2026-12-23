"""
Quick tests for the Python Lamport + Merkle code (no blockchain needed).
Run:  python -m pytest backend/test_lamport.py      (or just: python backend/test_lamport.py)
"""
import os

from eth_utils import keccak

from lamport import LamportKey, message_bits, rebuild_public_key_hash
from merkle import build_tree, climb, leaf_hash, proof_for


def test_signature_rebuilds_public_key():
    key = LamportKey(os.urandom(32), 0)
    h = keccak(b"pay 1 ETH to Ali")
    sig, other = key.sign(h)
    assert rebuild_public_key_hash(h, sig, other) == key.public_key_hash()


def test_changed_message_fails():
    key = LamportKey(os.urandom(32), 0)
    sig, other = key.sign(keccak(b"pay 1 ETH to Ali"))
    assert rebuild_public_key_hash(keccak(b"pay 9 ETH to Ali"), sig, other) != key.public_key_hash()


def test_half_the_secrets_stay_hidden():
    key = LamportKey(os.urandom(32), 0)
    h = keccak(b"hello")
    sig, _ = key.sign(h)
    for i, bit in enumerate(message_bits(h)):
        assert sig[i] == key.secrets[i][bit]
        assert sig[i] != key.secrets[i][1 - bit]


def test_every_key_proves_to_the_root():
    seed = os.urandom(32)
    key_hashes, levels = build_tree(seed, 3)
    root = levels[-1][0]
    for k in range(8):
        top, steps = climb(leaf_hash(k, key_hashes[k]), k, proof_for(levels, k))
        assert top == root and len(steps) == 3


def test_key_in_wrong_place_fails():
    key_hashes, levels = build_tree(os.urandom(32), 3)
    top, _ = climb(leaf_hash(2, key_hashes[1]), 2, proof_for(levels, 2))
    assert top != levels[-1][0]


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("passed:", name)
