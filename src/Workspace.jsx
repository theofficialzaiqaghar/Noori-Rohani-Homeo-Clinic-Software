import { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  UsersRound,
  UserRoundPlus,
  Stethoscope,
  Pill,
  Wallet,
  Boxes,
  ChartColumn,
  Menu,
  LogOut,
  RefreshCw,
  ChevronDown,
  Plus,
  Bell,
  PanelLeft,
} from "lucide-react";
import { BASE, branches, roles } from "../common.js";
import { can } from "../permissions.js";
import {
  normalize,
  stats,
  today,
  money,
  sum,
  when,
  dayInPK,
  names,
} from "./model.js";
import { Grid, Modal, Editor, Print } from "./Parts.jsx";
import "./workspace.css";
const pages = [
  ["dashboard", "Overview", LayoutDashboard, "odra"],
  ["patients", "Patients", UsersRound, "odr"],
  ["visits", "Checkups", Stethoscope, "d"],
  ["prescriptions", "Prescriptions", Pill, "d"],
  ["expenses", "Expenses", Wallet, "oa"],
  ["inventory", "Inventory", Boxes, "oda"],
  ["reports", "Reports", ChartColumn, "odra"],
];
const errs = {
  duplicate:
    "This record or reversal already exists. Check the list before retrying.",
  invalid: "Check the fields, dates and linked records.",
  image: "Use a readable JPEG or PNG up to 5 MB.",
  insufficient: "Not enough stock. Refresh and check the available quantity.",
  expired_batch: "Expired batches cannot be used.",
  stale: "This record has changed. Refresh before editing.",
  forbidden: "You do not have permission for this action.",
  limited: "Too many attempts. Please wait and retry.",
};
const msg = (e) =>
  errs[e.message] ||
  "Unable to confirm this operation. Refresh and check the record before trying again.";
const newest = (list, key) =>
  [...list].sort((a, b) => String(b[key]).localeCompare(String(a[key])));
const Button = ({ children, onClick, disabled }) => (
  <button disabled={disabled} className="soft" onClick={onClick}>
    {children}
  </button>
);
const Metric = ({ name, value, icon: Icon }) => (
  <article className="metric">
    <Icon />
    <span>{name}</span>
    <strong>{value}</strong>
  </article>
);
const alertFor = (i) =>
  i.expiry < today()
    ? "Expired"
    : i.quantity <= i.minimum
      ? "Low stock"
      : "In stock";
export default function Workspace({ session, signOut, api }) {
  const navigate = useNavigate(),
    path = useLocation().pathname.split("/"),
    page = path[1];
  const [selected, select] = useState(session.grants[0].branch),
    [data, D] = useState(null),
    [busy, B] = useState(false),
    [editor, E] = useState(null),
    [detail, V] = useState(null),
    [error, F] = useState(""),
    [notice, N] = useState(""),
    [small, S] = useState(false),
    [drawer, H] = useState(false),
    [popover, O] = useState(""),
    [reload, R] = useState(0),
    [range, T] = useState({ from: today().slice(0, 8) + "01", to: today() }),
    [filter, G] = useState(""),
    [combined, C] = useState(false),
    [others, U] = useState([]);
  const current = selected,
    role = session.grants.find((g) => g.branch === current)?.role,
    allowed = pages.filter((p) => role && p[3].includes(role[0])),
    info = allowed.find((p) => p[0] === page);
  const call = async (branch, op, x = {}) =>
    (await api("work/" + branch + "/" + op, x)).data;
  const refresh = () => R((v) => v + 1);
  const owners = session.grants
    .filter((g) => g.role === "owner")
    .map((g) => g.branch);
  useEffect(() => {
    let stop = false;
    F("");
    D(null);
    U([]);
    if (info)
      Promise.all(
        [
          current,
          ...(combined &&
          role === "owner" &&
          ["dashboard", "reports"].includes(page)
            ? owners.filter((b) => b !== current)
            : []),
        ].map((b) => call(b, "read").then(normalize)),
      )
        .then(([first, ...rest]) => {
          if (!stop) {
            D(first);
            U(rest);
          }
        })
        .catch((e) => {
          if (!stop) {
            if (e.message === "expired") signOut("Your session expired.");
            else F(msg(e));
          }
        });
    return () => {
      stop = true;
    };
  }, [current, reload, combined, page]);
  useEffect(() => {
    G("");
    E(null);
    V(null);
    H(false);
    O("");
    window.scrollTo(0, 0);
  }, [page, current]);
  useEffect(() => {
    if (notice) {
      let id = setTimeout(() => N(""), 4800);
      return () => clearTimeout(id);
    }
  }, [notice]);
  const go = (key) => navigate("/" + key);
  const choose = (b) => {
    select(b);
    C(false);
    go(page === "reports" ? "reports" : "dashboard");
    H(false);
    O("");
  };
  const open = (op, seed = {}) => {
    F("");
    V(null);
    E({ op, seed });
  };
  async function save(op, x) {
    if (busy) return;
    B(true);
    F("");
    try {
      await call(current, op, x);
      N((names[op] || "Change") + " saved");
      E(null);
      V(null);
      refresh();
    } catch (e) {
      if (e.message === "expired") signOut("Your session expired.");
      else F(msg(e));
    } finally {
      B(false);
    }
  }
  const add = (op, label, seed = {}) =>
    can(role, op) ? (
      <button className="solid" onClick={() => open(op, seed)}>
        <Plus size={16} />
        {label}
      </button>
    ) : null;
  const d = data?.branch.code === current ? data : null;
  const person = (id) =>
    id === d?.me
      ? d?.account?.name || roles[role]
      : d?.attribution?.[id] || id?.slice(0, 7) || "—";
  const patient = (id) => d?.patients.find((v) => v.id === id) || {};
  const who = (id) =>
    [patient(id).name, patient(id).number].filter(Boolean).join(" · ");
  const alerts = d?.inventory.filter((i) => alertFor(i) !== "In stock") || [];
  const show = (type, row) => V({ type, row });
  const edit = (op, x) => <button onClick={() => open(op, x)}>Edit</button>;
  const own = role === "owner",
    fin = can(role, "expense");
  const datasets = d ? [d, ...others] : [];
  function visits(list) {
    return (
      <Grid
        title="Checkup history"
        cols={["Date & time", "Patient", "Doctor", "Chief complaint"]}
        rows={newest(list, "seen").map((v) => [
          when(v.seen),
          who(v.patient),
          person(v.doctor),
          v.complaint,
          v,
        ])}
        action={(v) => (
          <>
            <button onClick={() => show("Checkup", v)}>Open</button>
            {v.doctor === d.me && (
              <>
                {edit("visit", v)}
                <button
                  onClick={() =>
                    open("prescription", { patient: v.patient, visit: v.id })
                  }
                >
                  Prescribe
                </button>
              </>
            )}
          </>
        )}
      />
    );
  }
  function rx(list) {
    return (
      <Grid
        title="Prescriptions"
        cols={["Date", "Patient", "Doctor", "Medicines"]}
        rows={newest(list, "day").map((v) => [
          v.day,
          who(v.patient),
          person(v.doctor),
          v.medicines.map((m) => m.name).join(", "),
          v,
        ])}
        action={(v) => (
          <button onClick={() => show("Prescription", v)}>View & print</button>
        )}
      />
    );
  }
  function content() {
    const day = today(),
      todayStats = datasets.map((b) => stats(b, day, day)),
      all = (k) => todayStats.flatMap((t) => t[k]);
    const shortcuts = (
      <div className="quick">
        {add("patient", "Register patient")}
        {add("visit", "New checkup")}
        {add("expense", "Record expense")}
      </div>
    );
    const combo = own && owners.length > 1 && (
      <label className="combine">
        <input
          type="checkbox"
          checked={combined}
          onChange={(e) => C(e.target.checked)}
        />{" "}
        Combine authorized branches
      </label>
    );
    const sheet = (label, list, headers, fn) => (
      <Grid
        title={label}
        cols={headers}
        rows={list.map(fn)}
        limit={5}
        search={false}
      />
    );
    if (page === "dashboard")
      return (
        <>
          <div className="banner">
            <div>
              <small>CLINIC AT A GLANCE</small>
              <h2>
                {combined && others.length
                  ? "Authorized branches"
                  : branches[current]}
              </h2>
              <p>
                {new Intl.DateTimeFormat("en-GB", {
                  dateStyle: "full",
                  timeZone: "Asia/Karachi",
                }).format(new Date())}
              </p>
            </div>
            {combo}
          </div>
          <div className="metrics">
            <Metric
              name="Registered patients"
              value={datasets.reduce((n, b) => n + b.patients.length, 0)}
              icon={UsersRound}
            />
            <Metric
              name="New patients today"
              value={all("patients").length}
              icon={UserRoundPlus}
            />
            <Metric
              name="Checkups today"
              value={all("visits").length}
              icon={Stethoscope}
            />
            {fin && (
              <Metric
                name="Expenses today"
                value={money(sum(all("expenses")))}
                icon={Wallet}
              />
            )}
          </div>
          {combined &&
            others.length > 0 &&
            sheet(
              "Branch activity today",
              todayStats,
              ["Branch", "Registrations", "Checkups", "Expenses"],
              (s) => [
                s.branch,
                s.patients.length,
                s.visits.length,
                money(s.spent),
              ],
            )}
          <div className="sectionTitle">
            <h3>{branches[current]} · Quick actions</h3>
          </div>
          {shortcuts}
          <div className="twos">
            {sheet(
              "Recent registrations",
              newest(d.patients, "registered"),
              ["Patient ID", "Name", "Date"],
              (p) => [p.number, p.name, p.registered],
            )}
            {sheet(
              "Recent checkups",
              newest(d.visits, "seen"),
              ["When", "Patient", "Doctor"],
              (v) => [when(v.seen), patient(v.patient).name, person(v.doctor)],
            )}
          </div>
        </>
      );
    if (page === "patients")
      return (
        <>
          {add("patient", "Register patient")}
          <Grid
            title="Patient directory"
            cols={["Patient ID", "Name", "Mobile", "City", "Registered"]}
            rows={newest(d.patients, "registered").map((p) => [
              p.number,
              p.name,
              p.mobile,
              p.city,
              p.registered,
              p,
            ])}
            action={(p) => (
              <>
                <button onClick={() => show("Patient", p)}>Profile</button>
                {can(role, "patient") && edit("patient", p)}
              </>
            )}
          />
        </>
      );
    if (page === "visits")
      return (
        <>
          {add("visit", "New checkup")}
          {visits(d.visits)}
        </>
      );
    if (page === "prescriptions")
      return (
        <>
          {add("prescription", "New prescription")}
          {rx(d.prescriptions)}
        </>
      );
    if (page === "expenses")
      return (
        <>
          <div className="quick">
            {add("expense", "Record expense")}
            {add("preference", "Add category or method")}
          </div>
          <Grid
            title="Expense ledger"
            download
            cols={[
              "Date",
              "Category",
              "Description",
              "Method",
              "Amount",
              "Recorded by",
              "Notes",
            ]}
            rows={newest(d.expenses, "day").map((e) => [
              e.day,
              e.category,
              e.description,
              e.method,
              money(e.amount),
              person(e.actor),
              e.notes,
              e,
            ])}
            action={(e) => (
              <>
                {e.attached && (
                  <button
                    onClick={async () => {
                      try {
                        show("Attachment", {
                          image: await call(current, "receipt", { id: e.id }),
                        });
                      } catch (err) {
                        F(msg(err));
                      }
                    }}
                  >
                    Receipt
                  </button>
                )}
                {e.amount > 0 &&
                  !d.expenses.some((v) => v.reversal === e.id) && (
                    <button
                      onClick={() =>
                        open("voidExpense", {
                          id: e.id,
                          context:
                            "Reverse " +
                            money(e.amount) +
                            " · " +
                            e.description,
                        })
                      }
                    >
                      Reverse
                    </button>
                  )}
              </>
            )}
          />
        </>
      );
    if (page === "inventory")
      return (
        <>
          {add("item", "New medicine batch")}
          <Grid
            title="Medicine inventory"
            download
            cols={[
              "Medicine",
              "Category",
              "Brand",
              "Supplier",
              "Batch",
              "Expiry",
              "Stock",
              "Minimum",
              "Cost",
              "Selling",
              "Alert",
            ]}
            rows={d.inventory.map((i) => [
              i.name,
              i.category,
              i.brand,
              i.supplier,
              i.batch,
              i.expiry,
              i.quantity + " " + i.unit,
              i.minimum,
              money(i.purchase),
              money(i.sale),
              alertFor(i),
              i,
            ])}
            action={
              fin
                ? (i) => (
                    <button
                      onClick={() =>
                        open("stock", {
                          id: i.id,
                          context:
                            i.name +
                            " · Batch " +
                            i.batch +
                            " · " +
                            i.quantity +
                            " " +
                            i.unit,
                        })
                      }
                    >
                      Move stock
                    </button>
                  )
                : null
            }
          />
          {fin && (
            <Grid
              title="Stock movements"
              download
              cols={[
                "When",
                "Medicine",
                "Movement",
                "Change",
                "Remaining",
                "Unit cost",
                "Recorded by",
                "Reason",
              ]}
              rows={newest(d.movements, "created").map((m) => [
                when(m.created),
                d.inventory.find((i) => i.id === m.item)?.name,
                m.kind,
                m.delta,
                m.balance,
                money(m.cost),
                person(m.actor),
                m.reason,
              ])}
            />
          )}
        </>
      );

    if (page === "reports") {
      const results = datasets.map((b) => stats(b, range.from, range.to));
      const grouped = {};
      for (const s of results)
        for (const [key, field, idx] of [
          ["patients", "registered", 0],
          ["visits", "seen", 1],
          ["expenses", "day", 2],
        ])
          for (const x of s[key]) {
            const date = x[field].slice(0, filter === "Month" ? 7 : 10),
              val = (grouped[date] ??= [0, 0, 0]);
            val[idx] += idx === 2 ? Math.round(x.amount * 100) : 1;
          }
      const periods = Object.entries(grouped).sort(([a], [b]) =>
        b.localeCompare(a),
      );
      const row = (title, p, v, spent) => [
        title,
        p,
        v,
        ...(fin ? [money(spent)] : []),
      ];
      const headings = [
        "Registrations",
        "Checkups",
        ...(fin ? ["Expenses"] : []),
      ];
      const latest = periods.slice(0, 12).reverse(),
        max = Math.max(1, ...latest.map(([, v]) => v[1]));
      return (
        <>
          <section className="panel pad quick">
            <label>
              From
              <input
                type="date"
                value={range.from}
                max={range.to}
                onChange={(e) => T({ ...range, from: e.target.value })}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                min={range.from}
                value={range.to}
                onChange={(e) => T({ ...range, to: e.target.value })}
              />
            </label>
            {["Day", "Week", "Month"].map((k, i) => (
              <Button
                key={k}
                onClick={() =>
                  T({
                    from:
                      i === 2
                        ? day.slice(0, 8) + "01"
                        : dayInPK(new Date(Date.now() - i * 6 * 86400000)),
                    to: day,
                  })
                }
              >
                {["Today", "Last 7 days", "This month"][i]}
              </Button>
            ))}
            {combo}
            <Print />
          </section>
          {range.from > range.to || !range.from || !range.to ? (
            <p role="alert">Choose a valid date range.</p>
          ) : (
            <>
              <div className="metrics">
                <Metric
                  name="New patients"
                  value={results.reduce((n, s) => n + s.patients.length, 0)}
                  icon={UsersRound}
                />
                <Metric
                  name="Checkups"
                  value={results.reduce((n, s) => n + s.visits.length, 0)}
                  icon={Stethoscope}
                />
                {fin && (
                  <Metric
                    name="Expenses"
                    value={money(sum(results, "spent"))}
                    icon={Wallet}
                  />
                )}
              </div>
              {latest.length > 0 && (
                <section className="panel pad">
                  <h3>Checkups · latest active periods</h3>
                  <div className="bars">
                    {latest.map(([k, v]) => (
                      <div key={k}>
                        <small>{k}</small>
                        <meter min="0" max={max} value={v[1]} aria-label={k} />
                        <b>{v[1]}</b>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              <Grid
                title="Activity by branch"
                download
                cols={["Branch", ...headings]}
                rows={results.map((s) =>
                  row(s.branch, s.patients.length, s.visits.length, s.spent),
                )}
              />
              <Grid
                title="Period totals"
                download
                tools={
                  <select
                    aria-label="Group by"
                    value={filter}
                    onChange={(e) => G(e.target.value)}
                  >
                    <option>Day</option>
                    <option>Month</option>
                  </select>
                }
                cols={["Period", ...headings]}
                rows={periods.map(([k, v]) => row(k, v[0], v[1], v[2] / 100))}
              />
              <Grid
                title="Doctor activity"
                download
                cols={["Branch", "Doctor", "Checkups"]}
                rows={datasets.flatMap((b, i) => {
                  const counts = new Map();
                  for (const visit of results[i].visits)
                    counts.set(
                      visit.doctor,
                      (counts.get(visit.doctor) || 0) + 1,
                    );
                  return Array.from(counts, ([id, n]) => [
                    b.branch.name,
                    b.attribution?.[id] || id.slice(0, 7),
                    n,
                  ]);
                })}
              />
              {fin && (
                <Grid
                  title="Expenses by category"
                  download
                  cols={["Branch", "Category", "Total"]}
                  rows={results.flatMap((s) =>
                    [...new Set(s.expenses.map((e) => e.category))].map((k) => [
                      s.branch,
                      k,
                      money(sum(s.expenses.filter((e) => e.category === k))),
                    ]),
                  )}
                />
              )}
              {role !== "receptionist" && (
                <Grid
                  title="Stock and expiry now"
                  download
                  cols={[
                    "Branch",
                    "Medicine",
                    "Batch",
                    "Expiry",
                    "Remaining",
                    "Low stock",
                    "Expired",
                  ]}
                  rows={datasets.flatMap((b) =>
                    b.inventory.map((i) => [
                      b.branch.name,
                      i.name,
                      i.batch,
                      i.expiry,
                      i.quantity,
                      i.quantity <= i.minimum ? "Yes" : "No",
                      i.expiry < day ? "Yes" : "No",
                    ]),
                  )}
                />
              )}
            </>
          )}
        </>
      );
    }
  }
  function view({ type, row: v }) {
    const p = type === "Patient" ? v : patient(v.patient);
    const items = (obj) => (
      <dl>
        {Object.entries(obj).map(([k, val]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{val || val === 0 ? val : "—"}</dd>
          </div>
        ))}
      </dl>
    );
    const clinical = (v) =>
      items({
        Visit: when(v.seen),
        Doctor: person(v.doctor),
        Complaint: v.complaint,
        Symptoms: v.symptoms,
        History: v.history,
        Examination: v.exam,
        Observations: v.observations,
        Diagnosis: v.diagnosis,
        "Treatment plan": v.plan,
        "Follow-up": v.followup,
        Notes: v.notes,
      });
    return (
      <Modal title={type} close={() => V(null)}>
        <div className="paper">
          <div className="letter">
            <img width="62" height="62" src={BASE + "/noori.png"} alt="" />
            <div>
              <h2>Noori Roohani Homeo Clinic</h2>
              <p>
                {d.branch.name} · {d.branch.phone}
              </p>
              <p>{d.branch.address}</p>
            </div>
            <Print />
          </div>
          <h3>
            {type} · {who(p.id)}
          </h3>
          {type === "Patient" && (
            <>
              {items({
                Guardian: p.guardian,
                Gender: p.gender,
                "Birth date": p.dob,
                "Age at registration": p.age,
                Mobile: p.mobile,
                WhatsApp: p.whatsapp,
                Address: p.address,
                City: p.city,
                Registered: p.registered,
                Notes: p.notes,
              })}
              {role === "doctor" && (
                <div className="quick">
                  {add("visit", "Checkup", { patient: p.id })}
                </div>
              )}
              {role === "doctor" ? (
                <>
                  {visits(d.visits.filter((v) => v.patient === p.id))}
                  {rx(d.prescriptions.filter((v) => v.patient === p.id))}
                </>
              ) : (
                <Grid
                  title="Visit dates"
                  cols={["Visit", "Doctor"]}
                  rows={newest(
                    d.visits.filter((v) => v.patient === p.id),
                    "seen",
                  ).map((v) => [when(v.seen), person(v.doctor)])}
                />
              )}
            </>
          )}
          {type === "Checkup" && (
            <>
              {clinical(v)}
              {newest(
                d.versions.filter((t) => t.visit === v.id),
                "changed",
              ).map((t) => (
                <details key={t.id}>
                  <summary>
                    Before edit · {when(t.changed)} UTC · {person(t.actor)}
                  </summary>
                  {clinical(t.previous)}
                </details>
              ))}
            </>
          )}
          {type === "Prescription" && (
            <>
              {items({
                Doctor: person(v.doctor),
                Date: v.day,
                "Original visit": when(
                  d.visits.find((i) => i.id === v.visit)?.seen,
                ),
                "Date of birth / registration age": p.dob ?? p.age,
              })}
              {v.medicines.map((m, i) => (
                <section className="rx" key={i}>
                  <h3>
                    {i + 1}. {m.name} · {m.type}
                  </h3>
                  <p>
                    {m.dosage} · {m.frequency} · {m.duration}
                  </p>
                  <p>{m.instructions}</p>
                </section>
              ))}
              <p>{v.notes}</p>
              <p className="signature">Doctor signature</p>
            </>
          )}
          {type === "Attachment" && (
            <img
              alt="Recorded expense receipt"
              className="receipt"
              src={"data:image/jpeg;base64," + v.image}
            />
          )}
        </div>
      </Modal>
    );
  }
  return (
    <div
      className={
        "clinic " + (small ? "compact " : "") + (drawer ? "drawer" : "")
      }
    >
      {drawer && (
        <button
          className="shade"
          aria-label="Close navigation"
          onClick={() => H(false)}
        />
      )}
      <aside className="rail">
        <div className="crest">
          <img src={BASE + "/noori.png"} alt="" />
          <div>
            Noori Roohani<small>HOMEO CLINIC</small>
          </div>
        </div>
        <nav>
          {allowed.map(([k, n, Icon]) => (
            <Link
              key={k}
              aria-label={n}
              title={n}
              aria-current={page === k ? "page" : undefined}
              to={"/" + k}
              onClick={() => H(false)}
            >
              <Icon size={19} />
              <span>{n}</span>
            </Link>
          ))}
        </nav>
        <button aria-label="Sign out" onClick={() => signOut()}>
          <LogOut size={17} />
          <span>Sign out</span>
        </button>
      </aside>
      <div className="stage">
        <header className="top">
          <button className="mobile" aria-label="Menu" onClick={() => H(true)}>
            <Menu />
          </button>
          <button
            className="desktop"
            aria-label="Collapse navigation"
            onClick={() => S(!small)}
          >
            <PanelLeft size={19} />
          </button>
          <div className="crumb">
            <Link to="/dashboard">Clinic</Link> / {info?.[1]}
          </div>
          <select
            aria-label="Active branch"
            value={current}
            onChange={(e) => choose(e.target.value)}
          >
            {session.grants.map((g) => (
              <option key={g.branch} value={g.branch}>
                {branches[g.branch]}
              </option>
            ))}
          </select>
          <button
            aria-label="Notifications"
            onClick={() => O(popover === "alerts" ? "" : "alerts")}
          >
            <Bell size={19} />
            {alerts.length > 0 && <b>{alerts.length}</b>}
          </button>
          <button
            className="avatar"
            aria-label="My account"
            onClick={() => O(popover === "me" ? "" : "me")}
          >
            {roles[role]?.[0] || "?"}
          </button>
          {popover && (
            <section className="popover panel pad">
              {popover === "me" ? (
                <>
                  <h3>{person(d?.me)}</h3>
                  <p>{d?.account?.email}</p>
                  <p>
                    {branches[current]} · {roles[role]}
                  </p>
                  {session.grants.map((g) => (
                    <Button key={g.branch} onClick={() => choose(g.branch)}>
                      {branches[g.branch]}
                    </Button>
                  ))}
                  <Button onClick={() => signOut()}>Sign out</Button>
                </>
              ) : (
                <>
                  <h3>Notifications</h3>
                  {alerts.length ? (
                    alerts.map((i) => (
                      <Button
                        key={i.id}
                        onClick={() => {
                          go("inventory");
                          O("");
                        }}
                      >
                        {i.name} · {alertFor(i)}
                      </Button>
                    ))
                  ) : (
                    <p>No stock alerts</p>
                  )}
                </>
              )}
            </section>
          )}
        </header>
        <div className="desk">
          <div className="heading">
            <div>
              <small>
                {branches[current]} · {roles[role]}
              </small>
              <h1>{info?.[1] || "Access denied"}</h1>
            </div>
            <Button
              onClick={() => {
                V(null);
                refresh();
              }}
            >
              <RefreshCw size={15} /> Refresh
            </Button>
          </div>
          {error && !editor && <p role="alert">{error}</p>}
          {notice && (
            <div className="toast" role="status">
              {notice}
            </div>
          )}
          {!info ? (
            <Link to="/dashboard">Back to overview</Link>
          ) : !d ? (
            !error && <p role="status">Loading clinic records…</p>
          ) : (
            content()
          )}
          {d && editor && (
            <Editor
              {...editor}
              d={d}
              submit={save}
              close={() => {
                if (!busy) {
                  E(null);
                  F("");
                }
              }}
              busy={busy}
              error={error}
            />
          )}
          {d && detail && view(detail)}
        </div>
      </div>
    </div>
  );
}
