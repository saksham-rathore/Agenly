import mark from "./mark.svg";
import { ArrowRight, Menu, X } from "lucide-react";
import { useState } from "react";

export const session = JSON.parse(
  sessionStorage.getItem("agenly") || "null",
) as {
  token: string;
  user: { email: string };
} | null;
export function logout() {
  sessionStorage.removeItem("agenly");
  location.replace("/signin");
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    method,
    signal,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(session ? { Authorization: "Bearer " + session.token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/")) logout();
    if (response.status === 429)
      throw Error("Too many requests. Please try again in a minute.");
    throw Error(
      data.details?.formErrors?.[0] ||
        Object.values(data.details?.fieldErrors ?? {}).flat()[0] ||
        data.error ||
        "Request failed",
    );
  }
  return data;
}
export function Brand() {
  return (
    <a className="brand" href="/">
      <img src={mark} alt="" />
      Agenly
    </a>
  );
}
export function Start({ hero = false }: { hero?: boolean }) {
  return (
    <a className="btn dark" href={session ? "/workspace" : "/signup"}>
      {session
        ? "Open workspace"
        : hero
          ? "Create your workspace"
          : "Get started"}{" "}
      <ArrowRight />
    </a>
  );
}
export function Header() {
  const [open, set] = useState(false);
  return (
    <header>
      <Brand />
      <nav className={open ? "open" : ""} onClick={() => set(false)}>
        <a href="#workflow">Workflow</a>
        <a href="#product">Workspace</a>
        <a href="#automation">Automation</a>
      </nav>
      <div className="row">
        {!session && <a href="/signin">Sign in</a>}
        <Start />
        <button
          className="mobile"
          aria-label="Toggle menu"
          aria-expanded={open}
          onClick={() => set(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
