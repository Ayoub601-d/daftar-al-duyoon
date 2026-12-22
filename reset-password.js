import { route, getAdmin, httpError, readToken } from "./_lib/common.js";

export default route(async (req, res) => {
  const { token, newPassword } = req.body || {};
  const pass = String(newPassword || "").trim();
  if (pass.length < 6) throw httpError(400, "كلمة المرور يجب أن تكون 6 أحرف على الأقل");
  const t = readToken(String(token || ""));
  if (!t || t.purpose !== "reset" || !t.uid) throw httpError(401, "الرابط غير صالح أو منتهي، اطلب رابطاً جديداً");
  const A = getAdmin();
  await A.auth().updateUser(t.uid, { password: pass });
  await A.auth().revokeRefreshTokens(t.uid).catch(() => {});
  res.status(200).json({ ok: true });
});
