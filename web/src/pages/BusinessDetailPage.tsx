import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EnvironmentOutlined, MailOutlined, PhoneOutlined } from '@ant-design/icons';
import { Image } from 'antd';
import { CURRENCY } from '@buenprecio/shared';
import { api } from '../api/client';
import type { CatalogBusinessDetail } from '../api/types';
import { formatPrice } from '../lib/format';
import { EmptyState, Loading } from '../components/ui';
import { useSeo } from '../hooks/useSeo';
import { defaultBusinessImage, defaultProductImage } from '../lib/defaultImages';
import { absoluteUrl, breadcrumbList, jsonLdGraph, SITE_URL, truncate } from '../lib/seo';

export function BusinessDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [business, setBusiness] = useState<CatalogBusinessDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<{ business: CatalogBusinessDetail }>(`/catalog/businesses/${id}`)
      .then((res) => setBusiness(res.business))
      .catch((e) => setError(e instanceof Error ? e.message : 'No se pudo cargar'));
  }, [id]);

  const category = business?.categoryName ?? 'Negocio local';
  const pageUrl = business ? `${SITE_URL}/catalogo/${business.id}` : undefined;
  const image = business
    ? (absoluteUrl(business.photoUrl) ?? absoluteUrl(defaultBusinessImage(business.categoryName)))
    : undefined;
  const phones = business
    ? business.phones?.length
      ? business.phones
      : business.phone
        ? [business.phone]
        : []
    : [];

  const title = business
    ? `${business.name} | ${category} en Cuba - Precios y contacto | Buen Precio`
    : 'Negocio local en Cuba | Buen Precio';
  const fallbackDescription = business
    ? `Consulta precios en CUP, productos y servicios de ${business.name}${business.categoryName ? ` (${business.categoryName})` : ''}${business.address ? ` en ${business.address}` : ''}. Negocio local en Cuba en Buen Precio.`
    : 'Ficha de un negocio local en Cuba en Buen Precio.';
  const description = business
    ? truncate(
        business.description
          ? `${business.name}${business.categoryName ? `, ${business.categoryName}` : ''}${business.address ? ` en ${business.address}` : ''}: ${business.description}`
          : fallbackDescription,
      )
    : 'Ficha de un negocio local en Cuba en Buen Precio.';

  const jsonLd = business
    ? jsonLdGraph(
        {
          '@type': 'LocalBusiness',
          '@id': `${pageUrl}#business`,
          name: business.name,
          url: pageUrl,
          ...(image ? { image } : {}),
          description: business.description ?? fallbackDescription,
          ...(business.categoryName ? { additionalType: business.categoryName } : {}),
          ...(business.address
            ? {
                address: {
                  '@type': 'PostalAddress',
                  streetAddress: business.address,
                  addressCountry: 'CU',
                },
              }
            : {}),
          ...(phones.length ? { telephone: phones[0] } : {}),
          ...(business.email ? { email: business.email } : {}),
          ...(business.latitude != null && business.longitude != null
            ? {
                geo: {
                  '@type': 'GeoCoordinates',
                  latitude: business.latitude,
                  longitude: business.longitude,
                },
              }
            : {}),
          ...(business.items.length
            ? {
                makesOffer: business.items.slice(0, 50).map((item) => ({
                  '@type': 'Offer',
                  itemOffered: {
                    '@type': item.type === 'servicio' ? 'Service' : 'Product',
                    name: item.name,
                    ...(item.description ? { description: item.description } : {}),
                  },
                  price: item.price,
                  priceCurrency: CURRENCY.code,
                  url: `${SITE_URL}/productos/${item.id}`,
                })),
              }
            : {}),
        },
        breadcrumbList([
          { name: 'Inicio', path: '/' },
          { name: 'Catálogo', path: '/catalogo' },
          { name: business.name, path: `/catalogo/${business.id}` },
        ]),
      )
    : null;

  useSeo({ title, description, image, url: pageUrl, jsonLd });

  if (error) {
    return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  }
  if (!business) {
    return <Loading />;
  }

  return (
    <div className="mx-auto max-w-5xl">
      <nav aria-label="Ruta de navegación" className="text-sm text-slate-500">
        <Link to="/" className="hover:text-brand-700 dark:hover:text-brand-400">
          Inicio
        </Link>
        <span aria-hidden="true"> / </span>
        <Link to="/catalogo" className="hover:text-brand-700 dark:hover:text-brand-400">
          Catálogo
        </Link>
        <span aria-hidden="true"> / </span>
        <span>{business.name}</span>
      </nav>

      <Image
        src={business.photoUrl || defaultBusinessImage(business.categoryName)}
        alt={`${business.name} - ${category} en Cuba`}
        className="mt-4 aspect-[16/9] w-full rounded-2xl border border-slate-200 bg-slate-100 object-cover"
      />

      <h1 className="mt-6 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
        {business.name}
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {category} · Negocio local en Cuba
        {business.address ? ` · ${business.address}` : ''}
      </p>
      {business.description && <p className="mt-3 text-slate-600">{business.description}</p>}
      <p className="mt-3 text-sm text-slate-600">
        Consulta los precios en CUP de los productos y servicios de {business.name}
        {business.address ? ` en ${business.address}` : ''}. Si buscas un {category.toLowerCase()} en
        Cuba, revisa su catálogo completo y contacta directamente con el negocio.
      </p>
      {business.address && (
        <p className="mt-2 text-sm text-slate-500">
          <a
            className="inline-flex items-center gap-1.5 hover:text-brand-700 dark:hover:text-brand-400"
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              business.latitude != null && business.longitude != null
                ? `${business.latitude},${business.longitude}`
                : business.address,
            )}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <EnvironmentOutlined /> {business.address}
          </a>
        </p>
      )}
      {phones.map((phone, index) => (
        <p key={index} className="mt-1 text-sm text-slate-500">
          <a
            className="inline-flex items-center gap-1.5 hover:text-brand-700 dark:hover:text-brand-400"
            href={`tel:${phone.replace(/[^+\d]/g, '')}`}
          >
            <PhoneOutlined /> {phone}
          </a>
        </p>
      ))}
      {business.email && (
        <p className="mt-1 text-sm text-slate-500">
          <a
            className="inline-flex items-center gap-1.5 hover:text-brand-700 dark:hover:text-brand-400"
            href={`mailto:${business.email}`}
          >
            <MailOutlined /> {business.email}
          </a>
        </p>
      )}

      <h2 className="mt-10 text-lg font-semibold text-slate-900">
        Productos y servicios de {business.name}
      </h2>
      {business.items.length === 0 && (
        <EmptyState message="Este negocio aún no tiene productos publicados." />
      )}
      {business.items.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:bg-surface shadow-sm">
          {business.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <Link to={`/productos/${item.id}`} className="flex items-center gap-3 group">
                <Image
                  src={item.photoUrl || defaultProductImage(item.categoryName, item.type)}
                  alt={item.name}
                  preview={false}
                  className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
                <span>
                  <span className="block font-medium text-slate-900 group-hover:text-brand-700 dark:group-hover:text-brand-400">
                    {item.name}{' '}
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      {item.type === 'producto' ? (item.unit ?? 'unidad') : 'servicio'}
                    </span>
                  </span>
                  {item.description && (
                    <span className="block text-sm text-slate-500">{item.description}</span>
                  )}
                </span>
              </Link>
              <div className="text-base font-bold text-brand-700 dark:text-brand-400 sm:text-right">
                <Link to={`/productos/${item.id}`} className="hover:underline">
                  {formatPrice(item.price)}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
        <Link to="/catalogo" className="text-brand-700 dark:text-brand-400 hover:underline">
          ← Ver más productos del catálogo
        </Link>
        <Link
          to="/catalogo?vista=negocios"
          className="text-brand-700 dark:text-brand-400 hover:underline"
        >
          Ver más negocios locales en Cuba
        </Link>
      </p>
    </div>
  );
}
