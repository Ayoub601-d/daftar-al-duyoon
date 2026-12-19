import {
  collection,
  getDocs,
  doc,
  updateDoc,
  deleteDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
  db,
  $,
  esc,
  fmt,
  toDate,
  ADMIN_PASSCODE
} from "./firebase-config.js";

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

/* ================= تسجيل الدخول للوحة الأدمن ================= */
$("admin-login-form")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const code = ($("admin-pass")?.value || "").trim();
  if (code !== ADMIN_PASSCODE) {
    return toast("كلمة المرور غير صحيحة", "err");
  }
  $("admin-auth")?.classList.add("hidden");
  $("admin-panel")?.classList.remove("hidden");
  loadShops();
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
          <button type="button" class="btn sm danger" data-act="del" data-id="${esc(s.id)}">حذف</button>
        </div>
      </div>`;
  }).join("");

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
