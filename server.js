// Playwright HTTP 服务 v2 —— 带 stealth 反检测
import express from 'express';
import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';

chromium.use(StealthPlugin());

const app = express();
app.use(express.json({ limit: '10mb' }));

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || 'change-me-please';
const PROXY_SERVER = process.env.PROXY_SERVER;

let browser;

async function getBrowser() {
  if (!browser || !browser.isConnected()) {
    const launchOptions = {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
      ],
    };
    if (PROXY_SERVER) {
      launchOptions.proxy = { server: PROXY_SERVER };
    }
    browser = await chromium.launch(launchOptions);
  }
  return browser;
}

function auth(req, res, next) {
  if (req.headers['x-api-key'] !== API_KEY) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
}

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.post('/scrape', auth, async (req, res) => {
  const {
    url,
    selector,
    waitFor,
    screenshot = false,
    extractText = true,
    extractCookies = false,
    waitForCloudflare = true,
    timeout = 60000,
    extraHeaders,
  } = req.body;

  if (!url) return res.status(400).json({ error: 'url is required' });

  let context, page;
  try {
    const b = await getBrowser();
    context = await b.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      extraHTTPHeaders: extraHeaders || {},
    });
    page = await context.newPage();

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout });

    if (waitForCloudflare) {
      try {
        const title = await page.title();
        if (
          title.includes('Just a moment') ||
          title.includes('请稍候') ||
          title.includes('Attention')
        ) {
          console.log('Cloudflare challenge detected, waiting...');
          await page
            .waitForFunction(
              () => !document.title.includes('Just a moment') &&
                    !document.title.includes('请稍候'),
              { timeout: 30000 }
            )
            .catch(() => console.log('CF wait timed out'));
        }
      } catch (e) {
        console.log('CF check error:', e.message);
      }
    }

    if (waitFor) {
      await page.waitForSelector(waitFor, { timeout });
    }

    const result = { url: page.url(), title: await page.title() };

    if (extractText) {
      if (selector) {
        result.text = await page.$$eval(selector, els =>
          els.map(e => e.innerText.trim())
        );
        result.html = await page.$$eval(selector, els =>
          els.map(e => e.outerHTML)
        );
      } else {
        result.text = await page.evaluate(() => document.body.innerText);
        result.html = await page.content();
      }
    }

    if (extractCookies) {
      result.cookies = await context.cookies();
      result.cookieHeader = result.cookies
        .map(c => `${c.name}=${c.value}`)
        .join('; ');
    }

    if (screenshot) {
      const buf = await page.screenshot({ fullPage: true, type: 'png' });
      result.screenshot = buf.toString('base64');
    }

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('scrape error:', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
  }
});

app.post('/run', auth, async (req, res) => {
  const { url, script, timeout = 60000 } = req.body;
  if (!url || !script) return res.status(400).json({ error: 'url and script required' });

  let context, page;
  try {
    const b = await getBrowser();
    context = await b.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1920, height: 1080 },
    });
    page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout });

    const fn = new Function('page', 'context', `return (async () => { ${script} })()`);
    const data = await fn(page, context);

    res.json({ success: true, data });
  } catch (err) {
    console.error('run error:', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
  }
});

process.on('SIGTERM', async () => {
  if (browser) await browser.close();
  process.exit(0);
});

app.listen(PORT, () => console.log(`Playwright stealth service on :${PORT}`));
