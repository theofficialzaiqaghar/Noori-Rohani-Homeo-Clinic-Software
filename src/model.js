import { branches } from "../common.js";
export const dayInPK = (d = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
export const today = () => dayInPK();
export const localTime = () =>
  new Date(Date.now() + 18000000).toISOString().slice(0, 16);
export const money = (n) =>
  "Rs " + Number(n).toLocaleString("en-PK", { maximumFractionDigits: 2 });
export const sum = (list, key = "amount") =>
  list.reduce((v, r) => v + Math.round(Number(r[key]) * 100), 0) / 100;
export const when = (v) => (v ? String(v).replace("T", " ").slice(0, 16) : "—");
export const collections =
  "patients visits prescriptions versions expenses inventory movements preferences".split(
    " ",
  );
export function normalize(d) {
  for (const key of collections) d[key] ??= [];
  return d;
}
export function saveCSV(name, rows) {
  const escape = (v) => {
    let s = String(v ?? "");
    return (
      '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"'
    );
  };
  const a = document.createElement("a");
  a.download = "Noori-" + name + "-" + today() + ".csv";
  a.href = URL.createObjectURL(
    new Blob(
      ["\uFEFF", rows.map((r) => r.map(escape).join(",")).join("\r\n")],
      { type: "text/csv;charset=utf-8" },
    ),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
export const names = {
  patient: "patient",
  visit: "checkup",
  prescription: "prescription",
  expense: "expense",
  item: "medicine batch",
  stock: "stock movement",
  preference: "category or method",
  voidExpense: "expense reversal",
};
export function fields(op, d, x) {
  const opts = (arr, fn) => arr.map((v) => [v.id, fn(v)]);
  const patients = opts(d.patients, (p) => p.number + " · " + p.name);
  const visits = opts(
    d.visits.filter((v) => v.patient === x.patient && v.doctor === d.me),
    (v) => when(v.seen) + " · " + v.id.slice(0, 6),
  );
  const preferences = (k) =>
    d.preferences.filter((p) => p.kind === k).map((p) => p.name);
  const patient = ["patient", "Patient", patients, true],
    day = ["day", "Date", "date", true],
    method = ["method", "Expense method", preferences("Method"), true],
    amount = ["amount", "Amount (PKR)", "money", true],
    notes = ["notes", "Additional notes", "area"],
    reason = ["reference", "Reason", "area", true],
    name = ["name", "Full name", "text", true];
  return {
    patient: [
      name,
      ["guardian", "Father or guardian"],
      ["gender", "Gender", ["Female", "Male", "Other", "Unspecified"], true],
      ["dob", "Date of birth", "date"],
      ["age", "Age if date unknown", "int"],
      ["mobile", "Mobile", "tel", true],
      ["whatsapp", "WhatsApp", "tel"],
      ["city", "City"],
      ["address", "Address", "area"],
      notes,
    ],
    visit: [
      patient,
      ["seen", "Visit time", "datetime-local", true],
      ["complaint", "Chief complaint", "area", true],
      ...Object.entries({
        symptoms: "Symptoms",
        history: "Medical history",
        exam: "Examination notes",
        observations: "Doctor observations",
        diagnosis: "Diagnosis",
        plan: "Treatment plan",
      }).map(([k, n]) => [k, n, "area"]),
      ["followup", "Follow-up date", "date"],
      notes,
    ],
    prescription: [
      patient,
      ["visit", "Original checkup", visits, true],
      day,
      notes,
    ],
    voidExpense: [reason],
    expense: [
      ["category", "Category", preferences("Category"), true],
      day,
      ["description", "Expense description", "text", true],
      amount,
      method,
      ["receipt", "Attach receipt · JPEG or PNG", "file"],
      notes,
    ],
    preference: [
      ["kind", "Setting", ["Category", "Method"], true],
      ["name", "New option", "text", true],
    ],
    item: [
      ["name", "Medicine", "text", true],
      ...Object.entries({
        category: "Category",
        brand: "Brand",
        supplier: "Supplier",
        batch: "Batch number",
        unit: "Unit",
      }).map(([k, n]) => [k, n, "text", true]),
      ["purchase", "Unit cost", "money", true],
      ["sale", "Selling price", "money", true],
      ["minimum", "Minimum stock", "int", true],
      ["expiry", "Expiry date", "date", true],
    ],
    stock: [
      ["kind", "Movement", ["Purchase", "Usage", "Adjustment"], true],
      [
        "quantity",
        x.kind === "Adjustment" ? "Change (+ or −)" : "Quantity",
        x.kind === "Adjustment" ? "delta" : "int",
        true,
      ],
      ["reason", "Supplier, usage or reason", "area", true],
    ],
  }[op];
}
export function stats(d, from, to) {
  const inRange = (v) => v?.slice(0, 10) >= from && v.slice(0, 10) <= to;
  const expenses = d.expenses.filter((p) => inRange(p.day));
  const visits = d.visits.filter((v) => inRange(v.seen));
  const patients = d.patients.filter((p) => inRange(p.registered));
  return {
    patients,
    visits,
    expenses,
    spent: sum(expenses),
    branch: branches[d.branch.code],
  };
}
