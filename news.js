import { cors } from "./_lib/common.js";

// أخبار العراق: عناوين + المصدر + الرابط فقط (بدون نسخ محتوى المقالات)
const gnews = (q) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:3d")}&hl=ar&gl=IQ&ceid=IQ:ar`;

let FEEDS = {
  market: [gnews("سعر الدولار العراق OR الصيرفة العراق OR سوق العراق للأوراق المالية")],
  gov: [gnews("مجلس الوزراء العراقي قرار OR البنك المركزي العراقي تعليمات")],
  economy: [gnews("الاقتصاد العراقي تجار OR كمارك العراق")],
};
// يمكن تغيير المصادر من Vercel بمتغير NEWS_FEEDS (JSON بنفس الشكل)
try { if (process.env.NEWS_FEEDS) FEEDS = JSON.parse(process.env.NEWS_FEEDS); } catch (_) {}

const decode = (s) =>
  String(s || "")
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]+>/g, "").trim();
const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1].trim()) : "";
};

export function parseRss(xml) {
  return (String(xml).match(/<item>[\s\S]*?<\/item>/g) || []).map((b) => {
    let title = tag(b, "title");
    const source = tag(b, "source");
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return { title, source, link: tag(b, "link"), ts: Date.parse(tag(b, "pubDate")) || 0 };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link));
}

async function load(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": "DaftarNews/1.0" } });
    return r.ok ? parseRss(await r.text()) : [];
  } catch (_) { return []; } finally { clearTimeout(t); }
}

export default async function handler(req, res) {
  if (cors(req, res, "GET, OPTIONS")) return;
  const cat = String(req.query.cat || "all");
  const urls = cat === "all" ? Object.values(FEEDS).flat() : FEEDS[cat] || [];
  const seen = new Set();
  const items = (await Promise.all(urls.map(load))).flat()
    .sort((a, b) => b.ts - a.ts)
    .filter((i) => (seen.has(i.title) ? false : seen.add(i.title)))
    .slice(0, 30);
  if (items.length) res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=600");
  res.status(200).json({ ok: true, cat, items });
}
