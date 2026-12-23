# How to put LamportWallet live (free)

The live website runs on Render.com and uses Sepolia, a public Ethereum test network.

## 1. Make the wallet that gives free test ETH
In your project folder, with the venv on:
```
python backend/make_faucet.py
```
It prints an ADDRESS and a PRIVATE KEY. Keep the key secret. Never send real ETH to this address.

## 2. Fill it with Sepolia test ETH
Paste the ADDRESS into one of these faucets:
- https://cloud.google.com/application/web3/faucet/ethereum/sepolia (needs a Google account)
- https://sepolia-faucet.pk910.de (needs no money; your browser "mines" for some minutes)

Try to get at least 0.1 ETH. Each new visitor gets 0.02.

## 3. Put the code on GitHub
Make a new empty repository on github.com named `lamportwallet`, then:
```
git init
git add .
git status
git commit -m "LamportWallet"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/lamportwallet.git
git push -u origin main
```
Look at `git status` before the commit: `data`, `keys`, `venv` and `hardhat.config.js` must NOT be in the list.

## 4. Put it live on Render
1. Open https://render.com and sign in with GitHub.
2. New > Blueprint > choose the `lamportwallet` repository. Render reads `render.yaml` by itself.
3. It asks for LW_FAUCET_KEY: paste the PRIVATE KEY from step 1.
4. Click Apply and wait for the build. Your link looks like https://lamportwallet.onrender.com

## Good to know
- The free server sleeps after 15 minutes without visitors. The next visit takes about a minute. Open the link a few minutes before you show it to sir.
- When it sleeps it forgets its files. Your wallet comes back by itself, because an encrypted copy is in your browser. Use the same browser.
- One payment takes about 12 seconds or more, because Sepolia makes a block every 12 seconds.
- Click a payment, then "See it on Etherscan", to show sir the real transaction.

## If something fails
- "The Sepolia network is not answering": in Render > Environment, change LW_RPC to https://sepolia.drpc.org
- "The free test ETH wallet is empty": fill the address again (step 2).
