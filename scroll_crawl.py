import json
import websocket
import sys
import time
import re
import io
import urllib.request
from datetime import datetime, timedelta

# 强制实时输出
import builtins
_original_print = builtins.print
def flush_print(*args, **kwargs):
    kwargs['flush'] = True
    _original_print(*args, **kwargs)
builtins.print = flush_print

# ==========================================
# 工具函数
# ==========================================

def get_ws_url():
    data = urllib.request.urlopen("http://localhost:9222/json").read()
    return json.loads(data)

def connect_ig_tab():
    tabs = get_ws_url()
    for tab in tabs:
        url = tab.get('url', '')
        if 'instagram.com/' in url and tab.get('type') == 'page' and 'devtools' not in url:
            ws = websocket.create_connection(
                f"ws://localhost:9222/devtools/page/{tab['id']}",
                timeout=180, origin="http://localhost"
            )
            return ws
    raise Exception("找不到Instagram标签页")

def evaluate(ws, cmd_id, expression, timeout=90):
    msg = {"id": cmd_id, "method": "Runtime.evaluate", "params": {
        "expression": expression, "returnByValue": True, "awaitPromise": True
    }}
    ws.settimeout(timeout)
    ws.send(json.dumps(msg))
    while True:
        resp = json.loads(ws.recv())
        if resp.get("id") == cmd_id:
            break
    result = resp.get("result", {}).get("result", {})
    if "value" in result:
        return result["value"]
    elif "description" in result:
        return f"ERROR: {result['description'][:500]}"
    return "NO_RESULT"

def api_get(url):
    resp = urllib.request.urlopen(url, timeout=10)
    return json.loads(resp.read().decode('utf-8'))

def api_post(url, doc):
    req = urllib.request.Request(
        url,
        data=json.dumps(doc).encode('utf-8'),
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    resp = urllib.request.urlopen(req, timeout=10)
    return resp.status, resp.read().decode('utf-8')

# ==========================================
# 单个博主爬取
# ==========================================

def crawl_single_user(ws, profile_url, kol_name, cutoff_ts):
    mid = [0]
    def nid():
        mid[0] += 1
        return mid[0]

    m = re.search(r'instagram\.com/([a-zA-Z0-9_.]+)/?', profile_url)
    if not m:
        return None, "无法从URL提取用户名"
    nav_username = m.group(1)

    # 导航到博主页面
    print(f"  导航到 https://www.instagram.com/{nav_username}/")
    evaluate(ws, nid(), f"window.location.href = 'https://www.instagram.com/{nav_username}/'")
    time.sleep(5)

    for _ in range(10):
        current_url = evaluate(ws, nid(), "location.href")
        if nav_username in str(current_url):
            break
        time.sleep(2)
    time.sleep(3)

    # 从页面提取用户ID和粉丝数
    print(f"  获取用户信息...")
    user_info = evaluate(ws, nid(), """
    (() => {
        let userId = null;
        let followerCount = 0;

        // 从script标签提取user_id
        const scripts = document.querySelectorAll('script');
        for (const s of scripts) {
            const text = s.textContent || '';
            if (!userId) {
                const m = text.match(/"user_id"\\s*:\\s*"(\\d+)"/);
                if (m) userId = m[1];
            }
            if (!userId) {
                const m = text.match(/"owner"\\s*:\\s*\\{[^}]*"id"\\s*:\\s*"(\\d{10,})"/);
                if (m) userId = m[1];
            }
        }

        // 从meta标签提取粉丝数
        const meta = document.querySelector('meta[property="og:description"]') ||
                     document.querySelector('meta[name="description"]');
        if (meta) {
            const content = meta.getAttribute('content') || '';
            const m = content.match(/([\\d.]+[KkMm万w]?)\\s*[位]?\\s*粉丝/);
            if (m) {
                let num = parseFloat(m[1].replace(/[^0-9.]/g, ''));
                if (m[1].includes('万') || m[1].includes('w')) num *= 10000;
                if (m[1].includes('k') || m[1].includes('K')) num *= 1000;
                if (m[1].includes('m') || m[1].includes('M')) num *= 1000000;
                followerCount = Math.round(num);
            }
        }

        return { userId, followerCount };
    })()
    """)

    if not isinstance(user_info, dict) or not user_info.get('userId'):
        print("无法从页面提取userId，程序退出")
        ws.close()
        sys.exit(1)

    user_id = user_info['userId']
    follower_count = user_info.get('followerCount', 0)
    print(f"  userId: {user_id} | 粉丝: {follower_count}")
    time.sleep(2)

    # 通过 feed API 获取帖子（含时间戳）
    print(f"  获取帖子数据...")
    all_posts = []
    max_id = ""
    page = 0
    max_pages = 10

    while page < max_pages:
        page += 1
        feed_result = evaluate(ws, nid(), f"""
        (async () => {{
            try {{
                let url = 'https://www.instagram.com/api/v1/feed/user/{user_id}/?count=12';
                if ('{max_id}') url += '&max_id={max_id}';

                const resp = await fetch(url, {{
                    credentials: 'include',
                    headers: {{
                        'X-IG-App-ID': '936619743392459',
                        'X-Requested-With': 'XMLHttpRequest'
                    }}
                }});
                if (!resp.ok) return {{ error: 'HTTP ' + resp.status }};
                const json = await resp.json();
                const items = json?.items || [];
                const nextMaxId = json?.next_max_id || '';

                const posts = items.map(item => ({{
                    shortcode: item.code,
                    taken_at: item.taken_at,
                    date: new Date(item.taken_at * 1000).toISOString(),
                    likes: item.like_count ?? 0,
                    comments: item.comment_count ?? 0,
                    isVideo: item.media_type === 2 || item.media_type === 6,
                }}));

                return {{ posts, nextMaxId, itemCount: items.length }};
            }} catch(e) {{ return {{ error: e.message }}; }}
        }})()
        """, timeout=30)

        if isinstance(feed_result, dict) and 'error' not in feed_result:
            posts = feed_result.get('posts', [])
            all_posts.extend(posts)
            max_id = feed_result.get('nextMaxId', '')
            print(f"    第{page}页: {len(posts)}条 (累计{len(all_posts)})")
            time.sleep(4)

            # 如果没有更多数据或最后一条已超过3个月，停止
            if not max_id or not posts:
                break
            last_ts = posts[-1].get('taken_at', 0)
            if last_ts and last_ts < cutoff_ts:
                print(f"    最后一条已超过3个月，停止分页")
                break
            time.sleep(5)
        else:
            error = feed_result.get('error', '未知错误') if isinstance(feed_result, dict) else str(feed_result)
            print(f"    第{page}页失败: {error}")
            break

    # 过滤3个月内的帖子
    filtered = [p for p in all_posts if p.get('taken_at', 0) >= cutoff_ts]
    filtered.sort(key=lambda x: x.get('taken_at', 0), reverse=True)

    total_likes = sum(p.get('likes', 0) for p in filtered)
    total_comments = sum(p.get('comments', 0) for p in filtered)

    post_list = []
    for p in filtered:
        post_list.append({
            "shortcode": p.get("shortcode"),
            "url": f"https://www.instagram.com/p/{p.get('shortcode')}/",
            "likes": p.get("likes", 0),
            "comments": p.get("comments", 0),
            "isVideo": p.get("isVideo", False),
            "date": p.get("date"),
            "timestamp": p.get("taken_at"),
        })

    doc = {
        "username": kol_name,
        "thumbs_up": total_likes,
        "reply": total_comments,
        "share": 0,
        "follower_count": follower_count,
        "url": profile_url,
        "post_list": post_list,
        "createdAt": datetime.utcnow().isoformat() + "Z",
    }

    print(f"  3个月内帖子: {len(filtered)}条 | 👍{total_likes} | 💬{total_comments}")
    return doc, None

# ==========================================
# 主函数
# ==========================================

def main():
    print("=" * 60)
    print("  Instagram KOL 批量爬取 + 推送API")
    print("=" * 60)

    # 获取KOL列表
    print("\n获取KOL列表...")
    kol_list = api_get("http://127.0.0.1:5000/instagram/kol")
    time.sleep(2)
    print(f"  共 {len(kol_list)} 个KOL:")
    for kol in kol_list:
        print(f"    {kol['name']} -> {kol['media']}")

    ws = connect_ig_tab()
    three_months_ago = datetime.now() - timedelta(days=90)
    cutoff_ts = int(three_months_ago.timestamp())
    print(f"\n截止: {three_months_ago.strftime('%Y-%m-%d')} 之前的帖子跳过")

    success = 0
    failed = 0
    results = []

    for i, kol in enumerate(kol_list):
        profile_url = kol['media']
        name = kol['name']
        start_time = time.time()
        print(f"\n{'='*60}")
        print(f"  [{i+1}/{len(kol_list)}] 开始爬取: {name}")
        print(f"  URL: {profile_url}")
        print(f"{'='*60}")

        try:
            doc, error = crawl_single_user(ws, profile_url, name, cutoff_ts)
            elapsed = time.time() - start_time

            if error:
                print(f"  [FAIL] {name}: {error} ({elapsed:.1f}s)")
                failed += 1
                results.append({"name": name, "status": "fail", "error": error})
                continue

            post_count = len(doc.get('post_list', []))
            print(f"  [OK] {name} | 帖子:{post_count} | 👍{doc['thumbs_up']} | 💬{doc['reply']} | 粉丝:{doc.get('follower_count','?')} ({elapsed:.1f}s)")

            # POST到API
            print(f"  推送到API...")
            status, resp = api_post("http://127.0.0.1:5000/instagram/count", doc)
            time.sleep(2)
            print(f"  [API] {status} {resp[:200]}")
            success += 1
            results.append({"name": name, "status": "ok", "posts": post_count, "likes": doc['thumbs_up'], "comments": doc['reply']})

        except Exception as e:
            elapsed = time.time() - start_time
            print(f"  [ERROR] {name}: {e} ({elapsed:.1f}s)")
            failed += 1
            results.append({"name": name, "status": "error", "error": str(e)})

        # KOL之间间隔
        if i < len(kol_list) - 1:
            print(f"  等待5秒...")
            time.sleep(5)

    ws.close()

    # 打印汇总
    print(f"\n{'='*60}")
    print(f"  汇总报告")
    print(f"{'='*60}")
    for r in results:
        if r['status'] == 'ok':
            print(f"  [OK] {r['name']:20s} | 帖子:{r['posts']:3d} | 👍{r['likes']:8d} | 💬{r['comments']:6d}")
        else:
            print(f"  [FAIL] {r['name']:20s} | {r.get('error','')}")
    print(f"{'='*60}")
    print(f"  成功: {success} | 失败: {failed} | 总计: {len(kol_list)}")
    print(f"{'='*60}")

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\n[FATAL] {e}", flush=True)
        import traceback
        traceback.print_exc()
