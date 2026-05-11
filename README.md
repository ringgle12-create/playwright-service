# Playwright Service for n8n

一个轻量 HTTP 服务,把 Playwright 包成 REST API 给 n8n(或任何能发 HTTP 请求的工具)调用。

## 快速开始

```bash
# 1. 改一下 API_KEY
echo "API_KEY=your-secret-key-here" > .env

# 2. 起来
docker compose up -d

# 3. 看日志确认没问题
docker compose logs -f playwright
```

n8n 跑在 http://localhost:5678,Playwright 服务在容器网络内通过 `http://playwright:3000` 访问。

## 接口

### POST /scrape — 通用抓取

```json
{
  "url": "https://example.com",
  "selector": "h1",           // 可选,只抓这个选择器
  "waitFor": ".loaded",       // 可选,等这个元素出现再抓
  "screenshot": false,        // 是否返回 base64 截图
  "extractText": true,
  "userAgent": "...",         // 可选,自定义 UA
  "timeout": 30000
}
```

返回:
```json
{
  "success": true,
  "data": {
    "url": "...",
    "title": "...",
    "text": "..." 或 ["...", "..."],
    "html": "...",
    "screenshot": "base64..."
  }
}
```

### POST /run — 自定义脚本(进阶)

```json
{
  "url": "https://example.com",
  "script": "await page.click('button'); return await page.title();"
}
```

`script` 是 async 函数体,可以用 `page` 变量,`return` 的值会返回给调用方。

⚠️ 这个接口能执行任意代码,只在内网用,API_KEY 千万别泄露。

## 在 n8n 里怎么用

加一个 **HTTP Request** 节点:

- Method: `POST`
- URL: `http://playwright:3000/scrape`
- Authentication: 不用
- Headers: 加一行 `x-api-key` = 你的 key
- Body Content Type: `JSON`
- Body:
  ```json
  {
    "url": "{{ $json.target_url }}",
    "selector": "h1, p"
  }
  ```

后续节点可以用 `{{ $json.data.text }}` 拿到抓到的文本。
