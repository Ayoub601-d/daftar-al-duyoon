import { route, authUser, getAdmin, httpError } from "./_lib/common.js";

// الأدمن يحفظ سعر الصرف (دينار لكل 100 دولار) ويُرسل إشعار FCM لكل الأجهزة
const num = (v) => Math.round(Number(String(v ?? "").replace(/[^\d.]/g, "")) || 0);
const valid = (n) => n >= 100000 && n <= 500000;
const nf = (n) => Number(n).toLocaleString("en-US");

async function pushAll(admin, body) {
  const col = admin.firestore().collection("deviceTokens");
  let last = null, sent = 0;
  for (;;) {
    let q = col.orderBy("__name__").limit(500);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    const r = await admin.messaging().sendEachForMulticast({
      tokens: snap.docs.map((d) => d.id),
      notification: { title: "تحديث سعر الدولار", body },
      data: { type: "fx" },
      android: { priority: "high" },
    });
    sent += r.successCount;
    await Promise.all(r.responses.map((x, i) =>
      !x.success && x.error?.code === "messaging/registration-token-not-registered" ? snap.docs[i].ref.delete() : null));
    last = snap.docs[snap.docs.length - 1];
    if (snap.size < 500) break;
  }
  return sent;
}

export default route(async (req, res) => {
  const user = await authUser(req);
  const admin = getAdmin();
  const db = admin.firestore();
  if (!(await db.doc(`admins/${user.uid}`).get()).exists) throw httpError(403, "للأدمن فقط");

  const b = req.body || {};
  const official = num(b.official), sell = num(b.sell), buy = num(b.buy) || num(b.sell);
  if (!valid(official) || !valid(sell) || !valid(buy)) throw httpError(400, "أدخل أسعاراً صحيحة (دينار لكل 100 دولار)");

  const ref = db.doc("appConfig/fx");
  const prev = (await ref.get()).data() || {};
  await ref.set({
    official, sell, buy,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    rev: Number(prev.rev || 0) + 1,
  });

  const min = Number(process.env.FX_PUSH_MIN || 500);
  const changed = official !== prev.official || Math.abs(sell - (prev.sell || 0)) >= min;
  const sent = b.notify && (b.force || changed)
    ? await pushAll(admin, `السوق: بيع ${nf(sell)} • شراء ${nf(buy)} | الرسمي: ${nf(official)} (لكل 100$)`)
    : 0;
  res.status(200).json({ ok: true, sent });
});
