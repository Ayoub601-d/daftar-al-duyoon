import admin from "firebase-admin";
import crypto from "crypto";

export const httpError = (status, message) => Object.assign(new Error(message), { status });

export function getAdmin() {
  if (!admin.apps.length) {
    const svc = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (svc) {
      admin.initializeApp({ credential: admin.credential.cert(JSON.parse(svc)) });
    } else if (process.env.FIREBASE_PRIVATE_KEY) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
        }),
      });
    } else {
      admin.initializeApp();
    }
  }
  return admin;
}

export function cors(req, res, methods = "POST, OPTIONS") {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", methods);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") { res.status(200).end(); return true; }
  return false;
}

// يغلّف كل نقطة نهاية: CORS + POST فقط + معالجة الأخطاء
export function route(fn) {
  return async (req, res) => {
    if (cors(req, res)) return;
    if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
    try {
      await fn(req, res);
    } catch (e) {
      console.error(e);
      res.status(e.status || 500).json({ ok: false, error: e.status ? e.message : "حدث خطأ في السيرفر" });
    }
  };
}

export async function authUser(req) {
  const m = (req.headers.authorization || "").match(/^Bearer (.+)$/);
  if (!m) throw httpError(401, "سجّل الدخول أولاً");
  try {
    return await getAdmin().auth().verifyIdToken(m[1]);
  } catch (_) {
    throw httpError(401, "انتهت جلسة الدخول، سجّل دخولك مرة أخرى");
  }
}

/* ---------- توقيع الرموز (HMAC) ---------- */
function secret() {
  const s = process.env.OTP_SECRET || process.env.RESET_TOKEN_SECRET || process.env.RESEND_API_KEY;
  if (!s) throw httpError(500, "إعدادات السيرفر ناقصة (OTP_SECRET)");
  return s;
}
const hmac = (data) => crypto.createHmac("sha256", secret()).update(data).digest("base64url");
const safeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function signToken(payload) {
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${p}.${hmac(p)}`;
}
export function readToken(token) {
  if (!token || !String(token).includes(".")) return null;
  const [p, sig] = String(token).split(".");
  if (!p || !sig || !safeEq(sig, hmac(p))) return null;
  try {
    const obj = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
    return obj && obj.exp && Date.now() <= Number(obj.exp) ? obj : null;
  } catch (_) { return null; }
}

// رمز التحقق (6 أرقام) لا يُخزَّن ولا يُرسل للعميل: التوكن يحمل بصمة HMAC له فقط
export const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");
const otpMac = (uid, email, purpose, exp, code) => hmac(`otp|${uid}|${email}|${purpose}|${exp}|${code}`);

export function makeOtp(uid, email, purpose) {
  const code = newCode();
  const exp = Date.now() + 10 * 60 * 1000;
  const token = signToken({ uid, email, purpose, exp, mac: otpMac(uid, email, purpose, exp, code) });
  return { code, token };
}
export function checkOtp({ token, code, uid, purpose }) {
  const t = readToken(token);
  if (!t || t.purpose !== purpose || t.uid !== uid || !t.mac) return null;
  const mac = otpMac(uid, t.email, purpose, t.exp, String(code || "").trim());
  return safeEq(mac, t.mac) ? t.email : null;
}

/* ---------- البريد (Resend) ---------- */
export async function sendMail({ to, subject, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw httpError(500, "إعدادات إرسال البريد غير مكتملة");
  const raw = String(process.env.OTP_FROM_EMAIL || "").trim();
  const from = raw.includes("@") ? raw : "Daftar Al-Duyoon <noreply@daftarapp.sbs>";
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html }),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    console.error("resend:", d);
    throw httpError(502, "تعذر إرسال البريد الإلكتروني الآن");
  }
}

export const mailBox = (inner) =>
  `<div dir="rtl" style="font-family:Arial,sans-serif;line-height:1.7;color:#10242A;padding:20px"><h2 style="margin:0 0 10px;color:#0E6B5C">دفتر الديون</h2>${inner}</div>`;

export const maskEmail = (e) => String(e || "").replace(/^(.).*(@.*)$/, "$1***$2");

export function normPhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("07") && d.length === 11) d = "964" + d.slice(1);
  else if (d.startsWith("7") && d.length === 10) d = "964" + d;
  return d;
}
export function toAuthEmail(contact) {
  const c = String(contact || "").trim();
  if (c.includes("@")) return c.toLowerCase();
  const p = normPhone(c);
  return p.length >= 12 ? `${p}@phone.daftar.local` : "";
}
export const isFakeEmail = (e) => String(e || "").endsWith("@phone.daftar.local");
export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
