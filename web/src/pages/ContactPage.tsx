import type { ReactNode } from 'react';
import { MailOutlined, PhoneOutlined } from '@ant-design/icons';
import { useSeo } from '../hooks/useSeo';

const RESPONSABLE = {
  name: 'Aurelio Parra Castro',
  email: 'aurelioparra756@gmail.com',
  phones: ['+53 58239510', '23 488012'],
};

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-sm font-medium text-slate-500">{label}</span>
      <span className="text-sm text-slate-900">{children}</span>
    </div>
  );
}

export function ContactPage() {
  useSeo({
    title: 'Contacto - Buen Precio',
    description: 'Contacta con el equipo de Buen Precio: correo y teléfono del responsable de la aplicación.',
  });

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Contáctanos</h1>
        <p className="mt-1 text-sm text-slate-600">
          Aquí puedes encontrar la información del responsable de Buen Precio.
        </p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white dark:bg-surface p-5 shadow-sm sm:p-6">
        <h2 className="text-base font-semibold text-slate-900">Responsable de la aplicación</h2>
        <div className="mt-2 divide-y divide-slate-100">
          <InfoRow label="Nombre">
            <strong className="font-semibold">{RESPONSABLE.name}</strong>
          </InfoRow>
          <InfoRow label="Correo">
            <a
              className="inline-flex items-center gap-1.5 font-medium text-brand-700 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300"
              href={`mailto:${RESPONSABLE.email}`}
            >
              <MailOutlined /> {RESPONSABLE.email}
            </a>
          </InfoRow>
          <InfoRow label="Teléfonos">
            <span className="flex flex-col items-end gap-1.5">
              {RESPONSABLE.phones.map((phone) => (
                <a
                  key={phone}
                  className="inline-flex items-center gap-1.5 font-medium text-brand-700 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300"
                  href={`tel:${phone.replace(/[^+\d]/g, '')}`}
                >
                  <PhoneOutlined /> {phone}
                </a>
              ))}
            </span>
          </InfoRow>
        </div>
      </section>

      <p className="text-sm text-slate-500">
        Ante cualquier duda, sugerencia o reporte, escríbenos por correo o teléfono.
      </p>
    </div>
  );
}
