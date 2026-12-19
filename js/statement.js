import {
  doc,
  getDoc,
  collection,
  query,
  where,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, $, esc, fmt, toDate } from "./firebase-config.js?v=10";

const params = new URLSearchParams(location.search);
const shopId = params.get("s");
const custId = params.get("c");

async function loadStatement() {
  const list = $("st-tx-list");
  if (!shopId || !custId) {
    list.innerHTML = `<div class="empty">رابط كشف الحساب غير مكتمل</div>`;
    return;
  }

  try {
    // 1. جلب بيانات النشاط العامة
    const pSnap = await getDoc(doc(db, "shops", shopId, "publicProfile", "info"));
    if (pSnap.exists()) {
      const p = pSnap.data();
      if ($("st-shop-name")) $("st-shop-name").textContent = p.shopName || "دفتر الديون";
      if ($("st-shop-addr")) $("st-shop-addr").textContent = p.address || "";
      if ($("st-footer-note")) $("st-footer-note").textContent = p.receiptFooter || "";
      if (p.logoUrl && $("st-logo")) $("st-logo").src = p.logoUrl;
    } else {
      $("st-shop-name").textContent = "كشف حساب";
    }

    // 2. جلب بيانات الزبون
    const cSnap = await getDoc(doc(db, "shops", shopId, "customers", custId));
    if (!cSnap.exists()) {
      list.innerHTML = `<div class="empty">تعذر العثور على بيانات الزبون</div>`;
      return;
    }
    const c = cSnap.data();
    $("st-cust-name").textContent = c.name || "زبون";
    const bal = Number(c.balance || 0);
    $("st-cust-bal").textContent = `${fmt(bal)} د.ع`;
    $("st-cust-bal").className = bal > 0 ? "debt" : "ok";

    // 3. جلب الحركات المالية الخاصة بالزبون فقط
    const q = query(
      collection(db, "shops", shopId, "transactions"),
      where("customerId", "==", custId)
    );
    const tSnap = await getDocs(q);
    const txs = tSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));

    if (!txs.length) {
      list.innerHTML = `<div class="empty">لا توجد حركات مسجلة بعد</div>`;
      return;
    }

    list.innerHTML = txs.map((t) => {
      const d = toDate(t.createdAt);
      const dateStr = d
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
        : "—";
      const timeStr = d
        ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
        : "";
      const isDebt = t.type === "debt";
      return `
        <div class="txi">
          <div>
            <b>${isDebt ? "إضافة دين" : "تسديد دفعة"}</b>
            <div class="mute"><small>${esc(t.note || "—")}</small></div>
            <div class="mute"><small>بواسطة: ${esc(t.byName || "المحل")}</small></div>
          </div>
          <div style="text-align:end">
            <b class="${isDebt ? "debt" : "ok"}">${isDebt ? "+" : "-"}${fmt(t.amount)} د.ع</b>
            <time style="display:block">${dateStr} ${timeStr}</time>
          </div>
        </div>`;
    }).join("");
  } catch (err) {
    console.error(err);
    list.innerHTML = `<div class="empty">تعذر تحميل كشف الحساب، حاول مرة أخرى</div>`;
  }
}

loadStatement();
