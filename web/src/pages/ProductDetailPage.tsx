import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EnvironmentOutlined, PhoneOutlined } from '@ant-design/icons';
import { Image } from 'antd';
import { CURRENCY } from '@buenprecio/shared';
import { api } from '../api/client';
import type { CatalogProductDetail } from '../api/types';
import { EmptyState, Loading } from '../components/ui';
import { useSeo } from '../hooks/useSeo';
import { useUserLocation } from '../hooks/useUserLocation';
import { formatDistance, formatPrice } from '../lib/format';
import { defaultBusinessImage, defaultProductImage } from '../lib/defaultImages';
import { absoluteUrl, breadcrumbList, jsonLdGraph, SITE_URL, truncate } from '../lib/seo';

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [product, setProduct] = useState<CatalogProductDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { status, coords } = useUserLocation();

  useEffect(() => {
    const params = new URLSearchParams();
    if (status === 'enabled' && coords) {
      params.set('lat', String(coords.latitude));
      params.set('lng', String(coords.longitude));
    }
    const qs = params.toString();
    void api<{ item: CatalogProductDetail }>(`/catalog/products/${id}${qs ? `?${qs}` : ''}`)
      .then((res) => setProduct(res.item))
      .catch((e) => setError(e instanceof Error ? e.message : 'No se pudo cargar'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, status, coords?.latitude, coords?.longitude]);

  const pageUrl = product ? `${SITE_URL}/productos/${product.id}` : undefined;
  const businessUrl = product ? `${SITE_URL}/catalogo/${product.businessId}` : undefined;
  const unitLabel = product
    ? product.type === 'servicio'
      ? 'servicio'
      : product.unit ?? 'unidad'
    : '';
  const image = product
    ? (absoluteUrl(product.photoUrl) ?? absoluteUrl(defaultProductImage(product.categoryName, product.type)))
    : undefined;

  const title = product
    ? `${product.name} - ${product.businessName} | Precio en CUP | Buen Precio`
    : 'Producto y precio en Cuba | Buen Precio';
  const fallbackDescription = product
    ? `${product.name} de ${product.businessName}${product.businessAddress ? ` en ${product.businessAddress}` : ''}: precio ${formatPrice(product.price)} (${CURRENCY.code})${product.type === 'servicio' ? '' : ` por ${unitLabel}`}. Negocio local en Cuba en Buen Precio.`
    : 'Ficha de un producto o servicio de un negocio local en Cuba en Buen Precio.';
  const description = product
    ? truncate(
        product.description
          ? `${product.name} de ${product.businessName}${product.businessAddress ? ` en ${product.businessAddress}` : ''}: ${product.description} Precio ${formatPrice(product.price)} (${CURRENCY.code}).`
          : fallbackDescription,
      )
    : 'Ficha de un producto o servicio de un negocio local en Cuba en Buen Precio.';

  const jsonLd = product
    ? jsonLdGraph(
        {
          '@type': 'Product',
          '@id': `${pageUrl}#product`,
          name: product.name,
          url: pageUrl,
          ...(image ? { image } : {}),
          description: product.description ?? fallbackDescription,
          ...(product.categoryName ? { category: product.categoryName } : {}),
          offers: {
            '@type': 'Offer',
            url: pageUrl,
            price: product.price,
            priceCurrency: CURRENCY.code,
            availability: 'https://schema.org/InStock',
            ...(product.businessName
              ? {
                  seller: {
                    '@type': 'LocalBusiness',
                    '@id': `${businessUrl}#business`,
                    name: product.businessName,
                    url: businessUrl,
                    ...(product.businessAddress
                      ? {
                          address: {
                            '@type': 'PostalAddress',
                            streetAddress: product.businessAddress,
                            addressCountry: 'CU',
                          },
                        }
                      : {}),
                    ...(product.businessPhone ? { telephone: product.businessPhone } : {}),
                  },
                }
              : {}),
          },
        },
        breadcrumbList([
          { name: 'Inicio', path: '/' },
          { name: 'Catálogo', path: '/catalogo' },
          { name: product.name, path: `/productos/${product.id}` },
        ]),
      )
    : null;

  useSeo({ title, description, image, url: pageUrl, jsonLd });

  if (error) {
    return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  }
  if (!product) {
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
        <span>{product.name}</span>
      </nav>

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <Image
          src={product.photoUrl || defaultProductImage(product.categoryName, product.type)}
          alt={`${product.name} - ${product.businessName}`}
          className="aspect-[4/3] w-full rounded-2xl border border-slate-200 bg-slate-100 object-cover"
        />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {product.name}
          </h1>
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="inline-flex items-center rounded-full bg-brand-50 dark:bg-brand-500/15 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:text-brand-400">
              {product.categoryName ?? 'General'}
            </span>
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
              {unitLabel}
            </span>
          </div>
          <p className="mt-4 text-3xl font-extrabold text-brand-700 dark:text-brand-400">
            {formatPrice(product.price)}
            <span className="ml-1 text-sm font-normal text-slate-500">/ {unitLabel}</span>
          </p>
          {product.distanceKm != null && (
            <p className="mt-1 text-sm text-slate-500">
              📍 A {formatDistance(product.distanceKm)} de ti
            </p>
          )}
          {product.description && <p className="mt-4 text-slate-600">{product.description}</p>}
          <p className="mt-4 text-sm text-slate-600">
            Precio de {product.name} en {product.businessName}
            {product.businessAddress ? ` (${product.businessAddress})` : ''}: {formatPrice(product.price)}{' '}
            {CURRENCY.code}
            {product.type === 'servicio' ? ' por servicio' : ` por ${unitLabel}`}. Producto de un negocio
            local en Cuba publicado en Buen Precio.
          </p>
        </div>
      </div>

      <h2 className="mt-10 text-lg font-semibold text-slate-900">Negocio</h2>
      {!product.businessName ? (
        <EmptyState message="Este producto ya no está disponible." />
      ) : (
        <div className="mt-3 rounded-2xl border border-slate-200 bg-white dark:bg-surface p-4 shadow-sm sm:p-6">
          <Image
            src={product.businessPhotoUrl || defaultBusinessImage()}
            alt={product.businessName ?? 'Negocio'}
            className="mb-4 aspect-[16/9] w-full rounded-xl border border-slate-200 bg-slate-100 object-cover"
          />
          <h3 className="text-lg font-semibold">
            <Link
              to={`/catalogo/${product.businessId}`}
              className="text-slate-900 hover:text-brand-700 dark:hover:text-brand-400"
            >
              {product.businessName}
            </Link>
          </h3>
          {product.businessAddress && (
            <p className="mt-2 text-sm text-slate-500">
              <a
                className="inline-flex items-center gap-1.5 hover:text-brand-700 dark:hover:text-brand-400"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  product.businessLatitude != null && product.businessLongitude != null
                    ? `${product.businessLatitude},${product.businessLongitude}`
                    : product.businessAddress,
                )}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <EnvironmentOutlined /> {product.businessAddress}
              </a>
            </p>
          )}
          {product.businessPhone && (
            <p className="mt-1 text-sm text-slate-500">
              <a
                className="inline-flex items-center gap-1.5 hover:text-brand-700 dark:hover:text-brand-400"
                href={`tel:${product.businessPhone.replace(/[^+\d]/g, '')}`}
              >
                <PhoneOutlined /> {product.businessPhone}
              </a>
            </p>
          )}
          <p className="mt-3 text-sm">
            <Link
              to={`/catalogo/${product.businessId}`}
              className="font-medium text-brand-700 dark:text-brand-400 hover:underline"
            >
              Ver la ficha y el catálogo completo de {product.businessName} →
            </Link>
          </p>
        </div>
      )}

      <p className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
        <Link to="/catalogo" className="text-brand-700 dark:text-brand-400 hover:underline">
          ← Volver al catálogo de productos
        </Link>
        <Link
          to="/catalogo?vista=negocios"
          className="text-brand-700 dark:text-brand-400 hover:underline"
        >
          Ver negocios locales en Cuba
        </Link>
      </p>
    </div>
  );
}
