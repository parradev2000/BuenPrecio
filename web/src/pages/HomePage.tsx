import { Link } from 'react-router-dom';
import { Button } from 'antd';
import { DollarOutlined, ShopOutlined, TeamOutlined } from '@ant-design/icons';
import { useAuth } from '../context/AuthContext';
import { useSeo } from '../hooks/useSeo';
import { jsonLdGraph, SITE_URL } from '../lib/seo';

const FEATURES = [
  {
    icon: <ShopOutlined />,
    title: 'Para consumidores',
    text: 'Consulta productos y servicios de negocios locales por tipo de negocio, con sus precios en CUP.',
  },
  {
    icon: <TeamOutlined />,
    title: 'Para productores',
    text: 'Solicita ser productor, gestiona tus negocios y mantén tu catálogo actualizado.',
  },
  {
    icon: <DollarOutlined />,
    title: 'Transparencia',
    text: 'Una misma moneda, precios visibles y tipos de negocio claros para comparar mejor.',
  },
];

const TITLE = 'Buen Precio | Negocios locales y precios en Cuba';
const DESCRIPTION =
  'Buen Precio es el directorio de negocios locales en Cuba: compara precios en CUP de productos y servicios, consulta cada ficha y publica tu negocio gratis.';

export function HomePage() {
  const { session } = useAuth();
  useSeo({
    title: TITLE,
    description: DESCRIPTION,
    url: `${SITE_URL}/`,
    jsonLd: jsonLdGraph(
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'Buen Precio',
        alternateName: 'BuenPrecio',
        url: `${SITE_URL}/`,
        logo: `${SITE_URL}/favicon.png`,
        description: 'Directorio de negocios locales en Cuba con productos, servicios y precios en CUP.',
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        name: 'Buen Precio',
        alternateName: 'BuenPrecio',
        url: `${SITE_URL}/`,
        inLanguage: 'es',
        publisher: { '@id': `${SITE_URL}/#organization` },
      },
    ),
  });

  return (
    <div>
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 px-6 py-14 text-white sm:px-10 sm:py-20 lg:px-14">
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
        <div className="relative max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium uppercase tracking-wide text-brand-50">
            Mercado local · precios en CUP
          </span>
          <h1 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
            Buen Precio: negocios locales y precios en Cuba
          </h1>
          <p className="mt-4 max-w-xl text-brand-50/90 sm:text-lg">
            Encuentra productos y servicios de negocios locales en Cuba, compara sus precios en CUP y
            contacta directamente a cada negocio. Si tienes un negocio, publica tu catálogo gratis.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/catalogo">
              <Button size="large" className="border-0! bg-white! dark:bg-surface! font-semibold! text-brand-700! dark:text-brand-400!">
                Explorar catálogo
              </Button>
            </Link>
            <Link to="/catalogo?vista=negocios">
              <Button size="large" ghost>
                Ver negocios locales
              </Button>
            </Link>
            {!session && (
              <Link to="/registro">
                <Button size="large" ghost>
                  Crear cuenta gratis
                </Button>
              </Link>
            )}
          </div>
        </div>
      </section>

      <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:mt-12 lg:grid-cols-3">
        {FEATURES.map((feature) => (
          <div
            key={feature.title}
            className="rounded-2xl border border-slate-200 bg-white dark:bg-surface p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 dark:bg-brand-500/15 text-xl text-brand-700 dark:text-brand-400">
              {feature.icon}
            </span>
            <h2 className="mt-4 text-lg font-semibold text-slate-900">{feature.title}</h2>
            <p className="mt-2 text-sm text-slate-600">{feature.text}</p>
          </div>
        ))}
      </section>

      <section className="mt-10 rounded-2xl border border-slate-200 bg-white dark:bg-surface p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">¿Qué puedes encontrar en Buen Precio?</h2>
        <p className="mt-2 text-sm text-slate-600">
          Buen Precio reúne negocios locales de Cuba de distintos tipos: alimentación, gastronomía,
          belleza, tecnología, hogar y más. En el catálogo puedes ver los precios de productos y
          servicios en CUP, consultar la ficha de cada negocio y revisar su catálogo completo.
        </p>
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
          <li>
            <Link to="/catalogo" className="text-brand-700 dark:text-brand-400 hover:underline">
              Catálogo de productos y servicios
            </Link>
          </li>
          <li>
            <Link to="/catalogo?vista=negocios" className="text-brand-700 dark:text-brand-400 hover:underline">
              Directorio de negocios locales
            </Link>
          </li>
          <li>
            <Link to="/contacto" className="text-brand-700 dark:text-brand-400 hover:underline">
              Contacto
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
