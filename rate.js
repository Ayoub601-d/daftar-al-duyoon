import { route, getAdmin, httpError } from "./_lib/common.js";

// تقييم الزبون للنشاط من رابط كشف الحساب: تقييم واحد لكل زبون (يمكن تعديله)
const ID = /^[\w-]{6,128}$/;

export default route(async (req, res) => {
  const { s, c, stars, comment } = req.body || {};
  const n = Number(stars);
  if (!ID.test(String(s || "")) || !ID.test(String(c || ""))) throw httpError(400, "رابط غير صحيح");
  if (!Number.isInteger(n) || n < 1 || n > 5) throw httpError(400, "اختر من 1 إلى 5 نجوم");
  const text = String(comment || "").trim().slice(0, 500);

  const admin = getAdmin();
  const db = admin.firestore();
  const cust = await db.doc(`shops/${s}/customers/${c}`).get();
  if (!cust.exists) throw httpError(404, "الرابط غير صالح");

  const mine = db.doc(`shops/${s}/ratings/${c}`);
  const agg = db.doc(`shops/${s}/publicProfile/rating`);
  const now = admin.firestore.FieldValue.serverTimestamp();
  await db.runTransaction(async (tx) => {
    const [r, a] = await Promise.all([tx.get(mine), tx.get(agg)]);
    const old = r.exists ? r.data() : null;
    if (old?.updatedAt && Date.now() - old.updatedAt.toMillis() < 60000) throw httpError(429, "انتظر دقيقة ثم حاول");
    const sum = Number(a.data()?.sum || 0) + n - Number(old?.stars || 0);
    const count = Number(a.data()?.count || 0) + (old ? 0 : 1);
    tx.set(mine, { customerName: cust.data().name || "", stars: n, comment: text, updatedAt: now });
    tx.set(agg, { sum, count });
  });
  res.status(200).json({ ok: true });
});
