import Workspace from "./Workspace.jsx";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  Link,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  ArrowRight,
  ArrowLeft,
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
  CircleHelp,
  ShieldCheck,
  LogOut,
  MapPin,
  X,
  Smartphone,
  KeyRound,
  Info,
  LoaderCircle,
  UserRoundCheck,
} from "lucide-react";
import { BASE, branches, roles } from "../common.js";
import Garden from "./Garden.jsx";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource/cormorant-garamond/latin-600.css";
import "./style.css";

const errors = {
  setup: "Sign-in is locked until the clinic security settings are verified.",
  invalid: "Sign-in failed. Check your email, password and account access.",
  expired: "Your session expired. Please sign in again.",
  code: "Check the six-digit code and try again.",
  limited: "Too many attempts. Wait a few minutes before trying again.",
  forbidden: "You do not have permission for this branch.",
  unavailable: "Unable to connect securely. Please try again.",
};

async function api(path, body) {
  const response = await fetch(BASE + "/api/" + path, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "X-Clinic-Request": "1",
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "unavailable");
  return data;
}

function Brand() {
  return (
    <aside className="brand">
      <Garden />
      <div className="identity">
        <img
          src={BASE + "/noori.png"}
          alt="Noori Roohani Homeo Clinic emblem"
        />
        <div className="name">Noori Roohani</div>
        <div className="subtitle">Homeo Clinic</div>
      </div>
      <div className="locations">
        <MapPin size={15} /> Surjani Town <span /> Liaquatabad Town
      </div>
    </aside>
  );
}

function Help() {
  const dialog = useRef(null);
  return (
    <>
      <button
        className="help textButton"
        onClick={() => dialog.current.showModal()}
      >
        <CircleHelp size={17} /> Need help?
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="helpTitle"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="dialogBody">
          <button
            className="close"
            aria-label="Close help"
            onClick={() => dialog.current.close()}
          >
            <X />
          </button>
          <KeyRound size={26} />
          <h2 id="helpTitle">Sign-in help</h2>
          <p>
            Use your registered clinic email address. Public website accounts
            cannot sign in here.
          </p>
          <p>
            For a password reset, lost authenticator or missing branch access,
            contact your administrator in person. Never share your password or
            verification code.
          </p>
          <button className="primary" onClick={() => dialog.current.close()}>
            Got it
          </button>
        </div>
      </dialog>
    </>
  );
}

function SignIn({ configured, message, onSuccess }) {
  const enrollmentPage =
    window.location.pathname.replace(/\/$/, "") === BASE + "/activate";
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState(message);
  const [challenge, setChallenge] = useState(null);
  const navigate = useNavigate();
  const enrollment = challenge?.enrollment;
  useEffect(() => {
    if (!challenge) return;
    const timer = setTimeout(() => {
      setChallenge(null);
      setError(errors.expired);
    }, 300000);
    return () => clearTimeout(timer);
  }, [challenge]);
  async function submit(e) {
    e.preventDefault();
    if (busy || !configured) return;
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError("");
    try {
      if (!challenge) {
        const data = await api("login", {
          email: fields.email.trim(),
          password: fields.password,
          approval: fields.approval?.trim().toLowerCase() || "",
        });
        form.reset();
        setVisible(false);
        if (data.challenge === false && data.grants?.length) {
          onSuccess(data);
          navigate("/dashboard", { replace: true });
        } else setChallenge(data);
      } else {
        const result = await api("verify", { code: fields.code });
        onSuccess(result);
        navigate("/dashboard", { replace: true });
      }
    } catch (err) {
      if (challenge) form.reset();
      if (err.message === "expired" || err.message === "unavailable")
        setChallenge(null);
      setError(errors[err.message] || errors.unavailable);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form key={challenge ? "mfa" : "login"} onSubmit={submit}>
      <div className="eyebrow">
        <span /> Clinic portal
      </div>
      <h1>
        {!challenge
          ? "Welcome back"
          : enrollment
            ? "Set up verification"
            : "Verify your identity"}
      </h1>
      <p className="lead">
        {!challenge
          ? "Sign in to your clinic management account."
          : enrollment
            ? "Scan with your authenticator app, then enter the six-digit code."
            : "Enter the six-digit code from your authenticator app."}
      </p>
      {!challenge ? (
        <>
          <label htmlFor="email">Email address</label>
          <div className="input">
            <Mail />
            <input
              id="email"
              type="email"
              name="email"
              autoComplete="username"
              placeholder="Enter your email"
              maxLength="254"
              disabled={!configured || busy}
              required
            />
          </div>
          <label htmlFor="password">Password</label>
          <div className="input">
            <LockKeyhole />
            <input
              id="password"
              type={visible ? "text" : "password"}
              placeholder="Enter your password"
              name="password"
              maxLength="256"
              autoComplete="current-password"
              disabled={!configured || busy}
              required
            />
            <button
              className="reveal"
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible(!visible)}
              disabled={!configured || busy}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {enrollmentPage && (
            <details className="onboarding" open>
              <summary>First sign-in with a supervisor</summary>
              <p>
                After verifying your identity in person, your supervisor enters
                a one-time approval here. Set up your authenticator together.
              </p>
              <label htmlFor="approval">Supervisor approval</label>
              <div className="input">
                <KeyRound />
                <input
                  type="password"
                  autoComplete="off"
                  name="approval"
                  id="approval"
                  maxLength={36}
                  disabled={!configured || busy}
                  placeholder="Single-use approval code"
                />
              </div>
            </details>
          )}
        </>
      ) : (
        <>
          {enrollment && (
            <div className="setup">
              <img alt="Authenticator setup QR code" src={enrollment.qr} />
              <details>
                <summary>Enter setup key manually</summary>
                <code>{enrollment.secret}</code>
              </details>
            </div>
          )}
          <label htmlFor="code">Verification code</label>
          <div className="input">
            <Smartphone />
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength="6"
              autoFocus
              placeholder="000000"
              required
            />
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={!configured || busy}>
        {busy ? (
          <>
            <LoaderCircle className="spinner" /> Checking…
          </>
        ) : (
          <>
            {challenge ? "Verify and sign in" : "Sign in"}
            <ArrowRight />
          </>
        )}
      </button>
      {!configured && !error && (
        <p className="pending" role="status">
          <Info size={16} />
          {errors.setup}
        </p>
      )}
      {challenge && (
        <button
          type="button"
          className="back textButton"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api("logout", {});
            } catch {
              /* no authenticated view */
            }
            setChallenge(null);
            setBusy(false);
            setError("");
          }}
        >
          <ArrowLeft size={16} /> Back to sign in
        </button>
      )}
    </form>
  );
}

function App() {
  const [config, setConfig] = useState(null);
  const [session, setSession] = useState(null);
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  async function signOut(notice = "") {
    setSession(null);
    setMessage(notice);
    try {
      await api("logout", {});
    } catch {
      setMessage(
        "Could not confirm sign-out. Close this browser and contact your administrator.",
      );
    }
  }
  useEffect(() => {
    (async () => {
      try {
        const { configured } = await api("status");
        setConfig(configured);
        if (configured) setSession(await api("session"));
      } catch (err) {
        if (err.message !== "expired") setMessage(errors.unavailable);
      } finally {
        setReady(true);
      }
    })();
  }, []);
  useEffect(() => {
    document.title =
      (session ? "Clinic workspace" : "Clinic sign in") +
      " | Noori Roohani Homeo Clinic";
    if (!session) return;
    let lastTouch = Date.now(),
      deadline = Date.now() + session.remainingMs,
      stopped = false,
      busy = false;
    const refresh = async (touch) => {
      if (busy || stopped) return;
      if (Date.now() >= deadline) return signOut(errors.expired);
      busy = true;
      try {
        const fresh = await api(
          touch ? "activity" : "session",
          touch ? {} : undefined,
        );
        if (stopped) return;
        deadline = Date.now() + fresh.remainingMs;
        if (JSON.stringify(fresh.grants) !== JSON.stringify(session.grants))
          signOut("Your access changed. Sign in again.");
      } catch {
        if (!stopped) signOut(errors.expired);
      } finally {
        busy = false;
      }
    };
    const activity = (e) => {
      if (e.isTrusted && Date.now() - lastTouch >= 30000) {
        lastTouch = Date.now();
        refresh(true);
      }
    };
    const tick = setInterval(() => {
      if (Date.now() >= deadline) signOut(errors.expired);
    }, 1000);
    const check = setInterval(() => refresh(false), 60000);
    const focus = () => refresh(false);
    window.addEventListener("focus", focus);
    window.addEventListener("keydown", activity);
    window.addEventListener("pointerdown", activity);
    return () => {
      stopped = true;
      clearInterval(tick);
      clearInterval(check);
      window.removeEventListener("focus", focus);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("pointerdown", activity);
    };
  }, [session]);
  if (ready && session)
    return (
      <Routes>
        <Route path="/" element={<Navigate replace to="/dashboard" />} />
        <Route
          path="*"
          element={<Workspace api={api} session={session} signOut={signOut} />}
        />
      </Routes>
    );
  const home = "/";
  const redirect = <Navigate replace to={home} />;
  return (
    <main>
      <Brand />
      <div className="workspace">
        <Help />
        <div className="content">
          {!ready ? (
            <p role="status">Checking access…</p>
          ) : (
            <Routes>
              <Route
                path="/"
                element={
                  session ? (
                    redirect
                  ) : (
                    <SignIn
                      key={message}
                      configured={config}
                      message={message}
                      onSuccess={(s) => {
                        setSession(s);
                        setMessage("");
                      }}
                    />
                  )
                }
              />
              <Route
                path="/activate"
                element={
                  session ? (
                    redirect
                  ) : (
                    <SignIn
                      key={message}
                      configured={config}
                      message={message}
                      onSuccess={(s) => {
                        setSession(s);
                        setMessage("");
                      }}
                    />
                  )
                }
              />
              <Route path="*" element={redirect} />
            </Routes>
          )}
        </div>
        <footer>
          <ShieldCheck size={17} /> Authorized users only
        </footer>
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")).render(
  <BrowserRouter basename={BASE}>
    <App />
  </BrowserRouter>,
);
