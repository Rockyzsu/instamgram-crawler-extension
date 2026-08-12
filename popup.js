document.getElementById('startBtn').addEventListener('click', async () => {
  const username = document.getElementById('username').value.trim();
  if (!username) {
    setStatus('请输入用户名', 'error');
    return;
  }

  setStatus('正在连接...', '');
  document.getElementById('startBtn').disabled = true;
  document.getElementById('result').innerHTML = '';

  try {
    const response = await chrome.runtime.sendMessage({ type: 'START', username });
    if (response && response.success) {
      setStatus('正在打开页面并提取数据，数据将输出到控制台...', 'success');
    } else {
      setStatus('发送失败: ' + (response ? response.error : '未知错误'), 'error');
    }
  } catch (err) {
    setStatus('错误: ' + err.message, 'error');
  } finally {
    document.getElementById('startBtn').disabled = false;
  }
});

document.getElementById('debugBtn').addEventListener('click', async () => {
  setStatus('正在发送调试指令...', '');
  document.getElementById('result').innerHTML = '';

  try {
    const response = await chrome.runtime.sendMessage({ type: 'DEBUG' });
    if (response && response.success) {
      setStatus('调试信息已输出到页面控制台 (F12)', 'success');
    } else {
      setStatus('调试失败: 请确认当前页面是 Instagram 页面', 'error');
    }
  } catch (err) {
    setStatus('调试失败: ' + err.message, 'error');
  }
});

function setStatus(msg, className) {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = className || '';
}