// Building blocks of all screens.
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Shown } from '../core/units';
import { Icon, type IconName } from './icons';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'danger' | 'ghost'; icon?: IconName; wide?: boolean };
export function Button({ kind = 'plain', icon, wide, children, className = '', ...rest }: ButtonProps) {
  return (
    <button type="button" className={`btn ${kind} ${wide ? 'wide' : ''} ${className}`} {...rest}>
      {icon && <Icon name={icon} size={22} />}
      <span>{children}</span>
    </button>
  );
}

export function IconButton({ icon, label, active, className = '', ...rest }: { icon: IconName; label: string; active?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`icon-btn ${active ? 'active' : ''} ${className}`} aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="row switch-row" onClick={() => onChange(!checked)}>
      <span className="row-text"><b>{label}</b>{hint && <small>{hint}</small>}</span>
      <i className="switch" />
    </button>
  );
}

export function Row({ icon, title, hint, onClick, end }: { icon?: IconName; title: string; hint?: ReactNode; onClick?: () => void; end?: ReactNode }) {
  const inner = <>{icon && <Icon name={icon} />}<span className="row-text"><b>{title}</b>{hint && <small>{hint}</small>}</span>{end ?? (onClick && <Icon name="next" size={20} />)}</>;
  return onClick ? <button type="button" className="row" onClick={onClick}>{inner}</button> : <div className="row">{inner}</div>;
}

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return <section className="group">{title && <h2>{title}</h2>}<div className="card">{children}</div></section>;
}

/** Digits have a fixed width, so numbers do not jump. */
export function Value({ label, shown, big, dim }: { label: string; shown: Shown; big?: boolean; dim?: boolean }) {
  return (
    <div className={`value ${big ? 'big' : ''} ${dim ? 'dim' : ''}`}>
      <small>{label}</small>
      <div><b>{shown.value}</b>{shown.unit && <span>{shown.unit}</span>}</div>
    </div>
  );
}

/** A dialog from the bottom of the screen. The back button and Escape close it. */
export function Sheet({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  useBack(onClose);
  // Directly in the body: inside a floating panel the tab bar would cover it.
  return createPortal(
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <header><h2>{title}</h2>{onClose && <IconButton icon="close" label="Close" onClick={onClose} />}</header>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** A page over everything, opened from inside a panel or form. */
export function Fullscreen({ children }: { children: ReactNode }) {
  return createPortal(<div className="fullscreen">{children}</div>, document.body);
}

export function Page({ title, onBack, actions, children }: { title: string; onBack?: () => void; actions?: ReactNode; children: ReactNode }) {
  useBack(onBack);
  return (
    <main className={`page ${onBack ? 'over' : ''}`}>
      <header className="page-head">{onBack && <IconButton icon="back" label="Back" onClick={onBack} />}<h1>{title}</h1>{actions}</header>
      <div className="page-body">{children}</div>
    </main>
  );
}

// Android's back button closes the newest open thing first.
const stack: (() => void)[] = [];
export function useBack(close?: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  const active = !!close;
  useEffect(() => {
    if (!active) return;
    const f = () => latest.current?.();
    stack.push(f);
    return () => void stack.splice(stack.indexOf(f), 1);
  }, [active]);
}
/** Returns false when there is nothing to close. */
export function goBack(): boolean {
  const f = stack.at(-1);
  f?.();
  return !!f;
}
window.addEventListener('keydown', (e) => e.key === 'Escape' && goBack());

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return <div className="empty"><Icon name={icon} size={44} /><h2>{title}</h2>{children}</div>;
}
