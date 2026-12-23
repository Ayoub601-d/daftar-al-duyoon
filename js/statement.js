import { initLang } from "./i18n.js?v=3";
import {
  doc,
  getDoc,
  collection,
  query,
  where,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, $, esc, fmt, toDate, APP_STORE_URL, PUBLIC_BASE, STATEMENT_API, RATE_API } from "./firebase-config.js?v=12";

if ($("btn-get-app")) $("btn-get-app").href = APP_STORE_URL || PUBLIC_BASE;

const params = new URLSearchParams(location.search);
const shopId = params.get("s");
const custId = params.get("c");

const fmtUsd = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const money = (n, cur) => (cur === "USD" ? `${fmtUsd(n)} $` : `${fmt(n)} د.ع`);
function showBalances(iqd, usd) {
  const a = Number(iqd || 0), u = Number(usd || 0);
  $("st-cust-bal").textContent = money(a, "IQD");
  $("st-cust-bal").className = a > 0 ? "debt" : "ok";
  const el = $("st-cust-bal-usd");
  if (el) {
    const zero = Math.abs(u) < 0.005;
    el.textContent = money(u, "USD");
    el.className = zero ? "hidden" : (u > 0 ? "debt" : "ok");
  }
}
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
    showBalances(c.balance, c.balanceUsd);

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
            <b class="${isDebt ? "debt" : "ok"}">${isDebt ? "+" : "-"}${money(t.amount, t.currency)}</b>
            <time style="display:block">${dateStr} ${timeStr}</time>
          </div>
        </div>`;
    }).join("");
  } catch (err) {
    console.error(err);
    if (err?.code === "permission-denied") {
      try { return await loadViaApi(list); } catch (e2) { console.error(e2); }
    }
    list.innerHTML = `<div class="empty">تعذر تحميل كشف الحساب، حاول مرة أخرى</div>`;
  }
}

function renderTxs(list, txs) {
  if (!txs.length) { list.innerHTML = `<div class="empty">لا توجد حركات مسجلة بعد</div>`; return; }
  list.innerHTML = txs.map((t) => {
    const d = t.createdAt ? new Date(t.createdAt) : null;
    const dateStr = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "—";
    const isDebt = t.type === "debt";
    return `<div class="txi"><div><b>${isDebt ? "إضافة دين" : "تسديد دفعة"}</b><div class="mute"><small>${esc(t.note || "—")}</small></div></div>
      <div style="text-align:end"><b class="${isDebt ? "debt" : "ok"}">${isDebt ? "+" : "-"}${money(t.amount, t.currency)}</b><time style="display:block">${dateStr}</time></div></div>`;
  }).join("");
}

async function loadViaApi(list) {
  const r = await fetch(`${STATEMENT_API}?s=${encodeURIComponent(shopId)}&c=${encodeURIComponent(custId)}`);
  const d = await r.json();
  if (!r.ok || !d.ok) throw new Error(d.error || "api");
  if ($("st-shop-name")) $("st-shop-name").textContent = d.shop?.shopName || "دفتر الديون";
  if ($("st-shop-addr")) $("st-shop-addr").textContent = d.shop?.address || "";
  if ($("st-footer-note")) $("st-footer-note").textContent = d.shop?.receiptFooter || "";
  if (d.shop?.logoUrl && $("st-logo")) $("st-logo").src = d.shop.logoUrl;
  $("st-cust-name").textContent = d.customer?.name || "زبون";
  showBalances(d.customer?.balance, d.customer?.balanceUsd);
  renderTxs(list, d.txs || []);
}

loadStatement();

initLang();

/* ---------- تقييم النشاط ---------- */
(() => {
  const q = new URLSearchParams(location.search);
  const s = q.get("s"), c = q.get("c");
  if (!s || !c || !$("st-rate")) return;
  let picked = 0;
  const paint = () => document.querySelectorAll("#st-stars button").forEach((b) => b.classList.toggle("on", Number(b.dataset.star) <= picked));
  $("st-stars").addEventListener("click", (e) => {
    const b = e.target.closest("[data-star]");
    if (b) { picked = Number(b.dataset.star); paint(); }
  });
  fetch(`${STATEMENT_API}?s=${encodeURIComponent(s)}&c=${encodeURIComponent(c)}&only=rating`)
    .then((r) => r.json()).then((d) => {
      if (d.rating?.count) $("st-rate-avg").textContent = `★ ${d.rating.avg.toFixed(1)} (${d.rating.count})`;
      if (d.mine && !picked) { picked = d.mine.stars; $("st-comment").value = d.mine.comment; paint(); }
    }).catch(() => {});
  $("st-rate-send").addEventListener("click", async () => {
    if (!picked) { $("st-rate-msg").textContent = "اختر عدد النجوم أولاً"; return; }
    $("st-rate-send").disabled = true;
    try {
      const r = await fetch(RATE_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ s, c, stars: picked, comment: $("st-comment").value }) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      $("st-rate-msg").textContent = "شكراً، وصل تقييمك لصاحب النشاط";
    } catch (e) { $("st-rate-msg").textContent = e.message || "تعذر الإرسال، حاول لاحقاً"; }
    $("st-rate-send").disabled = false;
  });
})();
