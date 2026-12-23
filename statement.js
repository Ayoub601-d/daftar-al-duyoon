import { cors, getAdmin } from "./_lib/common.js";

// كشف حساب الزبون للقراءة فقط (بديل إذا قواعد Firestore ما تسمح بالقراءة العامة)
export default async function handler(req, res) {
  if (cors(req, res, "GET, OPTIONS")) return;
  try {
    const s = String(req.query.s || ""), c = String(req.query.c || "");
    if (!/^[\w-]{6,128}$/.test(s) || !/^[\w-]{6,128}$/.test(c)) return res.status(400).json({ ok: false, error: "رابط غير صحيح" });
    const db = getAdmin().firestore();
    if (req.query.only === "rating") {
      const [agg, mine] = await Promise.all([
        db.doc(`shops/${s}/publicProfile/rating`).get(),
        db.doc(`shops/${s}/ratings/${c}`).get(),
      ]);
      const g = agg.data() || {}, m = mine.data();
      return res.status(200).json({
        ok: true,
        rating: { count: g.count || 0, avg: g.count ? g.sum / g.count : 0 },
        mine: m ? { stars: m.stars, comment: m.comment || "" } : null,
      });
    }
    const [pub, cust, txs] = await Promise.all([
      db.doc(`shops/${s}/publicProfile/info`).get(),
      db.doc(`shops/${s}/customers/${c}`).get(),
      db.collection(`shops/${s}/transactions`).where("customerId", "==", c).get(),
    ]);
    if (!cust.exists) return res.status(404).json({ ok: false, error: "تعذر العثور على بيانات الزبون" });
    const p = pub.exists ? pub.data() : {};
    const list = txs.docs.map((d) => {
      const t = d.data();
      return { type: t.type, amount: t.amount, currency: t.currency === "USD" ? "USD" : "IQD", note: t.note || "", byName: t.byName || "", createdAt: t.createdAt?.toMillis?.() || 0 };
    }).sort((x, y) => y.createdAt - x.createdAt).slice(0, 500);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      ok: true,
      shop: { shopName: p.shopName || "", address: p.address || "", receiptFooter: p.receiptFooter || "", logoUrl: p.logoUrl || "" },
      customer: { name: cust.data().name || "", balance: Number(cust.data().balance || 0), balanceUsd: Number(cust.data().balanceUsd || 0) },
      txs: list,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: "تعذر تحميل كشف الحساب" });
  }
}
