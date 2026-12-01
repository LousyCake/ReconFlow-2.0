import { useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "../auth";
import { Logo } from "../components/Layout";
import { Button, ErrorBanner, Field, Input } from "../components/ui";

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_480px]">
      <div className="relative hidden overflow-hidden border-r border-line bg-nav lg:block" aria-hidden>
        <svg className="absolute inset-0 h-full w-full opacity-[0.5]" preserveAspectRatio="none" viewBox="0 0 800 600">
          {Array.from({ length: 24 }, (_, i) => (
            <path key={i} d={`M0 ${120 + i * 16} C 200 ${90 + i * 18}, 420 ${180 + i * 12}, 800 ${110 + i * 17}`} fill="none" stroke={i === 11 ? "#35d0b0" : "#222830"} strokeWidth={i === 11 ? 1.2 : 0.8} />
          ))}
        </svg>
        <div className="absolute bottom-10 left-10 max-w-sm">
          <Logo />
          <p className="mt-3 text-[13px] leading-relaxed text-fg-2">Local-first attack surface intelligence. Discover what you expose, verify it with evidence, and track it across scans.</p>
          <p className="mt-4 font-mono text-[11px] text-fg-3">{window.location.host} · no telemetry · scope-enforced</p>
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-[340px]">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-[18px] font-semibold tracking-[-0.01em]">{title}</h1>
          <p className="mt-1 mb-6 text-[13px] text-fg-3">{subtitle}</p>
          {children}
          <p className="mt-8 text-[11px] leading-relaxed text-fg-3">Only scan assets you own or are explicitly authorized to assess.</p>
        </div>
      </div>
    </div>
  );
}

export function LoginScreen() {
  const { signIn } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(username, password);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Sign in" subtitle="Operator account for this ReconFlow instance.">
      <form onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error} />
        <Field label="Username">
          <Input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <Button type="submit" variant="primary" className="w-full" loading={busy}>
          Sign in
        </Button>
      </form>
    </Shell>
  );
}

export function SetupScreen() {
  const { setup } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return;
    setBusy(true);
    setError(null);
    try {
      await setup(username, password);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Create operator account" subtitle="First run. This account controls what ReconFlow is allowed to scan.">
      <form onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error} />
        <Field label="Username" hint="3–64 characters: letters, digits, _ . -">
          <Input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={64} pattern="[A-Za-z0-9_.\-]+" autoFocus />
        </Field>
        <Field label="Password" hint="At least 12 characters. A passphrase works well.">
          <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} maxLength={256} />
        </Field>
        <Field label="Confirm password" error={mismatch ? "Passwords do not match" : undefined}>
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={mismatch}>
          Create account
        </Button>
      </form>
    </Shell>
  );
}
