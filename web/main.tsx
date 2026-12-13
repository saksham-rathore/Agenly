import { createRoot } from "react-dom/client";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Check, Eye, EyeOff } from "lucide-react";
import "@fontsource/ibm-plex-sans/latin-300.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "./style.css";
import "lenis/dist/lenis.css";
import "./motion.css";
import { initAuthMotion } from "./motion";
import { Landing } from "./landing";
import { Brand, session, api } from "./shared";
import { Workspace } from "./workspace";

function Auth({ signup }: { signup: boolean }) {
  const [shown, toggle] = useState(false),
    [error, fail] = useState(""),
    [busy, set] = useState(false),
    [done, complete] = useState(false);
  useEffect(() => initAuthMotion(), []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    set(true);
    fail("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const result = await api(
        "/auth/" + (signup ? "register" : "login"),
        "POST",
        data,
      );
      sessionStorage.setItem("agenly", JSON.stringify(result));
      complete(true);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        await new Promise((resolve) => setTimeout(resolve, 380));
      location.replace("/workspace");
    } catch (e) {
      fail((e as Error).message);
      set(false);
    }
  }
  return (
    <main className="auth">
      <Brand />
      <div className="authIntro">
        <small>YOUR NEXT CHAPTER</small>
        <h2>
          Space to think.
          <br />
          <em>Agents to act.</em>
        </h2>
        <p>
          Your models, your instructions, your rhythm. Bring your work into one
          considered workspace.
        </p>
        <span className="authFootnote">
          AGENLY / AN INDEPENDENT AGENT WORKSPACE
        </span>
      </div>
      <form onSubmit={submit}>
        <small>{signup ? "01 / GET STARTED" : "01 / WELCOME BACK"}</small>
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        <p>
          {signup
            ? "Set up your first AI agent."
            : "Sign in to your Agenly workspace."}
        </p>
        <label>
          Email address
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={255}
            placeholder="you@example.com"
          />
        </label>
        <label>
          Password
          <span className="password">
            <input
              name="password"
              autoComplete={signup ? "new-password" : "current-password"}
              required
              type={shown ? "text" : "password"}
              minLength={12}
              maxLength={200}
              placeholder={
                signup ? "At least 12 characters" : "Enter your password"
              }
            />
            <button
              type="button"
              aria-label={shown ? "Hide password" : "Show password"}
              onClick={() => toggle(!shown)}
            >
              <Eye className={shown ? "eyeIcon hidden" : "eyeIcon"} />
              <EyeOff className={shown ? "eyeIcon" : "eyeIcon hidden"} />
            </button>
          </span>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy} className="btn dark">
          {busy ? done ? "Done" : "Please wait…" : signup ? "Create account" : "Sign in"}
          {busy ? done ? <Check className="submitCheck" /> : <span className="submitRing" aria-hidden="true" /> : <ArrowRight />}
        </button>
        <div>
          {signup ? "Already have an account?" : "New to Agenly?"}{" "}
          <a href={signup ? "/signin" : "/signup"}>
            {signup ? "Sign in" : "Sign up"}
          </a>
        </div>
      </form>
    </main>
  );
}
const path = location.pathname,
  workspace = path.startsWith("/workspace"),
  auth = ["/signin", "/signup"].includes(path);
if (workspace && !session) location.replace("/signin");
else if (auth && session) location.replace("/workspace");
else {
  document.title =
    (workspace
      ? "Workspace"
      : auth
        ? path === "/signup"
          ? "Sign up"
          : "Sign in"
        : "AI agents on your schedule") + " · Agenly";
  createRoot(document.getElementById("root")!).render(
    workspace ? (
      <Workspace />
    ) : auth ? (
      <Auth signup={path === "/signup"} />
    ) : (
      <Landing />
    ),
  );
}
