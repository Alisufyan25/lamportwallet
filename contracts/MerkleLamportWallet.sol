// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title MerkleLamportWallet - a quantum-safe wallet with MANY keys under one root
/// @notice Version 2 of LamportWallet. The owner makes 2^depth Lamport one-time keys,
///         puts their fingerprints in a Merkle tree, and stores only the ROOT here.
///         Each payment uses the next key in order and proves it is in the tree.
///         Everything is hashing (keccak256), so it stays safe against quantum computers.
///         This is the same idea as SPHINCS+ / SLH-DSA (NIST FIPS 205), in a simple form.
contract MerkleLamportWallet {
    /// Merkle root of all current one-time keys
    bytes32 public root;
    /// tree height: the tree holds 2^depth keys
    uint8 public immutable depth;
    /// which key in the tree the next payment must use (0, 1, 2, ...)
    uint256 public keyIndex;
    /// counts all payments; part of every signed message (stops replay)
    uint256 public nonce;

    event Deposited(address indexed from, uint256 amount);
    event Sent(address indexed to, uint256 amount, uint256 nonce, uint256 keyIndex);
    event RootChanged(bytes32 newRoot);

    constructor(bytes32 firstRoot, uint8 treeDepth) payable {
        require(firstRoot != bytes32(0), "empty root");
        require(treeDepth >= 1 && treeDepth <= 20, "bad depth");
        root = firstRoot;
        depth = treeDepth;
        if (msg.value > 0) emit Deposited(msg.sender, msg.value);
    }

    receive() external payable {
        emit Deposited(msg.sender, msg.value);
    }

    /// How many unused keys are left in the current tree.
    function keysLeft() external view returns (uint256) {
        return (uint256(1) << depth) - keyIndex;
    }

    /// The exact message the owner signs. newRoot = 0 means "keep the same tree".
    function messageHash(address to, uint256 amount, bytes32 newRoot) public view returns (bytes32) {
        return keccak256(abi.encodePacked(address(this), block.chainid, nonce, to, amount, newRoot));
    }

    /// Send ETH with a Lamport signature plus a Merkle proof that the key is in the tree.
    /// @param newRoot   0 to keep the tree, or the root of a NEW tree (required on the last key)
    /// @param sig       the 256 revealed secrets
    /// @param otherHalf the 256 hashes of the secrets kept hidden
    /// @param proof     the sibling hashes from the key's leaf up to the root (length = depth)
    function sendWithSignature(
        address payable to,
        uint256 amount,
        bytes32 newRoot,
        bytes32[256] calldata sig,
        bytes32[256] calldata otherHalf,
        bytes32[] calldata proof
    ) external {
        bool lastKey = keyIndex == (uint256(1) << depth) - 1;
        require(!lastKey || newRoot != bytes32(0), "last key: set a new root");
        require(newRoot != root, "new root must differ");

        bytes32 h = messageHash(to, amount, newRoot);
        bytes32 pkh = lamportPubKeyHash(h, sig, otherHalf);
        require(verifyProof(leafHash(keyIndex, pkh), keyIndex, proof), "bad signature");
        require(address(this).balance >= amount, "not enough balance");

        // Update state BEFORE sending money (blocks re-entrancy)
        uint256 usedNonce = nonce;
        uint256 usedKey = keyIndex;
        nonce += 1;
        if (newRoot != bytes32(0)) {
            root = newRoot;
            keyIndex = 0;
            emit RootChanged(newRoot);
        } else {
            keyIndex += 1;
        }
        emit Sent(to, amount, usedNonce, usedKey);

        (bool ok, ) = to.call{value: amount}("");
        require(ok, "transfer failed");
    }

    /// Rebuild the Lamport public key from the signature and return its fingerprint.
    function lamportPubKeyHash(bytes32 h, bytes32[256] calldata sig, bytes32[256] calldata otherHalf)
        public
        pure
        returns (bytes32)
    {
        bytes32[512] memory pub;
        uint256 bits = uint256(h);
        for (uint256 i = 0; i < 256; i++) {
            uint256 bit = (bits >> (255 - i)) & 1;
            bytes32 revealed = keccak256(abi.encodePacked(sig[i]));
            if (bit == 0) {
                pub[2 * i] = revealed;
                pub[2 * i + 1] = otherHalf[i];
            } else {
                pub[2 * i] = otherHalf[i];
                pub[2 * i + 1] = revealed;
            }
        }
        return keccak256(abi.encodePacked(pub));
    }

    /// A leaf ties a key to its position, so key #3 can only be used as key #3.
    /// The 0x00 / 0x01 prefixes keep leaves and inner nodes from being confused.
    function leafHash(uint256 index, bytes32 pubKeyHash) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(bytes1(0x00), index, pubKeyHash));
    }

    /// Walk from the leaf to the top. The index bits say if we are the left or right child.
    function verifyProof(bytes32 leaf, uint256 index, bytes32[] calldata proof) public view returns (bool) {
        if (proof.length != depth) return false;
        bytes32 node = leaf;
        for (uint256 j = 0; j < proof.length; j++) {
            if ((index >> j) & 1 == 0) {
                node = keccak256(abi.encodePacked(bytes1(0x01), node, proof[j]));
            } else {
                node = keccak256(abi.encodePacked(bytes1(0x01), proof[j], node));
            }
        }
        return node == root;
    }
}
