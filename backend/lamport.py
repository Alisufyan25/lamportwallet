"""
Lamport one-time signatures (the quantum-safe part).

A Lamport key is 256 pairs of random secrets: (secret_for_0, secret_for_1).
The PUBLIC key is the hash of every secret.
To sign a message we hash it to 256 bits. For each bit we reveal ONE secret
of its pair (bit 0 -> first secret, bit 1 -> second). The other stays hidden.
Anyone can hash what we revealed and compare with the public key.

Only hashing is used (keccak256), and quantum computers cannot reverse hashes
the way they can break the math behind normal (ECDSA) signatures.
A key must be used ONCE: a second signature would reveal more secrets.
"""
from eth_utils import keccak

BITS = 256


def make_secret(seed: bytes, key_index: int, i: int, bit: int) -> bytes:
    """Every secret is made from one random seed, so we only need to store the seed.
    secret = keccak256(seed | key number | position | 0 or 1)"""
    return keccak(seed + key_index.to_bytes(4, "big") + i.to_bytes(2, "big") + bytes([bit]))


class LamportKey:
    def __init__(self, seed: bytes, key_index: int):
        self.key_index = key_index
        # 256 pairs of secrets
        self.secrets = [(make_secret(seed, key_index, i, 0), make_secret(seed, key_index, i, 1)) for i in range(BITS)]
        # the public key: the hash of each secret
        self.public = [(keccak(s0), keccak(s1)) for s0, s1 in self.secrets]

    def public_key_hash(self) -> bytes:
        """One 32-byte fingerprint of the whole public key (512 hashes joined together)."""
        return keccak(b"".join(p0 + p1 for p0, p1 in self.public))

    def sign(self, message_hash: bytes):
        """Returns (sig, other_half). sig[i] = the revealed secret, other_half[i] = hash of the hidden one."""
        bits = message_bits(message_hash)
        sig, other_half = [], []
        for i, bit in enumerate(bits):
            sig.append(self.secrets[i][bit])
            other_half.append(self.public[i][1 - bit])
        return sig, other_half


def message_bits(message_hash: bytes) -> list:
    """The 256 bits of a hash, first bit first (same order as the contract)."""
    n = int.from_bytes(message_hash, "big")
    return [(n >> (255 - i)) & 1 for i in range(BITS)]


def rebuild_public_key_hash(message_hash: bytes, sig, other_half) -> bytes:
    """What the contract does: hash the revealed secrets, put each next to the
    hidden half in the right place, and hash it all into the fingerprint."""
    parts = []
    for i, bit in enumerate(message_bits(message_hash)):
        revealed = keccak(sig[i])
        parts += [revealed, other_half[i]] if bit == 0 else [other_half[i], revealed]
    return keccak(b"".join(parts))
