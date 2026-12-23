import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection,
  getDocs,
  getDoc,
  doc,
  updateDoc,
  deleteDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  auth,
  db,
  $,
  esc,
  fmt,
  toDate,
  apiPost,
  FX_API
} from "./firebase-config.js?v=12";

let allShops = [];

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

/* ================= تسجيل دخول الأدمن (حساب Firebase حقيقي) =================
   الحماية الفعلية في قواعد Firestore: الأدمن = وجود مستند admins/{uid} */
async function isAdminUser(user) {
  try {
    const snap = await getDoc(doc(db, "admins", user.uid));
    return snap.exists();
  } catch (_) {
    return false;
  }
}

$("admin-login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = ($("admin-email")?.value || "").trim();
  const pw = $("admin-pass")?.value || "";
  const btn = e.target.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const cred = await signInWithEmailAndPassword(auth, email, pw);
    if (!(await isAdminUser(cred.user))) {
      await signOut(auth);
      toast("هذا الحساب ليس مسؤولاً", "err");
    }
  } catch (err) {
    toast("بيانات الدخول غير صحيحة", "err");
  } finally {
    if (btn) btn.disabled = false;
  }
});

$("btn-admin-logout")?.addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  const ok = user && (await isAdminUser(user));
  $("admin-auth")?.classList.toggle("hidden", !!ok);
  $("admin-panel")?.classList.toggle("hidden", !ok);
  $("btn-admin-logout")?.classList.toggle("hidden", !ok);
  if (ok) loadShops();
});

/* ================= جلب المحلات من Firestore ================= */
async function loadShops() {
  const list = $("shops-list");
  if (list) list.innerHTML = `<div class="empty">جاري تحميل المحلات...</div>`;
  try {
    const snap = await getDocs(collection(db, "shops"));
    allShops = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderStats();
    renderShops();
  } catch (err) {
    console.error(err);
    if (list) list.innerHTML = `<div class="empty">تعذر تحميل البيانات، تأكد من الصلاحيات.</div>`;
  }
}

function renderStats() {
  const now = Date.now();
  let active = 0;
  let expired = 0;

  allShops.forEach((s) => {
    const end = toDate(s.subEnd || s.trialEnd);
    if (end && end.getTime() >= now) active++;
    else expired++;
  });

  if ($("st-total")) $("st-total").textContent = fmt(allShops.length);
  if ($("st-active")) $("st-active").textContent = fmt(active);
  if ($("st-expired")) $("st-expired").textContent = fmt(expired);
}

function renderShops() {
  const list = $("shops-list");
  if (!list) return;
  const q = ($("admin-search")?.value || "").trim().toLowerCase();

  const filtered = allShops.filter((s) =>
    (s.shopName || "").toLowerCase().includes(q) ||
    (s.phone || "").includes(q) ||
    (s.email || "").toLowerCase().includes(q)
  );

  if (!filtered.length) {
    list.innerHTML = `<div class="empty">لا توجد محلات مطابقة</div>`;
    return;
  }

  const now = Date.now();
  list.innerHTML = filtered.map((s) => {
    const end = toDate(s.subEnd || s.trialEnd);
    const isExp = !end || end.getTime() < now;
    const dateStr = end ? `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}` : "غير محدد";
    return `
      <div class="card" style="padding:12px;margin-bottom:10px">
        <div style="display:flex;justify-content:space-between;align-items:start;gap:8px">
          <div>
            <b style="font-size:1.02rem">${esc(s.shopName || "محل بدون اسم")}</b>
            <div class="mute"><small style="direction:ltr;display:inline-block">${esc(s.phone || s.email || s.id)}</small></div>
            <div style="margin-top:4px">
              <span class="pill ${isExp ? "expired" : ""}" style="margin:0">${esc(s.plan || "trial")} • ${isExp ? "منتهي" : "فعال"} (${dateStr})</span>
            </div>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">
          <button type="button" class="btn sm primary" data-act="add30" data-id="${esc(s.id)}">+30 يوم</button>
          <button type="button" class="btn sm ghost" data-act="add90" data-id="${esc(s.id)}">+3 أشهر</button>
          <button type="button" class="btn sm ghost" data-act="add365" data-id="${esc(s.id)}">+سنة</button>
          <select data-tier="${esc(s.id)}" style="width:auto;margin:0;min-height:38px;padding:4px 10px">
            ${["starter", "growth", "pro"].map((t) => `<option value="${t}" ${(s.tier || "starter") === t ? "selected" : ""}>${{ starter: "اقتصادية 5000", growth: "بلاس 7500", pro: "شاملة 10000" }[t]}</option>`).join("")}
          </select>
          <button type="button" class="btn sm danger" data-act="del" data-id="${esc(s.id)}">حذف</button>
        </div>
      </div>`;
  }).join("");

  list.querySelectorAll("select[data-tier]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      try {
        await updateDoc(doc(db, "shops", sel.dataset.tier), { tier: sel.value });
        toast("تم تغيير الباقة");
      } catch (err) { toast("تعذر تغيير الباقة", "err"); }
    });
  });

  list.querySelectorAll("button[data-act]").forEach((btn) => {
    btn.addEventListener("click", () => handleAction(btn.dataset.id, btn.dataset.act));
  });
}

async function handleAction(id, act) {
  const shop = allShops.find((x) => x.id === id);
  if (!shop) return;

  if (act === "del") {
    if (!confirm(`هل أنت متأكد من حذف محل "${shop.shopName || id}"؟`)) return;
    try {
      // حذف الزبائن والحركات أولاً حتى لا تبقى بيانات يتيمة
      for (const sub of ["customers", "customerPhones", "transactions", "expenses", "staff"]) {
        const snap = await getDocs(collection(db, "shops", id, sub));
        if (sub === "staff") {
          for (const d of snap.docs) { const u = d.data().uid; if (u) await deleteDoc(doc(db, "staffIndex", u)).catch(() => {}); }
        }
        for (let i = 0; i < snap.docs.length; i += 400) {
          const batch = writeBatch(db);
          snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      }
      if (shop.dfId) await deleteDoc(doc(db, "shopCodes", shop.dfId)).catch(() => {});
      await deleteDoc(doc(db, "shops", id));
      toast("تم حذف المحل");
      loadShops();
    } catch (err) {
      toast("تعذر الحذف", "err");
    }
    return;
  }

  const days = act === "add30" ? 30 : act === "add90" ? 90 : 365;
  const currentEnd = toDate(shop.subEnd || shop.trialEnd);
  const base = currentEnd && currentEnd.getTime() > Date.now() ? currentEnd.getTime() : Date.now();
  const newEnd = new Date(base + days * 86400000);

  try {
    await updateDoc(doc(db, "shops", id), {
      subEnd: newEnd,
      plan: act === "add365" ? "yearly" : "active"
    });
    toast(`تم تمديد الاشتراك ${days} يوماً`);
    loadShops();
  } catch (err) {
    toast("حدث خطأ أثناء التحديث", "err");
  }
}

$("admin-search")?.addEventListener("input", renderShops);
$("btn-refresh")?.addEventListener("click", loadShops);

/* ---------- سعر الصرف ---------- */
(async () => {
  const btn = $("btn-fx");
  if (!btn) return;
  onAuthStateChanged(auth, async (u) => {
    if (!u) return;
    try {
      const d = (await getDoc(doc(db, "appConfig", "fx"))).data();
      if (d) { $("fx-official").value = d.official; $("fx-sell").value = d.sell; $("fx-buy").value = d.buy; }
    } catch (_) {}
  });
  btn.addEventListener("click", async () => {
    if (!confirm(`نشر السعر؟ البيع: ${$("fx-sell").value} | الرسمي: ${$("fx-official").value}`)) return;
    btn.disabled = true;
    try {
      const r = await apiPost(FX_API, {
        official: $("fx-official").value, sell: $("fx-sell").value, buy: $("fx-buy").value,
        notify: $("fx-notify").checked, force: $("fx-force").checked
      }, auth.currentUser);
      toast(`تم النشر. الإشعارات المرسلة: ${r.sent}`);
    } catch (e) { toast(e.message || "تعذر الحفظ", "err"); }
    btn.disabled = false;
  });
})();
