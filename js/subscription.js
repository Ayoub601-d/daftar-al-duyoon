import { $, fmt, ADMIN_WA, PAY } from "./firebase-config.js";

const SUB_PLANS = [
  {
    id: "economy",
    name: "الاشتراك العادي (الاقتصادي)",
    monthly: 5000,
    badge: "اقتصادي",
    features: [
      "تشغيل التطبيق بالكامل وإدارة الزبائن",
      "تسجيل الديون والتسديدات بدون حدود",
      "تنبيه واتساب يدوي لكل زبون",
      "يعمل بدون إنترنت (أوفلاين)"
    ],
    durations: [
      { id: "1m", label: "شهر واحد", price: 5000, note: "" },
      { id: "3m", label: "ثلاثة أشهر", price: 15000, note: "" },
      { id: "6m", label: "ستة أشهر", price: 30000, note: "" },
      { id: "1y", label: "سنة كاملة", price: 50000, note: "تخفيض شهرين (بدل 60,000)" }
    ]
  },
  {
    id: "plus",
    name: "اشتراك البلاس (Plus)",
    monthly: 7500,
    badge: "الأكثر طلباً",
    features: [
      "كل مميزات الاشتراك الاقتصادي",
      "إرسال رابط كشف الحساب للمدين مع رسالة الواتساب",
      "تفعيل زر الإرسال الجماعي لكل المدينين دفعة واحدة",
      "صفحة خاصة لكل مدين للقراءة فقط لمتابعة ذمته"
    ],
    durations: [
      { id: "1m", label: "شهر واحد", price: 7500, note: "" },
      { id: "3m", label: "ثلاثة أشهر", price: 22500, note: "" },
      { id: "6m", label: "ستة أشهر", price: 45000, note: "" },
      { id: "1y", label: "سنة كاملة", price: 75000, note: "تخفيض شهرين (بدل 90,000)" }
    ]
  },
  {
    id: "premium",
    name: "الاشتراك البريميوم (Premium)",
    monthly: 10000,
    badge: "كامل المزايا",
    features: [
      "كل مميزات البلاس وصلاحيات أوسع",
      "تفعيل زر طباعة ورقة كشف الحسابات",
      "إدارة موظفين متعددين بصلاحيات مخصصة",
      "تذكيرات تلقائية للديون المتأخرة",
      "تقارير وإحصائيات مفصلة للديون والتسديدات",
      "تصدير ونسخ احتياطي للبيانات",
      "تخصيص اسم وشعار المحل في الرسائل والكشوفات"
    ],
    durations: [
      { id: "1m", label: "شهر واحد", price: 10000, note: "" },
      { id: "3m", label: "ثلاثة أشهر", price: 30000, note: "" },
      { id: "6m", label: "ستة أشهر", price: 60000, note: "" },
      { id: "1y", label: "سنة كاملة", price: 100000, note: "تخفيض شهرين (بدل 120,000)" }
    ]
  }
];

let selectedPlan = null;
let selectedDuration = null;

function renderPlans() {
  const container = $("plans-list");
  if (!container) return;

  container.innerHTML = SUB_PLANS.map((plan) => `
    <div class="card plan-card" data-id="${plan.id}" style="cursor:pointer;border:2px solid var(--line);transition:border-color .15s">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <b style="font-size:1.08rem">${plan.name}</b>
        <span class="pill" style="margin:0">${plan.badge}</span>
      </div>
      <div style="font-size:1.25rem;font-weight:700;color:var(--accent);margin:6px 0">${fmt(plan.monthly)} د.ع <small class="mute">/ شهر</small></div>
      <ul style="margin:8px 0 0;padding-inline-start:20px;font-size:.88rem;color:var(--mute)">
        ${plan.features.map((f) => `<li style="margin-bottom:4px">${f}</li>`).join("")}
      </ul>

      <div class="durations-box hidden" id="dur-${plan.id}" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
        <div style="font-weight:700;font-size:.9rem;margin-bottom:8px">اختر مدة الاشتراك:</div>
        <div style="display:grid;gap:8px">
          ${plan.durations.map((d) => `
            <button type="button" class="btn ghost dur-btn" data-plan="${plan.id}" data-dur="${d.id}" style="justify-content:space-between;padding:10px 12px;margin:0;text-align:start">
              <span>
                <b>${d.label}</b>
                ${d.note ? `<small style="display:block;color:var(--gold);font-weight:600">${d.note}</small>` : ""}
              </span>
              <b style="color:var(--accent)">${fmt(d.price)} د.ع</b>
            </button>
          `).join("")}
        </div>
      </div>
    </div>
  `).join("");

  container.querySelectorAll(".plan-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest(".dur-btn")) return;
      const id = card.dataset.id;
      selectedPlan = SUB_PLANS.find((x) => x.id === id);

      container.querySelectorAll(".plan-card").forEach((c) => {
        const isThis = c.dataset.id === id;
        c.style.borderColor = isThis ? "var(--accent)" : "var(--line)";
        c.querySelector(".durations-box")?.classList.toggle("hidden", !isThis);
      });
    });
  });

  container.querySelectorAll(".dur-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const planId = btn.dataset.plan;
      const durId = btn.dataset.dur;
      selectedPlan = SUB_PLANS.find((x) => x.id === planId);
      selectedDuration = selectedPlan?.durations.find((d) => d.id === durId);

      container.querySelectorAll(".dur-btn").forEach((b) => {
        b.style.borderColor = b === btn ? "var(--accent)" : "var(--line)";
        b.style.background = b === btn ? "var(--soft)" : "transparent";
      });

      const summary = $("order-summary");
      if (summary && selectedPlan && selectedDuration) {
        summary.innerHTML = `
          <div class="info-box">
            <div>الباقة المختارة: <b>${selectedPlan.name}</b></div>
            <div>المدة: <b>${selectedDuration.label}</b></div>
            <div>المبلغ المطلوب: <b style="color:var(--accent)">${fmt(selectedDuration.price)} د.ع</b></div>
          </div>`;
        summary.classList.remove("hidden");
      }
      updateWaLink();
    });
  });
}

function renderPayments() {
  const box = $("pay-methods");
  if (!box) return;
  box.innerHTML = PAY.map(([name, num]) => `
    <div class="row">
      <b>${name}</b>
      <span style="direction:ltr;font-weight:700;color:var(--accent)">${num}</span>
    </div>
  `).join("");
}

function updateWaLink() {
  const btn = $("btn-send-wa");
  if (!btn) return;
  const shop = ($("sub-shop")?.value || "").trim() || "محلي";
  if (!selectedPlan || !selectedDuration) {
    btn.href = "#";
    btn.classList.add("locked-op");
    btn.onclick = (e) => e.preventDefault();
    return;
  }
  btn.classList.remove("locked-op");
  btn.onclick = null;
  const msg = encodeURIComponent(
    `السلام عليكم، أرغب بتفعيل اشتراك تطبيق دفتر الديون.\nاسم المحل: ${shop}\nالباقة: ${selectedPlan.name}\nالمدة: ${selectedDuration.label}\nالمبلغ: ${fmt(selectedDuration.price)} د.ع`
  );
  btn.href = `https://wa.me/${ADMIN_WA}?text=${msg}`;
}

$("sub-shop")?.addEventListener("input", updateWaLink);
renderPlans();
renderPayments();
updateWaLink();
