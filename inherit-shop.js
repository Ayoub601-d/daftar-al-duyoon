import admin from "firebase-admin";
import crypto from "crypto";
import { route, authUser, getAdmin, httpError, sha256 } from "./_lib/common.js";

// نقل ملكية حساب لوريثه (ينفّذه الأدمن فقط بعد التحقق من الوثائق): يحتاج DF ID + رمز الوريث + إيميل الوريث المسجل
export default route(async (req, res) => {
  const caller = await authUser(req);
  const A = getAdmin();
  const db = A.firestore();
  if (!(await db.doc(`admins/${caller.uid}`).get()).exists) throw httpError(403, "للأدمن فقط");

  const { dfId, heirCode, newEmail, newPassword } = req.body || {};
  const code = String(dfId || "").replace(/[\s-]/g, "").toUpperCase();
  const email = String(newEmail || "").trim().toLowerCase();
  const raw = String(heirCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^DF[A-Z0-9]{6}$/.test(code) || !raw || !email.includes("@") || String(newPassword || "").length < 6) throw httpError(400, "أكمل البيانات بشكل صحيح");

  const idx = await db.doc(`shopCodes/${code}`).get();
  if (!idx.exists) throw httpError(404, "لم يُعثر على النشاط");
  const shopId = idx.data().shopId;
  const ref = db.doc(`shops/${shopId}`);
  const shop = (await ref.get()).data();
  if (!shop?.heir || !shop.heirCodeHash) throw httpError(400, "هذا النشاط لا يملك وريثاً مسجلاً");

  const a = Buffer.from(sha256(raw)), b = Buffer.from(String(shop.heirCodeHash));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(400, "رمز الوريث غير صحيح");
  if (String(shop.heir.email).toLowerCase() !== email) throw httpError(400, "البريد يجب أن يطابق بريد الوريث المسجل");

  await A.auth().updateUser(shopId, { email, password: String(newPassword), emailVerified: true });
  await A.auth().revokeRefreshTokens(shopId).catch(() => {});
  await ref.update({
    email, ownerName: shop.heir.name, phone: shop.heir.phone,
    recoveryEmail: email, recoveryEmailVerified: true,
    heir: admin.firestore.FieldValue.delete(), heirCodeHash: admin.firestore.FieldValue.delete(),
    inheritedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  res.status(200).json({ ok: true });
});
