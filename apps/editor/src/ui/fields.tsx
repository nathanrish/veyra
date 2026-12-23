import { useId, useState, type ReactNode } from 'react';
import { recall, remember } from '../prefs.ts';

export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}</div>;
}

/** Numbers for people who want them. Once opened, they stay open everywhere. */
export function ExactNumbers({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(() => recall('exact-numbers') === 'open');
  return (
    <details className="exact" open={open} onToggle={(e) => {
      const now = e.currentTarget.open;
      if (now !== open) { setOpen(now); remember('exact-numbers', now ? 'open' : 'closed'); }
    }}>
      <summary>Exact numbers</summary>
      {children}
    </details>
  );
}

interface NumberProps {
  value: number; onChange: (value: number) => void; onDone: () => void;
  id?: string; label?: string; step?: number; min?: number; max?: number;
}

/** Applies each valid number as it is typed, and leaves half-typed text such as "-" alone until then. */
export function NumberInput({ value, onChange, onDone, id, label, step = 0.1, min = -1e6, max = 1e6 }: NumberProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      id={id} aria-label={label} type="number" inputMode="decimal" step={step} min={min} max={max}
      value={draft ?? String(value)}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = e.target.valueAsNumber;
        if (Number.isFinite(n)) onChange(Math.min(Math.max(n, min), max));
      }}
      onBlur={() => { setDraft(null); onDone(); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

type Vec3 = [number, number, number];

export function VectorField({ label, value, onChange, onDone, step }: {
  label: string; value: Vec3; onChange: (value: Vec3, axis: string) => void; onDone: () => void; step?: number;
}) {
  return (
    <fieldset className="vector">
      <legend>{label}</legend>
      {(['X', 'Y', 'Z'] as const).map((axis, i) => (
        <span key={axis} className={`axis axis-${axis}`}>
          <NumberInput
            label={`${label} ${axis}`} value={value[i]!} step={step} onDone={onDone}
            onChange={(n) => onChange(value.map((v, j) => (j === i ? n : v)) as Vec3, axis)}
          />
        </span>
      ))}
    </fieldset>
  );
}

export function ColorField({ label, value, onChange, onDone }: {
  label: string; value: string; onChange: (value: string) => void; onDone: () => void;
}) {
  return (
    <Field label={label}>
      {(id) => <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} onBlur={onDone} />}
    </Field>
  );
}
