import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithCredential,
  PhoneAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  getAuth
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  serverTimestamp,
  writeBatch,
  increment,
  getDocs,
  limit
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  firebaseConfig,
  auth,
  db,
  $,
  esc,
  fmt,
  normPhone,
  authEmail,
  toE164Phone,
  toDate,
  ADMIN_WA,
  PAY,
  PLANS,
  PUBLIC_BASE,
  IS_NATIVE,
  cap,
  genDfCode,
  fmtDf,
  apiPost,
  hasRealEmail,
  SEND_OTP_API,
  SEND_RESET_API,
  RESET_PASSWORD_API,
  VERIFY_EMAIL_API,
  NEWS_API
} from "./firebase-config.js?v=12";
import { initLang } from "./i18n.js?v=3";

/* ================= الحالة العامة ================= */
let state = {
  user: null,
  profile: null,
  role: "owner",
  shopId: null,
  customers: [],
  transactions: [],
  staff: [],
  activeCustId: null,
  tab: "home",
  unsubCust: null,
  unsubTx: null,
  unsubStaff: null,
  unsubExp: null,
  tier: "starter",
  perms: {},
  staffName: "",
  expenses: [],
  alerts: [],
  payroll: [],
  unsubAlerts: null,
  unsubPayroll: null
};
let alertsReady = false;

let deferredInstallPrompt = null;
let bioUnlocked = false;

/* ================= أدوات الواجهة والتنبيهات ================= */
function toast(msg, type = "ok") {
  let el = $("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

function setBtnLoading(btn, loading, origText = "") {
  if (!btn) return;
  if (loading) {
    btn.dataset.orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="btn-spinner"></span><span>جاري التحميل...</span>`;
  } else {
    btn.disabled = false;
    btn.innerHTML = origText || btn.dataset.orig || btn.innerHTML;
  }
}

async function withBusy(btn, fn) {
  if (btn?.disabled) return;
  setBtnLoading(btn, true);
  try { return await fn(); } finally { setBtnLoading(btn, false); }
}

function customerStatementUrl(custId) {
  return `${PUBLIC_BASE}statement.html?s=${encodeURIComponent(state.shopId)}&c=${encodeURIComponent(custId)}`;
}

async function openExternal(url) {
  if (!url) return toast("الرابط غير متوفر", "err");
  if (IS_NATIVE) {
    const Browser = cap("Browser");
    if (Browser && typeof Browser.open === "function") {
      try {
        await Browser.open({ url });
        return;
      } catch (_) {}
    }
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  window.open(url, "_blank");
}

/* ================= المبالغ بفواصل ================= */
const toLatin = (s) => String(s ?? "")
  .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
  .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴٥٦٧٨٩".indexOf(d));
function parseMoney(v) { return Number(toLatin(v).replace(/[^\d]/g, "")) || 0; }
function bindMoney(id) {
  const el = $(id);
  if (!el || el.dataset.money) return;
  el.dataset.money = "1";
  el.addEventListener("input", () => {
    const d = toLatin(el.value).replace(/[^\d]/g, "");
    el.value = d ? Number(d).toLocaleString("en-US") : "";
  });
}
const showMoney = (n) => (Number(n) > 0 ? Number(n).toLocaleString("en-US") : "");

/* ---------- العملات: الدينار (balance) والدولار (balanceUsd) ---------- */
function parseUsd(v) {
  const t = toLatin(v).replace(/[^\d.]/g, "");
  const i = t.indexOf(".");
  const clean = i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, "");
  return Math.round((Number(clean) || 0) * 100) / 100;
}
const fmtUsd = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const money = (n, cur) => (cur === "USD" ? `${fmtUsd(n)} $` : `${fmt(n)} د.ع`);
const near0 = (n) => Math.abs(Number(n || 0)) < 0.005;
function debtSummary(iqd, usd) {
  const parts = [];
  if (!near0(iqd)) parts.push(money(iqd, "IQD"));
  if (!near0(usd)) parts.push(money(usd, "USD"));
  return parts.length ? parts.join(" + ") : money(0, "IQD");
}
function setTxCur(cur) {
  state.txCur = cur === "USD" ? "USD" : "IQD";
  document.querySelectorAll("#tx-cur button").forEach((b) => b.classList.toggle("on", b.dataset.cur === state.txCur));
  const el = $("tx-amount");
  if (el) { el.value = ""; el.setAttribute("inputmode", state.txCur === "USD" ? "decimal" : "numeric"); }
}
function bindTxAmount() {
  const el = $("tx-amount");
  if (!el || el.dataset.money) return;
  el.dataset.money = "1";
  el.addEventListener("input", () => {
    if (state.txCur === "USD") {
      const t = toLatin(el.value).replace(/[^\d.]/g, "");
      const i = t.indexOf(".");
      const intPart = (i < 0 ? t : t.slice(0, i)).replace(/^0+(?=\d)/, "");
      const dec = i < 0 ? null : t.slice(i + 1).replace(/\./g, "").slice(0, 2);
      el.value = (intPart ? Number(intPart).toLocaleString("en-US") : (dec !== null ? "0" : "")) + (dec !== null ? "." + dec : "");
    } else {
      const d = toLatin(el.value).replace(/[^\d]/g, "");
      el.value = d ? Number(d).toLocaleString("en-US") : "";
    }
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("#tx-cur button");
  if (b) setTxCur(b.dataset.cur);
});

async function localNotify(title, body) {
  const LN = cap("LocalNotifications");
  if (!IS_NATIVE || !LN || localStorage.getItem("df_notif") !== "1") return;
  try {
    await LN.schedule({ notifications: [{ id: Math.floor(Math.random() * 1e8) + 10000, title, body, schedule: { at: new Date(Date.now() + 800) } }] });
  } catch (_) {}
}

/* ================= الباقات والصلاحيات ================= */
const TIER_RANK = { starter: 1, growth: 2, pro: 3 };
const TIER_NAMES = { starter: "الاقتصادية", growth: "بلاس", pro: "الشاملة" };
const TIER_MAX_STAFF = { starter: 1, growth: 2, pro: Infinity };
function nextStaffSlot(existingStaff) {
  const used = new Set(existingStaff.map((m) => m.id));
  let i = 1;
  while (used.has(`s${i}`)) i++;
  return `s${i}`;
}
const ROLE_NAMES = { worker: "عامل", accountant: "محاسب" };
const DEFAULT_PERMS = {
  worker: { addCustomer: true, addTx: true, expenses: false, delCustomer: false },
  accountant: { addCustomer: true, addTx: true, expenses: true, delCustomer: false }
};
const calcTier = (p) => (!p ? "starter" : p.plan === "trial" ? "starter" : TIER_RANK[p.tier] ? p.tier : "starter");
const hasTier = (min) => TIER_RANK[state.tier] >= TIER_RANK[min];
const canDo = (perm) => state.role === "owner" || !!state.perms?.[perm];

function applyAccess() {
  const b = document.body;
  ["starter", "growth", "pro"].forEach((t) => b.classList.toggle("tier-" + t, state.tier === t));
  b.classList.toggle("is-owner", state.role === "owner");
  b.classList.toggle("perm-addcust", canDo("addCustomer"));
  b.classList.toggle("perm-addtx", canDo("addTx"));
  b.classList.toggle("perm-delcust", canDo("delCustomer"));
  b.classList.toggle("perm-exp", canDo("expenses") && hasTier("growth"));
  const pn = $("plan-name");
  if (pn) pn.textContent = TIER_NAMES[state.tier] + (state.profile?.plan === "trial" ? " (تجربة)" : "");
}

/* ================= نظام المظهر ================= */
const THEME_LABELS = {
  auto: "تلقائي (حسب الجهاز)",
  light: "نهاري",
  dark: "داكن"
};

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.setAttribute("data-theme", theme);
  } else {
    root.removeAttribute("data-theme");
    theme = "auto";
  }
  localStorage.setItem("df_theme", theme);
  const label = $("theme-label");
  if (label) label.textContent = THEME_LABELS[theme];
  document.querySelectorAll("[data-theme-set]").forEach((b) => b.classList.toggle("on", b.dataset.themeSet === theme));
}

function initTheme() {
  applyTheme(localStorage.getItem("df_theme") || "auto");
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-theme-set]");
    if (b) applyTheme(b.dataset.themeSet);
  });
}

/* ================= سعر الصرف، الأخبار، التذكير، التقييمات ================= */
function reminderText(c) {
  const link = customerStatementUrl(c.id);
  return `السلام عليكم ${c.name}،\nتحية طيبة من ${state.profile?.shopName || "النشاط"}.\nمجموع الذمة الحالية المسجلة لدينا هو: ${debtSummary(c.balance, c.balanceUsd)}.\nلمشاهدة كشف الحساب الكامل:\n${link}\nشكراً لتعاملكم معنا.`;
}

let unsubFx = null;
const nf = (n) => (n ? Number(n).toLocaleString("en-US") : "—");
const setFx = (k, v) => document.querySelectorAll(`[data-fx="${k}"]`).forEach((el) => { el.textContent = v; });

function startLive() {
  unsubFx?.();
  unsubFx = onSnapshot(doc(db, "appConfig", "fx"), (snap) => {
    const d = snap.data();
    if (!d) return;
    setFx("official", nf(d.official));
    setFx("sell", nf(d.sell));
    setFx("buy", nf(d.buy));
    const t = toDate(d.updatedAt);
    if (t) {
      setFx("time", `${t.getHours()}:${String(t.getMinutes()).padStart(2, "0")}`);
      setFx("date", `${t.getDate()}/${t.getMonth() + 1}/${t.getFullYear()}`);
    }
    if (snap.metadata.fromCache) return;
    const seen = Number(localStorage.getItem("df_fx_rev") || 0);
    if (seen && d.rev > seen) toast(`تغيّر سعر الدولار: ${nf(d.sell)} لكل 100$`);
    localStorage.setItem("df_fx_rev", String(d.rev || 0));
  }, (err) => console.warn("fx:", err));
  if (state.role === "owner") loadRatings();
  if (localStorage.getItem("df_notif") === "1") initPush();
}

let pushReady = false;
async function initPush() {
  const PN = cap("PushNotifications");
  if (!IS_NATIVE || !PN || pushReady || !state.user) return;
  pushReady = true;
  try {
    await PN.addListener("registration", (t) =>
      setDoc(doc(db, "deviceTokens", t.value), { uid: state.user.uid, updatedAt: serverTimestamp() })
        .catch((e) => console.warn("token:", e)));
    const r = await PN.requestPermissions();
    if (r?.receive === "granted") await PN.register();
  } catch (e) { pushReady = false; console.warn("push:", e); }
}

/* ---------- الأخبار ---------- */
const newsCache = {};
let newsCat = "all";
async function loadNews() {
  const box = $("news-list");
  if (!box) return;
  const cat = newsCat;
  const hit = newsCache[cat];
  if (hit && Date.now() - hit.at < 600000) return renderNews(hit.items);
  box.innerHTML = '<div class="empty">جاري تحميل الأخبار...</div>';
  try {
    const r = await fetch(`${NEWS_API}?cat=${encodeURIComponent(cat)}`);
    const d = await r.json();
    if (!r.ok || !d.items?.length) throw new Error("empty");
    newsCache[cat] = { at: Date.now(), items: d.items };
    if (cat === newsCat) renderNews(d.items);
  } catch (_) {
    if (cat === newsCat) box.innerHTML = '<div class="empty">الأخبار غير متاحة حالياً، حاول لاحقاً</div>';
  }
}
function renderNews(items) {
  $("news-list").innerHTML = items.map((i) => {
    const d = i.ts ? new Date(i.ts) : null;
    return `<a class="news-item" href="${esc(i.link)}" target="_blank" rel="noopener" data-no-i18n>
      <b>${esc(i.title)}</b><small>${esc(i.source || "")}${d ? ` • ${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` : ""}</small></a>`;
  }).join("");
}

/* ---------- تذكير المدينين ---------- */
const REM_LIMIT = { starter: 0, growth: 1, pro: 3 };
const monthKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const debtors = () => state.customers.filter((c) => Number(c.balance || 0) > 0 || Number(c.balanceUsd || 0) > 0.005);
const remUsed = () => Number(state.profile?.reminderRuns?.[monthKey()] || 0);
const remKey = () => `df_rem_${state.shopId}_${monthKey()}_${remUsed()}`;
const remSent = () => { try { return JSON.parse(localStorage.getItem(remKey()) || "[]"); } catch (_) { return []; } };

function renderReminders() {
  const max = REM_LIMIT[state.tier] || 0, used = remUsed();
  $("rem-quota").textContent = `المتبقي هذا الشهر: ${Math.max(0, max - used)} من ${max}`;
  $("btn-rem-start").disabled = used >= max;
  const box = $("rem-list");
  if (!used) { box.innerHTML = `<div class="empty">عدد المدينين: ${debtors().length}</div>`; return; }
  const sent = remSent();
  box.innerHTML = debtors().map((c) => `
    <div class="row"><div><span data-no-i18n>${esc(c.name)}</span><small style="display:block">${debtSummary(c.balance, c.balanceUsd)}</small></div>
    <button type="button" class="btn sm ${sent.includes(c.id) ? "ghost" : "primary"}" data-rem="${esc(c.id)}" ${c.phone ? "" : "disabled"}>${!c.phone ? "بدون رقم" : sent.includes(c.id) ? "تم الإرسال ✓" : "إرسال"}</button></div>`).join("")
    || '<div class="empty">لا يوجد مدينون</div>';
}
async function startReminderRun() {
  const max = REM_LIMIT[state.tier] || 0;
  if (remUsed() >= max) return toast("استهلكت جولات التذكير لهذا الشهر", "err");
  if (!debtors().length) return toast("لا يوجد مدينون");
  if (!navigator.onLine) return toast("تأكد من اتصال الإنترنت", "err");
  if (!confirm("بدء جولة تذكير جديدة؟ تُحسب من حصة هذا الشهر")) return;
  try {
    await updateDoc(doc(db, "shops", state.shopId), { [`reminderRuns.${monthKey()}`]: increment(1) });
    const runs = { ...(state.profile.reminderRuns || {}) };
    if (remUsed() === Number(runs[monthKey()] || 0)) runs[monthKey()] = remUsed() + 1;
    state.profile = { ...state.profile, reminderRuns: runs };
    renderReminders();
  } catch (e) { console.error(e); toast("تعذر تنفيذ العملية", "err"); }
}
async function scheduleReminderDay(day) {
  localStorage.setItem("df_rem_day", String(day));
  const LN = cap("LocalNotifications");
  if (!IS_NATIVE || !LN) return;
  try {
    await LN.cancel({ notifications: [{ id: 9100 }] });
    if (!day) return;
    const r = await LN.requestPermissions();
    if (r?.display !== "granted") return toast("لازم تسمح بالإشعارات من إعدادات الجهاز", "err");
    await LN.schedule({ notifications: [{ id: 9100, title: "دفتر الديون", body: "اليوم موعد تذكير المدينين", schedule: { on: { day, hour: 10, minute: 0 }, allowWhileIdle: true } }] });
    toast("تم ضبط إشعار التذكير");
  } catch (e) { console.warn("reminder:", e); }
}

/* ---------- تقييمات الزبائن ---------- */
const stars = (n) => "★".repeat(n) + "☆".repeat(5 - n);
async function loadRatings() {
  try {
    const snap = await getDocs(query(collection(db, "shops", state.shopId, "ratings"), orderBy("updatedAt", "desc"), limit(100)));
    const list = snap.docs.map((d) => d.data());
    if (!list.length) return;
    const avg = list.reduce((a, r) => a + Number(r.stars || 0), 0) / list.length;
    $("ratings-summary").textContent = `★ ${avg.toFixed(1)} (${list.length})`;
    $("ratings-list").innerHTML = list.map((r) => `
      <div class="rating-item" data-no-i18n><div><b>${esc(r.customerName)}</b><span class="stars">${stars(Math.min(5, Math.max(1, Number(r.stars) || 1)))}</span></div>
      ${r.comment ? `<p>${esc(r.comment)}</p>` : ""}</div>`).join("");
  } catch (e) { console.warn("ratings:", e); }
}

function initExtras() {
  $("nav-news")?.addEventListener("click", () => showTab("news"));
  $("news-chips")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    newsCat = b.dataset.cat;
    document.querySelectorAll("#news-chips button").forEach((x) => x.classList.toggle("on", x === b));
    loadNews();
  });
  const day = $("rem-day");
  if (day) {
    for (let i = 1; i <= 28; i++) day.add(new Option(String(i), String(i)));
    day.value = localStorage.getItem("df_rem_day") || "0";
    day.addEventListener("change", () => scheduleReminderDay(Number(day.value)));
  }
  $("btn-open-rem")?.addEventListener("click", () => { renderReminders(); $("sheet-rem").classList.remove("hidden"); });
  $("btn-rem-start")?.addEventListener("click", startReminderRun);
  $("rem-list")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rem]");
    const c = b && state.customers.find((x) => x.id === b.dataset.rem);
    if (!c) return;
    openExternal(`https://wa.me/${normPhone(c.phone)}?text=${encodeURIComponent(reminderText(c))}`);
    localStorage.setItem(remKey(), JSON.stringify([...new Set([...remSent(), c.id])]));
    renderReminders();
  });
  $("btn-open-ratings")?.addEventListener("click", () => { loadRatings(); $("sheet-ratings").classList.remove("hidden"); });
  $("btn-toggle-notif")?.addEventListener("click", () => setTimeout(() => { if (localStorage.getItem("df_notif") === "1") initPush(); }, 1500));
}

/* ================= واجهة الإعدادات الجديدة ================= */
function initSettingsUI() {
  const openSheet = (id) => $(id)?.classList.remove("hidden");
  const closeSheet = (id) => $(id)?.classList.add("hidden");
  $("btn-open-theme")?.addEventListener("click", () => openSheet("sheet-theme"));
  $("btn-open-heir")?.addEventListener("click", () => openSheet("sheet-heir"));
  document.addEventListener("click", (e) => {
    const c = e.target.closest("[data-close-sheet]");
    if (c) return closeSheet(c.dataset.closeSheet);
    if (e.target.closest("[data-theme-set]")) return setTimeout(() => closeSheet("sheet-theme"), 180);
    for (const id of ["sheet-theme", "sheet-heir", "sheet-rem", "sheet-ratings"]) if (e.target === $(id)) closeSheet(id);
  });
  $("set-search")?.addEventListener("input", (e) => {
    const q = (e.target.value || "").trim().toLowerCase();
    document.querySelectorAll("#sec-set .set-group").forEach((g) => {
      let any = false;
      g.querySelectorAll(".set-row").forEach((r) => {
        const hit = !q || r.textContent.toLowerCase().includes(q);
        r.classList.toggle("hidden-by-search", !hit);
        any = any || hit;
      });
      g.classList.toggle("hidden-by-search", !any);
    });
  });
  const sp = $("sub-pill"), sd = $("set-plan-days");
  if (sp && sd) {
    const sync = () => { sd.textContent = sp.textContent; sd.className = "pill " + [...sp.classList].filter((c) => c !== "pill").join(" "); };
    new MutationObserver(sync).observe(sp, { childList: true, characterData: true, subtree: true, attributes: true });
    sync();
  }
  const auto = (id, fire) => $(id)?.addEventListener("input", (e) => {
    const v = toLatin(e.target.value).replace(/\D/g, "");
    if (v.length === 6) setTimeout(fire, 120);
  });
  auto("h-code", () => $("form-heir")?.requestSubmit?.());
  document.querySelectorAll(".otp-digit").forEach((d) => d.addEventListener("input", () => {
    const all = [...document.querySelectorAll(".otp-digit")];
    if (all.every((x) => x.value)) setTimeout(() => $("btn-ph-verify")?.click(), 150);
  }));
  document.querySelectorAll(".otp-pop").forEach((box) => {
    if (box.querySelector(".otp-x")) return;
    const x = document.createElement("button");
    x.type = "button"; x.className = "otp-x"; x.setAttribute("aria-label", "إغلاق"); x.textContent = "×";
    x.addEventListener("click", () => box.classList.add("hidden"));
    box.prepend(x);
  });
}

/* ================= مفتاح الواتساب التلقائي ================= */
function updateWaAutoUI() {
  const on = localStorage.getItem("df_wa_auto") === "1";
  const st = $("wa-auto-status");
  const btn = $("btn-toggle-wa-auto");
  if (st) st.textContent = on ? "مفعّل (تفتح رسالة واتساب بعد كل حركة)" : "مطفأ";
  if (btn) {
    btn.textContent = on ? "إيقاف" : "تشغيل";
    btn.classList.toggle("danger", on);
    btn.classList.toggle("ghost", !on);
  }
}

/* ================= تثبيت التطبيق (أندرويد وآيفون) ================= */
function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

async function triggerInstall() {
  if (isStandalone()) {
    return toast("التطبيق مثبت على جهازك بالفعل");
  }
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === "accepted") {
      toast("تم تثبيت التطبيق بنجاح!");
      $("install-banner")?.classList.add("hidden");
    }
    deferredInstallPrompt = null;
  } else if (isIOS()) {
    toast("على آيفون: اضغط زر المشاركة (↑) ثم اختر «إضافة إلى الصفحة الرئيسية»");
  } else {
    toast("من قائمة المتصفح (⋮) اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»");
  }
}

function initInstallPrompt() {
  if (IS_NATIVE) return;
  const banner = $("install-banner");
  const sub = $("install-sub");
  const dismissed = localStorage.getItem("df_install_dismissed") === "1";

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (banner && !dismissed && !isStandalone()) {
      banner.classList.remove("hidden");
    }
  });

  if (isIOS() && !isStandalone() && !dismissed && banner) {
    if (sub) sub.textContent = "اضغط مشاركة (↑) ثم «إضافة إلى الصفحة الرئيسية»";
    banner.classList.remove("hidden");
  }

  $("btn-install")?.addEventListener("click", triggerInstall);
  $("btn-install-set")?.addEventListener("click", triggerInstall);
  $("btn-install-close")?.addEventListener("click", () => {
    banner?.classList.add("hidden");
    localStorage.setItem("df_install_dismissed", "1");
  });
}

/* ================= القفل البايومتري (البصمة / Face ID) ================= */
function updateBioUI() {
  const enabled = localStorage.getItem("df_bio_enabled") === "1";
  const statusEl = $("bio-status");
  const btnEl = $("btn-toggle-bio");
  if (statusEl) statusEl.textContent = enabled ? "مفعّل لحماية التطبيق" : "غير مفعّل";
  if (btnEl) {
    btnEl.textContent = enabled ? "إيقاف" : "تفعيل";
    btnEl.classList.toggle("danger", enabled);
    btnEl.classList.toggle("ghost", !enabled);
  }
}

let bioBusy = false;
let suppressUntil = 0;
let graceUntil = 0;
const suppressLock = (ms = 60000) => { suppressUntil = Date.now() + ms; };

async function verifyBiometric() {
  if (IS_NATIVE) {
    const NB = cap("NativeBiometric");
    if (!NB) { toast("ميزة البصمة تحتاج تحديث التطبيق", "err"); return false; }
    bioBusy = true;
    try {
      const av = await NB.isAvailable();
      if (!av?.isAvailable) { toast("لم يتم العثور على بصمة أو قفل شاشة مفعّل في جهازك", "err"); return false; }
      await NB.verifyIdentity({ reason: "فتح دفتر الديون", title: "دفتر الديون", subtitle: "تحقق من هويتك", useFallback: true });
      return true;
    } catch (err) {
      console.warn("native biometric:", err);
      return false;
    } finally {
      setTimeout(() => { bioBusy = false; }, 1500);
    }
  }
  if (!window.PublicKeyCredential) {
    toast("جهازك أو المتصفح لا يدعم القفل بالبصمة", "err");
    return false;
  }
  const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
  if (!available) {
    toast("لم يتم العثور على بصمة أو قفل شاشة مفعّل في جهازك", "err");
    return false;
  }
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = crypto.getRandomValues(new Uint8Array(16));
    await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "دفتر الديون" },
        user: {
          id: userId,
          name: state.user?.email || "user@daftar",
          displayName: state.profile?.shopName || "صاحب النشاط"
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required"
        },
        timeout: 60000
      }
    });
    return true;
  } catch (err) {
    console.warn("biometric canceled/error:", err);
    return false;
  }
}

function initBiometricEvents() {
  updateBioUI();

  $("btn-toggle-bio")?.addEventListener("click", async (ev) => {
    const tb = ev.currentTarget;
    setBtnLoading(tb, true);
    try {
      const enabled = localStorage.getItem("df_bio_enabled") === "1";
      if (enabled) {
        localStorage.removeItem("df_bio_enabled");
        bioUnlocked = true;
        updateBioUI();
        toast("تم إيقاف القفل بالبصمة");
      } else {
        const ok = await verifyBiometric();
        if (ok) {
          localStorage.setItem("df_bio_enabled", "1");
          bioUnlocked = true;
          updateBioUI();
          toast("تم تفعيل الدخول السريع بالبصمة!");
        }
      }
    } finally {
      setBtnLoading(tb, false);
      updateBioUI();
    }
  });

  $("btn-bio-unlock")?.addEventListener("click", async () => {
    const btn = $("btn-bio-unlock");
    setBtnLoading(btn, true);
    const ok = await verifyBiometric();
    setBtnLoading(btn, false, "فتح بالبصمة / Face ID");
    if (ok) {
      bioUnlocked = true;
      $("bio-lock")?.classList.add("hidden");
      $("app")?.classList.remove("hidden");
    } else {
      toast("فشل التحقق، حاول مرة أخرى أو استخدم كلمة المرور", "err");
    }
  });

  $("btn-bio-fallback")?.addEventListener("click", async () => {
    $("bio-lock")?.classList.add("hidden");
    await signOut(auth);
  });
}

/* ================= ميزات الأندرويد (تعمل فقط داخل التطبيق) ================= */
function lockNow() {
  bioUnlocked = false;
  $("app")?.classList.add("hidden");
  $("bio-lock")?.classList.remove("hidden");
  setTimeout(() => $("btn-bio-unlock")?.click(), 250);
}

function initNativeBridge() {
  if (!IS_NATIVE) return;
  document.body.classList.add("is-native");
  const App = cap("App");
  if (!App) return;

  let lastBack = 0;
  App.addListener("backButton", () => {
    if ($("df-print-modal")) {
      $("df-print-modal").remove();
      return;
    }
    for (const id of ["sheet-rem", "sheet-ratings", "sheet-theme", "sheet-heir", "sheet-reset", "sheet-payroll", "sheet-phone", "sheet-add-cust", "sheet-cust"]) {
      const el = $(id);
      if (el && !el.classList.contains("hidden")) {
        if (id === "sheet-cust") state.activeCustId = null;
        if (id === "sheet-phone") resetPhoneSheet();
        el.classList.add("hidden");
        return;
      }
    }
    if (!$("auth")?.classList.contains("hidden") && !$("form-register")?.classList.contains("hidden")) {
      $("tab-login")?.click();
      return;
    }
    if (state.user && $("bio-lock")?.classList.contains("hidden") && state.tab !== "home") {
      showTab("home");
      return;
    }
    const now = Date.now();
    if (now - lastBack < 2000) App.exitApp();
    else { lastBack = now; toast("اضغط مرة ثانية للخروج"); }
  });

  let wentBackground = false;
  App.addListener("appStateChange", ({ isActive }) => {
    if (!isActive) { wentBackground = true; return; }
    if (!wentBackground) return;
    wentBackground = false;
    if (bioBusy || Date.now() < graceUntil) return;
    if (Date.now() < suppressUntil) { suppressUntil = 0; graceUntil = Date.now() + 1500; return; }
    if (state.user && localStorage.getItem("df_bio_enabled") === "1") lockNow();
  });
}

/* ---------- جهات الاتصال ---------- */
async function pickContact() {
  const C = cap("Contacts");
  const useNative = IS_NATIVE && C;
  suppressLock();
  try {
    let picked = null;
    if (useNative) {
      const perm = await (C.checkPermissions?.() ?? Promise.resolve(null)).catch(() => null);
      if (perm && perm.contacts && perm.contacts !== "granted") {
        const r = await C.requestPermissions();
        if (r?.contacts !== "granted") return toast("لازم تسمح بالوصول لجهات الاتصال حتى تختار رقم، أو اكتب الرقم يدوياً", "err");
      }
      const res = await C.pickContact({ projection: { name: true, phones: true } });
      const c = res?.contact;
      picked = { name: c?.name?.display || c?.name?.given || "", phone: c?.phones?.[0]?.number || "" };
    } else if (navigator.contacts?.select) {
      const r = await navigator.contacts.select(["name", "tel"], { multiple: false });
      picked = { name: r?.[0]?.name?.[0] || "", phone: r?.[0]?.tel?.[0] || "" };
    }
    if (!picked) return;
    if (!picked.phone) return toast("هذي الجهة ما عدها رقم هاتف", "err");
    if ($("new-c-phone")) $("new-c-phone").value = picked.phone;
    if ($("new-c-name") && !$("new-c-name").value.trim() && picked.name) $("new-c-name").value = picked.name;
    const n = normPhone(picked.phone);
    const dup = n && state.customers.find((x) => normPhone(x.phone || "") === n);
    if (dup) toast(`هذا الرقم مسجل مسبقاً للزبون «${dup.name}»`, "err");
  } catch (err) {
    console.warn("pickContact:", err);
  }
}

function initContactsButton() {
  const btn = $("btn-pick-contact");
  if (!btn) return;
  const supported = (IS_NATIVE && cap("Contacts")) || !!navigator.contacts?.select;
  if (supported) btn.classList.remove("hidden");
  btn.addEventListener("click", pickContact);
}

/* ---------- الإشعارات المهمة ---------- */
const NOTIF_IDS = [9001, 9002, 9003];

function updateNotifUI() {
  const row = $("row-notif");
  if (row) row.classList.toggle("hidden", !(IS_NATIVE && cap("LocalNotifications")));
  const on = localStorage.getItem("df_notif") === "1";
  if ($("notif-status")) $("notif-status").textContent = on ? "مفعّلة (الاشتراك والحد الائتماني)" : "مطفأة (الاشتراك والحد الائتماني)";
  const b = $("btn-toggle-notif");
  if (b) {
    b.textContent = on ? "إيقاف" : "تشغيل";
    b.classList.toggle("danger", on);
    b.classList.toggle("ghost", !on);
  }
}

async function syncNotifications() {
  const LN = cap("LocalNotifications");
  if (!IS_NATIVE || !LN || state.role !== "owner") return;
  try { await LN.cancel({ notifications: NOTIF_IDS.map((id) => ({ id })) }); } catch (_) {}
  if (localStorage.getItem("df_notif") !== "1") return;
  const end = toDate(state.profile?.subEnd || state.profile?.trialEnd);
  if (!end) return;
  const isTrial = !state.profile?.plan || state.profile.plan === "trial";
  const what = isTrial ? "فترتك التجريبية" : "اشتراكك";
  const plan = [
    [5, 9001, `${what} تنتهي بعد 5 أيام. جدّد باكراً حتى ما تتوقف خدمتك.`],
    [2, 9002, `باقي يومين على انتهاء ${what}.`],
    [0, 9003, `انتهت ${what} اليوم. جدّد حتى تستمر بتسجيل الديون.`]
  ];
  const list = [];
  plan.forEach(([days, id, body]) => {
    const at = new Date(end.getTime() - days * 86400000);
    at.setHours(10, 0, 0, 0);
    if (at.getTime() > Date.now()) list.push({ id, title: "دفتر الديون", body, schedule: { at } });
  });
  if (list.length) { try { await LN.schedule({ notifications: list }); } catch (err) { console.warn("schedule:", err); } }
}

async function toggleNotifications() {
  const LN = cap("LocalNotifications");
  if (!LN) return;
  const on = localStorage.getItem("df_notif") === "1";
  if (on) {
    localStorage.removeItem("df_notif");
  } else {
    suppressLock();
    try {
      const r = await LN.requestPermissions();
      if (r?.display !== "granted") return toast("لازم تسمح بالإشعارات من إعدادات الجهاز", "err");
    } catch (err) { return toast("تعذر طلب إذن الإشعارات", "err"); }
    localStorage.setItem("df_notif", "1");
  }
  updateNotifUI();
  await syncNotifications();
  toast(on ? "تم إيقاف الإشعارات" : "تم تشغيل الإشعارات المهمة");
}

/* ---------- معرّف النشاط DF ---------- */
function showDfId() {
  if ($("my-df-id")) $("my-df-id").textContent = fmtDf(state.profile?.dfId);
}

async function ensureDfId() {
  if (state.role !== "owner" || !state.shopId || state.profile?.dfId) return showDfId();
  for (let i = 0; i < 6; i++) {
    const code = genDfCode();
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, "shopCodes", code), { shopId: state.shopId, createdAt: serverTimestamp() });
      batch.update(doc(db, "shops", state.shopId), { dfId: code });
      await batch.commit();
      state.profile = { ...state.profile, dfId: code };
      showDfId();
      return;
    } catch (err) {
      if (err?.code !== "permission-denied") { console.warn("dfId:", err); return; }
    }
  }
}

/* ================= أمان الحساب ================= */
async function refreshProfile() {
  if (!state.shopId) return;
  try {
    const snap = await getDoc(doc(db, "shops", state.shopId));
    if (snap.exists()) { state.profile = snap.data(); updateSecurityUI(); renderHeir(); }
  } catch (_) {}
}

function updateSecurityUI() {
  const need = state.role === "owner" && !!state.user && !hasRealEmail(state.user) && !state.profile?.recoveryEmailVerified;
  $("sec-banner")?.classList.toggle("hidden", !need);
  $("set-dot")?.classList.toggle("hidden", !need);
}

/* ================= الرواتب والعلاوات ================= */
const ymNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
let prSlot = null;

function renderPayroll() {
  const box = $("pr-list");
  if (!box) return;
  const ym = ymNow();
  if ($("pr-month")) $("pr-month").textContent = `(${ym})`;
  const paid = state.payroll.filter((x) => x.month === ym);
  if ($("pr-total")) $("pr-total").textContent = fmt(paid.reduce((s, x) => s + Number(x.net || 0), 0)) + " د.ع";
  if (!state.staff.length) { box.innerHTML = `<div class="empty">أضف موظفين أولاً</div>`; return; }
  const rows = state.staff.slice().sort((x, y) => x.id.localeCompare(y.id)).map((m) => {
    const pr = paid.find((x) => x.slot === m.id);
    return `<div class="staff-item"><div><b>${esc(m.name)}</b>
      <div class="mute"><small>الراتب الأساسي: ${fmt(m.salary || 0)} د.ع</small>${pr ? ` <small class="ok">• صُرف ${fmt(pr.net)} د.ع</small>` : ""}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${pr ? `<button type="button" class="btn sm ghost" data-prwa="${esc(pr.id)}">إيصال واتساب</button>`
             : `<button type="button" class="btn sm primary" data-prpay="${esc(m.id)}">صرف الراتب</button>`}
        <button type="button" class="btn sm ghost" data-prsal="${esc(m.id)}">الأساسي</button>
      </div></div>`;
  }).join("");
  const hist = state.payroll.filter((x) => x.month !== ym).slice(0, 6).map((x) =>
    `<div class="txi"><div><b>${esc(x.staffName)}</b><div class="mute"><small>${esc(x.month)}${x.note ? " • " + esc(x.note) : ""}</small></div></div><b>${fmt(x.net)} د.ع</b></div>`).join("");
  box.innerHTML = rows + (hist ? `<h4 style="margin-top:14px">رواتب سابقة</h4>${hist}` : "");
  box.querySelectorAll("[data-prsal]").forEach((b) => b.addEventListener("click", () => setBaseSalary(b.dataset.prsal)));
  box.querySelectorAll("[data-prpay]").forEach((b) => b.addEventListener("click", () => openPayroll(b.dataset.prpay)));
  box.querySelectorAll("[data-prwa]").forEach((b) => b.addEventListener("click", () => sendPayslip(b.dataset.prwa)));
}

async function setBaseSalary(slot) {
  const m = state.staff.find((x) => x.id === slot);
  if (!m || !requireActive()) return;
  const v = prompt(`الراتب الأساسي الشهري لـ ${m.name} (د.ع):`, m.salary || "");
  if (v === null) return;
  try {
    await commitSmart(updateDoc(doc(db, "shops", state.shopId, "staff", slot), { salary: parseMoney(v) }));
    toast("تم حفظ الراتب الأساسي");
  } catch (err) { console.error(err); toast("تعذر الحفظ", "err"); }
}

function calcPayrollNet() {
  const net = parseMoney($("pr-base")?.value) + parseMoney($("pr-bonus")?.value) - parseMoney($("pr-ded")?.value);
  if ($("pr-net")) $("pr-net").textContent = fmt(net) + " د.ع";
  return net;
}

function openPayroll(slot) {
  const m = state.staff.find((x) => x.id === slot);
  if (!m) return;
  prSlot = slot;
  $("pr-title").textContent = `راتب ${m.name} - ${ymNow()}`;
  $("pr-base").value = showMoney(m.salary || 0);
  $("pr-bonus").value = "";
  $("pr-ded").value = "";
  $("pr-note").value = "";
  calcPayrollNet();
  $("sheet-payroll")?.classList.remove("hidden");
}

async function payPayroll() {
  const m = state.staff.find((x) => x.id === prSlot);
  if (!m || state.role !== "owner" || !requireActive() || !hasTier("pro")) return;
  const base = parseMoney($("pr-base").value), bonus = parseMoney($("pr-bonus").value), deduction = parseMoney($("pr-ded").value);
  const note = ($("pr-note").value || "").trim();
  const net = base + bonus - deduction;
  if (!(net > 0)) return toast("صافي الراتب يجب أن يكون أكبر من صفر", "err");
  const month = ymNow();
  const id = `${month}_${m.id}`;
  if (state.payroll.some((x) => x.id === id)) return toast("تم صرف راتب هذا الموظف لهذا الشهر مسبقاً", "err");
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "shops", state.shopId, "payroll", id), {
      month, slot: m.id, staffUid: m.uid, staffName: m.name, base, bonus, deduction, net, note,
      by: state.user.uid, createdAt: serverTimestamp()
    });
    batch.set(doc(collection(db, "shops", state.shopId, "expenses")), {
      amount: net, category: "رواتب وأجور", note: `راتب ${m.name} - ${month}${note ? " (" + note + ")" : ""}`,
      payrollId: id, by: state.user.uid, byName: state.staffName || "المالك", createdAt: serverTimestamp()
    });
    await commitSmart(batch.commit());
    $("sheet-payroll")?.classList.add("hidden");
    toast("تم صرف الراتب وتسجيله كمصروف");
  } catch (err) { console.error(err); toast("تعذر صرف الراتب", "err"); }
}

function sendPayslip(payId) {
  const x = state.payroll.find((r) => r.id === payId);
  const m = state.staff.find((s) => s.id === x?.slot);
  if (!x) return;
  const text = `السلام عليكم ${x.staffName}،\nتم صرف راتب شهر ${x.month} من ${state.profile?.shopName || "النشاط"}:\n` +
    `الراتب الأساسي: ${fmt(x.base)} د.ع\n` + (x.bonus ? `علاوة: ${fmt(x.bonus)} د.ع\n` : "") + (x.deduction ? `استقطاع: ${fmt(x.deduction)} د.ع\n` : "") +
    `الصافي: ${fmt(x.net)} د.ع` + (x.note ? `\nملاحظة: ${x.note}` : "");
  const ph = m && !String(m.loginId || "").includes("@") ? normPhone(m.loginId) : "";
  if (ph) openExternal(`https://wa.me/${ph}?text=${encodeURIComponent(text)}`);
  else navigator.clipboard?.writeText(text).then(() => toast("تم نسخ نص الإيصال")).catch(() => {});
}

/* ================= توريث الحساب ================= */
let heirToken = "";
function renderHeir() {
  const h = state.profile?.heir;
  const v = $("heir-view");
  if (v) v.innerHTML = h
    ? `<div class="info-box"><b>الوريث الحالي:</b> ${esc(h.name)} (${esc(h.relation)})<br><small style="direction:ltr;display:inline-block">${esc(h.phone)} • ${esc(h.email)}</small> <span class="ok">✓ موثّق</span></div>`
    : "";
  $("btn-heir-remove")?.classList.toggle("hidden", !h);
  if ($("btn-heir-send")) $("btn-heir-send").textContent = h ? "تغيير الوريث" : "إرسال رمز التحقق";
}

async function submitHeir(e) {
  e.preventDefault();
  if (state.role !== "owner" || !requireActive() || !hasTier("pro")) return;
  const name = $("h-name").value.trim(), relation = $("h-rel").value.trim(), phone = $("h-phone").value.trim(), email = $("h-email").value.trim().toLowerCase();
  if (!name || !relation || !phone || !email.includes("@")) return toast("أكمل بيانات الوريث بشكل صحيح", "err");
  await withBusy(e.target.querySelector('button[type="submit"]'), async () => {
    try {
      if (!heirToken) {
        const r = await apiPost(SEND_OTP_API, { purpose: "heir", email }, state.user);
        heirToken = r.token;
        $("h-otp-box")?.classList.remove("hidden");
        $("btn-heir-send").textContent = "تأكيد وحفظ الوريث";
        toast("أرسلنا رمز التحقق لبريد الوريث، اطلبه منه وأدخله هنا");
        return;
      }
      const code = $("h-code").value.trim();
      if (!/^\d{6}$/.test(code)) return toast("أدخل الرمز المكوّن من 6 أرقام", "err");
      const r = await apiPost(VERIFY_EMAIL_API, { purpose: "heir", code, token: heirToken, heir: { name, relation, phone } }, state.user);
      heirToken = "";
      e.target.reset();
      $("h-otp-box")?.classList.add("hidden");
      await refreshProfile();
      alert(`تم حفظ الوريث.\n\nرمز الوريث (احفظه وسلّمه للوريث، لن يظهر مرة ثانية):\n${r.heirCode}`);
    } catch (err) { toast(err.message || "تعذر تنفيذ الطلب", "err"); }
  });
}

async function removeHeir() {
  if (!confirm("إلغاء الوريث الحالي؟ سيبطل رمز الوريث السابق.")) return;
  try {
    await apiPost(VERIFY_EMAIL_API, { purpose: "heir_remove" }, state.user);
    await refreshProfile();
    toast("تم إلغاء الوريث");
  } catch (err) { toast(err.message || "تعذر الإلغاء", "err"); }
}

/* ================= التبديل بين الصفحات والتبويبات ================= */
export function showTab(tabName) {
  state.tab = tabName;
  ["home", "cust", "news", "exp", "team", "set"].forEach((t) => {
    const sec = $(`sec-${t}`);
    const nav = $(`nav-${t}`);
    if (sec) sec.classList.toggle("hidden", t !== tabName);
    if (nav) nav.classList.toggle("on", t === tabName);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (tabName === "news") loadNews();
}

/* ================= مراقبة حالة الاتصال ================= */
function initNetworkBanner() {
  const banner = $("net-banner");
  if (!banner) return;
  const update = () => banner.classList.toggle("hidden", navigator.onLine);
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
}

/* ================= حساب الاشتراك ================= */
function isSubExpired(profile) {
  if (!profile) return false;
  const end = toDate(profile.subEnd || profile.trialEnd);
  if (!end) return false;
  return end.getTime() < Date.now();
}

function updateHeaderInfo() {
  const p = state.profile;
  if (!p) return;
  if ($("shop-title")) $("shop-title").textContent = p.shopName || "دفتر الديون";
  if ($("set-shop-name")) $("set-shop-name").textContent = p.shopName || "دفتر الديون";
  const pill = $("sub-pill");
  const expBanner = $("expired-banner");
  const expired = isSubExpired(p);

  if (pill) {
    pill.classList.remove("expired", "active-sub", "trial-ok", "trial-warn", "trial-danger");
    const end = toDate(p.subEnd || p.trialEnd);
    const isTrial = !p.plan || p.plan === "trial";

    if (expired) {
      pill.textContent = "الاشتراك منتهي";
      pill.classList.add("expired");
    } else if (end) {
      const days = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000));
      if (!isTrial) {
        pill.textContent = `اشتراك فعّال • باقي ${days} يوم`;
        pill.classList.add(days <= 5 ? "trial-danger" : "active-sub");
      } else {
        pill.textContent = `فترة تجريبية • باقي ${days} يوم`;
        if (days <= 5) pill.classList.add("trial-danger");
        else if (days <= 10) pill.classList.add("trial-warn");
        else pill.classList.add("trial-ok");
      }
    } else {
      pill.textContent = "فترة تجريبية";
      pill.classList.add("trial-ok");
    }
  }
  if (expBanner) expBanner.classList.toggle("hidden", !expired);

  const refCode = p.refCode || (state.shopId ? state.shopId.slice(0, 6).toUpperCase() : "");
  if ($("my-ref-code") && refCode) $("my-ref-code").textContent = refCode;

  if ($("set-logo-preview") && p.logoUrl) $("set-logo-preview").src = p.logoUrl;

  state.tier = calcTier(p);
  applyAccess();
  updateSecurityUI();
  renderHeir();
}

/* ================= الاستماع للبيانات ================= */
function clearListeners() {
  if (state.unsubCust) state.unsubCust();
  if (state.unsubTx) state.unsubTx();
  if (state.unsubStaff) state.unsubStaff();
  if (state.unsubExp) state.unsubExp();
  if (state.unsubAlerts) state.unsubAlerts();
  if (state.unsubPayroll) state.unsubPayroll();
  state.unsubCust = state.unsubTx = state.unsubStaff = state.unsubExp = state.unsubAlerts = state.unsubPayroll = null;
  alertsReady = false;
}

function subscribeShopData(shopId) {
  clearListeners();
  state.shopId = shopId;

  const qCust = query(collection(db, "shops", shopId, "customers"), orderBy("name"));
  state.unsubCust = onSnapshot(qCust, (snap) => {
    state.customers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDashboard();
    renderCustomers();
  }, (err) => console.error("customers error:", err));

  const qTx = query(collection(db, "shops", shopId, "transactions"), orderBy("createdAt", "desc"));
  state.unsubTx = onSnapshot(qTx, (snap) => {
    state.transactions = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderDashboard();
    renderFinance();
    if (state.activeCustId) renderCustomerSheet(state.activeCustId);
  }, (err) => console.error("tx error:", err));

  if (hasTier("growth") && canDo("expenses")) {
    state.unsubExp = onSnapshot(query(collection(db, "shops", shopId, "expenses"), orderBy("createdAt", "desc")), (snap) => {
      state.expenses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderFinance();
    }, (err) => console.error("expenses error:", err));
  }
  if (state.role === "owner") {
    state.unsubAlerts = onSnapshot(query(collection(db, "shops", shopId, "alerts"), orderBy("createdAt", "desc")), (snap) => {
      state.alerts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAlerts();
      if (alertsReady) {
        snap.docChanges().forEach((ch) => {
          const al = ch.doc.data();
          if (ch.type === "added" && !ch.doc.metadata.hasPendingWrites && al.by !== state.user?.uid && al.read === false) {
            toast(`⚠ ${al.customerName} بلغ الحد الائتماني`, "err");
            localNotify("تنبيه الحد الائتماني", `${al.customerName} بلغ الحد الائتماني (${fmt(al.limit)} د.ع). مجموع دينه ${fmt(al.balance)} د.ع`);
          }
        });
      }
      alertsReady = true;
    }, (err) => console.error("alerts error:", err));
    if (hasTier("pro")) {
      state.unsubPayroll = onSnapshot(query(collection(db, "shops", shopId, "payroll"), orderBy("createdAt", "desc")), (snap) => {
        state.payroll = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderPayroll();
      }, (err) => console.error("payroll error:", err));
    }
    state.unsubStaff = onSnapshot(collection(db, "shops", shopId, "staff"), (snap) => {
      state.staff = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderTeam();
    }, (err) => console.error("staff error:", err));
  }
}

/* ================= عرض لوحة التحكم ================= */
function renderDashboard() {
  let totalDebt = 0;
  let totalPaid = 0;
  let debtorsCount = 0;
  let totalDebtUsd = 0;

  state.customers.forEach((c) => {
    const b = Number(c.balance || 0);
    const u = Number(c.balanceUsd || 0);
    if (b > 0) totalDebt += b;
    if (u > 0.005) totalDebtUsd += u;
    if (b > 0 || u > 0.005) debtorsCount++;
  });

  state.transactions.forEach((t) => {
    if (t.type === "pay" && t.currency !== "USD") totalPaid += Number(t.amount || 0);
  });

  if ($("hero-debt")) $("hero-debt").textContent = fmt(totalDebt);
  if ($("hero-usd")) {
    $("hero-usd").classList.toggle("hidden", !(totalDebtUsd > 0.005));
    if ($("hero-debt-usd")) $("hero-debt-usd").textContent = fmtUsd(totalDebtUsd);
  }
  if ($("mini-cust")) $("mini-cust").textContent = fmt(state.customers.length);
  if ($("mini-debtors")) $("mini-debtors").textContent = fmt(debtorsCount);
  if ($("mini-paid")) $("mini-paid").textContent = fmt(totalPaid);

  const recentBox = $("recent-tx");
  if (!recentBox) return;
  const recent = state.transactions.slice(0, 6);
  if (!recent.length) {
    recentBox.innerHTML = `<div class="empty">لا توجد حركات مسجلة بعد</div>`;
    return;
  }
  recentBox.innerHTML = recent.map((t) => {
    const c = state.customers.find((x) => x.id === t.customerId);
    const d = toDate(t.createdAt);
    const dateStr = d ? `${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` : "";
    const isDebt = t.type === "debt";
    return `
      <div class="txi">
        <div>
          <b>${esc(c?.name || t.customerName || "زبون")}</b>
          <div class="mute"><small>${esc(t.note || (isDebt ? "إضافة دين" : "تسديد دفعة"))}</small></div>
        </div>
        <div style="text-align:end">
          <b class="${isDebt ? "debt" : "ok"}">${isDebt ? "+" : "-"}${money(t.amount, t.currency)}</b>
          <time style="display:block">${dateStr}</time>
        </div>
      </div>`;
  }).join("");
}

/* ================= عرض قائمة الزبائن ================= */
function renderCustomers() {
  const list = $("cust-list");
  if (!list) return;
  const search = ($("cust-search")?.value || "").trim().toLowerCase();
  const filtered = state.customers.filter((c) =>
    (c.name || "").toLowerCase().includes(search) ||
    (c.phone || "").includes(search)
  );

  if (!filtered.length) {
    list.innerHTML = `<div class="empty">لا يوجد زبائن مطابقين</div>`;
    return;
  }

  list.innerHTML = filtered.map((c) => {
    const bal = Number(c.balance || 0);
    const usd = Number(c.balanceUsd || 0);
    const letter = (c.name || "ز").trim().charAt(0);
    return `
      <button class="cust" data-id="${esc(c.id)}">
        <div class="av">${esc(letter)}</div>
        <div class="cinfo">
          <b>${esc(c.name)}</b>
          <small>${esc(c.phone || "بدون رقم")}${Number(c.creditLimit) > 0 && bal >= Number(c.creditLimit) ? ' <i class="flag-limit">• بلغ الحد</i>' : ""}</small>
        </div>
        <div class="bal ${bal > 0 || usd > 0.005 ? "debt" : "ok"}">
          ${fmt(bal)}
          <small>د.ع</small>
          ${near0(usd) ? "" : `<span class="${usd > 0 ? "debt" : "ok"}">${fmtUsd(usd)} $</span>`}
        </div>
      </button>`;
  }).join("");

  list.querySelectorAll(".cust").forEach((btn) => {
    btn.addEventListener("click", () => openCustomerSheet(btn.dataset.id));
  });
}

/* ================= نافذة تفاصيل الزبون والحركات ================= */
function openCustomerSheet(id) {
  state.activeCustId = id;
  setTxCur("IQD");
  renderCustomerSheet(id);
  $("sheet-cust")?.classList.remove("hidden");
}

function renderCustomerSheet(id) {
  const c = state.customers.find((x) => x.id === id);
  if (!c) return;
  if ($("sc-name")) $("sc-name").textContent = c.name || "";
  if ($("sc-phone")) $("sc-phone").textContent = c.phone || "بدون رقم";
  if ($("sc-bal")) {
    $("sc-bal").textContent = money(c.balance || 0, "IQD");
    $("sc-bal").className = Number(c.balance || 0) > 0 ? "debt" : "ok";
  }
  if ($("sc-bal-usd")) {
    const u = Number(c.balanceUsd || 0);
    $("sc-bal-usd").classList.toggle("hidden", near0(u));
    $("sc-bal-usd").textContent = money(u, "USD");
    $("sc-bal-usd").className = (near0(u) ? "hidden " : "") + (u > 0 ? "debt" : "ok");
  }

  const lim = Number(c.creditLimit || 0);
  if ($("sc-limit") && document.activeElement !== $("sc-limit")) $("sc-limit").value = showMoney(lim);
  const lv = $("sc-limit-view");
  if (lv) {
    lv.classList.toggle("hidden", !(lim > 0));
    if (lim > 0) lv.firstElementChild.textContent = `الحد الائتماني: ${fmt(lim)} د.ع` + (Number(c.balance || 0) >= lim ? " — تم بلوغه" : "");
  }

  const waBtn = $("sc-wa");
  if (waBtn) {
    const ph = normPhone(c.phone || "");
    const msg = encodeURIComponent(reminderText(c));
    waBtn.onclick = () => {
      if (!ph) return toast("لا يوجد رقم هاتف مسجل لهذا الزبون", "err");
      openExternal(`https://wa.me/${ph}?text=${msg}`);
    };
  }

  const txs = state.transactions.filter((t) => t.customerId === id);
  const box = $("sc-txs");
  if (!box) return;
  if (!txs.length) {
    box.innerHTML = `<div class="empty">لا توجد حركات لهذا الزبون</div>`;
    return;
  }
  box.innerHTML = txs.map((t) => {
    const d = toDate(t.createdAt);
    const dateStr = d ? `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}` : "";
    const isDebt = t.type === "debt";
    return `
      <div class="txi">
        <div>
          <b>${isDebt ? "دين جديد" : "تسديد دفعة"}</b>
          <div class="mute"><small>${esc(t.note || "—")}</small></div>
        </div>
        <div style="text-align:end">
          <b class="${isDebt ? "debt" : "ok"}">${isDebt ? "+" : "-"}${money(t.amount, t.currency)}</b>
          <time style="display:block">${dateStr}</time>
        </div>
      </div>`;
  }).join("");
}

/* ================= إضافة زبون / حركة ================= */
async function addCustomer(e) {
  e.preventDefault();
  if (!state.shopId || !requireActive() || !canDo("addCustomer")) return;
  const name = ($("new-c-name")?.value || "").trim();
  const phone = ($("new-c-phone")?.value || "").trim();
  if (!name) return toast("أدخل اسم الزبون", "err");

  const normalized = normPhone(phone);
  if (normalized) {
    const dup = state.customers.find((c) => normPhone(c.phone || "") === normalized);
    if (dup) return toast(`هذا الرقم مسجل مسبقاً للزبون «${dup.name}»`, "err");
  }

  const btn = e.target.querySelector('button[type="submit"]');
  setBtnLoading(btn, true);
  try {
    const custRef = doc(collection(db, "shops", state.shopId, "customers"));
    const batch = writeBatch(db);
    batch.set(custRef, {
      name,
      phone: normalized || phone,
      balance: 0,
      creditLimit: state.role === "owner" ? parseMoney($("new-c-limit")?.value) : 0,
      createdAt: serverTimestamp()
    });
    if (normalized) {
      batch.set(doc(db, "shops", state.shopId, "customerPhones", normalized), {
        customerId: custRef.id,
        createdAt: serverTimestamp()
      });
    }
    await commitSmart(batch.commit());
    e.target.reset();
    $("sheet-add-cust")?.classList.add("hidden");
    toast("تمت إضافة الزبون بنجاح");
  } catch (err) {
    if (err?.code === "permission-denied" && normalized) toast("هذا الرقم مسجل مسبقاً لزبون آخر في نشاطك", "err");
    else toast("حدث خطأ أثناء الإضافة", "err");
    console.error(err);
  } finally {
    setBtnLoading(btn, false);
  }
}

async function addTransaction(type) {
  if (!state.shopId || !state.activeCustId || !requireActive() || !canDo("addTx")) return;
  const cur = state.txCur === "USD" ? "USD" : "IQD";
  const amt = cur === "USD" ? parseUsd($("tx-amount")?.value) : parseMoney($("tx-amount")?.value);
  const note = ($("tx-note")?.value || "").trim();
  if (!(amt > 0)) return toast("أدخل مبلغاً صحيحاً", "err");

  const c = state.customers.find((x) => x.id === state.activeCustId);
  if (!c) return;

  const balField = cur === "USD" ? "balanceUsd" : "balance";
  const delta = type === "debt" ? amt : -amt;
  const prevBal = Number(c[balField] || 0);
  const newBal = Math.round((prevBal + delta) * 100) / 100;
  const afterIqd = cur === "IQD" ? newBal : Number(c.balance || 0);
  const afterUsd = cur === "USD" ? newBal : Number(c.balanceUsd || 0);
  const limit = Number(c.creditLimit || 0);
  const hitLimit = cur === "IQD" && type === "debt" && limit > 0 && newBal >= limit && prevBal < limit;

  const batch = writeBatch(db);
  batch.set(doc(collection(db, "shops", state.shopId, "transactions")), {
    customerId: c.id,
    customerName: c.name,
    type,
    amount: amt,
    currency: cur,
    note,
    by: state.user.uid,
    byName: state.staffName || state.profile?.ownerName || "",
    createdAt: serverTimestamp()
  });
  batch.update(doc(db, "shops", state.shopId, "customers", c.id), {
    [balField]: increment(delta),
    updatedAt: serverTimestamp()
  });
  if (hitLimit) {
    batch.set(doc(collection(db, "shops", state.shopId, "alerts")), {
      type: "credit_limit",
      customerId: c.id,
      customerName: c.name,
      balance: newBal,
      limit,
      by: state.user.uid,
      byName: state.staffName || "",
      read: false,
      createdAt: serverTimestamp()
    });
  }

  const btns = [$("btn-tx-debt"), $("btn-tx-pay")];
  btns.forEach((b) => b && (b.disabled = true));
  try {
    await commitSmart(batch.commit());
    if ($("tx-amount")) $("tx-amount").value = "";
    if ($("tx-note")) $("tx-note").value = "";
    toast(type === "debt" ? "تم تسجيل الدين" : "تم تسجيل التسديد");

    if (hitLimit) {
      toast(`⚠ ${c.name} وصل للحد الائتماني (${fmt(limit)} د.ع)`, "err");
      if (state.role === "owner") localNotify("تنبيه الحد الائتماني", `${c.name} بلغ الحد الائتماني (${fmt(limit)} د.ع)`);
    }

    const ph = c.phone ? normPhone(c.phone) : "";
    if (ph) {
      const link = customerStatementUrl(c.id);
      const limitNote = hitLimit
        ? `\n\nتنبيه: بلغ مجموع ذمتك الحد الائتماني المسموح (${fmt(limit)} د.ع). يرجى التسديد لمتابعة التعامل.`
        : "";
      const text = encodeURIComponent(
        `السلام عليكم ${c.name}،\n` +
        `تم تسجيل ${type === "debt" ? "دين جديد" : "تسديد دفعة"} بمبلغ: ${money(amt, cur)}\n` +
        `مجموع الدين الحالي: ${debtSummary(afterIqd, afterUsd)}\n` +
        `بواسطة: ${state.staffName || state.profile?.shopName || "النشاط"}` +
        limitNote +
        `\nلمشاهدة كشف الحساب الكامل:\n${link}`
      );
      if (localStorage.getItem("df_wa_auto") === "1") {
        openExternal(`https://wa.me/${ph}?text=${text}`);
      } else if (hitLimit && confirm("وصل الزبون للحد الائتماني. هل تريد إرسال تنبيه له عبر واتساب؟")) {
        openExternal(`https://wa.me/${ph}?text=${text}`);
      }
    }
  } catch (err) {
    toast("تعذر حفظ الحركة", "err");
    console.error(err);
  } finally {
    btns.forEach((b) => b && (b.disabled = false));
  }
}

async function saveCreditLimit() {
  if (state.role !== "owner" || !state.activeCustId || !requireActive()) return;
  const c = state.customers.find((x) => x.id === state.activeCustId);
  if (!c) return;
  const limit = parseMoney($("sc-limit")?.value);
  try {
    await commitSmart(updateDoc(doc(db, "shops", state.shopId, "customers", c.id), { creditLimit: limit, updatedAt: serverTimestamp() }));
    toast(limit > 0 ? "تم حفظ الحد الائتماني" : "تم إلغاء الحد الائتماني");
    if (limit > 0 && Number(c.balance || 0) >= limit) toast(`تنبيه: ${c.name} تجاوز هذا الحد حالياً`, "err");
  } catch (err) { console.error(err); toast("تعذر حفظ الحد الائتماني", "err"); }
}

async function deleteCustomer() {
  const c = state.customers.find((x) => x.id === state.activeCustId);
  if (!c || !canDo("delCustomer") || !requireActive()) return;
  if (!confirm(`حذف الزبون «${c.name}» نهائياً مع كل حركاته؟ لا يمكن التراجع.`)) return;
  const bal = Number(c.balance || 0);
  const balU = Number(c.balanceUsd || 0);
  if ((bal !== 0 || !near0(balU)) && !confirm(`تنبيه: مجموع دين هذا الزبون ${debtSummary(bal, balU)} وليس صفراً. هل أنت متأكد من حذفه؟`)) return;
  const txs = state.transactions.filter((t) => t.customerId === c.id);
  const n = normPhone(c.phone || "");
  try {
    const first = writeBatch(db);
    first.delete(doc(db, "shops", state.shopId, "customers", c.id));
    if (n) first.delete(doc(db, "shops", state.shopId, "customerPhones", n));
    txs.slice(0, 450).forEach((t) => first.delete(doc(db, "shops", state.shopId, "transactions", t.id)));
    await commitSmart(first.commit());
    for (let i = 450; i < txs.length; i += 450) {
      const b = writeBatch(db);
      txs.slice(i, i + 450).forEach((t) => b.delete(doc(db, "shops", state.shopId, "transactions", t.id)));
      await commitSmart(b.commit());
    }
    state.activeCustId = null;
    $("sheet-cust")?.classList.add("hidden");
    toast("تم حذف الزبون");
  } catch (err) {
    console.error(err);
    toast("تعذر حذف الزبون", "err");
  }
}

function renderAlerts() {
  const box = $("alerts-card");
  if (!box) return;
  const unread = state.alerts.filter((x) => x.read === false).slice(0, 5);
  box.classList.toggle("hidden", !unread.length);
  box.innerHTML = unread.map((x) => `
    <div class="alert-box"><b>⚠ ${esc(x.customerName)} بلغ الحد الائتماني</b>
      مجموع الدين ${fmt(x.balance)} د.ع من حد ${fmt(x.limit)} د.ع${x.byName ? " • بواسطة " + esc(x.byName) : ""}
      <button type="button" class="btn sm ghost" style="margin-top:8px" data-al="${esc(x.id)}">تمت المراجعة</button>
    </div>`).join("");
  box.querySelectorAll("[data-al]").forEach((b) => b.addEventListener("click", () => {
    updateDoc(doc(db, "shops", state.shopId, "alerts", b.dataset.al), { read: true }).catch((e) => console.error(e));
  }));
}

/* ================= أدوات مساعدة ================= */
const AUTH_ERRORS = {
  "auth/invalid-credential": "بيانات الدخول غير صحيحة",
  "auth/wrong-password": "كلمة المرور غير صحيحة",
  "auth/user-not-found": "الحساب غير موجود",
  "auth/email-already-in-use": "هذا الرقم أو الإيميل مسجل مسبقاً، سجّل دخول بدل إنشاء حساب",
  "auth/weak-password": "كلمة المرور ضعيفة (6 أحرف على الأقل)",
  "auth/too-many-requests": "محاولات كثيرة، انتظر قليلاً ثم حاول مرة ثانية",
  "auth/network-request-failed": "تأكد من اتصال الإنترنت",
  "auth/account-exists-with-different-credential": "هذا الإيميل مسجل بطريقة دخول ثانية (مثل Google)، استخدمها للدخول",
  "auth/invalid-phone-number": "رقم الهاتف غير صحيح، اكتبه مثل 0770xxxxxxx",
  "auth/invalid-verification-code": "رمز التحقق غير صحيح",
  "auth/code-expired": "انتهت صلاحية الرمز، اطلب رمز جديد",
  "auth/operation-not-allowed": "طريقة الدخول هذي غير مفعّلة في Firebase",
  "auth/unauthorized-domain": "الدومين غير مضاف في Firebase (Authorized domains)",
  "auth/billing-not-enabled": "إرسال SMS يحتاج تفعيل خطة Blaze",
  "auth/quota-exceeded": "تجاوزت حد رسائل SMS، حاول لاحقاً"
};
const authErrMsg = (err) => AUTH_ERRORS[err?.code] || "حدث خطأ غير متوقع، حاول مرة ثانية";

function commitSmart(p, ms = 6000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve("queued"); } }, navigator.onLine ? ms : 0);
    p.then(() => { if (!done) { done = true; clearTimeout(t); resolve("ok"); } })
      .catch((e) => { if (!done) { done = true; clearTimeout(t); reject(e); } else console.error(e); });
  });
}

function requireActive() {
  if (isSubExpired(state.profile)) {
    toast("انتهى اشتراكك، جدّد الباقة للاستمرار", "err");
    return false;
  }
  return true;
}

async function ensureShop(user, extra = {}) {
  const ref = doc(db, "shops", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data();

  const refCode = user.uid.slice(0, 6).toUpperCase();
  let trialDays = 30;
  let validRefBy = "";

  if (extra.refBy && extra.refBy !== refCode) {
    try {
      const rSnap = await getDoc(doc(db, "referrals", extra.refBy));
      if (rSnap.exists()) {
        validRefBy = extra.refBy;
        trialDays = 45;
      }
    } catch (_) {}
  }

  const data = {
    ownerId: user.uid,
    shopName: extra.shopName || (user.displayName ? `نشاط ${user.displayName}` : "نشاطي الجديد"),
    phone: extra.phone || (user.phoneNumber || "").replace(/\D/g, ""),
    email: extra.email || user.email || "",
    refCode,
    referredBy: validRefBy,
    plan: "trial",
    trialEnd: new Date(Date.now() + trialDays * 86400000),
    createdAt: serverTimestamp()
  };

  await setDoc(ref, data);
  await setDoc(doc(db, "referrals", refCode), { shopId: user.uid, createdAt: serverTimestamp() }).catch(() => {});
  await setDoc(doc(db, "shops", user.uid, "publicProfile", "info"), {
    shopName: data.shopName,
    phone: data.phone,
    logoUrl: ""
  }, { merge: true }).catch(() => {});

  if (validRefBy) {
    await setDoc(doc(db, "referralClaims", user.uid), {
      newShopId: user.uid,
      refCode: validRefBy,
      createdAt: serverTimestamp()
    }).catch(() => {});
  }

  return data;
}

/* ================= المصاريف والتقارير ================= */
const EXP_CATS = ["إيجار", "رواتب وأجور", "كهرباء ومولدة", "نقل", "بضاعة", "أخرى"];

function renderFinance() {
  if (!$("ex-total")) return;
  const now = new Date();
  const inMonth = (v) => { const d = toDate(v) || now; return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); };
  const exp = state.expenses.filter((e) => inMonth(e.createdAt));
  const totalExp = exp.reduce((a, e) => a + Number(e.amount || 0), 0);
  const income = state.transactions.filter((t) => t.type === "pay" && t.currency !== "USD" && inMonth(t.createdAt)).reduce((a, t) => a + Number(t.amount || 0), 0);
  const net = income - totalExp;
  $("ex-total").textContent = fmt(totalExp);
  $("ex-income").textContent = fmt(income);
  $("ex-net").textContent = fmt(net);
  $("ex-net").className = net < 0 ? "debt" : "ok";

  const cats = $("ex-cats");
  if (cats) {
    const by = {};
    exp.forEach((e) => (by[e.category] = (by[e.category] || 0) + Number(e.amount || 0)));
    cats.innerHTML = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="row"><span>${esc(k)}</span><b>${fmt(v)} د.ع</b></div>`).join("") || `<div class="empty">لا مصاريف هذا الشهر</div>`;
  }
  const list = $("ex-list");
  if (!list) return;
  if (!state.expenses.length) { list.innerHTML = `<div class="empty">لا توجد مصاريف مسجلة</div>`; return; }
  list.innerHTML = state.expenses.slice(0, 40).map((e) => {
    const d = toDate(e.createdAt) || now;
    return `<div class="txi"><div><b>${esc(e.category)}</b><div class="mute"><small>${esc(e.note || "—")} • ${esc(e.byName || "")}</small></div></div>
      <div style="text-align:end"><b class="debt">-${fmt(e.amount)} د.ع</b><time style="display:block">${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}</time>
      <button type="button" class="link-btn owner-only" data-del-exp="${esc(e.id)}" style="margin:0;padding:0;color:var(--debt)">حذف</button></div></div>`;
  }).join("");
  list.querySelectorAll("[data-del-exp]").forEach((b) => b.addEventListener("click", () => {
    if (!confirm("حذف هذا المصروف؟")) return;
    withBusy(b, () => commitSmart(deleteDoc(doc(db, "shops", state.shopId, "expenses", b.dataset.delExp))));
  }));
}

async function addExpense(e) {
  e.preventDefault();
  if (!state.shopId || !requireActive() || !canDo("expenses") || !hasTier("growth")) return;
  const amount = parseMoney($("ex-amount")?.value);
  if (!(amount > 0)) return toast("أدخل مبلغاً صحيحاً", "err");
  await withBusy(e.target.querySelector('button[type="submit"]'), async () => {
    try {
      await commitSmart(setDoc(doc(collection(db, "shops", state.shopId, "expenses")), {
        amount, category: $("ex-cat").value, note: ($("ex-note")?.value || "").trim(),
        by: state.user.uid, byName: state.staffName, createdAt: serverTimestamp()
      }));
      e.target.reset();
      toast("تمت إضافة المصروف");
    } catch (err) { console.error(err); toast("تعذر حفظ المصروف", "err"); }
  });
}

/* ================= صورة / شعار النشاط ================= */
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const max = 320;
        let w = img.width, h = img.height;
        if (w > h && w > max) { h = Math.round((h * max) / w); w = max; }
        else if (h > max) { w = Math.round((w * max) / h); h = max; }
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function onLogoPicked(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file || state.role !== "owner" || !state.shopId || !requireActive()) return;
  try {
    const logoUrl = await compressImage(file);
    await updateDoc(doc(db, "shops", state.shopId), { logoUrl });
    await setDoc(doc(db, "shops", state.shopId, "publicProfile", "info"), { logoUrl }, { merge: true });
    state.profile = { ...state.profile, logoUrl };
    if ($("set-logo-preview")) $("set-logo-preview").src = logoUrl;
    toast("تم تحديث صورة النشاط");
  } catch (err) {
    console.error(err);
    toast("تعذر رفع الصورة", "err");
  }
}

/* ================= كشف الحساب للطباعة ومشاركة PDF ================= */
async function toDataUrl(url) {
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(""); r.readAsDataURL(blob); });
  } catch (_) { return ""; }
}

function buildStatementHtml(c) {
  const ownerName = state.profile?.ownerName || state.profile?.shopName || "";
  const run = { IQD: 0, USD: 0 };
  const rows = state.transactions.filter((t) => t.customerId === c.id).slice().reverse().map((t) => {
    const a = Number(t.amount || 0), debt = t.type === "debt";
    const cur = t.currency === "USD" ? "USD" : "IQD";
    run[cur] = Math.round((run[cur] + (debt ? a : -a)) * 100) / 100;
    const d = toDate(t.createdAt) || new Date();
    return `<tr><td>${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}</td><td>${debt ? "دين" : "تسديد"}${t.note ? " - " + esc(t.note) : ""}</td><td>${debt ? money(a, cur) : ""}</td><td>${debt ? "" : money(a, cur)}</td><td>${money(run[cur], cur)}</td><td>${esc(t.byName || ownerName)}</td></tr>`;
  }).join("");
  const rawLogo = state.profile?.logoUrl || "";
  const safeLogo = /^(https?:\/\/|data:image\/(png|jpe?g|webp);base64,)/i.test(rawLogo) ? rawLogo : "";
  const defaultLogo = new URL("icon-192.png", location.href).href;
  const shopName = esc(state.profile?.shopName || "دفتر الديون");
  const today = new Date().toLocaleDateString("en-GB");
  const footerHtml = state.profile?.receiptFooter ? `<p style="margin-top:18px;color:#555;font-size:13px;text-align:center">${esc(state.profile.receiptFooter)}</p>` : "";
  return {
    ownerName,
    rows,
    safeLogo,
    defaultLogo,
    shopName,
    today,
    footerHtml,
    build: (logoSrc) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>كشف حساب - ${esc(c.name)}</title>
    <style>
      @page{size:A4;margin:14mm}
      body{font-family:Tahoma,Arial,sans-serif;color:#111;margin:0;background:#fff}
      .page{min-height:258mm;display:flex;flex-direction:column;padding:12px}
      .head{text-align:center;margin-bottom:12px}
      .head img{width:86px;height:86px;border-radius:16px;object-fit:cover}
      h1{margin:6px 0 2px;font-size:22px}
      .meta{text-align:center;margin-bottom:6px}
      table{width:100%;border-collapse:collapse;margin-top:14px}
      th,td{border:1px solid #bbb;padding:7px;text-align:center;font-size:14px}
      th{background:#eee}
      .sum{margin-top:14px;font-size:17px;font-weight:700;text-align:center}
      .sig{margin-top:auto;padding-top:56px;display:flex;flex-direction:row;direction:ltr;justify-content:space-between;align-items:flex-start;break-inside:avoid;page-break-inside:avoid}
      .sig>div{width:42%;text-align:center;font-size:13px;color:#444;direction:rtl;min-height:96px}
      .sig b{display:block;font-size:15px;color:#111;margin-top:4px}
      .sig i{display:block;font-style:normal;font-weight:700;color:#111;font-size:14px}
    </style></head>
    <body>
      <div class="page">
        <div class="head"><img src="${esc(logoSrc)}" alt=""><h1>${shopName}</h1></div>
        <div class="meta">كشف حساب الزبون: <b>${esc(c.name)}</b> ${c.phone ? "<small>(" + esc(c.phone) + ")</small>" : ""}</div>
        <table><thead><tr><th>التاريخ</th><th>البيان</th><th>مدين (دين)</th><th>دائن (تسديد)</th><th>مجموع الدين</th><th>بواسطة</th></tr></thead><tbody>${rows || '<tr><td colspan="6">لا توجد حركات</td></tr>'}</tbody></table>
        <div class="sum">مجموع الدين المتبقي: ${debtSummary(c.balance, c.balanceUsd)}</div>${footerHtml}
        <div class="sig"><div><i>توقيع الزبون</i><b>${esc(c.name)}</b>${today}</div><div><i>توقيع النشاط</i><b>${shopName}</b>${today}</div></div>
      </div>
    </body></html>`
  };
}

async function shareStatementHtml(html, fileBaseName, titleText) {
  const Share = cap("Share");
  const Filesystem = cap("Filesystem");
  const safeName = `${fileBaseName || "statement"}.html`;

  if (IS_NATIVE && Filesystem && Share && typeof Filesystem.writeFile === "function" && typeof Share.share === "function") {
    try {
      const bytes = new TextEncoder().encode(html);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      const saved = await Filesystem.writeFile({
        path: safeName,
        data: btoa(bin),
        directory: "CACHE"
      });
      if (saved?.uri) {
        await Share.share({
          title: titleText || "كشف حساب",
          url: saved.uri,
          dialogTitle: "مشاركة أو حفظ كشف الحساب"
        });
        return;
      }
    } catch (err) {
      console.warn("shareStatementHtml:", err);
      toast("تعذر فتح المشاركة، جاري المحاولة كملف...", "err");
    }
  }

  if (navigator.share) {
    try {
      const file = new File([html], safeName, { type: "text/html;charset=utf-8" });
      await navigator.share({ title: titleText || "كشف حساب", files: [file] });
      return;
    } catch (_) {}
  }

  try {
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    toast("تم تنزيل ملف كشف الحساب");
  } catch (_) {
    toast("تعذر حفظ الملف على هذا الجهاز", "err");
  }
}

function openPrintModal(html, titleText, fileBaseName) {
  document.getElementById("df-print-modal")?.remove();

  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  const styleMatch = html.match(/<style[^>]*>([\s\S]*)<\/style>/i);
  const innerBody = bodyMatch ? bodyMatch[1] : html;
  const innerStyle = styleMatch ? styleMatch[1] : "";

  const modal = document.createElement("div");
  modal.id = "df-print-modal";
  modal.dataset.html = html;
  modal.dataset.fileBase = fileBaseName || "statement";
  modal.dataset.titleText = titleText || "كشف حساب";
  modal.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.88);display:flex;flex-direction:column;padding:10px;gap:8px;pointer-events:auto";

  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;gap:8px;justify-content:space-between;align-items:center;background:#0f172a;color:#fff;padding:10px 12px;border-radius:12px;flex-wrap:wrap;position:relative;z-index:2";

  const title = document.createElement("b");
  title.style.cssText = "font-size:14px";
  title.textContent = titleText || "معاينة كشف الحساب";

  const actions = document.createElement("div");
  actions.style.cssText = "display:flex;gap:8px";

  const btnPrint = document.createElement("button");
  btnPrint.type = "button";
  btnPrint.id = "df-modal-print";
  btnPrint.textContent = "طباعة / PDF";
  btnPrint.style.cssText = "background:#2563eb;color:#fff;border:0;border-radius:8px;padding:10px 14px;font-weight:700;cursor:pointer;touch-action:manipulation";

  const btnShare = document.createElement("button");
  btnShare.type = "button";
  btnShare.id = "df-modal-share";
  btnShare.textContent = "مشاركة / حفظ";
  btnShare.style.cssText = "background:#059669;color:#fff;border:0;border-radius:8px;padding:10px 12px;font-weight:700;cursor:pointer;touch-action:manipulation";

  const btnClose = document.createElement("button");
  btnClose.type = "button";
  btnClose.id = "df-modal-close";
  btnClose.textContent = "إغلاق";
  btnClose.style.cssText = "background:#dc2626;color:#fff;border:0;border-radius:8px;padding:10px 12px;font-weight:700;cursor:pointer;touch-action:manipulation";

  const viewer = document.createElement("div");
  viewer.style.cssText = "flex:1;overflow:auto;background:#fff;border-radius:12px;padding:8px;-webkit-overflow-scrolling:touch;position:relative;z-index:1";

  const scopedStyle = innerStyle
    .replace(/body\s*\{/g, ".df-sheet-body{")
    .replace(/@page[\s\S]*?\}\s*/g, "");

  viewer.innerHTML = `<style>${scopedStyle}</style><div class="df-sheet-body">${innerBody}</div>`;

  actions.append(btnPrint, btnShare, btnClose);
  bar.append(title, actions);
  modal.append(bar, viewer);
  document.body.appendChild(modal);
}

if (!window.__dfPrintDelegated) {
  window.__dfPrintDelegated = true;
  document.addEventListener("click", async (ev) => {
    const modal = document.getElementById("df-print-modal");
    if (!modal) return;

    if (ev.target.closest("#df-modal-close")) {
      ev.preventDefault();
      ev.stopPropagation();
      modal.remove();
      return;
    }

    if (ev.target.closest("#df-modal-share")) {
      ev.preventDefault();
      ev.stopPropagation();
      toast("جاري تجهيز الملف...");
      await shareStatementHtml(modal.dataset.html || "", modal.dataset.fileBase, modal.dataset.titleText);
      return;
    }

    if (ev.target.closest("#df-modal-print")) {
      ev.preventDefault();
      ev.stopPropagation();
      try {
        window.print();
      } catch (_) {
        await shareStatementHtml(modal.dataset.html || "", modal.dataset.fileBase, modal.dataset.titleText);
      }
    }
  }, true);
}

async function printStatement() {
  const c = state.customers.find((x) => x.id === state.activeCustId);
  if (!c) return;
  if (!hasTier("growth")) return toast("طباعة كشف الحساب متوفرة من باقة «بلاس» فما فوق", "err");

  const meta = buildStatementHtml(c);
  const logoSrc = meta.safeLogo || (IS_NATIVE ? await toDataUrl(meta.defaultLogo) : meta.defaultLogo);
  const html = meta.build(logoSrc);
  const titleText = `كشف حساب - ${c.name}`;
  const fileBaseName = `statement_${String(c.id || "cust").replace(/[^\w-]/g, "_")}`;

  if (IS_NATIVE) suppressLock();
  openPrintModal(html, titleText, fileBaseName);
}

/* ================= الفريق ================= */
async function createStaffAuthUser(email, pw) {
  const sec = initializeApp(firebaseConfig, "staff-" + Date.now());
  try {
    const a = getAuth(sec);
    const cred = await createUserWithEmailAndPassword(a, email, pw);
    await signOut(a);
    return cred.user.uid;
  } finally {
    await deleteApp(sec).catch(() => {});
  }
}

function renderTeam() {
  renderPayroll();
  const list = $("team-list");
  if (!list) return;
  const max = TIER_MAX_STAFF[state.tier];
  const used = state.staff.length;
  $("team-quota").textContent = max === Infinity ? `${used} / غير محدود` : `${used} / ${max}`;
  list.innerHTML = used ? state.staff.sort((a, b) => a.id.localeCompare(b.id)).map((m) => `
    <div class="staff-item"><div><b>${esc(m.name)}</b> <span class="pill" style="margin:0">${esc(ROLE_NAMES[m.role] || m.role)}</span>
      <div class="mute"><small style="direction:ltr;display:inline-block">${esc(m.loginId || "")}</small> ${m.active ? "" : "<small class='debt'>• موقوف</small>"}</div></div>
      <div style="display:flex;gap:6px"><button type="button" class="btn sm ghost" data-st="toggle" data-slot="${esc(m.id)}">${m.active ? "إيقاف" : "تفعيل"}</button>
      <button type="button" class="btn sm danger" data-st="remove" data-slot="${esc(m.id)}">إزالة</button></div></div>`).join("")
    : `<div class="empty">لم تضف موظفين بعد</div>`;
  list.querySelectorAll("[data-st]").forEach((b) => b.addEventListener("click", () => staffAction(b)));

  const full = used >= max;
  $("team-form-wrap")?.classList.toggle("hidden", full);
  $("team-full")?.classList.toggle("hidden", !full);
  const sel = $("st-role");
  if (sel) {
    const usedRoles = state.staff.map((m) => m.role);
    let roles = state.tier === "starter" ? ["worker"] : state.tier === "growth" ? ["accountant", "worker"].filter((r) => !usedRoles.includes(r)) : ["worker", "accountant"];
    sel.innerHTML = roles.map((r) => `<option value="${r}">${ROLE_NAMES[r]}</option>`).join("");
    syncPermBoxes();
  }
}

function syncPermBoxes() {
  const p = DEFAULT_PERMS[$("st-role")?.value] || DEFAULT_PERMS.worker;
  if ($("sp-cust")) $("sp-cust").checked = p.addCustomer;
  if ($("sp-tx")) $("sp-tx").checked = p.addTx;
  if ($("sp-exp")) $("sp-exp").checked = p.expenses;
  if ($("sp-del")) $("sp-del").checked = !!p.delCustomer;
}

async function addStaff(e) {
  e.preventDefault();
  if (state.role !== "owner" || !requireActive()) return;
  const name = ($("st-name")?.value || "").trim();
  const loginId = ($("st-id")?.value || "").trim();
  const pw = $("st-pw")?.value || "";
  const role = $("st-role")?.value;
  const email = authEmail(loginId);
  const slot = nextStaffSlot(state.staff);

  if (!name) return toast("أدخل اسم الموظف", "err");
  if (!email) return toast("أدخل رقم هاتف عراقي صحيح (11 رقم مثل 0770xxxxxxx) أو إيميل صحيح", "err");
  if (pw.length < 6) return toast("كلمة المرور يجب أن تكون 6 أحرف على الأقل", "err");
  if (!role) return toast("اختر وظيفة الموظف", "err");
  if (!slot || state.staff.length >= TIER_MAX_STAFF[state.tier]) return toast("وصلت للحد الأقصى لعدد الموظفين في باقتك", "err");

  const perms = hasTier("pro")
    ? { addCustomer: $("sp-cust").checked, addTx: $("sp-tx").checked, expenses: $("sp-exp").checked && true, delCustomer: !!$("sp-del")?.checked }
    : { ...DEFAULT_PERMS[role] };
  await withBusy(e.target.querySelector('button[type="submit"]'), async () => {
    let uid;
    try { uid = await createStaffAuthUser(email, pw); } catch (err) { return toast(authErrMsg(err), "err"); }
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, "shops", state.shopId, "staff", slot), { uid, name, loginId, role, perms, active: true, createdAt: serverTimestamp() });
      batch.set(doc(db, "staffIndex", uid), { shopId: state.shopId, slot, role, perms, active: true, name });
      await batch.commit();
      e.target.reset();
      toast("تمت إضافة الموظف، أعطه رقمه وكلمة المرور ليدخل");
    } catch (err) { console.error(err); toast("تعذر حفظ الموظف، تحقق من باقتك", "err"); }
  });
}

async function staffAction(btn) {
  const m = state.staff.find((x) => x.id === btn.dataset.slot);
  if (!m) return;
  const remove = btn.dataset.st === "remove";
  if (remove && !confirm(`إزالة ${m.name} نهائياً من الفريق؟`)) return;
  await withBusy(btn, async () => {
    try {
      const batch = writeBatch(db);
      const sRef = doc(db, "shops", state.shopId, "staff", m.id);
      const iRef = doc(db, "staffIndex", m.uid);
      if (remove) { batch.delete(sRef); batch.delete(iRef); }
      else { batch.update(sRef, { active: !m.active }); batch.update(iRef, { active: !m.active }); }
      await batch.commit();
    } catch (err) { console.error(err); toast("تعذر تنفيذ العملية", "err"); }
  });
}

/* ================= تسجيل الدخول والمصادقة ================= */
async function handleLogin(e) {
  e.preventDefault();
  const id = ($("l-id")?.value || "").trim();
  const pw = $("l-pw")?.value || "";
  const email = authEmail(id);
  if (!email || !pw) return toast("أدخل رقم الهاتف/الإيميل وكلمة المرور", "err");

  const btn = e.target.querySelector('button[type="submit"]');
  setBtnLoading(btn, true);
  try {
    bioUnlocked = true;
    await signInWithEmailAndPassword(auth, email, pw);
    toast("أهلاً بعودتك!");
  } catch (err) {
    toast(authErrMsg(err), "err");
  } finally {
    setBtnLoading(btn, false);
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const shopName = ($("r-shop")?.value || "").trim();
  const id = ($("r-id")?.value || "").trim();
  const pw = $("r-pw")?.value || "";
  const refBy = ($("r-ref")?.value || "").trim().toUpperCase();
  const email = authEmail(id);
  if (!shopName) return toast("أدخل اسم النشاط", "err");
  if (!email) return toast("أدخل رقم هاتف عراقي صحيح أو إيميل صحيح", "err");
  if (pw.length < 6) return toast("كلمة المرور يجب أن تكون 6 أحرف على الأقل", "err");

  const btn = e.target.querySelector('button[type="submit"]');
  setBtnLoading(btn, true);
  try {
    bioUnlocked = true;
    state.pendingShop = { shopName, phone: normPhone(id), email, refBy };
    await createUserWithEmailAndPassword(auth, email, pw);
    toast("تم إنشاء حساب نشاطك بنجاح!");
  } catch (err) {
    state.pendingShop = null;
    toast(authErrMsg(err), "err");
  } finally {
    setBtnLoading(btn, false);
  }
}

async function socialSignIn(provider, label) {
  try {
    bioUnlocked = true;
    await signInWithPopup(auth, provider);
    toast(`تم تسجيل الدخول عبر ${label}`);
  } catch (err) {
    if (err.code === "auth/popup-closed-by-user" || err.code === "auth/cancelled-popup-request") return;
    if (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment") {
      return signInWithRedirect(auth, provider);
    }
    toast(authErrMsg(err), "err");
  }
}

async function handleGoogleSignIn() {
  if (!IS_NATIVE) return socialSignIn(new GoogleAuthProvider(), "Google");
  const FA = cap("FirebaseAuthentication");
  if (!FA) return toast("تسجيل Google يحتاج تحديث التطبيق", "err");
  suppressLock();
  bioUnlocked = true;
  try {
    const res = await FA.signInWithGoogle();
    const idToken = res?.credential?.idToken;
    if (!idToken) throw new Error("no-id-token");
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, res?.credential?.accessToken || undefined));
    toast("تم تسجيل الدخول عبر Google");
  } catch (err) {
    bioUnlocked = false;
    const msg = String(err?.message || err);
    if (/cancel|12501|dismiss/i.test(msg)) return;
    console.error(err);
    if (/\b10\b|developer/i.test(msg)) return toast("إعداد Google غير مكتمل: تأكد من بصمة SHA-1 في Firebase", "err");
    toast(err?.code ? authErrMsg(err) : "تعذر تسجيل الدخول عبر Google", "err");
  }
}

let phoneConfirm = null;
let recaptcha = null;
let phoneVerificationId = null;
let phoneListeners = [];

async function clearPhoneListeners() {
  for (const h of phoneListeners) { try { await h.remove(); } catch (_) {} }
  phoneListeners = [];
}

function resetPhoneSheet() {
  phoneConfirm = null;
  phoneVerificationId = null;
  clearPhoneListeners();
  $("ph-otp-box")?.classList.add("hidden");
  document.querySelectorAll(".otp-digit").forEach((d) => (d.value = ""));
  if (recaptcha) { try { recaptcha.clear(); } catch (_) {} recaptcha = null; }
}

async function sendPhoneCode() {
  const raw = ($("ph-number")?.value || "").trim();
  const phone = raw.startsWith("+") ? "+" + raw.replace(/\D/g, "") : toE164Phone(raw);
  if (!phone) return toast("اكتب الرقم مثل 0770xxxxxxx", "err");

  const btn = $("btn-ph-send");
  setBtnLoading(btn, true);

  if (IS_NATIVE) {
    const FA = cap("FirebaseAuthentication");
    if (!FA) { setBtnLoading(btn, false, "إرسال الرمز"); return toast("الدخول بالهاتف يحتاج تحديث التطبيق", "err"); }
    const done = (msg, type) => { setBtnLoading(btn, false, "إرسال الرمز"); if (msg) toast(msg, type); };
    try {
      await clearPhoneListeners();
      phoneVerificationId = null;
      phoneListeners.push(await FA.addListener("phoneCodeSent", (ev) => {
        phoneVerificationId = ev?.verificationId || null;
        $("ph-otp-box")?.classList.remove("hidden");
        document.querySelector(".otp-digit")?.focus();
        done("تم إرسال رمز التحقق");
      }));
      phoneListeners.push(await FA.addListener("phoneVerificationFailed", (ev) => done(ev?.message || "تعذر إرسال الرمز", "err")));
      suppressLock();
      FA.signInWithPhoneNumber({ phoneNumber: phone }).catch((err) => { console.error(err); done(authErrMsg(err), "err"); });
      setTimeout(() => { if (!phoneVerificationId) done(); }, 60000);
    } catch (err) { console.error(err); done(authErrMsg(err), "err"); }
    return;
  }

  try {
    if (!recaptcha) recaptcha = new RecaptchaVerifier(auth, "recaptcha-container", { size: "invisible" });
    phoneConfirm = await signInWithPhoneNumber(auth, phone, recaptcha);
    $("ph-otp-box")?.classList.remove("hidden");
    document.querySelector(".otp-digit")?.focus();
    toast("تم إرسال رمز التحقق");
  } catch (err) {
    console.error(err);
    if (recaptcha) { try { recaptcha.clear(); } catch (_) {} recaptcha = null; }
    toast(authErrMsg(err), "err");
  } finally {
    setBtnLoading(btn, false, "إرسال الرمز");
  }
}

async function verifyPhoneCode() {
  const code = [...document.querySelectorAll(".otp-digit")].map((d) => d.value).join("");
  if (code.length !== 6 || (!phoneConfirm && !phoneVerificationId)) return toast("أدخل الرمز المكوّن من 6 أرقام", "err");
  const btn = $("btn-ph-verify");
  setBtnLoading(btn, true);
  try {
    bioUnlocked = true;
    if (phoneVerificationId) await signInWithCredential(auth, PhoneAuthProvider.credential(phoneVerificationId, code));
    else await phoneConfirm.confirm(code);
    $("sheet-phone")?.classList.add("hidden");
    resetPhoneSheet();
    toast("تم تسجيل الدخول");
  } catch (err) {
    bioUnlocked = false;
    toast(authErrMsg(err), "err");
  } finally {
    setBtnLoading(btn, false, "تأكيد الدخول");
  }
}

async function handleForgot() {
  const id = ($("l-id")?.value || "").trim();
  if (!id) return toast("اكتب رقم هاتفك أو إيميلك أعلاه ثم اضغط «نسيت كلمة المرور»", "err");
  try {
    await apiPost(SEND_RESET_API, { loginId: id });
    toast("إذا كان للحساب بريد استرداد أرسلنا له رابط تغيير كلمة المرور. إن لم يصلك خلال دقائق تواصل مع الدعم", "ok");
  } catch (err) {
    toast(err.message || "تعذر إرسال الرابط", "err");
  }
}

let resetToken = "";
function checkResetLink() {
  const m = location.hash.match(/^#reset-pass\?(.*)$/);
  if (!m) return;
  resetToken = new URLSearchParams(m[1]).get("token") || "";
  if (resetToken) $("sheet-reset")?.classList.remove("hidden");
}
async function submitReset(e) {
  e.preventDefault();
  const pw = $("rs-pass")?.value || "";
  if (pw.length < 6) return toast("كلمة المرور 6 أحرف على الأقل", "err");
  await withBusy(e.target.querySelector('button[type="submit"]'), async () => {
    try {
      await apiPost(RESET_PASSWORD_API, { token: resetToken, newPassword: pw });
      history.replaceState(null, "", location.pathname + location.search);
      $("sheet-reset")?.classList.add("hidden");
      e.target.reset();
      toast("تم تغيير كلمة المرور، سجّل دخولك الآن");
    } catch (err) { toast(err.message || "الرابط غير صالح أو منتهي", "err"); }
  });
}

/* ================= التهيئة وربط الأحداث ================= */
function bindEvents() {
  updateWaAutoUI();
  ["ex-amount", "new-c-limit", "sc-limit", "pr-base", "pr-bonus", "pr-ded"].forEach(bindMoney);
  bindTxAmount();
  ["pr-base", "pr-bonus", "pr-ded"].forEach((id) => $(id)?.addEventListener("input", calcPayrollNet));
  $("btn-save-limit")?.addEventListener("click", (e) => withBusy(e.currentTarget, saveCreditLimit));
  $("sc-delete")?.addEventListener("click", (e) => withBusy(e.currentTarget, deleteCustomer));
  $("btn-pr-pay")?.addEventListener("click", (e) => withBusy(e.currentTarget, payPayroll));
  $("btn-pr-close")?.addEventListener("click", () => $("sheet-payroll")?.classList.add("hidden"));
  $("form-heir")?.addEventListener("submit", submitHeir);
  $("btn-heir-remove")?.addEventListener("click", (e) => withBusy(e.currentTarget, removeHeir));
  $("form-reset")?.addEventListener("submit", submitReset);
  checkResetLink();

  $("btn-toggle-wa-auto")?.addEventListener("click", () => {
    if (state.role !== "owner") return;
    const next = localStorage.getItem("df_wa_auto") === "1" ? "0" : "1";
    localStorage.setItem("df_wa_auto", next);
    updateWaAutoUI();
    toast(next === "1" ? "تم تشغيل رسالة الواتساب التلقائية" : "تم إيقاف رسالة الواتساب التلقائية");
  });

  $("btn-share-ref")?.addEventListener("click", async () => {
    const code = ($("my-ref-code")?.textContent || "").trim();
    const url = `${PUBLIC_BASE}?ref=${code}`;
    const text = `سجّل في تطبيق دفتر الديون لإدارة ديون نشاطك، واستخدم رمز الإحالة (${code}) حتى تحصل أنت وأنا على 15 يوم مجاناً!\n${url}`;
    if (navigator.share) {
      await navigator.share({ title: "دفتر الديون", text, url }).catch(() => {});
    } else {
      await navigator.clipboard?.writeText(text).catch(() => {});
      toast("تم نسخ رسالة الدعوة ورمز الإحالة!");
    }
  });

  $("nav-home")?.addEventListener("click", () => showTab("home"));
  $("nav-cust")?.addEventListener("click", () => showTab("cust"));
  $("nav-set")?.addEventListener("click", () => showTab("set"));
  $("nav-exp")?.addEventListener("click", () => showTab("exp"));
  $("nav-team")?.addEventListener("click", () => showTab("team"));
  $("form-expense")?.addEventListener("submit", addExpense);
  $("form-staff")?.addEventListener("submit", addStaff);
  $("st-role")?.addEventListener("change", syncPermBoxes);
  $("sc-print")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => printStatement()));
  if ($("ex-cat")) $("ex-cat").innerHTML = EXP_CATS.map((c) => `<option value="${c}">${c}</option>`).join("");

  $("set-logo-input")?.addEventListener("click", () => suppressLock());
  $("set-logo-input")?.addEventListener("change", onLogoPicked);
  $("btn-toggle-notif")?.addEventListener("click", (e) => withBusy(e.currentTarget, toggleNotifications));
  $("btn-copy-df")?.addEventListener("click", async () => {
    const v = ($("my-df-id")?.textContent || "").trim();
    if (!v || v === "—") return;
    await navigator.clipboard?.writeText(v).catch(() => {});
    toast("تم نسخ المعرّف");
  });
  $("cust-search")?.addEventListener("input", renderCustomers);
  $("form-login")?.addEventListener("submit", handleLogin);
  $("form-register")?.addEventListener("submit", handleRegister);
  $("btn-google")?.addEventListener("click", (e) => withBusy(e.currentTarget, handleGoogleSignIn));
  $("btn-ph-send")?.addEventListener("click", sendPhoneCode);
  $("btn-ph-verify")?.addEventListener("click", verifyPhoneCode);
  $("btn-ph-close")?.addEventListener("click", resetPhoneSheet);
  $("btn-forgot")?.addEventListener("click", (e) => withBusy(e.currentTarget, handleForgot));
  $("btn-logout")?.addEventListener("click", (e) => withBusy(e.currentTarget, async () => {
    bioUnlocked = false;
    await signOut(auth);
  }));

  $("btn-open-add-cust")?.addEventListener("click", () => $("sheet-add-cust")?.classList.remove("hidden"));
  $("btn-close-add-cust")?.addEventListener("click", () => $("sheet-add-cust")?.classList.add("hidden"));
  $("form-add-cust")?.addEventListener("submit", addCustomer);

  $("btn-close-cust")?.addEventListener("click", () => {
    state.activeCustId = null;
    $("sheet-cust")?.classList.add("hidden");
  });
  $("btn-tx-debt")?.addEventListener("click", (e) => withBusy(e.currentTarget, () => addTransaction("debt")));
  $("btn-tx-pay")?.addEventListener("click", (e) => withBusy(e.currentTarget, () => addTransaction("pay")));

  $("tab-login")?.addEventListener("click", () => {
    $("tab-login").classList.add("on");
    $("tab-reg").classList.remove("on");
    $("form-login").classList.remove("hidden");
    $("form-register").classList.add("hidden");
  });
  $("tab-reg")?.addEventListener("click", () => {
    $("tab-reg").classList.add("on");
    $("tab-login").classList.remove("on");
    $("form-register").classList.remove("hidden");
    $("form-login").classList.add("hidden");
  });
}

/* ================= مراقبة المصادقة ================= */
onAuthStateChanged(auth, async (user) => {
  state.user = user;
  $("splash")?.remove();
  if (!user) {
    clearListeners();
    state.profile = null;
    state.shopId = null;
    state.activeCustId = null;
    ["sheet-cust", "sheet-add-cust", "sheet-phone"].forEach((id) => $(id)?.classList.add("hidden"));
    $("bio-lock")?.classList.add("hidden");
    $("auth")?.classList.remove("hidden");
    $("app")?.classList.add("hidden");
    return;
  }

  $("auth")?.classList.add("hidden");

  const bioEnabled = localStorage.getItem("df_bio_enabled") === "1";
  if (bioEnabled && !bioUnlocked) {
    $("app")?.classList.add("hidden");
    $("bio-lock")?.classList.remove("hidden");
    if (IS_NATIVE) setTimeout(() => $("btn-bio-unlock")?.click(), 400);
  } else {
    $("bio-lock")?.classList.add("hidden");
    $("app")?.classList.remove("hidden");
  }

  state.role = "owner";
  state.perms = {};
  state.staffName = "";
  let shopId = user.uid;
  try {
    const ixSnap = await getDoc(doc(db, "staffIndex", user.uid));
    if (ixSnap.exists()) {
      const ix = ixSnap.data();
      if (!ix.active) {
        toast("حسابك موقوف، تواصل مع صاحب النشاط", "err");
        await signOut(auth);
        return;
      }
      state.role = ix.role || "worker";
      state.perms = ix.perms || {};
      state.staffName = ix.name || "";
      shopId = ix.shopId;
      state.profile = (await getDoc(doc(db, "shops", shopId))).data();
    } else {
      const extra = state.pendingShop || {};
      state.pendingShop = null;
      state.profile = await ensureShop(user, extra);
      state.staffName = state.profile?.shopName || "";
    }
  } catch (err) {
    console.error("profile load error:", err);
    state.profile = state.profile || { shopName: "دفتر الديون" };
  }
  updateHeaderInfo();
  showTab("home");
  subscribeShopData(shopId);
  startLive();
  showDfId();
  ensureDfId();
  syncNotifications();
});

initTheme();
initLang();
initSettingsUI();
initExtras();
initNetworkBanner();
initInstallPrompt();
initBiometricEvents();
bindEvents();
initNativeBridge();
initContactsButton();
updateNotifUI();

getRedirectResult(auth).catch((err) => toast(authErrMsg(err), "err"));

if ("serviceWorker" in navigator && !IS_NATIVE) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((e) => console.warn("SW:", e));
  });
}

window.__appReady = true;
