(function () {
  'use strict';

  // ========================================================
  // 工具函数
  // ========================================================

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function parseNumber(text) {
    if (!text) return null;
    const cleaned = text.replace(/[^0-9.]/g, '');
    if (!cleaned) return null;
    const num = parseFloat(cleaned);
    if (text.includes('万') || text.includes('w')) {
      return Math.round(num * 10000);
    }
    if (text.includes('k') || text.includes('K')) {
      return Math.round(num * 1000);
    }
    if (text.includes('m') || text.includes('M')) {
      return Math.round(num * 1000000);
    }
    return num;
  }

  function isProfilePage() {
    const path = window.location.pathname;
    return /^\/[a-zA-Z0-9_.]+\/?$/.test(path) && !path.startsWith('/accounts/');
  }

  // ========================================================
  // 策略 1: 从 meta description 标签提取
  // ========================================================

  function extractFromMeta() {
    // og:description 格式: "11K 位粉丝、已关注 151 人、 486 篇帖子 - ..."
    const meta = document.querySelector('meta[property="og:description"]') ||
                 document.querySelector('meta[name="description"]');
    if (!meta) return null;

    const content = meta.getAttribute('content') || '';
    if (!content) return null;

    const result = { followers: null, following: null, postCount: null };

    // 匹配粉丝数: "11K 位粉丝" or "1万粉丝"
    const followerMatch = content.match(/([\d.]+[KkMm万w]?)\s*[位]?\s*粉丝/);
    if (followerMatch) {
      result.followers = parseNumber(followerMatch[1]);
    }

    // 匹配关注数: "已关注 151 人"
    const followingMatch = content.match(/已关注\s*([\d.]+[KkMm万w]?)/);
    if (followingMatch) {
      result.following = parseNumber(followingMatch[1]);
    }

    // 匹配帖子数: "486 篇帖子"
    const postMatch = content.match(/([\d.]+[KkMm万w]?)\s*[篇]?\s*帖子/);
    if (postMatch) {
      result.postCount = parseNumber(postMatch[1]);
    }

    // 如果找到任何数据就返回
    if (result.followers || result.following || result.postCount) {
      return result;
    }

    return null;
  }

  // ========================================================
  // 策略 2: 从 header 文本中提取
  // ========================================================

  function extractFromHeader() {
    const header = document.querySelector('header');
    if (!header) return null;

    const text = header.textContent;
    const result = { followers: null, following: null, postCount: null };

    // 匹配 "486帖子" 或 "486 帖子"
    const postMatch = text.match(/(\d[\d,.]*)\s*帖子/);
    if (postMatch) result.postCount = parseNumber(postMatch[1]);

    // 匹配 "1万粉丝" 或 "11K粉丝" 或 "10,000粉丝"
    const followerMatch = text.match(/([\d,.]+[KkMm万w]?)\s*粉丝/);
    if (followerMatch) result.followers = parseNumber(followerMatch[1]);

    // 匹配 "146关注" 或 "146 关注"
    const followingMatch = text.match(/(\d[\d,.]*)\s*关注/);
    if (followingMatch) result.following = parseNumber(followingMatch[1]);

    if (result.followers || result.following || result.postCount) {
      return result;
    }

    return null;
  }

  // ========================================================
  // 提取帖子数据 - 点击帖子打开弹窗获取详情
  // ========================================================

  async function extractPosts() {
    const posts = [];

    // 获取所有帖子链接
    const postLinks = document.querySelectorAll('a[href*="/p/"]');
    const seen = new Set();
    const links = [];

    for (const link of postLinks) {
      const href = link.getAttribute('href') || '';
      const match = href.match(/\/p\/([^/]+)\//);
      if (!match) continue;
      const shortcode = match[1];
      if (seen.has(shortcode)) continue;
      seen.add(shortcode);
      links.push({ element: link, shortcode });
    }

    console.log('找到 ' + links.length + ' 个帖子，尝试提取详情...');

    // 尝试点击帖子获取详情（最多前5个）
    const maxPosts = Math.min(links.length, 5);
    for (let i = 0; i < maxPosts; i++) {
      try {
        const { element, shortcode } = links[i];

        // 点击帖子链接
        element.click();
        await sleep(2000);

        // 等待弹窗出现 - 尝试多种选择器
        let dialog = null;
        for (let retry = 0; retry < 10; retry++) {
          dialog = document.querySelector('[role="dialog"]') ||
                    document.querySelector('div[style*="fixed"]') ||
                    document.querySelector('.x1cy8zhl');
          if (dialog) break;
          await sleep(500);
        }

        if (dialog) {
          const dialogText = dialog.textContent || '';

          // 提取点赞数
          let likes = null;
          const likePatterns = [
            /(\d[\d,.]*)\s*次赞/,
            /(\d[\d,.]*)\s*like/,
            /(\d[\d,.]*)\s*点赞/,
            /(\d+) likes?/
          ];
          for (const pattern of likePatterns) {
            const match = dialogText.match(pattern);
            if (match) {
              likes = parseNumber(match[1]);
              break;
            }
          }

          // 提取评论数
          let comments = null;
          const commentPatterns = [
            /(\d[\d,.]*)\s*条评论/,
            /(\d[\d,.]*)\s*comment/,
            /(\d+) comments?/
          ];
          for (const pattern of commentPatterns) {
            const match = dialogText.match(pattern);
            if (match) {
              comments = parseNumber(match[1]);
              break;
            }
          }

          posts.push({ shortcode, likes, comments });
          console.log('  帖子 ' + shortcode + ': 点赞=' + likes + ' 评论=' + comments);

          // 关闭弹窗 - 按 ESC
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
          await sleep(1000);
        } else {
          posts.push({ shortcode, likes: null, comments: null });
          console.log('  帖子 ' + shortcode + ': 无法打开弹窗');

          // 尝试按 ESC 关闭可能打开的弹窗
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
          await sleep(500);
        }
      } catch (e) {
        console.log('  处理帖子出错:', e.message);
        // 尝试关闭弹窗
        try {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        } catch (e2) { /* ignore */ }
        await sleep(500);
      }
    }

    return posts;
  }

  // ========================================================
  // 提取帖子数据 - 轻量版 (不点击帖子，只从页面已有数据中提取)
  // ========================================================

  async function fetchMediaIdFromImg(link) {
    const img = link.querySelector('img');
    if (!img) return null;
    const src = img.getAttribute('src') || img.getAttribute('srcset') || '';
    const match = src.match(/ig_cache_key=([^&]+)/);
    if (!match) return null;
    try {
      let encoded = decodeURIComponent(match[1]);
      // 去掉后缀（如 .3-ccb7-5）
      if (encoded.includes('.')) {
        encoded = encoded.substring(0, encoded.indexOf('.'));
      }
      // 清理非 base64 字符并补全 padding
      encoded = encoded.replace(/[^A-Za-z0-9+/=]/g, '');
      while (encoded.length % 4 !== 0) encoded += '=';
      const decoded = atob(encoded);
      // 验证是否是有效的数字 ID（15-25位）
      if (/^\d{15,25}$/.test(decoded)) {
        return decoded;
      }
      // 短视频(Reels)的ig_cache_key解码后可能超过25位（如36位），
      // 前19位是有效的media_id
      if (/^\d{26,40}$/.test(decoded) && /^\d{19}$/.test(decoded.substring(0, 19))) {
        console.log('      media_id超长，截取前19位:', decoded.substring(0, 19), '(原始:', decoded.length + '位)');
        return decoded.substring(0, 19);
      }
      console.log('      media_id格式异常:', decoded, '原始:', match[1]);
      return null;
    } catch(e) {
      return null;
    }
  }

  async function fetchPostDataViaREST(mediaId, retries = 3) {
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        if (attempt > 0) await sleep(2000 * attempt);
        const url = `https://www.instagram.com/api/v1/media/${mediaId}/info/`;
        const response = await fetch(url, {
          credentials: 'include',
          headers: {
            'Accept': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'x-ig-app-id': '936619743392459'
          }
        });
        if (response.status === 429) {
          console.log('      API限流(429)，等待后重试...');
          await sleep(3000);
          continue;
        }
        if (!response.ok) {
          console.log('      API返回' + response.status + '，尝试' + (attempt + 1) + '/' + retries);
          if (attempt < retries - 1) {
            await sleep(2000);
            continue;
          }
          return null;
        }
        const json = await response.json();
        const item = json?.items?.[0];
        if (item) {
          // 检查是否是轮播子帖（API不返回like_count/comment_count）
          if (item.is_sidecar_child && item.like_count === undefined) {
            console.log('      轮播子帖，需从父帖子页面获取数据');
            return { likes: null, comments: null, isSidecarChild: true };
          }
          return {
            likes: item.like_count ?? null,
            comments: item.comment_count ?? null
          };
        }
        console.log('      API返回无items数据，尝试' + (attempt + 1) + '/' + retries);
        if (attempt < retries - 1) {
          await sleep(2000);
          continue;
        }
        return null;
      } catch(e) {
        console.log('      API异常:' + e.message + '，尝试' + (attempt + 1) + '/' + retries);
        if (attempt < retries - 1) {
          await sleep(2000);
          continue;
        }
        return null;
      }
    }
    return null;
  }

  async function fetchPostDataFromPage(shortcode, retries = 2) {
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        if (attempt > 0) await sleep(2000 * attempt);
        const url = `https://www.instagram.com/p/${shortcode}/`;
        const response = await fetch(url, {
          credentials: 'include',
          headers: { 'Accept': 'text/html' }
        });
        if (response.status === 429) {
          console.log('      页面限流(429)，等待后重试...');
          await sleep(3000);
          continue;
        }
        if (!response.ok) {
          console.log('      页面返回' + response.status + '，尝试' + (attempt + 1) + '/' + retries);
          continue;
        }
        const html = await response.text();
        // 从页面嵌入的JSON中提取 like_count 和 comment_count
        const likeMatch = html.match(/"like_count"\s*:\s*(\d+)/);
        const commentMatch = html.match(/"comment_count"\s*:\s*(\d+)/);
        if (likeMatch || commentMatch) {
          return {
            likes: likeMatch ? parseInt(likeMatch[1]) : null,
            comments: commentMatch ? parseInt(commentMatch[1]) : null
          };
        }
        console.log('      页面中未找到点赞/评论数据，尝试' + (attempt + 1) + '/' + retries);
      } catch(e) {
        console.log('      页面获取异常:' + e.message + '，尝试' + (attempt + 1) + '/' + retries);
      }
    }
    return null;
  }

  async function extractPosts() {
    const posts = [];
    // 同时匹配 /p/ (帖子) 和 /reel/ (短视频) 链接
    const postLinks = document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]');
    const seen = new Set();

    for (const link of postLinks) {
      const href = link.getAttribute('href') || '';
      const match = href.match(/\/(?:p|reel)\/([^/]+)\//);
      if (!match) continue;
      const shortcode = match[1];
      if (seen.has(shortcode)) continue;
      seen.add(shortcode);

      let likes = null;
      let comments = null;

      // 从 img 中提取 media_id 并通过 REST API 获取数据
      const mediaId = await fetchMediaIdFromImg(link);
      console.log('  帖子 ' + shortcode + ': media_id=' + (mediaId || '无'));
      if (mediaId) {
        await sleep(2000); // 避免 API 限流（2秒间隔）
        const result = await fetchPostDataViaREST(mediaId);
        if (result) {
          if (result.isSidecarChild) {
            // 轮播子帖：API不返回点赞/评论数，从父帖子页面提取
            console.log('  帖子 ' + shortcode + ': 尝试从父帖子页面获取...');
            await sleep(2000);
            const pageResult = await fetchPostDataFromPage(shortcode);
            if (pageResult) {
              likes = pageResult.likes;
              comments = pageResult.comments;
              console.log('  帖子 ' + shortcode + ': 页面提取 点赞=' + likes + ' 评论=' + comments);
            } else {
              console.log('  帖子 ' + shortcode + ': 页面也未获取到数据');
            }
          } else {
            likes = result.likes;
            comments = result.comments;
            console.log('  帖子 ' + shortcode + ': 点赞=' + likes + ' 评论=' + comments);
          }
        } else {
          console.log('  帖子 ' + shortcode + ': API未返回数据');
        }
      } else {
        console.log('  帖子 ' + shortcode + ': 无法获取media_id');
      }

      posts.push({ shortcode, likes, comments });
    }

    return posts;
  }

  // ========================================================
  // 主函数
  // ========================================================

  async function extractProfileData() {
    // 等待页面加载
    if (document.readyState !== 'complete') {
      await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
    }
    await sleep(2000);

    // 检查是否在用户主页
    if (!isProfilePage()) {
      throw new Error('当前页面不是用户主页');
    }

    // 策略 1: 从 header 提取 (页面实际渲染数据)
    let stats = extractFromHeader();
    console.log('Header 提取结果:', stats);

    // 策略 2: 从 meta 标签提取 (fallback)
    if (!stats || !stats.followers) {
      stats = extractFromMeta();
      console.log('Meta 提取结果:', stats);
    }

    // 提取帖子数据 (通过 img ig_cache_key 解码后调用 REST API)
    const posts = await extractPosts();
    console.log('帖子提取结果:', posts.length + ' 条');

    const data = {
      followers: stats?.followers || null,
      following: stats?.following || null,
      postCount: stats?.postCount || null,
      posts: posts
    };

    // 打印结果
    console.log('========================================');
    console.log('  Instagram 数据提取结果');
    console.log('========================================');
    const username = window.location.pathname.replace(/[/]/g, '');
    console.log('  用户名:    ' + username);
    console.log('  粉丝数:    ' + (data.followers || 'N/A'));
    console.log('  关注数:    ' + (data.following || 'N/A'));
    console.log('  帖子数:    ' + (data.postCount || 'N/A'));
    console.log('----------------------------------------');
    if (data.posts && data.posts.length > 0) {
      console.log('  帖子详情 (' + data.posts.length + ' 条):');
      data.posts.forEach((post, i) => {
        console.log('    [' + (i + 1) + '] https://www.instagram.com/p/' + post.shortcode + '/');
        console.log('        点赞: ' + (post.likes ?? 0) + ' | 评论: ' + (post.comments ?? 0));
      });
    } else {
      console.log('  帖子详情: 未获取到');
    }
    console.log('========================================\n');
    console.log('原始数据:', data);

    return data;
  }

  // ========================================================
  // 调试函数
  // ========================================================

  function debugPageStructure() {
    console.log('%c===== Instagram 页面调试信息 =====', 'font-size:16px;font-weight:bold;color:#0095f6');
    console.log('URL:', window.location.href);
    console.log('Title:', document.title);

    // Meta tags
    console.log('\n%cMeta 标签:', 'font-weight:bold');
    document.querySelectorAll('meta').forEach(m => {
      const name = m.getAttribute('name') || m.getAttribute('property') || '';
      const content = m.getAttribute('content') || '';
      if (content) console.log('   ' + name + ' = ' + content.substring(0, 200));
    });

    // Header
    console.log('\n%cHeader 文本:', 'font-weight:bold');
    const header = document.querySelector('header');
    if (header) console.log('   ' + header.textContent.substring(0, 500));

    // 帖子链接 - 检查父级结构
    console.log('\n%c帖子链接及父级结构:', 'font-weight:bold');
    const postLinks = document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]');
    console.log('   找到 ' + postLinks.length + ' 个');
    postLinks.forEach((link, i) => {
      if (i < 8) {
        const img = link.querySelector('img');
        console.log('   [' + i + '] href=' + link.getAttribute('href'));
        console.log('       aria-label=' + (link.getAttribute('aria-label') || 'N/A'));
        console.log('       img alt=' + (img ? (img.getAttribute('alt') || 'N/A') : 'N/A'));
        console.log('       link innerHTML(前500字)=' + (link.innerHTML || 'N/A').substring(0, 500));

        // 检查父级元素
        let parent = link.parentElement;
        let depth = 0;
        while (parent && depth < 5) {
          const parentText = parent.textContent || '';
          const parentHTML = parent.innerHTML.substring(0, 800);
          // 检查父级是否有除了img以外的文本内容
          const hasLikeText = parentText.match(/\d[\d,.]*\s*(?:like|comment|次赞|条评论|点赞)/i);
          console.log('       parent[depth=' + depth + '] tag=' + parent.tagName + ' class=' + (parent.className || '').substring(0, 80));
          if (hasLikeText) {
            console.log('       *** 找到点赞/评论数据! ***');
            console.log('       parent innerText=' + parentText.substring(0, 300));
            console.log('       parent innerHTML=' + parentHTML.substring(0, 500));
          }
          parent = parent.parentElement;
          depth++;
        }
      }
    });

    // 查找所有包含点赞/评论数字的元素（全页面，深度搜索）
    console.log('\n%c全页面搜索 "like"/"comment"/"点赞"/"评论":', 'font-weight:bold');
    const allElements = document.querySelectorAll('*');
    let found = 0;
    for (const el of allElements) {
      if (found >= 15) break;
      const text = el.textContent || '';
      if (text.match(/\d[\d,.]{0,10}\s*(?:like|comment|次赞|条评论|点赞)/i)) {
        // 只显示具体元素，跳过容器
        if (el.children.length <= 1) {
          console.log('   [' + found + '] tag=' + el.tagName + ' class=' + (el.className || '').substring(0, 60));
          console.log('       text=' + text.trim().substring(0, 150));
          const parent2 = el.parentElement;
          if (parent2) {
            console.log('       parentTag=' + parent2.tagName + ' parentClass=' + (parent2.className || '').substring(0, 60));
          }
          found++;
        }
      }
    }

    // 检查所有script标签中的内容（查找包含shortcode的数据）
    console.log('\n%cScript标签中的帖子数据:', 'font-weight:bold');
    const scripts = document.querySelectorAll('script');
    let foundScripts = 0;
    for (let i = 0; i < scripts.length; i++) {
      const content = scripts[i].textContent || '';
      if (content.includes('"shortcode"') || content.includes('edge_media') || content.includes('graphql')) {
        console.log('   script[' + i + '] type=' + (scripts[i].type || 'text/javascript') + ' len=' + content.length);
        // 提取短代码
        const shortcodes = content.match(/"shortcode"\s*:\s*"[^"]+"/g);
        if (shortcodes) {
          console.log('       包含短代码:', shortcodes.slice(0, 5).join(', '));
        }
        // 提取点赞数
        const likes = content.match(/"edge_media_preview_like"\s*:\s*\{[^}]+"count"\s*:\s*(\d+)/g);
        if (likes) {
          console.log('       点赞数据:', likes.slice(0, 5).join(', '));
        }
        // 提取评论数
        const comments = content.match(/"edge_media_to_comment"\s*:\s*\{[^}]+"count"\s*:\s*(\d+)/g);
        if (comments) {
          console.log('       评论数据:', comments.slice(0, 5).join(', '));
        }
        if (foundScripts++ > 5) break;
      }
    }

    // 特别检查 application/json 的 script 标签（大文件）
    console.log('\n%capplication/json 大文件 script 标签:', 'font-weight:bold');
    const jsonScripts = document.querySelectorAll('script[type="application/json"]');
    // 只看最大的几个（>10000字节）
    for (let i = 0; i < jsonScripts.length; i++) {
      const content = jsonScripts[i].textContent || '';
      if (content.length > 10000 && content.includes('shortcode')) {
        console.log('   [' + i + '] len=' + content.length);
        // 查找所有短代码
        const shortcodes = content.match(/"shortcode":"([^"]+)"/g);
        if (shortcodes) {
          const unique = [...new Set(shortcodes)];
          console.log('       短代码(' + unique.length + '个):', unique.slice(0, 10));
        }
        // 查找 edge_media_preview_like 中的 count
        const likeCounts = content.match(/"edge_media_preview_like"\s*:\s*\{[^}]*?"count"\s*:\s*(\d+)/g);
        if (likeCounts) {
          console.log('       点赞count:', likeCounts.slice(0, 10));
        }
        // 查找 edge_media_to_comment 中的 count
        const commentCounts = content.match(/"edge_media_to_comment"\s*:\s*\{[^}]*?"count"\s*:\s*(\d+)/g);
        if (commentCounts) {
          console.log('       评论count:', commentCounts.slice(0, 10));
        }
        // 查看数据中是否包含具体的数字
        const textSample = content.substring(0, 2000);
        const hasNumbers = textSample.match(/"count":(\d+)/g);
        if (hasNumbers) {
          console.log('       前2000字中的count值:', hasNumbers.slice(0, 15));
        }
      }
    }

    // 在所有script标签中搜索短代码
    console.log('\n%c在所有script标签中搜索短代码:', 'font-weight:bold');
    const shortcodes = ['DZW-ysJkSYC', 'DYoilDaxIa2', 'DYj3oRmkRun', 'DYHgxqxEfN8', 'DYEYJIAEXnj'];
    const allScripts = document.querySelectorAll('script');
    let foundAny = false;
    for (let i = 0; i < allScripts.length; i++) {
      const content = allScripts[i].textContent || '';
      if (content.length > 100) {
        for (const sc of shortcodes) {
          if (content.includes(sc)) {
            console.log('   script[' + i + '] type=' + (allScripts[i].type || 'text/javascript') + ' 找到 ' + sc + ' len=' + content.length);
            foundAny = true;
          }
        }
      }
    }
    if (!foundAny) {
      console.log('   在所有script标签中未找到短代码!');
      // 搜索整个页面HTML
      const html = document.documentElement.outerHTML;
      for (const sc of shortcodes) {
        if (html.includes(sc)) {
          console.log('   在HTML中找到 ' + sc);
          foundAny = true;
        }
      }
    }
    if (!foundAny) {
      console.log('   在页面任何位置都未找到短代码 - 数据通过API动态加载');
    }

    // 检查全局变量
    console.log('\n%c全局数据:', 'font-weight:bold');
    const globalVars = ['__INITIAL_STATE__', '__NEXT_DATA__', '__REACT_DEVTOOLS_GLOBAL_HOOK__', '__INSTAGRAM_DATA__'];
    for (const v of globalVars) {
      console.log('   window.' + v + ': ' + (window[v] ? '存在' : '不存在'));
    }

    // 检查页面中是否有隐藏的包含数字的span/div
    console.log('\n%c页面所有文本中的数字+like/comment:', 'font-weight:bold');
    const bodyText = document.body.innerText || '';
    // 查找所有匹配的数字+单位
    const allMatches = bodyText.match(/\d[\d,.]*\s*(?:like|comment|次赞|条评论|点赞|万|k|K)/gi);
    if (allMatches) {
      console.log('   找到 ' + allMatches.length + ' 个:', allMatches.slice(0, 20).join(', '));
    } else {
      console.log('   未找到匹配');
    }

    // 提取测试
    console.log('\n%c数据提取测试:', 'font-weight:bold');
    console.log('   extractFromMeta():', extractFromMeta());
    console.log('   extractFromHeader():', extractFromHeader());

    // 测试 API 调用
    console.log('\n%c测试API调用:', 'font-weight:bold');
    (async () => {
      try {
        const testShortcode = 'DZW-ysJkSYC'; // 应返回190点赞, 7评论
        console.log('   测试短代码: ' + testShortcode);
        const link = document.querySelector('a[href*="/' + testShortcode + '/"]');
        if (link) {
          const mediaId = await fetchMediaIdFromImg(link);
          console.log('   media_id:', mediaId);
          if (mediaId) {
            const result = await fetchPostDataViaREST(mediaId);
            console.log('   API结果:', result);
          }
        }
      } catch(e) {
        console.log('   API测试错误:', e.message);
      }
    })();

    console.log('%c===== 调试信息结束 =====', 'font-size:16px;font-weight:bold;color:#0095f6');
  }

  // ========================================================
  // 消息监听
  // ========================================================

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'EXTRACT_PROFILE') {
      extractProfileData()
        .then(data => sendResponse({ success: true, data }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;
    }
    if (request.type === 'DEBUG_INSTAGRAM') {
      debugPageStructure();
      sendResponse({ success: true });
      return true;
    }
  });

  window.__debugInstagram = debugPageStructure;
  window.__extractInstagram = extractProfileData;

  console.log('Instagram Data Extractor 已加载');
  console.log('命令: __debugInstagram() - 调试页面结构');
  console.log('命令: __extractInstagram() - 提取数据');
  console.log('命令: __debugInstagram() - 调试页面结构');
  console.log('命令: __extractInstagram() - 提取数据');

  // 自动运行调试
  if (isProfilePage()) {
    setTimeout(debugPageStructure, 2000);
  }
})();