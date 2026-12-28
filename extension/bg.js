// Bấm biểu tượng tiện ích: mở phần mềm. Nếu đang đứng ở một trang web thì điền sẵn link của trang đó.
chrome.action.onClicked.addListener((tab) => {
  const link = /^https?:/.test(tab.url || '') ? `#pacs=${encodeURIComponent(tab.url)}` : '';
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') + link });
});
