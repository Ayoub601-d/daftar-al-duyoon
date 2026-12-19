import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithPopup
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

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
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  auth,
  db,
  $,
  esc,
  fmt,
  normPhone,
  authEmail,
  toDate,
  ADMIN_WA,
  PAY,
  PLANS
} from "./firebase-config.js";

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
  unsubStaff: null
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
    btn.innerHTML = `<span class="btn-spinner"></span><span>جاري التنفيذ...</span>`;
  } else {
    btn.disabled = false;
    btn.innerHTML = origText || btn.dataset.orig || btn.innerHTML;
  }
}

/* ================= نظام المظهر بزر واحد (تلقائي ← نهاري ← داكن) ================= */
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
}

function initTheme() {
  const order = ["auto", "light", "dark"];
  let current = localStorage.getItem("df_theme") || "auto";
  applyTheme(current);

  $("btn-cycle-theme")?.addEventListener("click", () => {
    const idx = (order.indexOf(current) + 1) % order.length;
    current = order[idx];
    applyTheme(current);
  });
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

  $("btn-toggle-bio")?.addEventListener("click", async () => {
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
  ["home", "cust", "set"].forEach((t) => {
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
    const end = toDate(p.subEnd || p.trialEnd);
    if (expired) {
      pill.textContent = "الاشتراك منتهي";
      pill.classList.add("expired");
    } else if (end) {
      const days = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000));
      pill.textContent = `فعال • باقي ${days} يوم`;
      pill.classList.remove("expired");
    } else {
      pill.textContent = "نسخة تجريبية";
      pill.classList.remove("expired");
    }
  }
  if (expBanner) expBanner.classList.toggle("hidden", !expired);
  document.body.classList.toggle("is-owner", state.role === "owner");
}

/* ================= الاستماع للبيانات (Firestore) ================= */
function clearListeners() {
  if (state.unsubCust) state.unsubCust();
  if (state.unsubTx) state.unsubTx();
  if (state.unsubStaff) state.unsubStaff();
  state.unsubCust = state.unsubTx = state.unsubStaff = null;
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
    if (state.activeCustId) renderCustomerSheet(state.activeCustId);
  }, (err) => console.error("tx error:", err));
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
    const msg = encodeURIComponent(
      `السلام عليكم ${c.name}،\nتحية طيبة من ${state.profile?.shopName || "المحل"}.\nمجموع الذمة الحالية المسجلة لدينا هو: ${fmt(c.balance || 0)} دينار عراقي.\nشكراً لتعاملكم معنا.`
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
  if (!state.shopId) return;
  const name = ($("new-c-name")?.value || "").trim();
  const phone = ($("new-c-phone")?.value || "").trim();
  if (!name) return toast("أدخل اسم الزبون", "err");

  const btn = e.target.querySelector('button[type="submit"]');
  setBtnLoading(btn, true);
  try {
    await addDoc(collection(db, "shops", state.shopId, "customers"), {
      name,
      phone: normPhone(phone) || phone,
      balance: 0,
      createdAt: serverTimestamp()
    });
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
  if (!state.shopId || !state.activeCustId) return;
  const amt = Number($("tx-amount")?.value || 0);
  const note = ($("tx-note")?.value || "").trim();
  if (amt <= 0) return toast("أدخل مبلغاً صحيحاً", "err");

  const c = state.customers.find((x) => x.id === state.activeCustId);
  if (!c) return;

  const newBal = type === "debt"
    ? Number(c.balance || 0) + amt
    : Number(c.balance || 0) - amt;

  try {
    await addDoc(collection(db, "shops", state.shopId, "transactions"), {
      customerId: c.id,
      customerName: c.name,
      type,
      amount: amt,
      note,
      createdAt: serverTimestamp()
    });
    await updateDoc(doc(db, "shops", state.shopId, "customers", c.id), {
      balance: newBal,
      updatedAt: serverTimestamp()
    });
    if ($("tx-amount")) $("tx-amount").value = "";
    if ($("tx-note")) $("tx-note").value = "";
    toast(type === "debt" ? "تم تسجيل الدين" : "تم تسجيل التسديد");
  } catch (err) {
    toast("تعذر حفظ الحركة", "err");
    console.error(err);
  }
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
    toast("تأكد من صحة البيانات المدخلة", "err");
  } finally {
    setBtnLoading(btn, false);
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const shopName = ($("r-shop")?.value || "").trim();
  const id = ($("r-id")?.value || "").trim();
  const pw = $("r-pw")?.value || "";
  const email = authEmail(id);
  if (!shopName || !email || pw.length < 6) {
    return toast("أكمل الحقول (كلمة المرور 6 أحرف على الأقل)", "err");
  }

  const btn = e.target.querySelector('button[type="submit"]');
  setBtnLoading(btn, true);
  try {
    bioUnlocked = true;
    const cred = await createUserWithEmailAndPassword(auth, email, pw);
    const trialEnd = new Date(Date.now() + 7 * 86400000);
    await setDoc(doc(db, "shops", cred.user.uid), {
      ownerId: cred.user.uid,
      shopName,
      phone: normPhone(id),
      email,
      plan: "trial",
      trialEnd,
      createdAt: serverTimestamp()
    });
    toast("تم إنشاء حساب محلك بنجاح!");
  } catch (err) {
    toast("تعذر إنشاء الحساب (ربما الرقم مسجل مسبقاً)", "err");
  } finally {
    setBtnLoading(btn, false);
  }
}

async function handleGoogleSignIn() {
  try {
    bioUnlocked = true;
    const provider = new GoogleAuthProvider();
    const res = await signInWithPopup(auth, provider);
    const snap = await getDoc(doc(db, "shops", res.user.uid));
    if (!snap.exists()) {
      const trialEnd = new Date(Date.now() + 7 * 86400000);
      await setDoc(doc(db, "shops", res.user.uid), {
        ownerId: res.user.uid,
        shopName: res.user.displayName ? `متجر ${res.user.displayName}` : "متجري الجديد",
        email: res.user.email || "",
        plan: "trial",
        trialEnd,
        createdAt: serverTimestamp()
      });
    }
    toast("تم تسجيل الدخول عبر Google");
  } catch (err) {
    toast("لم يكتمل تسجيل الدخول عبر Google", "err");
  }
}

/* ================= التهيئة وربط الأحداث ================= */
function bindEvents() {
  $("nav-home")?.addEventListener("click", () => showTab("home"));
  $("nav-cust")?.addEventListener("click", () => showTab("cust"));
  $("nav-set")?.addEventListener("click", () => showTab("set"));

  $("cust-search")?.addEventListener("input", renderCustomers);
  $("form-login")?.addEventListener("submit", handleLogin);
  $("form-register")?.addEventListener("submit", handleRegister);
  $("btn-google")?.addEventListener("click", handleGoogleSignIn);
  $("btn-logout")?.addEventListener("click", () => {
    bioUnlocked = false;
    signOut(auth);
  });

  $("btn-open-add-cust")?.addEventListener("click", () => $("sheet-add-cust")?.classList.remove("hidden"));
  $("btn-close-add-cust")?.addEventListener("click", () => $("sheet-add-cust")?.classList.add("hidden"));
  $("form-add-cust")?.addEventListener("submit", addCustomer);

  $("btn-close-cust")?.addEventListener("click", () => {
    state.activeCustId = null;
    $("sheet-cust")?.classList.add("hidden");
  });
  $("btn-tx-debt")?.addEventListener("click", () => addTransaction("debt"));
  $("btn-tx-pay")?.addEventListener("click", () => addTransaction("pay"));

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
  if (!user) {
    clearListeners();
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

  try {
    const snap = await getDoc(doc(db, "shops", user.uid));
    if (snap.exists()) {
      state.role = "owner";
      state.profile = snap.data();
      updateHeaderInfo();
      subscribeShopData(user.uid);
    } else {
      state.role = "owner";
      state.profile = { shopName: "دفتر الديون" };
      updateHeaderInfo();
      subscribeShopData(user.uid);
    }
  } catch (err) {
    console.error("profile load error:", err);
  }
});

initTheme();
initNetworkBanner();
initInstallPrompt();
initBiometricEvents();
bindEvents();
