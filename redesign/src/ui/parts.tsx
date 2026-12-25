import { useEffect, useId, useRef, type ReactNode } from 'react';

/** 互斥的几个选项。用原生单选框，方向键和读屏都不用自己处理。 */
export function Segmented<T extends string>({ label, value, options, onChange, disabled, showLabel }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange(v: T): void;
  disabled?: boolean;
  showLabel?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="segmented" disabled={disabled}>
      <legend className={showLabel ? undefined : 'sr-only'}>{label}</legend>
      <div>
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose}>
      <h1 id={id}>{title}</h1>
      {open && children}
    </dialog>
  );
}
