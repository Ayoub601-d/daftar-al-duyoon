import { initLang } from "./i18n.js?v=3";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { auth, db, $, apiPost, hasRealEmail, SEND_OTP_API, VERIFY_EMAIL_API, DELETE_SHOP_API } from "./firebase-config.js?v=12";

let currentLogoData = "";
let currentUser = null;
let shopData = null;
let secToken = "";
let delToken = "";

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
  toast._t = setTimeout(() => el.classList.add("hidden"), 3000);
}

// تصغير الصورة تلقائياً قبل الحفظ حتى تبقى سريعة وخفيفة داخل Firestore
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

$("shop-logo-input")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    currentLogoData = await compressImage(file);
    $("shop-logo-preview").src = currentLogoData;
    toast("تم تجهيز الصورة، اضغط حفظ لتثبيتها");
  } catch (err) {
    toast("تعذر قراءة الصورة", "err");
  }
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    location.href = "./index.html";
    return;
  }
  currentUser = user;
  try {
    const snap = await getDoc(doc(db, "shops", user.uid));
    if (snap.exists()) {
      const d = snap.data();
      shopData = d;
      renderSecurity();
      if ($("sp-owner")) $("sp-owner").value = d.ownerName || "";
      if ($("sp-name")) $("sp-name").value = d.shopName || "";
      if ($("sp-phone")) $("sp-phone").value = d.phone || "";
      if ($("sp-address")) $("sp-address").value = d.address || "";
      if ($("sp-footer")) $("sp-footer").value = d.receiptFooter || "";
      if (d.logoUrl) {
        currentLogoData = d.logoUrl;
        $("shop-logo-preview").src = d.logoUrl;
      }
    }
  } catch (err) {
    toast("تعذر تحميل بيانات النشاط", "err");
  }
});

$("form-shop-profile")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;
  const btn = $("btn-save-shop");
  btn.disabled = true;
  const payload = {
    ownerName: ($("sp-owner").value || "").trim(),
    shopName: ($("sp-name").value || "").trim(),
    phone: ($("sp-phone").value || "").trim(),
    address: ($("sp-address").value || "").trim(),
    receiptFooter: ($("sp-footer").value || "").trim(),
    logoUrl: currentLogoData || ""
  };
  try {
    await updateDoc(doc(db, "shops", currentUser.uid), payload);
    // تحديث النسخة العامة للقراءة فقط في صفحة كشف حساب الزبون
    await setDoc(doc(db, "shops", currentUser.uid, "publicProfile", "info"), payload, { merge: true });
    toast("تم حفظ ملف النشاط بنجاح!");
  } catch (err) {
    console.error(err);
    toast("حدث خطأ أثناء الحفظ", "err");
  } finally {
    btn.disabled = false;
  }
});


/* ================= أمان الحساب + حذف الحساب نهائياً ================= */
const maskEmail = (e) => String(e || "").replace(/^(.).*(@.*)$/, "$1***$2");

function verifiedEmail() {
  if (hasRealEmail(currentUser)) return currentUser.email;
  return shopData?.recoveryEmailVerified ? shopData.recoveryEmail : "";
}

function renderSecurity() {
  if (!shopData || !currentUser || shopData.ownerId !== currentUser.uid) return;
  $("security")?.classList.remove("hidden");
  $("danger")?.classList.remove("hidden");
  const v = verifiedEmail();
  if (v) {
    $("sec-status").innerHTML = `✓ بريد الاسترداد والتحقق: <b style="direction:ltr;display:inline-block">${maskEmail(v)}</b>`;
    $("sec-add")?.classList.toggle("hidden", hasRealEmail(currentUser));
    if (!hasRealEmail(currentUser)) $("btn-sec-send").textContent = "تغيير البريد";
  } else {
    $("sec-status").textContent = "حسابك مسجّل بالهاتف فقط. أضف بريدك وأكّده حتى تستطيع استرجاع الحساب وحذفه بأمان.";
    $("sec-add")?.classList.remove("hidden");
  }
  if (location.hash === "#security") $("security")?.scrollIntoView();
}

async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } finally { btn.disabled = false; }
}

$("btn-sec-send")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
  try {
    if (!secToken) {
      const email = ($("sec-email").value || "").trim().toLowerCase();
      if (!email.includes("@")) return toast("أدخل بريداً إلكترونياً صحيحاً", "err");
      const r = await apiPost(SEND_OTP_API, { purpose: "verify_email", email }, currentUser);
      secToken = r.token;
      $("sec-otp-box").classList.remove("hidden");
      e.currentTarget.textContent = "تأكيد البريد";
      return toast("أرسلنا رمز التحقق لبريدك");
    }
    const code = ($("sec-code").value || "").trim();
    if (!/^\d{6}$/.test(code)) return toast("أدخل الرمز المكوّن من 6 أرقام", "err");
    await apiPost(VERIFY_EMAIL_API, { purpose: "recovery", code, token: secToken }, currentUser);
    secToken = "";
    $("sec-otp-box").classList.add("hidden");
    $("sec-code").value = "";
    shopData = (await getDoc(doc(db, "shops", currentUser.uid))).data();
    renderSecurity();
    toast("تم توثيق بريدك بنجاح");
  } catch (err) { toast(err.message || "تعذر تنفيذ الطلب", "err"); }
}));

$("btn-del-start")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
  if (!verifiedEmail()) { $("security")?.scrollIntoView(); return toast("أضف بريدك وأكّده أولاً ثم ارجع للحذف", "err"); }
  if (!confirm("سيتم حذف حسابك وكل بياناتك نهائياً ولا يمكن استرجاعها. هل تريد المتابعة؟")) return;
  try {
    const r = await apiPost(SEND_OTP_API, { purpose: "delete_shop" }, currentUser);
    delToken = r.token;
    $("del-msg").textContent = `أرسلنا رمز التحقق إلى ${r.maskedEmail || "بريدك"}. أدخله وأكتب كلمة «حذف» لإتمام الحذف.`;
    $("del-box").classList.remove("hidden");
  } catch (err) { toast(err.message || "تعذر إرسال الرمز", "err"); }
}));

$("btn-del-confirm")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
  const code = ($("del-code").value || "").trim();
  if (!/^\d{6}$/.test(code)) return toast("أدخل رمز التحقق المكوّن من 6 أرقام", "err");
  if (($("del-word").value || "").trim() !== "حذف") return toast("اكتب كلمة «حذف» للتأكيد", "err");
  try {
    await apiPost(DELETE_SHOP_API, { code, token: delToken }, currentUser);
    toast("تم حذف الحساب نهائياً");
    const lang = localStorage.getItem("df_lang"), theme = localStorage.getItem("df_theme");
    localStorage.clear();
    if (lang) localStorage.setItem("df_lang", lang);
    if (theme) localStorage.setItem("df_theme", theme);
    await signOut(auth).catch(() => {});
    setTimeout(() => (location.href = "./index.html"), 1200);
  } catch (err) { toast(err.message || "تعذر حذف الحساب", "err"); }
}));

initLang();

/* رمز التحقق: نافذة منبثقة + تأكيد تلقائي عند اكتمال 6 أرقام */
(() => {
  const box = document.getElementById("sec-otp-box");
  if (box && !box.querySelector(".otp-x")) {
    const x = document.createElement("button");
    x.type = "button"; x.className = "otp-x"; x.setAttribute("aria-label", "إغلاق"); x.textContent = "×";
    x.addEventListener("click", () => box.classList.add("hidden"));
    box.prepend(x);
  }
  document.getElementById("sec-code")?.addEventListener("input", (e) => {
    if (String(e.target.value).replace(/\D/g, "").length === 6) setTimeout(() => document.getElementById("btn-sec-send")?.click(), 120);
  });
})();
