/* Extension host: the popup talks to the engine in background.js */
(() => {
  const approval = /approval=/.test(location.hash);
  const tab = /expanded/.test(location.hash);
  window.LW_HOST = {
    mode: "ext",
    isApprovalWindow: approval,
    isTab: tab,
    call: (method, args) => new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ ui: true, method, args }, (r) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (r?.ok) resolve(r.r); else reject(Object.assign(new Error(r?.e || "Something went wrong"), { code: r?.code }));
      });
    }),
    expand: () => chrome.tabs.create({ url: chrome.runtime.getURL("popup.html#expanded") }),
    closeWindow: () => window.close(),
  };
  if (tab) document.body.classList.add("web");
  if (approval) document.body.classList.add("appwin");
})();
