# LamportWallet: Quantum-Safe Crypto Wallet

A crypto wallet whose vaults only send ETH with a valid **Lamport one-time signature** plus a **Merkle proof**.
Lamport signatures use only keccak256 hashing, so quantum computers (Shor's algorithm) cannot break them.

**Main project = Python backend + web page.** Python (Flask + web3.py) does all the work: keys, signing,
Lamport and Merkle math, talking to Ganache, and the SQLite database. The web page only shows it,
and every action plays step by step like a video, using the real data.

## Run it (Windows, step by step)
1. Open **Ganache** → Quickstart (or a saved Workspace). Check the RPC server at the top: `http://127.0.0.1:7545`.
2. Install the Python packages once (in this folder):
   ```bash
   pip install -r backend/requirements.txt
   ```
3. Start the backend:
   ```bash
   python backend/app.py
   ```
4. Open **http://127.0.0.1:5000** in Chrome.
5. Choose **I have 12 words** and paste the **MNEMONIC** from the top of Ganache. Make a password.
   You now have Ganache's accounts with their test ETH.

If Ganache uses another address, change it on the first screen or in **Settings**.
Tip: Ganache **Quickstart** makes a new empty blockchain every time it opens. Use **New Workspace → Save** to keep your vaults.

## Live website
The project can also run as a public website on the Sepolia test network. Every visitor gets a separate wallet.
Steps: see `HOW_TO_GO_LIVE.md`. `render.yaml` holds the hosting settings, and `backend/make_faucet.py` makes the wallet that gives free test ETH.

## What you can do
| Page | What happens |
|---|---|
| Home | Balance (read from the blockchain), Send, Receive, Get 10 test ETH, activity history |
| Quantum vaults | Create a vault with 4, 8, 16 or 32 one-time keys. Plays: make keys → fingerprints → build the tree → save the root |
| Vault page | The key tree (used / next / unused keys). Click any key to see its Merkle proof. Send from the vault, add money |
| Send from vault | Plays 7 steps: write the message → 256 bits → Lamport signature → Merkle proof climbing the tree → contract checks → money moves → key used up (or switch to a fresh tree on the last key) |
| Security test | 6 attacks + 1 honest payment as dry runs: replay, change amount, change receiver, made-up key, used key, too much. All attacks are blocked |
| Database records | What is inside the SQLite file, table by table |
| How it works | The whole idea in simple words |
| Settings | Network address, accounts (add, rename, import, private key), show 12 words, auto-lock, remove wallet |

Every player has pause, previous/next step, 0.5× / 1× / 2× speed and Replay.

## Where is my balance stored?
- **Balances live on the blockchain (Ganache)**, not in the database. The wallet asks Ganache (`eth_getBalance`) every time.
- A vault's ETH belongs to the vault contract's address. The contract also stores the root, the next key number and the payment number.
- The **SQLite database** (`data/lamportwallet.db`) keeps:
  - `secret`: your 12 words and imported keys, **encrypted** (password → PBKDF2-SHA256, 200,000 rounds → AES-256-GCM)
  - `key_trees`: one row per set of Lamport keys; its random seed is **encrypted**
  - `accounts`, `vaults`, `activity` (payment history), `contacts`, `settings`

## Files
- `backend/app.py`: Flask server and JSON API (only accepts actions from its own page)
- `backend/wallet.py`: accounts (12 words, path m/44'/60'/0'/0/n), payments, vaults, signatures, attacks, history
- `backend/lamport.py`: Lamport keys, signing and checking
- `backend/merkle.py`: the Merkle tree, proofs and the climb to the root
- `backend/chain.py`: web3.py connection to Ganache, deploy and call the contract
- `backend/store.py`: SQLite database and encryption
- `backend/test_lamport.py`: Python tests (`python -m pytest backend/test_lamport.py`)
- `backend/contracts/MerkleLamportWallet.json`: the compiled contract (ABI + bytecode) used by Python
- `web/`: the page (`index.html`, `css/app.css`, `js/core.js` helpers + tree drawing + player, `js/scenes.js` the step-by-step workflows, `js/app.js` the pages)
- `contracts/MerkleLamportWallet.sol`: the Solidity contract (version 2, many keys under one root)
- `contracts/LamportWallet.sol`: version 1, one key at a time
- `test/`: 17 Hardhat tests for the contracts (`npx hardhat test`)
- `scripts/`: Hardhat demos (`demo.js`, `demo-merkle.js`, `gas-by-depth.js`)
- `legacy/`: the older JavaScript-only DApp and browser-extension wallet (kept for reference)

If you change the Solidity contract: `npx hardhat compile`, then copy `abi` and `bytecode` from
`artifacts/contracts/MerkleLamportWallet.sol/MerkleLamportWallet.json` into `backend/contracts/MerkleLamportWallet.json`.

## Results we measured
- Quantum-safe payment: 590,000 (Ganache) to 680,000 gas (Hardhat; 4 keys 680,260 · 16 keys 681,740 · 256 keys 687,040 · 1,024 keys 689,750)
- A normal ECDSA ETH transfer: 21,000 gas
- Signature data sent: 16 KB (Lamport) vs 65 bytes (ECDSA)
- Making 32 Lamport keys and their tree in Python: about 0.2 seconds

## Important
- Never reuse a Lamport key. The contract forces the next key with every payment.
- This is a student project for test networks. Never put real money or your real 12 words in it.
- `data/` holds your encrypted keys. Never upload it to GitHub.
