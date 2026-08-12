function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function injectContentScript(tabId) {
  // First try to inject the content script
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  });
  // Wait for the script to initialize its listeners
  await sleep(800);
}

async function sendMessageWithRetry(tabId, message, retries = 8, delay = 2500) {
  for (let i = 0; i < retries; i++) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, message);
      return response;
    } catch (err) {
      if (i < retries - 1) {
        await sleep(delay);
      } else {
        throw new Error('Content script 无响应: ' + err.message);
      }
    }
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'START') {
    const username = request.username;
    const url = `https://www.instagram.com/${username}/`;

    chrome.tabs.create({ url, active: false }, async (tab) => {
      try {
        // Wait for the tab to finish loading
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('页面加载超时')), 30000);
          const listener = (tabId, changeInfo) => {
            if (tabId === tab.id && changeInfo.status === 'complete') {
              chrome.tabs.onUpdated.removeListener(listener);
              clearTimeout(timeout);
              resolve();
            }
          };
          chrome.tabs.onUpdated.addListener(listener);
        });

        // Give Instagram extra time to render the dynamic content
        await sleep(5000);

        // 直接执行提取函数，避免消息通讯问题
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: async () => {
            for (let i = 0; i < 30; i++) {
              if (window.__extractInstagram) break;
              await new Promise(r => setTimeout(r, 500));
            }
            if (!window.__extractInstagram) throw new Error('内容脚本未加载');
            return await window.__extractInstagram();
          }
        });

        const data = results?.[0]?.result;
        if (data) {
          console.log('========================================');
          console.log('  Instagram 数据提取结果');
          console.log('========================================');
          console.log('  用户名:    ' + username);
          console.log('  粉丝数:    ' + (data.followers || 'N/A'));
          console.log('  关注数:    ' + (data.following || 'N/A'));
          console.log('  帖子数:    ' + (data.postCount || 'N/A'));
          console.log('----------------------------------------');
          if (data.posts && data.posts.length > 0) {
            console.log('  帖子详情 (' + data.posts.length + ' 条):');
            data.posts.forEach((post, i) => {
              console.log('    [' + (i + 1) + '] 链接: https://www.instagram.com/p/' + post.shortcode + '/');
              console.log('        点赞: ' + (post.likes ?? 0) + ' | 评论: ' + (post.comments ?? 0));
            });
          } else {
            console.log('  帖子详情: 未获取到');
          }
          console.log('========================================\n');
          console.log('原始数据:', data);

          try {
            chrome.runtime.sendMessage({ type: 'RESULT', data, username });
          } catch (e) { /* popup may be closed */ }
        } else {
          console.error('提取失败: 无返回数据');
        }
      } catch (err) {
        console.error('Instagram 数据提取错误:', err.message);
        try {
          chrome.runtime.sendMessage({ type: 'ERROR', error: err.message });
        } catch (e) { /* popup may be closed */ }
      }
    });

    sendResponse({ success: true });
    return true;
  }

  if (request.type === 'DEBUG') {
    // Debug the current active tab
    (async () => {
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tabs || tabs.length === 0) {
          console.error('没有找到活动标签页');
          return;
        }
        const tab = tabs[0];

        // Check if the URL is Instagram
        if (!tab.url || !tab.url.includes('instagram.com')) {
          console.error('当前页面不是 Instagram 页面');
          return;
        }

        // Inject the content script
        await injectContentScript(tab.id);

        // Send debug message
        const response = await chrome.tabs.sendMessage(tab.id, { type: 'DEBUG_INSTAGRAM' });
        if (response && response.success) {
          console.log('调试信息已发送到页面');
        }
      } catch (err) {
        console.error('调试失败:', err.message);
      }
    })();

    sendResponse({ success: true });
    return true;
  }
});