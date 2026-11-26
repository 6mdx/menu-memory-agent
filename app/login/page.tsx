"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const name = username.trim().toLowerCase();
    const res = mode === "signup"
      ? await authClient.signUp.email({ email: `${name}@users.local`, name, username: name, password })
      : await authClient.signIn.username({ username: name, password });
    setBusy(false);
    if (res.error) { setError(res.error.message ?? "Something went wrong"); return; }
    router.push("/");
    router.refresh();
  }

  return (
    <main className="center">
      <form className="login" onSubmit={submit}>
        <h2>Spice Route Kitchen</h2>
        <input placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        <input placeholder="Password (8+ characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} required />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{mode === "signup" ? "Create account" : "Sign in"}</button>
        <button type="button" className="secondary" onClick={() => setMode(mode === "signup" ? "signin" : "signup")}>
          {mode === "signup" ? "I already have an account" : "Create an account"}
        </button>
      </form>
    </main>
  );
}
