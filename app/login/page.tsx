"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
    <main className="grid min-h-dvh place-items-center bg-background px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
        <div className="space-y-1 text-center">
          <div className="text-4xl">🌶</div>
          <h1 className="text-xl font-semibold">Spice Route Kitchen</h1>
          <p className="text-sm text-muted-foreground">{mode === "signup" ? "Create an account to get started" : "Sign in to continue"}</p>
        </div>
        <Input placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        <Input placeholder="Password (8+ characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} required />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button className="w-full" disabled={busy}>{mode === "signup" ? "Create account" : "Sign in"}</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => setMode(mode === "signup" ? "signin" : "signup")}>
          {mode === "signup" ? "I already have an account" : "Create an account"}
        </Button>
      </form>
    </main>
  );
}
