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
auth.languageCode = localStorage.getItem("df_lang") || "ar";

let dbInstance;
try {
  dbInstance = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (_) {
  dbInstance = initializeFirestore(app);
}
export const db = dbInstance;

export const ADMIN_WA = "9647700040083";
export const ADMIN_PASSCODE = "Ayoub@Alkhafaji.1994";
export const DELETE_SHOP_API = "https://daftar-webhook.vercel.app/api/delete-shop";
export const INVITE_STAFF_API = "https://daftar-webhook.vercel.app/api/invite-staff";
export const SEND_OTP_API = "https://daftar-webhook.vercel.app/api/send-otp";
export const SEND_RESET_API = "https://daftar-webhook.vercel.app/api/send-reset";
export const RESET_PASSWORD_API = "https://daftar-webhook.vercel.app/api/reset-password";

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
