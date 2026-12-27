function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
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

export function defaultProductImage(_categoryName?: string | null, _type?: string | null): string {
  return '/defaults/product-default.svg';
}
