import type { ReactNode } from 'react';
import { Tag } from 'antd';
import { ALERT_LEVEL_LABELS, type ComplianceAlertLevel } from '@buenprecio/shared';
import { CARD_CLASS } from '../lib/financeFormat';

const LEVEL_COLORS: Record<ComplianceAlertLevel, string> = {
  ok: 'green',
  notice: 'blue',
  warning: 'gold',
  urgent: 'orange',
  expired: 'red',
};

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`${CARD_CLASS} ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Labeled({
  label,
  hint,
  error,
  children,
  className = '',
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1 block text-sm font-medium text-slate-600 dark:text-slate-300">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{error}</span>}
    </label>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger';
}) {
  const toneClass = {
    default: 'border-slate-200 dark:border-slate-700',
    success: 'border-emerald-200 dark:border-emerald-800',
    warning: 'border-amber-200 dark:border-amber-800',
    danger: 'border-red-200 dark:border-red-800',
  }[tone];
  const valueClass = {
    default: 'text-slate-900 dark:text-slate-100',
    success: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    danger: 'text-red-700 dark:text-red-400',
  }[tone];
  return (
    <div className={`rounded-xl border bg-white p-4 shadow-sm dark:bg-surface ${toneClass}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${valueClass}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function LevelTag({
  level,
  days,
  suffix,
  label,
}: {
  level: ComplianceAlertLevel;
  days?: number | null;
  suffix?: string;
  /** Texto fijo para alertas que no representan un vencimiento (p. ej. margen excedido). */
  label?: string;
}) {
  const base = label ?? ALERT_LEVEL_LABELS[level] ?? level;
  let text = base;
  if (label === undefined && days !== null && days !== undefined) {
    if (level === 'expired') text = `Vencido hace ${Math.abs(days)} d`;
    else if (level !== 'ok') text = `Vence en ${days} d`;
  }
  if (suffix) text = `${text} · ${suffix}`;
  return <Tag color={LEVEL_COLORS[level] ?? 'default'}>{text}</Tag>;
}
