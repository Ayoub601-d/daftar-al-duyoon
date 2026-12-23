import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyAbRuZeqkG9BMcQHENjk3RlgIf5mOpiEic",
  authDomain: "auoob-4364f.firebaseapp.com",
  projectId: "auoob-4364f",
  storageBucket: "auoob-4364f.appspot.com",
  messagingSenderId: "116147586102",
  appId: "1:116147586102:web:ab778e1f2f6247040d8497"
};

export const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = (() => {
  const v = localStorage.getItem("df_lang");
  if (v === "ar" || v === "ku" || v === "en") return v;
  const n = String((navigator.languages && navigator.languages[0]) || navigator.language || "ar").toLowerCase();
  return n.startsWith("en") ? "en" : n.startsWith("ku") || n.startsWith("ckb") ? "ckb" : "ar";
})();

let dbInstance;
try {
  dbInstance = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (_) {
  dbInstance = initializeFirestore(app);
}
export const db = dbInstance;

// رابط نسخة الويب الحقيقي (يُستخدم لروابط كشف الحساب والإحالة، لأن عنوان التطبيق داخل الأندرويد يكون localhost)
export const PUBLIC_BASE = "https://www.daftarapp.sbs/";
export const IS_NATIVE = (() => { try { return window.Capacitor?.isNativePlatform?.() === true; } catch (_) { return false; } })();
export const cap = (name) => { try { return window.Capacitor?.Plugins?.[name] || null; } catch (_) { return null; } };

// معرّف النشاط: DF + 6 رموز (بدون الرموز المتشابهة 0/O و1/I)
export function genDfCode() {
  // DF + 6 أرقام (يُعرض: DF 123-456)
  const r = crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
  return "DF" + String(r);
}
export const fmtDf = (c) => (/^DF\d{6}$/.test(c || "") ? `DF ${c.slice(2, 5)}-${c.slice(5)}` : c || "—");

export const ADMIN_WA = "9647700040083";
export const DELETE_SHOP_API = "https://daftar-webhook.vercel.app/api/delete-shop";
export const INVITE_STAFF_API = "https://daftar-webhook.vercel.app/api/invite-staff";
export const SEND_OTP_API = "https://daftar-webhook.vercel.app/api/send-otp";
export const SEND_RESET_API = "https://daftar-webhook.vercel.app/api/send-reset";
export const RESET_PASSWORD_API = "https://daftar-webhook.vercel.app/api/reset-password";

export const VERIFY_EMAIL_API = "https://daftar-webhook.vercel.app/api/verify-email";
export const INHERIT_API = "https://daftar-webhook.vercel.app/api/inherit-shop";
export const FX_API = "https://daftar-webhook.vercel.app/api/fx-notify";
export const NEWS_API = "https://daftar-webhook.vercel.app/api/news";
export const RATE_API = "https://daftar-webhook.vercel.app/api/rate";
export const STATEMENT_API = "https://daftar-webhook.vercel.app/api/statement";
// رابط تحميل التطبيق من Google Play (ضعه بعد النشر). إذا تُرك فارغاً يفتح زر التحميل نسخة الويب
export const APP_STORE_URL = "";

export async function apiPost(url, body, user) {
  const headers = { "Content-Type": "application/json" };
  if (user) headers.Authorization = "Bearer " + (await user.getIdToken());
  const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body || {}) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false) throw new Error(data.error || "تعذر تنفيذ الطلب");
  return data;
}
export const hasRealEmail = (user) => !!user?.email && !user.email.endsWith("@phone.daftar.local");

export const PAY = [
  ["زين كاش", "+9647700040083"],
  ["سوبر كي", "7118455562"]
];

export const PLANS = [
  { id: "starter", price: 5000, labelAr: "5,000 د.ع / شهر — تشغيل + تنبيه واتساب يدوي", labelKu: "5,000 د.ع / مانگ — کارپێکردن + ئاگادارکردنەوەی واتساپ بە دەست", labelEn: "5,000 IQD / mo — App + Manual WhatsApp" },
  { id: "growth", price: 7500, labelAr: "7,500 د.ع / شهر — تذكير واتساب شهري تلقائي + مزايا إضافية", labelKu: "7,500 د.ع / مانگ — بیرخستنەوەی مانگانەی خۆکار + تایبەتمەندی زیاتر", labelEn: "7,500 IQD / mo — Monthly Auto WhatsApp + Extra Features" },
  { id: "pro", price: 10000, labelAr: "10,000 د.ع / شهر — 3 تذكيرات واتساب شهرياً + كامل المزايا", labelKu: "10,000 د.ع / مانگ — ٣ بیرخستنەوەی مانگانە + هەموو تایبەتمەندییەکان", labelEn: "10,000 IQD / mo — 3 Monthly WhatsApp + Full Features" }
];

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const fmt = (n) => Number(n || 0).toLocaleString("en-US");
export const pad = (n) => String(n).padStart(2, "0");

export function normPhone(raw) {
  let d = (raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("07") && d.length === 11) d = "964" + d.slice(1);
  else if (d.startsWith("7") && d.length === 10) d = "964" + d;
  return d;
}
export function toE164Phone(raw) {
  const d = normPhone(raw);
  return d.length >= 10 ? "+" + d : "";
}
export function authEmail(id) {
  id = (id || "").trim();
  if (id.includes("@")) return id.toLowerCase();
  const d = normPhone(id);
  return d.length >= 12 ? d + "@phone.daftar.local" : "";
}
export function toDate(v) {
  if (!v) return null;
  if (v.toDate) return v.toDate();
  if (v.seconds) return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d) ? null : d;
}
