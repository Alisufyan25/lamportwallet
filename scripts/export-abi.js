// Copies the compiled contracts (ABI + bytecode) into the DApp folder.
// Run after changing a contract:  npx hardhat compile && node scripts/export-abi.js
const fs = require("fs");
const v1 = require("../artifacts/contracts/LamportWallet.sol/LamportWallet.json");
const v2 = require("../artifacts/contracts/MerkleLamportWallet.sol/MerkleLamportWallet.json");
fs.writeFileSync(
  "dapp/contract.js",
  "window.LAMPORT = " + JSON.stringify({ abi: v1.abi, bytecode: v1.bytecode }) + ";\n" +
  "window.MERKLE = " + JSON.stringify({ abi: v2.abi, bytecode: v2.bytecode }) + ";\n"
);
console.log("dapp/contract.js updated (LamportWallet + MerkleLamportWallet)");
