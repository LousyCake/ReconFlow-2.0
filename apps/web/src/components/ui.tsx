import clsx from "clsx";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import {
  cloneElement,
  isValidElement,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { fmtDate, fmtRelative, titleCase } from "../lib/format";
import type { Confidence, FindingStatus, ScanStatus, Severity } from "../lib/types";

/* ------------------------------------------------------------------ buttons */

type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
export function Button({
  variant = "secondary",
  size = "md",
  loading,
  icon,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md"; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-sm font-medium whitespace-nowrap transition-[background-color,border-color,color] duration-100 select-none disabled:cursor-not-allowed disabled:opacity-45",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]",
        variant === "primary" && "bg-signal text-signal-ink hover:bg-signal-strong",
        variant === "secondary" && "border border-line-2 bg-surface-3 text-fg hover:border-fg-3",
        variant === "ghost" && "text-fg-2 hover:bg-surface-3 hover:text-fg",
        variant === "danger" && "border border-danger/45 text-danger hover:bg-danger/10",
        className,
      )}
    >
      {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export const ButtonLink = ({ href, children, icon, download }: { href: string; children: ReactNode; icon?: ReactNode; download?: boolean }) => (
  <a
    href={href}
    download={download}
    className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm border border-line-2 bg-surface-3 px-2.5 text-xs font-medium text-fg transition-colors hover:border-fg-3"
  >
    {icon}
    {children}
  </a>
);

/* ------------------------------------------------------------- page frame */

export function PageHeader({ title, context, actions, children }: { title: string; context?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="border-b border-line bg-canvas px-6 pt-4 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[17px] leading-6 font-semibold tracking-[-0.01em]">{title}</h1>
          {context && <div className="mt-0.5 truncate text-xs text-fg-3">{context}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-3">{children}</div>}
    </header>
  );
}

export const PageBody = ({ children, className }: { children: ReactNode; className?: string }) => <div className={clsx("px-6 py-5", className)}>{children}</div>;

export function Panel({
  title,
  meta,
  actions,
  children,
  className,
  flush,
}: {
  title?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={clsx("rounded-md border border-line bg-surface", className)}>
      {(title || actions) && (
        <header className="flex min-h-10 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="label">{title}</h2>
            {meta && <span className="truncate font-mono text-[11px] text-fg-3">{meta}</span>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? undefined : "p-4"}>{children}</div>
    </section>
  );
}

/* --------------------------------------------------------- severity system */

export const SEV_HEX: Record<Severity, string> = { critical: "#ff4f73", high: "#ff8f45", medium: "#efc950", low: "#6aa6ff", info: "#8d97a8" };
const SEV_LEVEL: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
export const SEV_TEXT: Record<Severity, string> = {
  critical: "text-sev-critical",
  high: "text-sev-high",
  medium: "text-sev-medium",
  low: "text-sev-low",
  info: "text-sev-info",
};

/** Four-segment signal meter: severity reads at a glance without a wall of filled badges. */
export function SeverityMeter({ severity, label = true, className }: { severity: Severity; label?: boolean; className?: string }) {
  const level = SEV_LEVEL[severity];
  return (
    <span className={clsx("inline-flex items-center gap-1.5", className)} title={`Severity: ${severity}`}>
      <span className="flex items-end gap-[2px]" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className="w-[3px] rounded-[1px]"
            style={{ height: 4 + i * 2, background: i <= level ? SEV_HEX[severity] : "var(--color-line-2)" }}
          />
        ))}
      </span>
      {label && <span className={clsx("text-[11px] font-semibold tracking-wide uppercase", SEV_TEXT[severity])}>{severity === "critical" ? "crit" : severity}</span>}
      {!label && <span className="sr-only">{severity}</span>}
    </span>
  );
}

/** Proportional severity distribution in one bar. */
export function SeverityBar({ counts, height = 8, className }: { counts: Record<Severity, number>; height?: number; className?: string }) {
  const sevs: Severity[] = ["critical", "high", "medium", "low", "info"];
  const total = sevs.reduce((s, k) => s + (counts[k] ?? 0), 0);
  return (
    <div className={clsx("flex w-full gap-[2px] overflow-hidden rounded-xs bg-surface-3", className)} style={{ height }} role="img" aria-label={sevs.map((s) => `${counts[s] ?? 0} ${s}`).join(", ")}>
      {total > 0 &&
        sevs
          .filter((s) => counts[s] > 0)
          .map((s) => <div key={s} style={{ flexGrow: counts[s], background: SEV_HEX[s] }} title={`${counts[s]} ${s}`} />)}
    </div>
  );
}

/* ------------------------------------------------------------ status marks */

const DOT = { ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", neutral: "bg-fg-3", active: "bg-signal" } as const;
export function StatusMark({ tone, children, pulse }: { tone: keyof typeof DOT; children: ReactNode; pulse?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-fg-2">
      <span className={clsx("size-1.5 rounded-full", DOT[tone], pulse && "animate-pulse")} aria-hidden />
      {children}
    </span>
  );
}

export function ScanStatusMark({ status }: { status: ScanStatus }) {
  const tone = ({ queued: "neutral", running: "active", completed: "ok", failed: "danger", cancelled: "warn" } as const)[status];
  return (
    <StatusMark tone={tone} pulse={status === "running"}>
      {titleCase(status)}
    </StatusMark>
  );
}

export function FindingStatusMark({ status }: { status: FindingStatus }) {
  const tone = ({ open: "danger", accepted_risk: "warn", false_positive: "neutral", resolved: "ok" } as const)[status];
  return <StatusMark tone={tone}>{titleCase(status)}</StatusMark>;
}

const CONF_LEVEL: Record<Confidence, number> = { confirmed: 3, firm: 2, tentative: 1 };
export function ConfidenceMark({ confidence }: { confidence: Confidence }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-fg-3" title={`Confidence: ${confidence}`}>
      <span className="flex gap-[2px]" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={clsx("size-[5px] rounded-full", i <= CONF_LEVEL[confidence] ? "bg-fg-2" : "bg-line-2")} />
        ))}
      </span>
      {confidence}
    </span>
  );
}

export const Tag = ({ children, tone = "neutral", title }: { children: ReactNode; tone?: "neutral" | "signal" | "warn"; title?: string }) => (
  <span
    title={title}
    className={clsx(
      "inline-flex h-[18px] items-center rounded-xs border px-1.5 text-[11px] leading-none whitespace-nowrap",
      tone === "neutral" && "border-line-2 text-fg-2",
      tone === "signal" && "border-signal/40 text-signal",
      tone === "warn" && "border-warn/40 text-warn",
    )}
  >
    {children}
  </span>
);

export const Mono = ({ children, className, title }: { children: ReactNode; className?: string; title?: string }) => (
  <span title={title} className={clsx("font-mono text-[12px]", className)}>
    {children}
  </span>
);

export const Time = ({ iso, relative = true }: { iso: string | null | undefined; relative?: boolean }) =>
  iso ? (
    <time dateTime={iso} title={fmtDate(iso)} className="tnum whitespace-nowrap">
      {relative ? fmtRelative(iso) : fmtDate(iso)}
    </time>
  ) : (
    <span className="text-fg-3">n/a</span>
  );

/* ------------------------------------------------------------------ inputs */

const field =
  "rounded-sm border border-line-2 bg-surface-2 px-2.5 text-[13px] text-fg placeholder:text-fg-3 transition-colors hover:border-fg-3/60 focus:border-signal focus:outline-none disabled:opacity-50";
/** Full width unless the caller sets an explicit width (avoids conflicting w-* utilities). */
const width = (className?: string) => (/(^|\s)(w-|min-w-)/.test(className ?? "") ? undefined : "w-full");
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={clsx(field, width(className), "h-8", className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={clsx(field, width(className), "py-1.5", className)} />;
export const Select = ({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={clsx(field, width(className), "h-8 cursor-pointer pr-7", className)}>
    {children}
  </select>
);

/**
 * Labelled form control. The label names the control; hint and error are linked via
 * aria-describedby so they are announced without polluting the accessible name.
 */
export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | undefined; children: ReactNode; className?: string }) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  const control = isValidElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>(children)
    ? cloneElement(children, { id, ...(note ? { "aria-describedby": noteId } : {}), ...(error ? { "aria-invalid": true } : {}) })
    : children;
  return (
    <div className={clsx("block", className)}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-fg-2">
        {label}
      </label>
      {control}
      {note && (
        <span id={noteId} className={clsx("mt-1 block text-xs", error ? "text-danger" : "text-fg-3")} role={error ? "alert" : undefined}>
          {note}
        </span>
      )}
    </div>
  );
}

/** Option row with a real checkbox (keyboard + screen-reader native). */
export function OptionRow({ checked, onChange, label, description, meta }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; meta?: ReactNode }) {
  return (
    <label className={clsx("flex cursor-pointer items-start gap-3 border-l-2 px-3 py-2.5 transition-colors", checked ? "border-signal bg-signal/[0.05]" : "border-transparent hover:bg-surface-2")}>
      <input type="checkbox" className="mt-0.5 size-3.5 accent-[#35d0b0]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium">{label}</span>
          {meta && <span className="font-mono text-[11px] text-fg-3">{meta}</span>}
        </span>
        {description && <span className="mt-0.5 block text-xs text-fg-3">{description}</span>}
      </span>
    </label>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
}
/** Single-select segmented control (tab-like filters with counts). */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: SegOption<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-8 items-stretch rounded-sm border border-line-2 bg-surface-2 p-[2px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx("flex items-center gap-1.5 rounded-xs px-2.5 text-xs transition-colors", value === o.value ? "bg-surface-3 text-fg shadow-[inset_0_0_0_1px_var(--color-line-2)]" : "text-fg-3 hover:text-fg-2")}
        >
          {o.label}
          {o.count !== undefined && <span className="tnum font-mono text-[11px] text-fg-3">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ tables */

/** `fixed` uses fixed table layout so long cells truncate instead of widening the table (used beside detail panes). */
export function Table({ children, className, fixed }: { children: ReactNode; className?: string; fixed?: boolean }) {
  return (
    <div className={clsx("overflow-x-auto", className)}>
      <table className={clsx("w-full border-separate border-spacing-0 text-[13px]", fixed && "table-fixed")}>{children}</table>
    </div>
  );
}

export function Th({ children, className, sort, onSort, align }: { children?: ReactNode; className?: string; sort?: "asc" | "desc" | null; onSort?: () => void; align?: "right" }) {
  const content = onSort ? (
    <button type="button" onClick={onSort} className={clsx("inline-flex items-center gap-1 uppercase hover:text-fg-2", align === "right" && "flex-row-reverse")}>
      {children}
      {sort === "asc" ? <ArrowUp className="size-3" aria-hidden /> : sort === "desc" ? <ArrowDown className="size-3" aria-hidden /> : null}
    </button>
  ) : (
    children
  );
  return (
    <th
      scope="col"
      aria-sort={sort === "asc" ? "ascending" : sort === "desc" ? "descending" : undefined}
      className={clsx(
        "sticky top-0 z-[1] border-b border-line bg-surface-2 px-3 py-2 text-[11px] font-semibold tracking-[0.05em] whitespace-nowrap text-fg-3 uppercase first:pl-4 last:pr-4",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
    >
      {content}
    </th>
  );
}

export const Td = ({ children, className, align, colSpan }: { children?: ReactNode; className?: string; align?: "right"; colSpan?: number }) => (
  <td colSpan={colSpan} className={clsx("border-b border-line/70 px-3 py-2 align-middle first:pl-4 last:pr-4", align === "right" && "text-right", className)}>
    {children}
  </td>
);

/** Row with optional severity edge and selection state. Clickable rows are also keyboard-activatable. */
export function Tr({ children, onClick, selected, edge, className }: { children: ReactNode; onClick?: () => void; selected?: boolean; edge?: Severity; className?: string }) {
  return (
    <tr
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick()) : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-selected={onClick ? !!selected : undefined}
      className={clsx(
        "group transition-colors",
        onClick && "cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none",
        selected && "bg-surface-3 hover:bg-surface-3",
        className,
      )}
      style={edge ? { boxShadow: `inset 2px 0 0 ${SEV_HEX[edge]}` } : selected ? { boxShadow: "inset 2px 0 0 var(--color-signal)" } : undefined}
    >
      {children}
    </tr>
  );
}

export function Pagination({ total, limit, offset, onChange }: { total: number; limit: number; offset: number; onChange: (offset: number) => void }) {
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-fg-3">
      <span className="tnum">{total === 0 ? "0 results" : `${offset + 1}–${Math.min(offset + limit, total)} of ${total}`}</span>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(Math.max(0, offset - limit))}>
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="tnum font-mono">
            {page}/{pages}
          </span>
          <Button size="sm" variant="ghost" aria-label="Next page" disabled={page >= pages} onClick={() => onChange(offset + limit)}>
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------- states & feedback */

export function Loading({ rows = 6, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="h-4 rounded-xs bg-surface-3 animate-sweep"
          style={{ width: `${92 - ((i * 17) % 40)}%`, backgroundImage: "linear-gradient(90deg, transparent, rgba(255,255,255,0.035), transparent)", backgroundSize: "200px 100%", backgroundRepeat: "no-repeat" }}
        />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

export function Empty({ title, children, action, compact }: { title: string; children?: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={clsx("flex flex-col items-start gap-1.5 px-4", compact ? "py-4" : "py-8")}>
      <p className="text-[13px] font-medium text-fg-2">{title}</p>
      {children && <div className="max-w-lg text-xs leading-relaxed text-fg-3">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2 border-l-2 border-danger bg-danger/[0.07] px-3 py-2 text-xs text-danger">
      <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{error instanceof Error ? error.message : String(error)}</span>
    </div>
  );
}

export function ProgressBar({ value, active, label = "Progress" }: { value: number; active?: boolean; label?: string }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx("h-full rounded-full transition-[width] duration-500", active ? "bg-signal" : "bg-fg-3")} style={{ width: `${Math.max(2, value)}%` }} />
    </div>
  );
}

export function DefList({ items, cols = 1 }: { items: [string, ReactNode][]; cols?: 1 | 2 }) {
  return (
    <dl className={clsx("grid gap-x-6", cols === 2 ? "grid-cols-2" : "grid-cols-1")}>
      {items.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[112px_1fr] items-baseline gap-3 border-b border-line/60 py-1.5 last:border-b-0">
          <dt className="text-xs text-fg-3">{k}</dt>
          <dd className="min-w-0 text-[13px] break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------------------------------------------------------------- overlays */

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
}

/** Moves focus into an overlay on open and restores it on close. */
function useFocusReturn(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input,select,textarea,button:not([aria-label='Close'])");
    (first ?? ref.current)?.focus();
    return () => prev?.focus?.();
  }, [open]);
  return ref;
}

export function Dialog({ open, onClose, title, description, children, footer, size = "md" }: { open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: "md" | "lg" }) {
  useEscape(open, onClose);
  const ref = useFocusReturn(open);
  const id = useId();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/65 p-4 pt-[7vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className={clsx("w-full animate-rise rounded-md border border-line-2 bg-surface shadow-[0_24px_64px_rgba(0,0,0,0.55)] focus:outline-none", size === "lg" ? "max-w-[880px]" : "max-w-[520px]")}>
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
          <div>
            <h2 id={id} className="text-[15px] font-semibold">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-xs text-fg-3">{description}</p>}
          </div>
          <button aria-label="Close" onClick={onClose} className="rounded-xs p-1 text-fg-3 hover:bg-surface-3 hover:text-fg">
            <X className="size-4" />
          </button>
        </header>
        <div className="max-h-[68vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

/** Slide-over used below the master-detail breakpoint. */
export function SidePanel({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  useEscape(open, onClose);
  const ref = useFocusReturn(open);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/55" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="flex h-full w-full max-w-[640px] animate-slide flex-col border-l border-line-2 bg-surface focus:outline-none">
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ toasts */

interface Toast {
  id: number;
  tone: "ok" | "error";
  text: string;
}
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === "error" ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[60] flex flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} role={t.tone === "error" ? "alert" : "status"} className={clsx("pointer-events-auto max-w-sm animate-rise rounded-sm border bg-surface-2 px-3 py-2 text-xs shadow-[0_8px_24px_rgba(0,0,0,0.5)]", t.tone === "error" ? "border-danger/50 text-danger" : "border-signal/40 text-fg")}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ----------------------------------------------------------------- misc */

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Severity }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="label">{label}</div>
      <div className={clsx("tnum mt-1 text-[22px] leading-7 font-semibold tracking-[-0.02em]", tone && SEV_TEXT[tone])}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-fg-3">{sub}</div>}
    </div>
  );
}

export { titleCase };
