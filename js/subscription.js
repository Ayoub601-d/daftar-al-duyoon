import { initLang } from "./i18n.js?v=1";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { auth, db, $, esc, fmt, fmtDf, ADMIN_WA, PAY } from "./firebase-config.js?v=11";

const CUSTOM_PLANS = [
  {
    id: "economy",
    name: "الباقة الاقتصادية",
    badge: "أساسية",
    color: "var(--accent)",
    monthlyPrice: 5000,
    features: [
      "تسجيل ديون وتسديدات الزبائن بدون حدود",
      "عمل أوفلاين ومزامنة تلقائية",
      "تذكير واتساب يدوي لكل زبون",
      "إضافة عامل واحد بصلاحيات محدودة"
    ]  },
  {
    id: "plus",
    name: "باقة بلاس (Plus)",
    badge: "الأكثر طلباً",
    color: "var(--gold)",
    monthlyPrice: 7500,
    features: [
      "كل مميزات الباقة الاقتصادية",
      "كشف حساب قابل للطباعة لكل زبون",
      "قسم مصاريف النشاط (إيجار، كهرباء، نقل...) مع صافي الشهر",
      "إضافة محاسب وعامل"
    ]  },
  {
    id: "premium",
    name: "الباقة الشاملة (Premium)",
    badge: "كاملة المزايا",
    color: "#3CB39C",
    monthlyPrice: 10000,
    features: [
      "كل مميزات باقة بلاس",
      "حتى 5 موظفين مع تحديد صلاحية كل واحد",
      "تقرير المصاريف حسب النوع",
      "قريباً: رواتب وعلاوات واستقطاعات العاملين وتوريث الحساب"
    ]  }
];

const DURATIONS = [
  { id: "1m", label: "شهر", short: "شهر", months: 1, chargeMonths: 1 },
  { id: "3m", label: "3 أشهر", short: "3 أشهر", months: 3, chargeMonths: 3 },
  { id: "6m", label: "6 أشهر", short: "6 أشهر", months: 6, chargeMonths: 6 },
  { id: "1y", label: "سنة (خصم شهرين)", short: "سنة", months: 12, chargeMonths: 10 }
];

let selectedPlan = CUSTOM_PLANS[1]; // بلاس افتراضياً
let selectedDur = DURATIONS[0];
let shopDf = "";

function renderPlans() {
  const box = $("plans-list");
  if (!box) return;

  box.innerHTML = CUSTOM_PLANS.map((plan) => {
    const isActive = plan.id === selectedPlan.id;
    const priceForDur = plan.monthlyPrice * selectedDur.chargeMonths;

    return `
      <div class="card" style="border:2px solid ${isActive ? plan.color : "var(--line)"};transition:all .15s ease">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <h3 style="margin:0">${esc(plan.name)}</h3>
          <span class="pill" style="background:var(--soft);color:${plan.color};margin:0">${esc(plan.badge)}</span>
        </div>

        <div style="font-size:1.55rem;font-weight:700;margin-bottom:10px">
          ${fmt(priceForDur)} <small style="font-size:.85rem;font-weight:500">د.ع / ${esc(selectedDur.label)}</small>
        </div>

        <ul style="margin:0 0 12px;padding-inline-start:18px;font-size:.88rem;color:var(--ink)">
          ${plan.features.map((f) => `<li style="margin-bottom:4px">${esc(f)}</li>`).join("")}
        </ul>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px">
          ${DURATIONS.map((d) => `
            <button type="button" class="btn sm ${isActive && d.id === selectedDur.id ? "primary" : "ghost"}"
              data-plan="${esc(plan.id)}" data-dur="${esc(d.id)}"
              style="padding:6px 4px;font-size:.76rem;min-height:36px">
              ${esc(d.short)}
            </button>
          `).join("")}
        </div>

        <button type="button" class="btn ${isActive ? "primary" : "ghost"}" data-pick="${esc(plan.id)}">
          ${isActive ? "تم اختيار هذه الباقة" : "اختيار هذه الباقة"}
        </button>
      </div>`;
  }).join("");

  box.querySelectorAll("[data-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedPlan = CUSTOM_PLANS.find((p) => p.id === btn.dataset.pick) || selectedPlan;
      renderPlans();
      updateSummary();
    });
  });

  box.querySelectorAll("[data-dur]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedPlan = CUSTOM_PLANS.find((p) => p.id === btn.dataset.plan) || selectedPlan;
      selectedDur = DURATIONS.find((d) => d.id === btn.dataset.dur) || selectedDur;
      renderPlans();
      updateSummary();
    });
  });
}

function renderPayMethods() {
  const box = $("pay-methods");
  if (!box) return;
  const methods = Array.isArray(PAY) ? PAY : Object.entries(PAY || {});
  if (!methods.length) {
    box.innerHTML = `<div class="mute"><small>تواصل عبر واتساب لتأكيد طريقة الدفع (زين كاش / سوبر كي / آسياباي)</small></div>`;
    return;
  }
  box.innerHTML = methods.map(([k, v]) => `
    <div class="row">
      <b>${esc(k)}</b>
      <span style="direction:ltr;font-weight:700">${esc(v)}</span>
    </div>
  `).join("");
}

function updateSummary() {
  const sum = $("order-summary");
  const wa = $("btn-send-wa");
  const shop = ($("sub-shop")?.value || "").trim() || "غير محدد";
  const total = selectedPlan.monthlyPrice * selectedDur.chargeMonths;

  if (sum) {
    sum.classList.remove("hidden");
    sum.innerHTML = `
      <div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span>الباقة المختارة:</span><b>${esc(selectedPlan.name)}</b>
      </div>
      <div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span>المدة:</span><b>${esc(selectedDur.label)}</b>
      </div>
      <div style="display:flex;justify-content:space-between">
        <span>المبلغ المطلوب:</span><b class="ok">${fmt(total)} د.ع</b>
      </div>
    `;
  }

  if (wa) {
    const text = encodeURIComponent(
      `السلام عليكم، أرغب بتفعيل اشتراك تطبيق دفتر الديون:\n` +
      `• اسم المحل: ${shop}\n` +
      (shopDf ? `• معرّف النشاط: ${shopDf}\n` : "") +
      `• الباقة: ${selectedPlan.name}\n` +
      `• المدة: ${selectedDur.label}\n` +
      `• المبلغ: ${fmt(total)} د.ع\n` +
      `سأقوم بإرفاق وصل التحويل الآن.`
    );
    wa.href = `https://wa.me/${ADMIN_WA || "9647700000000"}?text=${text}`;
  }
}

$("sub-shop")?.addEventListener("input", updateSummary);

// تعبئة اسم المحل تلقائياً
onAuthStateChanged(auth, async (user) => {
  if (!user || ($("sub-shop")?.value || "").trim()) return;
  try {
    const snap = await getDoc(doc(db, "shops", user.uid));
    if (snap.exists() && $("sub-shop")) {
      shopDf = snap.data().dfId ? fmtDf(snap.data().dfId) : "";
      $("sub-shop").value = snap.data().shopName || "";
      updateSummary();
    }
  } catch (_) {}
});

renderPlans();
renderPayMethods();
updateSummary();

initLang();
