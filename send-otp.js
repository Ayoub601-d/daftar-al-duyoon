import { route, authUser, getAdmin, httpError, makeOtp, sendMail, mailBox, maskEmail, isFakeEmail } from "./_lib/common.js";

// يولّد رمز تحقق (6 أرقام) في السيرفر ويرسله للبريد، ويرجع للتطبيق توكن موقّع فقط (بدون الرمز)
export default route(async (req, res) => {
  const user = await authUser(req);
  const { purpose, email } = req.body || {};
  const A = getAdmin();
  const db = A.firestore();

  const shop = await db.doc(`shops/${user.uid}`).get();
  if (!shop.exists || shop.data().ownerId !== user.uid) throw httpError(403, "هذه العملية لمالك النشاط فقط");

  let target = "";
  let title = "";
  if (purpose === "verify_email" || purpose === "heir") {
    target = String(email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target) || isFakeEmail(target)) throw httpError(400, "أدخل بريداً إلكترونياً صحيحاً");
    title = purpose === "heir" ? "رمز التحقق من بريد الوريث" : "رمز التحقق من بريدك";
  } else if (purpose === "delete_shop") {
    const rec = await A.auth().getUser(user.uid);
    if (rec.email && !isFakeEmail(rec.email)) target = rec.email.toLowerCase();
    else if (shop.data().recoveryEmailVerified && shop.data().recoveryEmail) target = shop.data().recoveryEmail.toLowerCase();
    if (!target) throw httpError(400, "أضف بريدك وأكّده أولاً");
    title = "رمز تأكيد حذف الحساب نهائياً";
  } else {
    throw httpError(400, "طلب غير صالح");
  }

  const { code, token } = makeOtp(user.uid, target, purpose);
  await sendMail({
    to: target,
    subject: `${title} - دفتر الديون: ${code}`,
    html: mailBox(`<p style="margin:0 0 12px">${title}:</p>
      <div style="font-size:28px;font-weight:bold;letter-spacing:6px;background:#E6F0EE;color:#0E3B43;padding:12px 18px;border-radius:10px;display:inline-block">${code}</div>
      <p style="color:#666;margin-top:14px">الرمز صالح لمدة 10 دقائق. إذا لم تطلبه تجاهل هذه الرسالة.</p>`),
  });
  res.status(200).json({ ok: true, token, maskedEmail: maskEmail(target) });
});
