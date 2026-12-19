export const TRANSLATIONS = {
  ar: {
    dir: "rtl",
    appName: "دفتر الديون",
    settingsLang: "لغة التطبيق",
    langAuto: "تلقائي (لغة الجهاز)",
    langAr: "العربية",
    langKu: "کوردی (سۆرانی)",
    langEn: "English"
  },
  ku: {
    dir: "rtl",
    appName: "دەفتەری قەرز",
    settingsLang: "زمانی بەرنامە",
    langAuto: "خۆکار (زمانی ئامێر)",
    langAr: "العربية",
    langKu: "کوردی (سۆرانی)",
    langEn: "English"
  },
  en: {
    dir: "ltr",
    appName: "Daftar Debt",
    settingsLang: "App Language",
    langAuto: "Auto (Device Language)",
    langAr: "العربية",
    langKu: "کوردی (سۆرانی)",
    langEn: "English"
  }
};

export function detectDeviceLang() {
  const nav = (navigator.language || "ar").toLowerCase();
  if (nav.startsWith("ku") || nav.startsWith("ckb")) return "ku";
  if (nav.startsWith("en")) return "en";
  return "ar";
}

export function applyLang(choice = "auto") {
  localStorage.setItem("df_lang", choice);
  const lang = choice === "auto" ? detectDeviceLang() : (TRANSLATIONS[choice] ? choice : "ar");
  const t = TRANSLATIONS[lang];

  document.documentElement.lang = lang;
  document.documentElement.dir = t.dir;

  const lbl = document.getElementById("i18n-lang-label");
  if (lbl) lbl.textContent = t.settingsLang;
  const optAuto = document.getElementById("i18n-opt-auto");
  if (optAuto) optAuto.textContent = t.langAuto;
  const sel = document.getElementById("lang-select");
  if (sel) sel.value = choice;
}

function injectLangSelector() {
  if (document.getElementById("lang-select")) return;
  const secSet = document.getElementById("sec-set");
  if (!secSet) return;

  const row = document.createElement("div");
  row.className = "row";
  row.style.cssText = "display:flex;justify-content:space-between;align-items:center;padding:12px 14px;margin-bottom:10px;border-radius:12px;background:rgba(255,255,255,0.04);";
  row.innerHTML = `
    <span id="i18n-lang-label" style="font-weight:700">لغة التطبيق</span>
    <select id="lang-select" style="padding:7px 10px;border-radius:8px;background:#171a21;color:#fff;border:1px solid #2b3240;">
      <option id="i18n-opt-auto" value="auto">تلقائي (لغة الجهاز)</option>
      <option value="ar">العربية</option>
      <option value="ku">کوردی (سۆرانی)</option>
      <option value="en">English</option>
    </select>
  `;
  secSet.prepend(row);
}

export function initLang() {
  injectLangSelector();
  const saved = localStorage.getItem("df_lang") || "auto";
  applyLang(saved);
  const sel = document.getElementById("lang-select");
  if (sel) {
    sel.addEventListener("change", (e) => applyLang(e.target.value));
  }
}
