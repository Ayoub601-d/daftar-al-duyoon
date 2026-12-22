import { route, authUser, getAdmin, httpError, checkOtp } from "./_lib/common.js";

// حذف نهائي لحساب المالك: يتطلب رمز تحقق صحيح أُرسل لبريده، ويمسح كل شيء (زبائن، حركات، مصاريف، رواتب، موظفين...)
export default route(async (req, res) => {
  const user = await authUser(req);
  const { code, token } = req.body || {};
  if (!checkOtp({ token, code, uid: user.uid, purpose: "delete_shop" })) throw httpError(400, "رمز التحقق غير صحيح أو منتهي");

  const A = getAdmin();
  const db = A.firestore();
  const uid = user.uid;
  const shopRef = db.doc(`shops/${uid}`);
  const snap = await shopRef.get();
  if (!snap.exists || snap.data().ownerId !== uid) throw httpError(403, "فقط مالك النشاط يستطيع حذفه");
  const shop = snap.data();

  const staff = await shopRef.collection("staff").get();
  for (const d of staff.docs) {
    const su = d.data().uid;
    if (!su) continue;
    await db.doc(`staffIndex/${su}`).delete().catch(() => {});
    await A.auth().deleteUser(su).catch(() => {});
  }

  await db.recursiveDelete(shopRef);

  if (shop.dfId) await db.doc(`shopCodes/${shop.dfId}`).delete().catch(() => {});
  const refCode = shop.refCode || uid.slice(0, 6).toUpperCase();
  const rs = await db.doc(`referrals/${refCode}`).get();
  if (rs.exists && rs.data().shopId === uid) await rs.ref.delete().catch(() => {});
  await db.doc(`referralClaims/${uid}`).delete().catch(() => {});
  await db.doc(`users/${uid}`).delete().catch(() => {});
  await A.auth().deleteUser(uid);

  res.status(200).json({ ok: true });
});
