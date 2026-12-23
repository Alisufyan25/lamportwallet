// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title LamportWallet - a quantum-safe wallet
/// @notice Money leaves this wallet only with a valid Lamport one-time signature.
///         Lamport signatures use only keccak256 hashing, so Shor's algorithm
///         (which breaks ECDSA/ECC) does not help an attacker.
/// @dev Each Lamport key can sign ONE message. Every payment therefore also
///      sets the hash of the NEXT public key (key rotation).
contract LamportWallet {
    /// keccak256 of the current Lamport public key (512 hashes joined together)
    bytes32 public pubKeyHash;

    /// counts payments; part of every signed message, so old signatures cannot be replayed
    uint256 public nonce;

    event Deposited(address indexed from, uint256 amount);
    event Sent(address indexed to, uint256 amount, uint256 nonce, bytes32 nextPubKeyHash);

    constructor(bytes32 firstPubKeyHash) payable {
        require(firstPubKeyHash != bytes32(0), "empty key");
        pubKeyHash = firstPubKeyHash;
        if (msg.value > 0) emit Deposited(msg.sender, msg.value);
    }

    /// Anyone can send ETH into the wallet.
    receive() external payable {
        emit Deposited(msg.sender, msg.value);
    }

    /// The exact message the owner must sign for a payment.
    /// It includes this wallet's address and the chain id (so it cannot be used on
    /// another wallet or chain) and the nonce (so it cannot be used twice).
    function messageHash(address to, uint256 amount, bytes32 nextPubKeyHash)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encodePacked(address(this), block.chainid, nonce, to, amount, nextPubKeyHash)
        );
    }

    /// Send ETH. Anyone may submit the transaction (they only pay gas);
    /// only the Lamport signature decides whether the money moves.
    /// @param sig       the 256 revealed secrets (one from each pair)
    /// @param otherHalf the 256 public-key hashes of the secrets NOT revealed
    function sendWithSignature(
        address payable to,
        uint256 amount,
        bytes32 nextPubKeyHash,
        bytes32[256] calldata sig,
        bytes32[256] calldata otherHalf
    ) external {
        require(nextPubKeyHash != bytes32(0) && nextPubKeyHash != pubKeyHash, "need a new key");

        bytes32 h = messageHash(to, amount, nextPubKeyHash);
        require(verify(h, sig, otherHalf), "bad signature");
        require(address(this).balance >= amount, "not enough balance");

        // Update state BEFORE sending money (protects against re-entrancy)
        nonce += 1;
        pubKeyHash = nextPubKeyHash;
        emit Sent(to, amount, nonce - 1, nextPubKeyHash);

        (bool ok, ) = to.call{value: amount}("");
        require(ok, "transfer failed");
    }

    /// Check a Lamport signature against the stored public key hash.
    /// For each bit i of h: the revealed secret, once hashed, fills the slot the
    /// bit picks; otherHalf fills the other slot. The rebuilt public key must hash
    /// to pubKeyHash.
    function verify(bytes32 h, bytes32[256] calldata sig, bytes32[256] calldata otherHalf)
        public
        view
        returns (bool)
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
        return keccak256(abi.encodePacked(pub)) == pubKeyHash;
    }
}
