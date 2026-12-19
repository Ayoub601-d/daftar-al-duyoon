import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { auth, db, $ } from "./firebase-config.js?v=10";

let currentLogoData = "";
let currentUser = null;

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
