import crypto from "crypto";
import admin from "firebase-admin";
import { route, authUser, getAdmin, httpError, checkOtp, sha256 } from "./_lib/common.js";

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export default route(async (req, res) => {
  const user = await authUser(req);
  const { purpose, code, token, heir } = req.body || {};
  const A = getAdmin();
  const db = A.firestore();
  const ref = db.doc(`shops/${user.uid}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== user.uid) throw httpError(403, "هذه العملية لمالك النشاط فقط");
  const shop = snap.data();

  if (purpose === "heir_remove") {
    await ref.update({ heir: admin.firestore.FieldValue.delete(), heirCodeHash: admin.firestore.FieldValue.delete() });
    return res.status(200).json({ ok: true });
  }

  if (purpose === "recovery") {
    const email = checkOtp({ token, code, uid: user.uid, purpose: "verify_email" });
    if (!email) throw httpError(400, "رمز التحقق غير صحيح أو منتهي");
    await ref.update({ recoveryEmail: email, recoveryEmailVerified: true });
    return res.status(200).json({ ok: true });
  }

  if (purpose === "heir") {
    const isPro = shop.plan === "trial" || shop.tier === "pro";
    if (!isPro) throw httpError(403, "توريث الحساب ضمن الباقة الشاملة");
    const email = checkOtp({ token, code, uid: user.uid, purpose: "heir" });
    if (!email) throw httpError(400, "رمز التحقق غير صحيح أو منتهي");
    const name = String(heir?.name || "").trim().slice(0, 80);
    const relation = String(heir?.relation || "").trim().slice(0, 40);
    const phone = String(heir?.phone || "").trim().slice(0, 25);
    if (!name || !relation || !phone) throw httpError(400, "أكمل بيانات الوريث");
    const raw = Array.from(crypto.randomBytes(10), (b) => ALPHA[b % ALPHA.length]).join("");
    const heirCode = `${raw.slice(0, 5)}-${raw.slice(5)}`;
    await ref.update({
      heir: { name, relation, phone, email, verified: true, createdAt: admin.firestore.FieldValue.serverTimestamp() },
      heirCodeHash: sha256(raw),
    });
    return res.status(200).json({ ok: true, heirCode });
  }

  throw httpError(400, "طلب غير صالح");
});
