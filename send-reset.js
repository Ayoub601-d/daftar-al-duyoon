import { route, getAdmin, httpError, signToken, sendMail, mailBox, toAuthEmail, isFakeEmail } from "./_lib/common.js";

// رابط تغيير كلمة المرور: للإيميل نفسه، أو لبريد الاسترداد الموثّق إذا كان الحساب مسجلاً برقم هاتف.
// الرد دائماً متشابه حتى لا نكشف هل الحساب موجود.
export default route(async (req, res) => {
  const loginId = String(req.body?.loginId || "").trim();
  if (!loginId) throw httpError(400, "اكتب رقم هاتفك أو إيميلك");
  const authEmail = toAuthEmail(loginId);
  if (!authEmail) throw httpError(400, "رقم الهاتف أو الإيميل غير صحيح");

  const A = getAdmin();
  let uid;
  try {
    uid = (await A.auth().getUserByEmail(authEmail)).uid;
  } catch (e) {
    if (e.code === "auth/user-not-found") return res.status(200).json({ ok: true });
    throw e;
  }

  let target = "";
  if (!isFakeEmail(authEmail)) target = authEmail;
  else {
    const s = await A.firestore().doc(`shops/${uid}`).get();
    const d = s.data() || {};
    if (d.recoveryEmailVerified && d.recoveryEmail) target = String(d.recoveryEmail).toLowerCase();
  }
  if (!target) return res.status(200).json({ ok: true });

  const token = signToken({ uid, email: target, purpose: "reset", exp: Date.now() + 30 * 60 * 1000 });
  const base = process.env.APP_URL || "https://www.daftarapp.sbs/";
  const link = `${base}#reset-pass?token=${encodeURIComponent(token)}`;
  await sendMail({
    to: target,
    subject: "تغيير كلمة المرور - دفتر الديون",
    html: mailBox(`<p>لإعادة تعيين كلمة المرور اضغط على الرابط التالي (صالح لمدة 30 دقيقة):</p>
      <p><a href="${link}" style="background:#0E6B5C;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;display:inline-block">تغيير كلمة المرور</a></p>
      <p style="color:#666">إذا لم تطلب ذلك تجاهل هذه الرسالة.</p>`),
  });
  res.status(200).json({ ok: true });
});
