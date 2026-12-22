import { and, asc, eq } from 'drizzle-orm';
import { CURRENCY } from '@buenprecio/shared';
import { db } from './db.js';
import { env } from './env.js';
import { businesses, businessItems, categories } from './schema.js';

export const SITE_URL = env.SITE_URL ?? 'https://buenprecio.onrender.com';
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
  url: `${SITE_URL}/`,
  logo: `${SITE_URL}/favicon.png`,
  description: 'Catálogo de negocios locales con productos y servicios a buenos precios.',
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

function formatPrice(price: number): string {
  return `${CURRENCY.symbol}${price.toLocaleString('es-CU')}`;
}

const HOME_VIEW: SeoView = {
  title: 'Buen Precio - Encuentra y publica negocios locales con buenos precios',
  description:
    'Buen Precio es el catálogo de negocios locales en Cuba: descubre productos y servicios cerca de ti con mejores precios. Publica tu negocio gratis.',
  url: `${SITE_URL}/`,
  jsonLd: DEFAULT_ORG,
  body: `
    <main>
      <h1>Encuentra el mejor precio cerca de ti</h1>
      <p>Buen Precio es el directorio de negocios locales en Cuba. Explora productos y servicios con precios en CUP y contacta directamente a cada negocio.</p>
      <p><a href="/catalogo">Explorar el catálogo de productos y negocios</a></p>
      <h2>Para consumidores</h2>
      <p>Consulta productos y servicios de negocios locales por tipo de negocio, con sus precios en CUP.</p>
      <h2>Para productores</h2>
      <p>Solicita ser productor, gestiona tus negocios y mantén tu catálogo actualizado. Publicar tu negocio es gratis.</p>
      <h2>Transparencia</h2>
      <p>Una misma moneda, precios visibles y tipos de negocio claros para comparar mejor.</p>
    </main>
  `,
};

const CATALOG_VIEW: SeoView = {
  title: 'Catálogo de productos y negocios - Buen Precio',
  description:
    'Busca productos y servicios de negocios locales en Cuba, compara precios en CUP y encuentra el mejor en Buen Precio.',
  url: `${SITE_URL}/catalogo`,
  jsonLd: DEFAULT_ORG,
};

const CONTACT_VIEW: SeoView = {
  title: 'Contacto - Buen Precio',
  description: 'Contacta con el equipo de Buen Precio: correo y teléfono del desarrollador de la aplicación.',
  url: `${SITE_URL}/contacto`,
  jsonLd: DEFAULT_ORG,
  body: `
    <main>
      <h1>Contáctanos</h1>
      <p>¿Tienes dudas, sugerencias o quieres reportar un problema? Escríbenos por correo o teléfono.</p>
      <p>Correo: <a href="mailto:alvaroparra233@gmail.com">alvaroparra233@gmail.com</a></p>
      <p>Teléfono: <a href="tel:+5358239510">+53 58239510</a></p>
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
        <h1>Catálogo de productos y negocios</h1>
        <p>Explora productos y servicios de negocios locales en Cuba, con precios en ${escapeHtml(CURRENCY.code)}.</p>
        <h2>Productos y servicios</h2>
        ${productsHtml}
        <h2>Negocios</h2>
        ${businessesHtml}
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
      address: businesses.address,
      photoUrl: businesses.photoUrl,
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
  const description = row.description ?? `${row.name} en el catálogo de Buen Precio.`;

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: row.name,
    url,
    image,
    description,
    ...(row.phone ? { telephone: row.phone } : {}),
    ...(row.address
      ? { address: { '@type': 'PostalAddress', streetAddress: row.address } }
      : {}),
  };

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
      <article>
        <h1>${escapeHtml(row.name)}</h1>
        ${row.categoryName ? `<p>${escapeHtml(row.categoryName)}</p>` : ''}
        ${row.description ? `<p>${escapeHtml(row.description)}</p>` : ''}
        ${row.address ? `<p>Dirección: ${escapeHtml(row.address)}</p>` : ''}
        ${row.phone ? `<p>Teléfono: ${escapeHtml(row.phone)}</p>` : ''}
        <h2>Productos y servicios</h2>
        ${itemsHtml}
        <p><a href="/catalogo">Ver más negocios en Buen Precio</a></p>
      </article>
    </main>
  `;

  return { title: `${row.name} - Buen Precio`, description, url, image, jsonLd, body };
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
    })
    .from(businessItems)
    .innerJoin(businesses, eq(businessItems.businessId, businesses.id))
    .leftJoin(categories, eq(businessItems.categoryId, categories.id))
    .where(and(eq(businessItems.id, id), eq(businessItems.available, true), eq(businesses.active, true)))
    .limit(1);

  if (!row) return notFoundView(`${SITE_URL}/productos/${id}`);

  const url = `${SITE_URL}/productos/${row.id}`;
  const image = row.photoUrl ? absoluteUrl(row.photoUrl) : DEFAULT_IMAGE;
  const description = row.description ?? `${row.name} de ${row.businessName}.`;

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: row.name,
    url,
    image,
    description,
    offers: {
      '@type': 'Offer',
      price: row.price,
      priceCurrency: CURRENCY.code,
      availability: 'https://schema.org/InStock',
    },
    seller: {
      '@type': 'LocalBusiness',
      name: row.businessName,
      ...(row.businessAddress
        ? { address: { '@type': 'PostalAddress', streetAddress: row.businessAddress } }
        : {}),
    },
  };

  const body = `
    <main>
      <article>
        <h1>${escapeHtml(row.name)}</h1>
        <p>${escapeHtml(row.categoryName ?? 'General')} · ${escapeHtml(
          row.type === 'servicio' ? 'Servicio' : row.unit ?? 'unidad',
        )}</p>
        <p>${escapeHtml(formatPrice(row.price))} ${escapeHtml(CURRENCY.code)}</p>
        ${row.description ? `<p>${escapeHtml(row.description)}</p>` : ''}
        <h2>Negocio</h2>
        <p><a href="/catalogo/${encodeURIComponent(row.businessId)}">${escapeHtml(row.businessName)}</a>${
          row.businessAddress ? ` — ${escapeHtml(row.businessAddress)}` : ''
        }</p>
        <p><a href="/catalogo">Ver más productos y negocios en Buen Precio</a></p>
      </article>
    </main>
  `;

  return { title: `${row.name} - Buen Precio`, description, url, image, jsonLd, body };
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
