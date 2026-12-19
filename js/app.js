import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  FacebookAuthProvider,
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
  increment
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
  PLANS
} from "./firebase-config.js?v=10";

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
  expenses: []
};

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
  const base = location.origin + location.pathname.replace(/\/[^/]*$/, "/");
  return `${base}statement.html?s=${encodeURIComponent(state.shopId)}&c=${encodeURIComponent(custId)}`;
}

/* ================= الباقات والصلاحيات ================= */
const TIER_RANK = { starter: 1, growth: 2, pro: 3 };
const TIER_NAMES = { starter: "الاقتصادية", growth: "بلاس", pro: "الشاملة" };
const TIER_MAX_STAFF = { starter: 1, growth: 2, pro: 5 };
const SLOTS = ["s1", "s2", "s3", "s4", "s5"];
const ROLE_NAMES = { worker: "عامل", accountant: "محاسب" };
const DEFAULT_PERMS = {
  worker: { addCustomer: true, addTx: true, expenses: false },
  accountant: { addCustomer: true, addTx: true, expenses: true }
};
const calcTier = (p) => (!p ? "starter" : p.plan === "trial" ? "pro" : TIER_RANK[p.tier] ? p.tier : "starter");
const hasTier = (min) => TIER_RANK[state.tier] >= TIER_RANK[min];
const canDo = (perm) => state.role === "owner" || !!state.perms?.[perm];

function applyAccess() {
  const b = document.body;
  ["starter", "growth", "pro"].forEach((t) => b.classList.toggle("tier-" + t, state.tier === t));
  b.classList.toggle("is-owner", state.role === "owner");
  b.classList.toggle("perm-addcust", canDo("addCustomer"));
  b.classList.toggle("perm-addtx", canDo("addTx"));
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

async function verifyBiometric() {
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
          displayName: state.profile?.shopName || "صاحب المحل"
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

/* ================= التبديل بين الصفحات والتبويبات ================= */
export function showTab(tabName) {
  state.tab = tabName;
  ["home", "cust", "exp", "team", "set"].forEach((t) => {
    const sec = $(`sec-${t}`);
    const nav = $(`nav-${t}`);
    if (sec) sec.classList.toggle("hidden", t !== tabName);
    if (nav) nav.classList.toggle("on", t === tabName);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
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

  // تحديث رمز الإحالة في الإعدادات
  const refCode = p.refCode || (state.shopId ? state.shopId.slice(0, 6).toUpperCase() : "");
  if ($("my-ref-code") && refCode) $("my-ref-code").textContent = refCode;

  state.tier = calcTier(p);
  applyAccess();
}
  if (expBanner) expBanner.classList.toggle("hidden", !expired);

  // تحديث رمز الإحالة في الإعدادات
  const refCode = p.refCode || (state.shopId ? state.shopId.slice(0, 6).toUpperCase() : "");
  if ($("my-ref-code") && refCode) $("my-ref-code").textContent = refCode;

  state.tier = calcTier(p);
  applyAccess();
}

/* ================= الاستماع للبيانات (Firestore) ================= */
function clearListeners() {
  if (state.unsubCust) state.unsubCust();
  if (state.unsubTx) state.unsubTx();
  if (state.unsubStaff) state.unsubStaff();
  if (state.unsubExp) state.unsubExp();
  state.unsubCust = state.unsubTx = state.unsubStaff = state.unsubExp = null;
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

  state.customers.forEach((c) => {
    const b = Number(c.balance || 0);
    if (b > 0) {
      totalDebt += b;
      debtorsCount++;
    }
  });

  state.transactions.forEach((t) => {
    if (t.type === "pay") totalPaid += Number(t.amount || 0);
  });

  if ($("hero-debt")) $("hero-debt").textContent = fmt(totalDebt);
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
          <b class="${isDebt ? "debt" : "ok"}">${isDebt ? "+" : "-"}${fmt(t.amount)} د.ع</b>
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
    const letter = (c.name || "ز").trim().charAt(0);
    return `
      <button class="cust" data-id="${esc(c.id)}">
        <div class="av">${esc(letter)}</div>
        <div class="cinfo">
          <b>${esc(c.name)}</b>
          <small>${esc(c.phone || "بدون رقم")}</small>
        </div>
        <div class="bal ${bal > 0 ? "debt" : "ok"}">
          ${fmt(bal)}
          <small>د.ع</small>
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
  renderCustomerSheet(id);
  $("sheet-cust")?.classList.remove("hidden");
}

function renderCustomerSheet(id) {
  const c = state.customers.find((x) => x.id === id);
  if (!c) return;
  if ($("sc-name")) $("sc-name").textContent = c.name || "";
  if ($("sc-phone")) $("sc-phone").textContent = c.phone || "بدون رقم";
  if ($("sc-bal")) {
    $("sc-bal").textContent = `${fmt(c.balance || 0)} د.ع`;
    $("sc-bal").className = Number(c.balance || 0) > 0 ? "debt" : "ok";
  }

  const waBtn = $("sc-wa");
  if (waBtn) {
    const ph = normPhone(c.phone || "");
    const link = customerStatementUrl(c.id);
    const msg = encodeURIComponent(
      `السلام عليكم ${c.name}،\nتحية طيبة من ${state.profile?.shopName || "المحل"}.\nمجموع الذمة الحالية المسجلة لدينا هو: ${fmt(c.balance || 0)} دينار عراقي.\nلمشاهدة كشف الحساب الكامل:\n${link}\nشكراً لتعاملكم معنا.`
    );
    waBtn.onclick = () => {
      if (!ph) return toast("لا يوجد رقم هاتف مسجل لهذا الزبون", "err");
      window.open(`https://wa.me/${ph}?text=${msg}`, "_blank");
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
          <b class="${isDebt ? "debt" : "ok"}">${isDebt ? "+" : "-"}${fmt(t.amount)} د.ع</b>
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

  const btn = e.target.querySelector('button[type="submit"]');
  setBtnLoading(btn, true);
  try {
    await commitSmart(setDoc(doc(collection(db, "shops", state.shopId, "customers")), {
      name,
      phone: normPhone(phone) || phone,
      balance: 0,
      createdAt: serverTimestamp()
    }));
    e.target.reset();
    $("sheet-add-cust")?.classList.add("hidden");
    toast("تمت إضافة الزبون بنجاح");
  } catch (err) {
    toast("حدث خطأ أثناء الإضافة", "err");
    console.error(err);
  } finally {
    setBtnLoading(btn, false);
  }
}

async function addTransaction(type) {
  if (!state.shopId || !state.activeCustId || !requireActive() || !canDo("addTx")) return;
  const amt = Number($("tx-amount")?.value || 0);
  const note = ($("tx-note")?.value || "").trim();
  if (!(amt > 0)) return toast("أدخل مبلغاً صحيحاً", "err");

  const c = state.customers.find((x) => x.id === state.activeCustId);
  if (!c) return;

  const batch = writeBatch(db);
  batch.set(doc(collection(db, "shops", state.shopId, "transactions")), {
    customerId: c.id,
    customerName: c.name,
    type,
    amount: amt,
    note,
    by: state.user.uid,
    byName: state.staffName,
    createdAt: serverTimestamp()
  });
  batch.update(doc(db, "shops", state.shopId, "customers", c.id), {
    balance: increment(type === "debt" ? amt : -amt),
    updatedAt: serverTimestamp()
  });

  const btns = [$("btn-tx-debt"), $("btn-tx-pay")];
  btns.forEach((b) => b && (b.disabled = true));
  try {
    await commitSmart(batch.commit());
    if ($("tx-amount")) $("tx-amount").value = "";
    if ($("tx-note")) $("tx-note").value = "";
    toast(type === "debt" ? "تم تسجيل الدين" : "تم تسجيل التسديد");

    // إرسال رسالة واتساب شبه تلقائية إذا كان الزر مفعّلاً من الإعدادات
    if (localStorage.getItem("df_wa_auto") === "1" && c.phone) {
      const ph = normPhone(c.phone);
      if (ph) {
        const link = customerStatementUrl(c.id);
        const newBal = Number(c.balance || 0) + (type === "debt" ? amt : -amt);
        const text = encodeURIComponent(
          `السلام عليكم ${c.name}،\n` +
          `تم تسجيل ${type === "debt" ? "دين جديد" : "تسديد دفعة"} بمبلغ: ${fmt(amt)} د.ع\n` +
          `الرصيد الحالي: ${fmt(newBal)} د.ع\n` +
          `بواسطة: ${state.staffName || state.profile?.shopName || "المحل"}\n` +
          `لمشاهدة كشف الحساب الكامل:\n${link}`
        );
        window.open(`https://wa.me/${ph}?text=${text}`, "_blank");
      }
    }
  } catch (err) {
    toast("تعذر حفظ الحركة", "err");
    console.error(err);
  } finally {
    btns.forEach((b) => b && (b.disabled = false));
  }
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

async function commitSmart(p) {
  if (navigator.onLine) await p;
  else p.catch((e) => console.error(e));
}

function requireActive() {
  if (isSubExpired(state.profile)) {
    toast("انتهى اشتراكك، جدّد الباقة للاستمرار", "err");
    return false;
  }
  return true;
}

// ينشئ ملف المحل تلقائياً + رمز الإحالة + 15 يوم إضافية عند وجود رمز إحالة صحيح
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
        trialDays = 45; // 30 + 15 يوم مجانية
      }
    } catch (_) {}
  }

  const data = {
    ownerId: user.uid,
    shopName: extra.shopName || (user.displayName ? `متجر ${user.displayName}` : "متجري الجديد"),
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

/* ================= المصاريف والتقارير (بلاس فما فوق) ================= */
const EXP_CATS = ["إيجار", "رواتب وأجور", "كهرباء ومولدة", "نقل", "بضاعة", "أخرى"];

function renderFinance() {
  if (!$("ex-total")) return;
  const now = new Date();
  const inMonth = (v) => { const d = toDate(v) || now; return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); };
  const exp = state.expenses.filter((e) => inMonth(e.createdAt));
  const totalExp = exp.reduce((a, e) => a + Number(e.amount || 0), 0);
  const income = state.transactions.filter((t) => t.type === "pay" && inMonth(t.createdAt)).reduce((a, t) => a + Number(t.amount || 0), 0);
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
  const amount = Number($("ex-amount")?.value || 0);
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

/* ================= كشف الحساب للطباعة (بلاس فما فوق) ================= */
function printStatement() {
  const c = state.customers.find((x) => x.id === state.activeCustId);
  if (!c || !hasTier("growth")) return;
  let run = 0;
  const rows = state.transactions.filter((t) => t.customerId === c.id).slice().reverse().map((t) => {
    const a = Number(t.amount || 0), debt = t.type === "debt";
    run += debt ? a : -a;
    const d = toDate(t.createdAt) || new Date();
    return `<tr><td>${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}</td><td>${debt ? "دين" : "تسديد"}${t.note ? " - " + esc(t.note) : ""}</td><td>${debt ? fmt(a) : ""}</td><td>${debt ? "" : fmt(a)}</td><td>${fmt(run)}</td></tr>`;
  }).join("");
  const logoHtml = state.profile?.logoUrl ? `<img src="${state.profile.logoUrl}" style="width:64px;height:64px;border-radius:12px;object-fit:cover;margin-bottom:8px">` : "";
  const footerHtml = state.profile?.receiptFooter ? `<p style="margin-top:20px;color:#555;font-size:13px">${esc(state.profile.receiptFooter)}</p>` : "";
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>كشف حساب - ${esc(c.name)}</title>
  <style>body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#111}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #bbb;padding:7px;text-align:center;font-size:14px}th{background:#eee}.sum{margin-top:16px;font-size:18px;font-weight:700}small{color:#555}</style></head>
  <body>${logoHtml}<h1>${esc(state.profile?.shopName || "دفتر الديون")}</h1><div>كشف حساب الزبون: <b>${esc(c.name)}</b> ${c.phone ? "<small>(" + esc(c.phone) + ")</small>" : ""}</div>
  <small>تاريخ الطباعة: ${new Date().toLocaleDateString("en-GB")}</small>
  <table><thead><tr><th>التاريخ</th><th>البيان</th><th>مدين (دين)</th><th>دائن (تسديد)</th><th>الرصيد</th></tr></thead><tbody>${rows || '<tr><td colspan="5">لا توجد حركات</td></tr>'}</tbody></table>
  <div class="sum">الرصيد المتبقي: ${fmt(c.balance || 0)} د.ع</div>${footerHtml}</body></html>`;
  const w = window.open("", "_blank");
  if (!w) return toast("اسمح للنوافذ المنبثقة ثم أعد المحاولة", "err");
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 350);
}

/* ================= الفريق: الموظفون وصلاحياتهم ================= */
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
  const list = $("team-list");
  if (!list) return;
  const max = TIER_MAX_STAFF[state.tier];
  const used = state.staff.length;
  $("team-quota").textContent = `${used} / ${max}`;
  list.innerHTML = used ? state.staff.sort((a, b) => a.id.localeCompare(b.id)).map((m) => `
    <div class="staff-item"><div><b>${esc(m.name)}</b> <span class="pill" style="margin:0">${ROLE_NAMES[m.role] || m.role}</span>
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
}

async function addStaff(e) {
  e.preventDefault();
  if (state.role !== "owner" || !requireActive()) return;
  const name = ($("st-name")?.value || "").trim();
  const loginId = ($("st-id")?.value || "").trim();
  const pw = $("st-pw")?.value || "";
  const role = $("st-role")?.value;
  const email = authEmail(loginId);
  const slot = SLOTS.find((x) => !state.staff.some((m) => m.id === x));

  if (!name) return toast("أدخل اسم الموظف", "err");
  if (!email) return toast("أدخل رقم هاتف عراقي صحيح (11 رقم مثل 0770xxxxxxx) أو إيميل صحيح", "err");
  if (pw.length < 6) return toast("كلمة المرور يجب أن تكون 6 أحرف على الأقل", "err");
  if (!role) return toast("اختر وظيفة الموظف", "err");
  if (!slot || state.staff.length >= TIER_MAX_STAFF[state.tier]) return toast("وصلت للحد الأقصى لعدد الموظفين في باقتك", "err");

  const perms = hasTier("pro")
    ? { addCustomer: $("sp-cust").checked, addTx: $("sp-tx").checked, expenses: $("sp-exp").checked && true }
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
  if (!shopName) return toast("أدخل اسم المحل", "err");
  if (!email) return toast("أدخل رقم هاتف عراقي صحيح أو إيميل صحيح", "err");
  if (pw.length < 6) return toast("كلمة المرور يجب أن تكون 6 أحرف على الأقل", "err");

  const btn = e.target.querySelector('button[type="submit"]');
  setBtnLoading(btn, true);
  try {
    bioUnlocked = true;
    state.pendingShop = { shopName, phone: normPhone(id), email, refBy };
    await createUserWithEmailAndPassword(auth, email, pw);
    toast("تم إنشاء حساب محلك بنجاح!");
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

const handleGoogleSignIn = () => socialSignIn(new GoogleAuthProvider(), "Google");
const handleFacebookSignIn = () => socialSignIn(new FacebookAuthProvider(), "Facebook");

/* ---------- الدخول برقم الهاتف (رمز SMS) ---------- */
let phoneConfirm = null;
let recaptcha = null;

function resetPhoneSheet() {
  phoneConfirm = null;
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
  if (code.length !== 6 || !phoneConfirm) return toast("أدخل الرمز المكوّن من 6 أرقام", "err");
  const btn = $("btn-ph-verify");
  setBtnLoading(btn, true);
  try {
    bioUnlocked = true;
    await phoneConfirm.confirm(code);
    $("sheet-phone")?.classList.add("hidden");
    resetPhoneSheet();
    toast("تم تسجيل الدخول");
  } catch (err) {
    toast(authErrMsg(err), "err");
  } finally {
    setBtnLoading(btn, false, "تأكيد الدخول");
  }
}

async function handleForgot() {
  const id = ($("l-id")?.value || "").trim();
  if (!id.includes("@")) {
    return toast("الاستعادة تتم عبر الإيميل. اكتب إيميلك أعلاه، وللأرقام تواصل مع الدعم", "err");
  }
  try {
    await sendPasswordResetEmail(auth, id.toLowerCase());
    toast("أرسلنا رابط استعادة كلمة المرور لإيميلك");
  } catch (err) {
    toast(authErrMsg(err), "err");
  }
}

/* ================= التهيئة وربط الأحداث ================= */
function bindEvents() {
  updateWaAutoUI();

  $("btn-toggle-wa-auto")?.addEventListener("click", () => {
    if (state.role !== "owner") return;
    const next = localStorage.getItem("df_wa_auto") === "1" ? "0" : "1";
    localStorage.setItem("df_wa_auto", next);
    updateWaAutoUI();
    toast(next === "1" ? "تم تشغيل رسالة الواتساب التلقائية" : "تم إيقاف رسالة الواتساب التلقائية");
  });

  $("btn-share-ref")?.addEventListener("click", async () => {
    const code = ($("my-ref-code")?.textContent || "").trim();
    const url = `${location.origin}${location.pathname}?ref=${code}`;
    const text = `سجّل في تطبيق دفتر الديون لإدارة ديون محلك، واستخدم رمز الإحالة (${code}) حتى تحصل أنت وأنا على 15 يوم مجاناً!\n${url}`;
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
  if ($("ex-cat")) $("ex-cat").innerHTML = EXP_CATS.map((c) => `<option>${c}</option>`).join("");

  $("cust-search")?.addEventListener("input", renderCustomers);
  $("form-login")?.addEventListener("submit", handleLogin);
  $("form-register")?.addEventListener("submit", handleRegister);
  $("btn-google")?.addEventListener("click", (e) => withBusy(e.currentTarget, handleGoogleSignIn));
  $("btn-facebook")?.addEventListener("click", (e) => withBusy(e.currentTarget, handleFacebookSignIn));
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
        toast("حسابك موقوف، تواصل مع صاحب المحل", "err");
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
});

initTheme();
initNetworkBanner();
initInstallPrompt();
initBiometricEvents();
bindEvents();

getRedirectResult(auth).catch((err) => toast(authErrMsg(err), "err"));

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((e) => console.warn("SW:", e));
  });
}

window.__appReady = true;
