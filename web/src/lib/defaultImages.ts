function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function hashIndex(value: string, size: number): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % size;
}

const BUSINESS_DEFAULTS: Array<{ match: (name: string) => boolean; file: string }> = [
  { match: (n) => n.includes('gastronom') || n.includes('restaur') || n.includes('cafeter') || n.includes('bar'), file: 'business-gastronomia.svg' },
  { match: (n) => n.includes('aliment') || n.includes('bodega') || n.includes('mercado') || n.includes('abarrote'), file: 'business-alimentacion.svg' },
  { match: (n) => n.includes('belleza') || n.includes('peluquer') || n.includes('barber') || n.includes('estetica'), file: 'business-belleza.svg' },
  { match: (n) => n.includes('tecnolog') || n.includes('informat') || n.includes('celular') || n.includes('electron'), file: 'business-tecnologia.svg' },
  { match: (n) => n.includes('moda') || n.includes('ropa') || n.includes('accesorio') || n.includes('calzado'), file: 'business-moda.svg' },
  { match: (n) => n.includes('salud') || n.includes('farm') || n.includes('bienestar') || n.includes('optica'), file: 'business-salud.svg' },
  { match: (n) => n.includes('ferreter') || n.includes('constru') || n.includes('herramient'), file: 'business-ferreteria.svg' },
  { match: (n) => n.includes('flor') || n.includes('regalo') || n.includes('decor'), file: 'business-flores.svg' },
  { match: (n) => n.includes('hogar') || n.includes('servicio') || n.includes('repar') || n.includes('limpiez'), file: 'business-hogar.svg' },
];

export function defaultBusinessImage(categoryName?: string | null): string {
  if (categoryName) {
    const name = normalize(categoryName);
    const found = BUSINESS_DEFAULTS.find((entry) => entry.match(name));
    if (found) return `/defaults/${found.file}`;
  }
  return '/defaults/business-default.svg';
}

const PRODUCT_SPECIFIC: Array<{ match: (name: string) => boolean; file: string }> = [
  { match: (n) => n.includes('pan') || n.includes('dulce') || n.includes('repost') || n.includes('pastel'), file: 'product-bread.svg' },
  { match: (n) => n.includes('bebida') || n.includes('refresco') || n.includes('jugo') || n.includes('cafe') || n.includes('cerveza'), file: 'product-drink.svg' },
  { match: (n) => n.includes('abarrote') || n.includes('grano') || n.includes('alimento') || n.includes('conserva') || n.includes('lacteo'), file: 'product-grocery.svg' },
];

const PRODUCT_VARIANTS = [
  'product-1.svg',
  'product-2.svg',
  'product-3.svg',
  'product-4.svg',
  'product-5.svg',
  'product-6.svg',
] as const;

const SERVICE_HINTS = ['servicio', 'repar', 'manten', 'instal', 'limpiez', 'consult', 'asesor', 'transporte', 'envio'];

export function defaultProductImage(categoryName?: string | null, type?: string | null): string {
  const name = normalize(categoryName ?? '');
  if (type === 'servicio' || SERVICE_HINTS.some((hint) => name.includes(hint))) {
    return '/defaults/product-service.svg';
  }
  if (name) {
    const specific = PRODUCT_SPECIFIC.find((entry) => entry.match(name));
    if (specific) return `/defaults/${specific.file}`;
    return `/defaults/${PRODUCT_VARIANTS[hashIndex(name, PRODUCT_VARIANTS.length)]}`;
  }
  return '/defaults/product-default.svg';
}
