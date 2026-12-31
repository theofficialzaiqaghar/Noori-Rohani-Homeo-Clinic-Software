import { can } from "../permissions.js";
import sharp from "sharp";
const codes = new Set([
  "insufficient",
  "expired_batch",
  "stale",
  "duplicate",
  "invalid",
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function failure(e) {
  if (e?.code === "42501") return [403, "forbidden"];
  if (e?.code === "23505") return [409, "duplicate"];
  if (codes.has(e?.message)) return [409, e.message];
  if (/^(22|23)/.test(e?.code || "")) return [400, "invalid"];
  return [503, "unavailable"];
}
export async function cleanImage(value) {
  if (
    typeof value !== "string" ||
    value.length > 720000 ||
    !/^[a-zA-Z0-9+/]+=*$/.test(value)
  )
    throw Error();
  const data = Buffer.from(value, "base64");
  const image = sharp(data, { limitInputPixels: 8000000, failOn: "warning" });
  const info = await image.metadata();
  if (!["jpeg", "png"].includes(info.format)) throw Error();
  const jpg = await image
    .rotate()
    .resize({
      width: 1350,
      height: 1350,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 79 })
    .toBuffer();
  if (jpg.length > 524288) throw Error();
  return jpg.toString("base64");
}
export async function operations(req, res) {
  const { branch, action } = req.params;
  const role = req.account.grants.find((g) => g.branch === branch)?.role;
  const deny = (s, error) => res.status(s).json({ error });
  if (!can(role, action)) return deny(403, "forbidden");
  const x = req.body;
  if (!x || typeof x !== "object" || Array.isArray(x))
    return deny(400, "invalid");
  for (const [k, v] of Object.entries(x)) {
    if (
      !/^[a-z][a-zA-Z_]{0,31}$/.test(k) ||
      [
        "actor",
        "branch",
        "user_id",
        "branch_id",
        "constructor",
        "prototype",
      ].includes(k)
    )
      return deny(400, "invalid");
    if (k === "receipt" && action === "expense") continue;
    if (
      k === "medicines" &&
      action === "prescription" &&
      Array.isArray(v) &&
      v.length <= 40
    )
      continue;
    if (!["string", "number"].includes(typeof v) || String(v).length > 5000)
      return deny(400, "invalid");
    if (["id", "patient", "visit"].includes(k) && v !== "" && !uuid.test(v))
      return deny(400, "invalid");
  }
  if (x.receipt) {
    try {
      x.receipt = await cleanImage(x.receipt);
    } catch {
      return deny(400, "image");
    }
  }
  try {
    let data = await req.account.row.client.operation(branch, action, x);
    if (action === "receipt") data = await cleanImage(data.replace(/\s/g, ""));
    return res.json({ data });
  } catch (e) {
    return deny(...failure(e));
  }
}
