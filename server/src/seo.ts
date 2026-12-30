import { and, asc, eq } from 'drizzle-orm';
import { CURRENCY } from '@buenprecio/shared';
import { db } from './db.js';
import { env } from './env.js';
import { businesses, businessItems, categories } from './schema.js';

export const SITE_URL = env.SITE_URL ?? 'https://buenprecio.vercel.app';
const DEFAULT_IMAGE = `${SITE_URL}/og-image.png`;
const MAX_BODY_LINKS = 200;

export type SeoView = {
  title: string;
  description: string;
  url: string;
  image?: string;
  jsonLd?: Record<string, unknown>;
  noindex?: boolean;
  status?: number;
  body?: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_ORG = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Buen Precio',
  alternateName: 'BuenPrecio',
  url: `${SITE_URL}/`,
  logo: `${SITE_URL}/favicon.png`,
  description: 'Directorio de negocios locales en Cuba con productos, servicios y precios en CUP.',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function absoluteUrl(value: string): string {
  if (value.startsWith('http')) return value;
  return `${SITE_URL}${value.startsWith('/') ? '' : '/'}${value}`;
}

function truncate(text: string, max = 155): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:]+$/, '')}…`;
}

function formatPrice(price: number): string {
  return `${CURRENCY.symbol}${price.toLocaleString('es-CU')}`;
}

function breadcrumbList(items: { name: string; path: string }[]): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${SITE_URL}${item.path}`,
    })),
  };
}

function jsonLdGraph(...nodes: Record<string, unknown>[]): Record<string, unknown> {
  return { '@context': 'https://schema.org', '@graph': nodes };
}

const HOME_TITLE = 'Buen Precio | Negocios locales y precios en Cuba';
const HOME_DESCRIPTION =
  'Buen Precio es el directorio de negocios locales en Cuba: compara precios en CUP de productos y servicios, consulta cada ficha y publica tu negocio gratis.';

const HOME_VIEW: SeoView = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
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
  body: `
    <main>
      <h1>Buen Precio: negocios locales y precios en Cuba</h1>
      <p>Buen Precio es el directorio de negocios locales en Cuba. Encuentra productos y servicios con precios en CUP, compara opciones y contacta directamente a cada negocio.</p>
      <p><a href="/catalogo">Explorar el catálogo de productos y servicios</a> · <a href="/catalogo?vista=negocios">Ver negocios locales en Cuba</a></p>
      <h2>Para consumidores</h2>
      <p>Consulta productos y servicios de negocios locales por tipo de negocio, con sus precios en CUP.</p>
      <h2>Para productores</h2>
      <p>Solicita ser productor, gestiona tus negocios y mantén tu catálogo actualizado. Publicar tu negocio es gratis.</p>
      <h2>Transparencia</h2>
      <p>Una misma moneda, precios visibles y tipos de negocio claros para comparar mejor.</p>
      <p><a href="/contacto">Contacto</a></p>
    </main>
  `,
};

const CATALOG_VIEW: SeoView = {
  title: 'Catálogo de productos y negocios locales en Cuba | Buen Precio',
  description:
    'Explora productos y servicios de negocios locales en Cuba, compara sus precios en CUP y consulta la ficha de cada negocio en Buen Precio.',
  url: `${SITE_URL}/catalogo`,
  jsonLd: jsonLdGraph(
    {
      '@type': 'CollectionPage',
      name: 'Catálogo de productos y negocios locales en Cuba',
      url: `${SITE_URL}/catalogo`,
      description:
        'Productos, servicios y negocios locales de Cuba con precios en CUP, publicados en Buen Precio.',
      inLanguage: 'es',
      isPartOf: { '@id': `${SITE_URL}/#website` },
    },
    breadcrumbList([
      { name: 'Inicio', path: '/' },
      { name: 'Catálogo', path: '/catalogo' },
    ]),
  ),
};

const CONTACT_VIEW: SeoView = {
  title: 'Contacto | Buen Precio - Directorio de negocios locales en Cuba',
  description:
    'Contacta con el equipo de Buen Precio: correo y teléfono del responsable del directorio de negocios locales y precios en Cuba.',
  url: `${SITE_URL}/contacto`,
  jsonLd: jsonLdGraph(
    breadcrumbList([
      { name: 'Inicio', path: '/' },
      { name: 'Contacto', path: '/contacto' },
    ]),
  ),
  body: `
    <main>
      <nav aria-label="Ruta de navegación"><a href="/">Inicio</a> / Contacto</nav>
      <h1>Contáctanos</h1>
      <p>¿Tienes dudas, sugerencias o quieres reportar un problema? Escríbenos por correo o teléfono.</p>
      <p>Correo: <a href="mailto:alvaroparra233@gmail.com">alvaroparra233@gmail.com</a></p>
      <p>Teléfono: <a href="tel:+5358239510">+53 58239510</a></p>
      <p><a href="/catalogo">Explorar el catálogo de productos y negocios</a></p>
    </main>
  `,
};

const LOGIN_VIEW: SeoView = {
  title: 'Entrar - Buen Precio',
  description: 'Inicia sesión en Buen Precio para gestionar tus negocios y catálogos.',
  url: `${SITE_URL}/entrar`,
  jsonLd: DEFAULT_ORG,
};

const REGISTER_VIEW: SeoView = {
  title: 'Crear cuenta - Buen Precio',
  description:
    'Crea tu cuenta gratuita en Buen Precio y publica tu negocio con su catálogo de productos y servicios.',
  url: `${SITE_URL}/registro`,
  jsonLd: DEFAULT_ORG,
};

const FORGOT_PASSWORD_VIEW: SeoView = {
  title: 'Recuperar contraseña - Buen Precio',
  description: 'Solicita un enlace para restablecer tu contraseña de Buen Precio.',
  url: `${SITE_URL}/olvide-contrasena`,
  jsonLd: DEFAULT_ORG,
};

const RESET_PASSWORD_VIEW: SeoView = {
  title: 'Restablecer contraseña - Buen Precio',
  description: 'Elige una nueva contraseña para tu cuenta de Buen Precio.',
  url: `${SITE_URL}/restablecer-contrasena`,
  jsonLd: DEFAULT_ORG,
  noindex: true,
};

function notFoundView(url: string): SeoView {
  return {
    title: 'Página no encontrada - Buen Precio',
    description: 'El negocio o producto que buscas no existe o ya no está disponible en Buen Precio.',
    url,
    noindex: true,
    status: 404,
    jsonLd: DEFAULT_ORG,
    body: `
      <main>
        <h1>Página no encontrada</h1>
        <p>El negocio o producto que buscas no existe o ya no está disponible.</p>
        <p><a href="/catalogo">Ir al catálogo de Buen Precio</a></p>
      </main>
    `,
  };
}

export function seoViewForUrl(url: string): Promise<SeoView> {
  const path = url.split('?')[0];

  if (path === '/') return Promise.resolve(HOME_VIEW);
  if (path === '/catalogo') return catalogSeoView();
  if (path === '/contacto') return Promise.resolve(CONTACT_VIEW);
  if (path === '/entrar') return Promise.resolve(LOGIN_VIEW);
  if (path === '/registro') return Promise.resolve(REGISTER_VIEW);
  if (path === '/olvide-contrasena') return Promise.resolve(FORGOT_PASSWORD_VIEW);
  if (path === '/restablecer-contrasena') return Promise.resolve(RESET_PASSWORD_VIEW);

  const businessMatch = /^\/catalogo\/([0-9a-zA-Z-]+)$/.exec(path);
  if (businessMatch && UUID_RE.test(businessMatch[1])) {
    return businessSeoView(businessMatch[1]);
  }

  const productMatch = /^\/productos\/([0-9a-zA-Z-]+)$/.exec(path);
  if (productMatch && UUID_RE.test(productMatch[1])) {
    return productSeoView(productMatch[1]);
  }

  const privateMatch = /^(\/mi-cuenta|\/mis-negocios|\/admin|\/dashboard)/.exec(path);
  if (privateMatch) {
    return Promise.resolve({ ...HOME_VIEW, noindex: true, body: undefined });
  }

  return Promise.resolve(HOME_VIEW);
}

async function catalogSeoView(): Promise<SeoView> {
  const [businessRows, productRows] = await Promise.all([
    db
      .select({
        id: businesses.id,
        name: businesses.name,
        address: businesses.address,
        categoryName: categories.name,
      })
      .from(businesses)
      .leftJoin(categories, eq(businesses.categoryId, categories.id))
      .where(eq(businesses.active, true))
      .orderBy(asc(businesses.name))
      .limit(MAX_BODY_LINKS),
    db
      .select({
        id: businessItems.id,
        name: businessItems.name,
        price: businessItems.price,
        unit: businessItems.unit,
        businessName: businesses.name,
      })
      .from(businessItems)
      .innerJoin(businesses, eq(businessItems.businessId, businesses.id))
      .where(and(eq(businessItems.available, true), eq(businesses.active, true)))
      .orderBy(asc(businessItems.name))
      .limit(MAX_BODY_LINKS),
  ]);

  const productsHtml = productRows.length
    ? `<ul>${productRows
        .map(
          (row) =>
            `<li><a href="/productos/${encodeURIComponent(row.id)}">${escapeHtml(row.name)}</a> — ${escapeHtml(
              formatPrice(row.price),
            )}${row.unit ? ` / ${escapeHtml(row.unit)}` : ''} · ${escapeHtml(row.businessName)}</li>`,
        )
        .join('')}</ul>`
    : '<p>Todavía no hay productos publicados.</p>';

  const businessesHtml = businessRows.length
    ? `<ul>${businessRows
        .map(
          (row) =>
            `<li><a href="/catalogo/${encodeURIComponent(row.id)}">${escapeHtml(row.name)}</a>${
              row.categoryName ? ` — ${escapeHtml(row.categoryName)}` : ''
            }${row.address ? ` — ${escapeHtml(row.address)}` : ''}</li>`,
        )
        .join('')}</ul>`
    : '<p>Todavía no hay negocios publicados.</p>';

  return {
    ...CATALOG_VIEW,
    body: `
      <main>
        <nav aria-label="Ruta de navegación"><a href="/">Inicio</a> / Catálogo</nav>
        <h1>Catálogo de productos y negocios locales en Cuba</h1>
        <p>Explora productos y servicios de negocios locales en Cuba, compara sus precios en ${escapeHtml(CURRENCY.code)} y abre la ficha de cada negocio para ver su catálogo completo.</p>
        <h2>Productos y servicios</h2>
        ${productsHtml}
        <h2>Negocios locales en Cuba</h2>
        ${businessesHtml}
        <p><a href="/contacto">Contacto</a></p>
      </main>
    `,
  };
}

async function businessSeoView(id: string): Promise<SeoView> {
  const [row] = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      description: businesses.description,
      phone: businesses.phone,
      email: businesses.email,
      address: businesses.address,
      photoUrl: businesses.photoUrl,
      latitude: businesses.latitude,
      longitude: businesses.longitude,
      categoryName: categories.name,
    })
    .from(businesses)
    .leftJoin(categories, eq(businesses.categoryId, categories.id))
    .where(and(eq(businesses.id, id), eq(businesses.active, true)))
    .limit(1);

  if (!row) return notFoundView(`${SITE_URL}/catalogo/${id}`);

  const itemRows = await db
    .select({
      id: businessItems.id,
      type: businessItems.type,
      name: businessItems.name,
      description: businessItems.description,
      price: businessItems.price,
      unit: businessItems.unit,
    })
    .from(businessItems)
    .where(and(eq(businessItems.businessId, row.id), eq(businessItems.available, true)))
    .orderBy(asc(businessItems.name));

  const url = `${SITE_URL}/catalogo/${row.id}`;
  const image = row.photoUrl ? absoluteUrl(row.photoUrl) : DEFAULT_IMAGE;
  const category = row.categoryName ?? 'Negocio local';
  const fallbackDescription = `Consulta precios en CUP, productos y servicios de ${row.name}${
    row.categoryName ? ` (${row.categoryName})` : ''
  }${row.address ? ` en ${row.address}` : ''}. Negocio local en Cuba en Buen Precio.`;
  const description = row.description
    ? truncate(
        `${row.name}${row.categoryName ? `, ${row.categoryName}` : ''}${
          row.address ? ` en ${row.address}` : ''
        }: ${row.description}`,
      )
    : fallbackDescription;

  const jsonLd = jsonLdGraph(
    {
      '@type': 'LocalBusiness',
      '@id': `${url}#business`,
      name: row.name,
      url,
      image,
      description: row.description ?? fallbackDescription,
      ...(row.categoryName ? { additionalType: row.categoryName } : {}),
      ...(row.address
        ? {
            address: {
              '@type': 'PostalAddress',
              streetAddress: row.address,
              addressCountry: 'CU',
            },
          }
        : {}),
      ...(row.phone ? { telephone: row.phone } : {}),
      ...(row.email ? { email: row.email } : {}),
      ...(row.latitude != null && row.longitude != null
        ? {
            geo: {
              '@type': 'GeoCoordinates',
              latitude: row.latitude,
              longitude: row.longitude,
            },
          }
        : {}),
      ...(itemRows.length
        ? {
            makesOffer: itemRows.slice(0, 50).map((item) => ({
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
      { name: row.name, path: `/catalogo/${row.id}` },
    ]),
  );

  const itemsHtml = itemRows.length
    ? `<ul>${itemRows
        .map(
          (item) =>
            `<li><a href="/productos/${encodeURIComponent(item.id)}">${escapeHtml(item.name)}</a> — ${escapeHtml(
              formatPrice(item.price),
            )}${item.unit ? ` / ${escapeHtml(item.unit)}` : ''}${item.description ? `. ${escapeHtml(item.description)}` : ''}</li>`,
        )
        .join('')}</ul>`
    : '<p>Este negocio aún no tiene productos publicados.</p>';

  const body = `
    <main>
      <nav aria-label="Ruta de navegación"><a href="/">Inicio</a> / <a href="/catalogo">Catálogo</a> / ${escapeHtml(
        row.name,
      )}</nav>
      <article>
        <h1>${escapeHtml(row.name)}</h1>
        <p>${escapeHtml(category)} · Negocio local en Cuba${row.address ? ` · ${escapeHtml(row.address)}` : ''}</p>
        ${row.description ? `<p>${escapeHtml(row.description)}</p>` : ''}
        <p>Consulta los precios en ${escapeHtml(CURRENCY.code)} de los productos y servicios de ${escapeHtml(
          row.name,
        )}${row.address ? ` en ${escapeHtml(row.address)}` : ''}. Si buscas un ${escapeHtml(
          category.toLowerCase(),
        )} en Cuba, revisa su catálogo completo y contacta directamente con el negocio.</p>
        ${row.address ? `<p>Dirección: ${escapeHtml(row.address)}</p>` : ''}
        ${row.phone ? `<p>Teléfono: ${escapeHtml(row.phone)}</p>` : ''}
        <h2>Productos y servicios de ${escapeHtml(row.name)}</h2>
        ${itemsHtml}
        <p><a href="/catalogo">Ver más productos del catálogo</a> · <a href="/catalogo?vista=negocios">Ver más negocios locales en Cuba</a></p>
      </article>
    </main>
  `;

  return {
    title: `${row.name} | ${category} en Cuba - Precios y contacto | Buen Precio`,
    description,
    url,
    image,
    jsonLd,
    body,
  };
}

async function productSeoView(id: string): Promise<SeoView> {
  const [row] = await db
    .select({
      id: businessItems.id,
      type: businessItems.type,
      name: businessItems.name,
      description: businessItems.description,
      price: businessItems.price,
      unit: businessItems.unit,
      photoUrl: businessItems.photoUrl,
      categoryName: categories.name,
      businessId: businesses.id,
      businessName: businesses.name,
      businessAddress: businesses.address,
      businessPhone: businesses.phone,
    })
    .from(businessItems)
    .innerJoin(businesses, eq(businessItems.businessId, businesses.id))
    .leftJoin(categories, eq(businessItems.categoryId, categories.id))
    .where(and(eq(businessItems.id, id), eq(businessItems.available, true), eq(businesses.active, true)))
    .limit(1);

  if (!row) return notFoundView(`${SITE_URL}/productos/${id}`);

  const url = `${SITE_URL}/productos/${row.id}`;
  const businessUrl = `${SITE_URL}/catalogo/${row.businessId}`;
  const image = row.photoUrl ? absoluteUrl(row.photoUrl) : DEFAULT_IMAGE;
  const unitLabel = row.type === 'servicio' ? 'servicio' : row.unit ?? 'unidad';
  const fallbackDescription = `${row.name} de ${row.businessName}${
    row.businessAddress ? ` en ${row.businessAddress}` : ''
  }: precio ${formatPrice(row.price)} (${CURRENCY.code})${
    row.type === 'servicio' ? '' : ` por ${unitLabel}`
  }. Negocio local en Cuba en Buen Precio.`;
  const description = row.description
    ? truncate(
        `${row.name} de ${row.businessName}${
          row.businessAddress ? ` en ${row.businessAddress}` : ''
        }: ${row.description} Precio ${formatPrice(row.price)} (${CURRENCY.code}).`,
      )
    : fallbackDescription;

  const jsonLd = jsonLdGraph(
    {
      '@type': 'Product',
      '@id': `${url}#product`,
      name: row.name,
      url,
      image,
      description: row.description ?? fallbackDescription,
      ...(row.categoryName ? { category: row.categoryName } : {}),
      offers: {
        '@type': 'Offer',
        url,
        price: row.price,
        priceCurrency: CURRENCY.code,
        availability: 'https://schema.org/InStock',
        seller: {
          '@type': 'LocalBusiness',
          '@id': `${businessUrl}#business`,
          name: row.businessName,
          url: businessUrl,
          ...(row.businessAddress
            ? {
                address: {
                  '@type': 'PostalAddress',
                  streetAddress: row.businessAddress,
                  addressCountry: 'CU',
                },
              }
            : {}),
          ...(row.businessPhone ? { telephone: row.businessPhone } : {}),
        },
      },
    },
    breadcrumbList([
      { name: 'Inicio', path: '/' },
      { name: 'Catálogo', path: '/catalogo' },
      { name: row.name, path: `/productos/${row.id}` },
    ]),
  );

  const body = `
    <main>
      <nav aria-label="Ruta de navegación"><a href="/">Inicio</a> / <a href="/catalogo">Catálogo</a> / ${escapeHtml(
        row.name,
      )}</nav>
      <article>
        <h1>${escapeHtml(row.name)}</h1>
        <p>${escapeHtml(row.categoryName ?? 'General')} · ${escapeHtml(
          row.type === 'servicio' ? 'Servicio' : row.unit ?? 'unidad',
        )}</p>
        <p>${escapeHtml(formatPrice(row.price))} ${escapeHtml(CURRENCY.code)}</p>
        ${row.description ? `<p>${escapeHtml(row.description)}</p>` : ''}
        <p>Precio de ${escapeHtml(row.name)} en ${escapeHtml(row.businessName)}${
          row.businessAddress ? ` (${escapeHtml(row.businessAddress)})` : ''
        }: ${escapeHtml(formatPrice(row.price))} ${escapeHtml(CURRENCY.code)}${
          row.type === 'servicio' ? ' por servicio' : ` por ${escapeHtml(unitLabel)}`
        }. Producto de un negocio local en Cuba publicado en Buen Precio.</p>
        <h2>Negocio</h2>
        <p><a href="/catalogo/${encodeURIComponent(row.businessId)}">${escapeHtml(row.businessName)}</a>${
          row.businessAddress ? ` — ${escapeHtml(row.businessAddress)}` : ''
        }</p>
        <p><a href="/catalogo/${encodeURIComponent(row.businessId)}">Ver la ficha y el catálogo completo de ${escapeHtml(
          row.businessName,
        )}</a></p>
        <p><a href="/catalogo">Volver al catálogo de productos</a> · <a href="/catalogo?vista=negocios">Ver negocios locales en Cuba</a></p>
      </article>
    </main>
  `;

  return {
    title: `${row.name} - ${row.businessName} | Precio en CUP | Buen Precio`,
    description,
    url,
    image,
    jsonLd,
    body,
  };
}

function xmlEscape(value: string): string {
  return escapeHtml(value).replace(/'/g, '&apos;');
}

function formatLastmod(value: Date | null): string {
  return value ? value.toISOString().slice(0, 10) : '';
}

export async function buildSitemapXml(): Promise<string> {
  const [businessRows, itemRows] = await Promise.all([
    db
      .select({ id: businesses.id, updatedAt: businesses.updatedAt })
      .from(businesses)
      .where(eq(businesses.active, true))
      .orderBy(asc(businesses.name)),
    db
      .select({ id: businessItems.id, updatedAt: businessItems.updatedAt })
      .from(businessItems)
      .innerJoin(businesses, eq(businessItems.businessId, businesses.id))
      .where(and(eq(businessItems.available, true), eq(businesses.active, true)))
      .orderBy(asc(businessItems.name)),
  ]);

  let latest: Date | null = null;
  for (const row of [...businessRows, ...itemRows]) {
    if (row.updatedAt && (!latest || row.updatedAt > latest)) {
      latest = row.updatedAt;
    }
  }

  const entries: { loc: string; lastmod?: Date | null }[] = [
    { loc: `${SITE_URL}/`, lastmod: latest },
    { loc: `${SITE_URL}/catalogo`, lastmod: latest },
    { loc: `${SITE_URL}/contacto` },
    ...businessRows.map((row) => ({ loc: `${SITE_URL}/catalogo/${row.id}`, lastmod: row.updatedAt })),
    ...itemRows.map((row) => ({ loc: `${SITE_URL}/productos/${row.id}`, lastmod: row.updatedAt })),
  ];

  const urls = entries
    .map((entry) => {
      const lastmod = formatLastmod(entry.lastmod ?? null);
      return `  <url>\n    <loc>${xmlEscape(entry.loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function replaceMeta(html: string, attr: 'name' | 'property', key: string, content: string): string {
  const escaped = escapeAttr(content);
  return html.replace(
    new RegExp(`(<meta ${attr}="${key}"[^>]*content=")[^"]*("(?:[^>]*)?/?>)`, 'i'),
    `$1${escaped}$2`,
  );
}

function replaceJsonLd(html: string, jsonLd?: Record<string, unknown>): string {
  const data = jsonLd ?? DEFAULT_ORG;
  return html.replace(
    /(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    `$1\n      ${JSON.stringify(data)}\n    $2`,
  );
}

export function injectSeo(html: string, view: SeoView): string {
  let out = html
    .replace(/<title>.*?<\/title>/i, `<title>${escapeAttr(view.title)}</title>`)
    .replace(
      /(<link rel="canonical"[^>]*href=")[^"]*(")/i,
      `$1${escapeAttr(view.url)}$2`,
    )
    .replace(/content="index,follow"/i, `content="${view.noindex ? 'noindex,follow' : 'index,follow'}"`);

  out = replaceMeta(out, 'name', 'description', view.description);
  out = replaceMeta(out, 'property', 'og:title', view.title);
  out = replaceMeta(out, 'property', 'og:description', view.description);
  out = replaceMeta(out, 'property', 'og:url', view.url);
  out = replaceMeta(out, 'property', 'og:image', view.image ?? DEFAULT_IMAGE);
  out = replaceMeta(out, 'name', 'twitter:title', view.title);
  out = replaceMeta(out, 'name', 'twitter:description', view.description);
  out = replaceMeta(out, 'name', 'twitter:image', view.image ?? DEFAULT_IMAGE);
  out = replaceJsonLd(out, view.jsonLd);

  if (view.body) {
    out = out.replace(/<div id="root">\s*<\/div>/, `<div id="root">${view.body}</div>`);
  }
  return out;
}
