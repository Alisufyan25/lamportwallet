// OLD JavaScript version (legacy/). The main project now runs with: python backend/app.py
// Tiny web server for the DApp and the LamportWallet web app (wallets do not work on file:// pages).
// Run:  node scripts/serve-dapp.js   then open http://localhost:8080  (wallet web app: http://localhost:8080/wallet/)
const http = require("http"), fs = require("fs"), path = require("path");
const dapp = path.join(__dirname, "..", "legacy", "dapp"), wallet = path.join(__dirname, "..", "legacy", "wallet");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/wallet") { res.writeHead(301, { Location: "/wallet/" }); return res.end(); }
  let root = dapp;
  if (url.startsWith("/wallet/")) { root = wallet; url = url.slice("/wallet".length); }
  if (url.endsWith("/")) url += "index.html";
  const p = path.join(root, url);
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(data);
  });
}).listen(8080, () => console.log("DApp:       http://localhost:8080\nWallet app: http://localhost:8080/wallet/"));
