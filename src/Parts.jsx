import { useState, useRef, useEffect } from "react";
import {
  Search,
  ChevronRight,
  ChevronLeft,
  X,
  Plus,
  Printer,
  Download,
  Inbox,
  Trash2,
} from "lucide-react";
import { fields, names, saveCSV, localTime, today } from "./model.js";
export function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    let el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="sheet"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Grid({
  title,
  cols,
  rows,
  tools,
  download = false,
  limit = 10,
  action,
  empty = "Nothing recorded yet",
  search = true,
}) {
  const [term, Q] = useState(""),
    [page, P] = useState(0);
  const filtered = rows.filter((row) =>
    row.some((x) =>
      String(x ?? "")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
    ),
  );
  let last = Math.max(0, Math.ceil(filtered.length / limit) - 1),
    cur = Math.min(last, page);
  return (
    <section className="panel">
      <div className="tools">
        <h3>{title}</h3>
        {search && (
          <div className="find">
            <Search size={15} />
            <input
              aria-label={"Search " + title}
              type="search"
              value={term}
              onChange={(e) => {
                Q(e.target.value);
                P(0);
              }}
              placeholder="Search…"
            />
          </div>
        )}
        {tools}
        {download && (
          <button
            className="soft"
            disabled={!filtered.length}
            onClick={() =>
              saveCSV(title, [
                cols,
                ...filtered.map((r) => r.slice(0, cols.length)),
              ])
            }
          >
            <Download size={15} /> CSV
          </button>
        )}
      </div>
      {!filtered.length ? (
        <div className="empty">
          <Inbox size={27} />
          {term ? "No matches" : empty}
        </div>
      ) : (
        <>
          <div className="scroll" tabIndex="0">
            <table>
              <thead>
                <tr>
                  {cols.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                  {action && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filtered
                  .slice(cur * limit, (cur + 1) * limit)
                  .map((row, i) => (
                    <tr key={i}>
                      {cols.map((key, j) => (
                        <td key={key}>
                          {key === "Alert" ? (
                            <span
                              className={"pill " + String(row[j]).split(" ")[0]}
                            >
                              {row[j]}
                            </span>
                          ) : (
                            (row[j] ?? "—")
                          )}
                        </td>
                      ))}
                      {action && (
                        <td>
                          <div className="actions">{action(row.at(-1))}</div>
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {(search || last > 0) && (
            <div className="pages">
              {cur * limit + 1}–{Math.min(filtered.length, (cur + 1) * limit)}{" "}
              of {filtered.length}
              <button
                aria-label="Previous page"
                disabled={!cur}
                onClick={() => P(cur - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Next page"
                disabled={cur === last}
                onClick={() => P(cur + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
export const Print = () => (
  <button className="soft" onClick={() => window.print()}>
    <Printer size={16} /> Print
  </button>
);
function image(file) {
  if (!file) return Promise.resolve("");
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5200000)
    throw Error("image");
  return createImageBitmap(file).then((bitmap) => {
    const c = document.createElement("canvas"),
      s = Math.min(1, 1250 / Math.max(bitmap.width, bitmap.height));
    c.width = bitmap.width * s;
    c.height = bitmap.height * s;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bitmap, 0, 0, c.width, c.height);
    bitmap.close();
    const result = c.toDataURL("image/jpeg", 0.75).split(",")[1];
    if (result.length > 700000) throw Error("image");
    return result;
  });
}
const med = {
  name: "Medicine name",
  type: "Type",
  dosage: "Dosage",
  frequency: "Frequency",
  duration: "Duration",
  instructions: "Instructions",
};
export function Editor({ op, seed, d, submit, close, busy, error }) {
  const [x, set] = useState({
    day: today(),
    seen: localTime(),
    medicines: [{}],
    ...seed,
  });
  const [upload, U] = useState(""),
    [local, L] = useState("");
  const [loading, H] = useState(false);
  let spec = fields(op, d, x);
  const update = (k, value) =>
    set({
      ...x,
      [k]: value,
      ...(k === "patient" ? { visit: "" } : {}),
      ...(k === "dob" && value ? { age: "" } : {}),
      ...(k === "age" && value ? { dob: "" } : {}),
    });
  const editing = !!x.id && ["patient", "visit"].includes(op);
  let title =
    (editing ? "Edit " : op === "voidExpense" ? "Record " : "New ") + names[op];
  const onSubmit = async (e) => {
    e.preventDefault();
    L("");
    if (op === "patient" && !x.dob && String(x.age ?? "") === "")
      return L("Enter a date of birth or age.");
    if (op === "expense" && x.receipt && !upload)
      return L("Remove the invalid attachment or choose a smaller file.");
    const values = {};
    for (const [k, , , required] of spec) {
      const val = String(x[k] ?? "").trim();
      if (required && !val) return L("Fill all required fields.");
      values[k] = val;
    }
    if (x.id) values.id = x.id;
    if (x.version) values.version = x.version;
    if (op === "prescription") values.medicines = x.medicines;
    if (op === "expense") values.receipt = upload;
    if (
      (op === "voidExpense" || (op === "stock" && x.kind !== "Purchase")) &&
      !confirm("Confirm this change to the clinic record?")
    )
      return;
    await submit(op, values);
  };
  return (
    <Modal title={title} close={close}>
      <form className="record" onSubmit={onSubmit}>
        <p>
          {d.branch.name} ·{" "}
          {op === "visit" || op === "prescription"
            ? d.account?.name
            : "Required fields are marked *"}
        </p>
        {seed.context && <p className="hint">{seed.context}</p>}
        <div className="fields">
          {spec.map(([k, n, t = "text", required]) => {
            const numeric = ["int", "money", "delta"].includes(t);
            const attrs = {
              name: k,
              value: x[k] ?? "",
              required: !!required,
              onChange: (e) => update(k, e.target.value),
              disabled: editing && k === "patient",
            };
            return (
              <label
                key={k}
                className={
                  t === "area" || t === "file" || k === "patient" ? "wide" : ""
                }
              >
                {n}
                {required ? " *" : ""}
                {Array.isArray(t) ? (
                  <select {...attrs}>
                    <option value="">
                      {t.length ? "Select…" : "No available choices"}
                    </option>
                    {t.map((opt) => {
                      let [v, label] = Array.isArray(opt) ? opt : [opt, opt];
                      return (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                ) : t === "area" ? (
                  <textarea rows="2" maxLength="3000" {...attrs} />
                ) : t === "file" ? (
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={async (e) => {
                      let f = e.target.files[0];
                      H(true);
                      U("");
                      L("");
                      update(k, f?.name || "");
                      try {
                        U(await image(f));
                      } catch {
                        L("Choose a smaller JPEG or PNG (up to 5 MB).");
                      } finally {
                        H(false);
                      }
                    }}
                  />
                ) : (
                  <input
                    {...attrs}
                    type={numeric ? "number" : t}
                    pattern={
                      ["mobile", "whatsapp"].includes(k)
                        ? "[+]?[0-9]{7,15}"
                        : undefined
                    }
                    placeholder={
                      ["mobile", "whatsapp"].includes(k)
                        ? "Digits only, optional + prefix"
                        : undefined
                    }
                    maxLength={k === "name" ? 100 : 240}
                    step={t === "money" ? ".01" : undefined}
                    min={
                      ["int", "money"].includes(t)
                        ? k === "amount" || k === "quantity"
                          ? 1 * (k === "amount" ? 0.01 : 1)
                          : 0
                        : undefined
                    }
                    max={
                      k === "age"
                        ? 130
                        : k === "dob" || k === "day"
                          ? today()
                          : undefined
                    }
                  />
                )}
              </label>
            );
          })}
        </div>
        {op === "prescription" && (
          <>
            {x.medicines.map((item, i) => (
              <fieldset className="fields" key={i}>
                <legend>Medicine {i + 1}</legend>
                {Object.entries(med).map(([k, n]) => (
                  <label key={k}>
                    {n} *
                    <input
                      required
                      maxLength="120"
                      value={item[k] || ""}
                      onChange={(e) =>
                        update(
                          "medicines",
                          x.medicines.map((a, j) =>
                            i === j ? { ...a, [k]: e.target.value } : a,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
                {x.medicines.length > 1 && (
                  <button
                    className="soft"
                    type="button"
                    onClick={() =>
                      update(
                        "medicines",
                        x.medicines.filter((_, j) => i !== j),
                      )
                    }
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                )}
              </fieldset>
            ))}
            <button
              className="soft"
              type="button"
              disabled={x.medicines.length >= 40}
              onClick={() => update("medicines", [...x.medicines, {}])}
            >
              <Plus size={15} /> Add medicine
            </button>
          </>
        )}
        {(local || error) && <p role="alert">{local || error}</p>}
        <div className="bottom">
          <button type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="solid" disabled={loading || busy}>
            {busy ? "Saving…" : "Save " + names[op]}
          </button>
        </div>
      </form>
    </Modal>
  );
}
