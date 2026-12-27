import { and, eq, inArray, like } from 'drizzle-orm';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { closeDb, db } from '../db.js';
import { env } from '../env.js';
import { hashPassword } from '../lib/password.js';
import {
  businessItems,
  businessPhones,
  businesses,
  categories,
  priceReports,
  producerApplications,
  productCategories,
  users,
  type NewBusinessItem,
  type NewUser,
} from '../schema.js';
import { UPLOADS_DIR } from '../uploads.js';
import { seedDemoFinance } from './demo-finance.js';

const DEMO_DOMAIN = '@demo.buenprecio.app';
const DEMO_PASSWORD = 'demo1234';

type DemoUser = {
  key: string;
  name: string;
  role: 'consumidor' | 'productor';
  status?: 'active' | 'suspended';
};

type DemoItem = {
  type: 'producto' | 'servicio';
  name: string;
  description: string;
  price: number;
  unit?: 'unidad' | 'kg' | 'litro' | 'paquete';
  category: string;
  available?: boolean;
  regulated?: boolean;
};

type DemoBusiness = {
  slug: string;
  owner: string;
  name: string;
  category: string;
  description: string;
  address: string;
  email: string;
  phones: string[];
  latitude: number;
  longitude: number;
  active?: boolean;
  items: DemoItem[];
};

const BUSINESS_CATEGORIES = [
  'Alimentación',
  'Gastronomía',
  'Belleza y Cuidado Personal',
  'Servicios del Hogar',
  'Tecnología',
  'Moda y Accesorios',
  'Salud y Bienestar',
  'Hogar y Ferretería',
  'Flores y Regalos',
];

const EXTRA_PRODUCT_CATEGORIES = [
  'Servicios',
  'Salud y Bienestar',
  'Tecnología',
  'Belleza',
  'Hogar y Ferretería',
  'Moda',
  'Flores y Regalos',
];

const DEMO_USERS: DemoUser[] = [
  { key: 'maria', name: 'María González', role: 'productor' },
  { key: 'carlos', name: 'Carlos Pérez', role: 'productor' },
  { key: 'ana', name: 'Ana Rodríguez', role: 'productor' },
  { key: 'luis', name: 'Luis Fernández', role: 'productor' },
  { key: 'yoel', name: 'Yoel Martínez', role: 'productor' },
  { key: 'yaima', name: 'Yaima Torres', role: 'productor' },
  { key: 'raul', name: 'Raúl Sánchez', role: 'productor' },
  { key: 'laura', name: 'Laura Díaz', role: 'consumidor' },
  { key: 'pedro', name: 'Pedro Ramírez', role: 'consumidor' },
  { key: 'sofia', name: 'Sofía Herrera', role: 'consumidor' },
  { key: 'miguel', name: 'Miguel Castro', role: 'consumidor' },
  { key: 'victor', name: 'Víctor Núñez', role: 'consumidor', status: 'suspended' },
  { key: 'diana', name: 'Diana Romero', role: 'consumidor' },
  { key: 'ernesto', name: 'Ernesto Valdés', role: 'consumidor' },
  { key: 'roberto', name: 'Roberto Jiménez', role: 'consumidor' },
];

const DEMO_BUSINESSES: DemoBusiness[] = [
  {
    slug: 'bodega-la-esquina',
    owner: 'maria',
    name: 'Bodega La Esquina',
    category: 'Alimentación',
    description: 'Bodega de barrio con productos frescos, abarrotes y bebidas a precios populares.',
    address: 'Calle 23 #456, Vedado, La Habana',
    email: 'contacto@bodegalaesquina.cu',
    phones: ['+53 5 555 0101', '+53 7 833 1201'],
    latitude: 23.1365,
    longitude: -82.381,
    items: [
      {
        type: 'producto',
        name: 'Arroz grano largo',
        description: 'Arroz blanco de grano largo, venta por kilogramo.',
        price: 45,
        unit: 'kg',
        category: 'Granos y Abarrotes',
        regulated: true,
      },
      {
        type: 'producto',
        name: 'Frijol negro',
        description: 'Frijol negro seleccionado, ideal para el congrí.',
        price: 65,
        unit: 'kg',
        category: 'Granos y Abarrotes',
        regulated: true,
      },
      {
        type: 'producto',
        name: 'Aceite de girasol',
        description: 'Aceite de girasol refinado de 1 litro.',
        price: 320,
        unit: 'litro',
        category: 'Granos y Abarrotes',
        regulated: true,
      },
      {
        type: 'producto',
        name: 'Refresco TuKola 1.5 L',
        description: 'Refresco de cola bien frío.',
        price: 180,
        unit: 'unidad',
        category: 'Bebidas',
      },
      {
        type: 'producto',
        name: 'Agua mineral 500 ml',
        description: 'Agua mineral natural sin gas.',
        price: 60,
        unit: 'unidad',
        category: 'Bebidas',
      },
      {
        type: 'producto',
        name: 'Café molido 250 g',
        description: 'Café cubano tostado y molido.',
        price: 290,
        unit: 'paquete',
        category: 'Bebidas',
        regulated: true,
      },
      {
        type: 'producto',
        name: 'Papel higiénico x4',
        description: 'Paquete de cuatro rollos de doble hoja.',
        price: 250,
        unit: 'paquete',
        category: 'Limpieza e Higiene',
      },
      {
        type: 'producto',
        name: 'Detergente líquido 1 L',
        description: 'Detergente multiusos para ropa.',
        price: 310,
        unit: 'unidad',
        category: 'Limpieza e Higiene',
      },
    ],
  },
  {
    slug: 'panaderia-el-trigal',
    owner: 'maria',
    name: 'Panadería El Trigal',
    category: 'Gastronomía',
    description: 'Panadería artesanal con pan recién horneado, dulces y tortas por encargo.',
    address: 'Avenida 26 #112, Nuevo Vedado, La Habana',
    email: 'pedidos@eltrigal.cu',
    phones: ['+53 5 555 0102', '+53 7 833 1202'],
    latitude: 23.1268,
    longitude: -82.3742,
    items: [
      {
        type: 'producto',
        name: 'Pan de flauta',
        description: 'Pan criollo crujiente recién horneado.',
        price: 25,
        unit: 'unidad',
        category: 'Panadería y Repostería',
        regulated: true,
      },
      {
        type: 'producto',
        name: 'Pan de molde integral',
        description: 'Pan integral suave, ideal para sándwiches.',
        price: 140,
        unit: 'unidad',
        category: 'Panadería y Repostería',
      },
      {
        type: 'producto',
        name: 'Croissant de mantequilla',
        description: 'Croissant hojaldrado hecho en casa.',
        price: 55,
        unit: 'unidad',
        category: 'Panadería y Repostería',
      },
      {
        type: 'producto',
        name: 'Tortica de guayaba',
        description: 'Dulce tradicional cubano con relleno de guayaba.',
        price: 35,
        unit: 'unidad',
        category: 'Panadería y Repostería',
      },
      {
        type: 'producto',
        name: 'Pastel de cumpleaños por encargo',
        description: 'Torta personalizada con 24 horas de antelación.',
        price: 950,
        unit: 'unidad',
        category: 'Panadería y Repostería',
      },
      {
        type: 'servicio',
        name: 'Catering para eventos',
        description: 'Mesas dulces y saladas para cumpleaños y reuniones.',
        price: 3500,
        category: 'Servicios',
      },
    ],
  },
  {
    slug: 'carniceria-el-criollo',
    owner: 'carlos',
    name: 'Carnicería El Criollo',
    category: 'Alimentación',
    description: 'Carnes frescas seleccionadas, embutidos y cortes al gusto.',
    address: 'Calle 10 #203, Marianao, La Habana',
    email: 'ventas@elcriollo.cu',
    phones: ['+53 5 555 0103'],
    latitude: 23.0987,
    longitude: -82.4265,
    items: [
      {
        type: 'producto',
        name: 'Carne de res',
        description: 'Corte de res fresco para bistec.',
        price: 220,
        unit: 'kg',
        category: 'Carnes y Aves',
      },
      {
        type: 'producto',
        name: 'Pollo entero fresco',
        description: 'Pollo entero del día.',
        price: 95,
        unit: 'kg',
        category: 'Carnes y Aves',
      },
      {
        type: 'producto',
        name: 'Costillas de cerdo',
        description: 'Costillas de cerdo ideales para asar.',
        price: 180,
        unit: 'kg',
        category: 'Carnes y Aves',
      },
      {
        type: 'producto',
        name: 'Picadillo de res',
        description: 'Carne molida de res recién picada.',
        price: 160,
        unit: 'kg',
        category: 'Carnes y Aves',
      },
      {
        type: 'producto',
        name: 'Chorizo criollo',
        description: 'Paquete de chorizo artesanal de 500 g.',
        price: 140,
        unit: 'paquete',
        category: 'Carnes y Aves',
      },
      {
        type: 'producto',
        name: 'Filete de pescado',
        description: 'Filete de pescado blanco fresco.',
        price: 210,
        unit: 'kg',
        category: 'Pescados y Mariscos',
      },
    ],
  },
  {
    slug: 'restaurante-sabor-habana',
    owner: 'carlos',
    name: 'Restaurante Sabor Habana',
    category: 'Gastronomía',
    description: 'Comida criolla casera, almuerzos ejecutivos y servicio a domicilio.',
    address: 'Calle 60 #3305, Miramar, La Habana',
    email: 'reservas@saborhabana.cu',
    phones: ['+53 5 555 0104', '+53 7 833 1204'],
    latitude: 23.113,
    longitude: -82.413,
    items: [
      {
        type: 'producto',
        name: 'Ropa vieja',
        description: 'Ropa vieja con arroz blanco y plátano maduro.',
        price: 650,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Congrí con cerdo',
        description: 'Congrí oriental acompañado de cerdo asado.',
        price: 480,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Pollo asado a la brasa',
        description: 'Pollo asado con yuca con mojo.',
        price: 720,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Ensalada César',
        description: 'Lechuga romana, pollo grillado y aderezo César.',
        price: 380,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Flan de coco',
        description: 'Postre casero de flan con coco rallado.',
        price: 220,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Jugo natural de mango',
        description: 'Jugo de mango natural de temporada.',
        price: 120,
        unit: 'unidad',
        category: 'Bebidas',
      },
      {
        type: 'servicio',
        name: 'Almuerzo a domicilio',
        description: 'Entrega de almuerzos en la zona de Miramar.',
        price: 250,
        category: 'Servicios',
      },
    ],
  },
  {
    slug: 'farmacia-vida-sana',
    owner: 'ana',
    name: 'Farmacia Vida Sana',
    category: 'Salud y Bienestar',
    description: 'Medicamentos básicos, vitaminas y productos de higiene personal.',
    address: 'Calle L #152, Vedado, La Habana',
    email: 'atencion@vidasana.cu',
    phones: ['+53 5 555 0105', '+53 7 833 1205'],
    latitude: 23.1402,
    longitude: -82.3865,
    items: [
      {
        type: 'producto',
        name: 'Paracetamol 500 mg x10',
        description: 'Blíster de diez tabletas para el dolor y la fiebre.',
        price: 85,
        unit: 'paquete',
        category: 'Salud y Bienestar',
      },
      {
        type: 'producto',
        name: 'Ibuprofeno 400 mg x10',
        description: 'Antiinflamatorio en blíster de diez tabletas.',
        price: 110,
        unit: 'paquete',
        category: 'Salud y Bienestar',
      },
      {
        type: 'producto',
        name: 'Vitamina C 500 mg x30',
        description: 'Frasco de treinta tabletas de vitamina C.',
        price: 240,
        unit: 'unidad',
        category: 'Salud y Bienestar',
      },
      {
        type: 'producto',
        name: 'Suero oral sobres x10',
        description: 'Sobres de sales de rehidratación oral.',
        price: 150,
        unit: 'paquete',
        category: 'Salud y Bienestar',
      },
      {
        type: 'producto',
        name: 'Alcohol al 70 % 250 ml',
        description: 'Frasco de alcohol etílico para uso externo.',
        price: 95,
        unit: 'unidad',
        category: 'Limpieza e Higiene',
      },
      {
        type: 'producto',
        name: 'Jabón de tocador x3',
        description: 'Paquete de tres pastillas de jabón perfumado.',
        price: 180,
        unit: 'paquete',
        category: 'Limpieza e Higiene',
      },
      {
        type: 'servicio',
        name: 'Medición de tensión arterial',
        description: 'Control de presión arterial en el local.',
        price: 60,
        category: 'Servicios',
      },
    ],
  },
  {
    slug: 'peluqueria-estilo',
    owner: 'ana',
    name: 'Peluquería Estilo',
    category: 'Belleza y Cuidado Personal',
    description: 'Cortes modernos, tintes, tratamientos y productos para el cuidado del cabello.',
    address: 'Calle G #208, Vedado, La Habana',
    email: 'citas@peluqueriaestilo.cu',
    phones: ['+53 5 555 0106'],
    latitude: 23.139,
    longitude: -82.3905,
    items: [
      {
        type: 'servicio',
        name: 'Corte de cabello unisex',
        description: 'Corte personalizado con lavado incluido.',
        price: 350,
        category: 'Belleza',
      },
      {
        type: 'servicio',
        name: 'Corte y peinado',
        description: 'Corte, secado y peinado para ocasiones especiales.',
        price: 550,
        category: 'Belleza',
      },
      {
        type: 'servicio',
        name: 'Tinte completo',
        description: 'Coloración completa con productos profesionales.',
        price: 900,
        category: 'Belleza',
      },
      {
        type: 'servicio',
        name: 'Tratamiento capilar hidratante',
        description: 'Hidratación profunda para cabello seco o maltratado.',
        price: 700,
        category: 'Belleza',
      },
      {
        type: 'producto',
        name: 'Champú sin sal 500 ml',
        description: 'Champú suave para uso diario.',
        price: 420,
        unit: 'unidad',
        category: 'Belleza',
      },
      {
        type: 'producto',
        name: 'Crema de peinar 250 ml',
        description: 'Crema para definir rizos y controlar el frizz.',
        price: 310,
        unit: 'unidad',
        category: 'Belleza',
      },
      {
        type: 'servicio',
        name: 'Afeitado y perfilado de barba',
        description: 'Afeitado clásico con toalla caliente.',
        price: 250,
        category: 'Belleza',
      },
    ],
  },
  {
    slug: 'ferreteria-central',
    owner: 'luis',
    name: 'Ferretería Central',
    category: 'Hogar y Ferretería',
    description: 'Herramientas, pinturas, plomería y artículos para el hogar.',
    address: 'Calle Reina #88, Centro Habana, La Habana',
    email: 'ventas@ferreteriacentral.cu',
    phones: ['+53 5 555 0107', '+53 7 833 1207'],
    latitude: 23.136,
    longitude: -82.3648,
    items: [
      {
        type: 'producto',
        name: 'Martillo de acero 16 oz',
        description: 'Martillo con mango de fibra de vidrio.',
        price: 480,
        unit: 'unidad',
        category: 'Hogar y Ferretería',
      },
      {
        type: 'producto',
        name: 'Juego de destornilladores x6',
        description: 'Juego de seis destornilladores planos y Phillips.',
        price: 650,
        unit: 'paquete',
        category: 'Hogar y Ferretería',
      },
      {
        type: 'producto',
        name: 'Cinta métrica 5 m',
        description: 'Cinta métrica retráctil con seguro.',
        price: 210,
        unit: 'unidad',
        category: 'Hogar y Ferretería',
      },
      {
        type: 'producto',
        name: 'Pintura látex blanca 4 L',
        description: 'Pintura látex lavable para interiores.',
        price: 1250,
        unit: 'unidad',
        category: 'Hogar y Ferretería',
      },
      {
        type: 'producto',
        name: 'Bombillo LED 9 W',
        description: 'Bombillo LED de luz blanca, rosca E27.',
        price: 180,
        unit: 'unidad',
        category: 'Hogar y Ferretería',
      },
      {
        type: 'producto',
        name: 'Llave de paso 1/2"',
        description: 'Llave de paso de bronce para agua.',
        price: 260,
        unit: 'unidad',
        category: 'Hogar y Ferretería',
      },
      {
        type: 'servicio',
        name: 'Corte de llaves',
        description: 'Duplicado de llaves de puerta y candado.',
        price: 50,
        category: 'Servicios',
      },
    ],
  },
  {
    slug: 'taller-mecanico-rapido',
    owner: 'luis',
    name: 'Taller Mecánico Rápido',
    category: 'Servicios del Hogar',
    description: 'Mantenimiento automotriz express, frenos, alineación y electricidad básica.',
    address: 'Avenida 41 #510, Playa, La Habana',
    email: 'taller@mecanicorapido.cu',
    phones: ['+53 5 555 0108'],
    latitude: 23.1055,
    longitude: -82.441,
    items: [
      {
        type: 'servicio',
        name: 'Cambio de aceite y filtro',
        description: 'Cambio de aceite de motor y filtro en 30 minutos.',
        price: 800,
        category: 'Servicios',
      },
      {
        type: 'servicio',
        name: 'Revisión de frenos',
        description: 'Inspección y ajuste del sistema de frenos.',
        price: 600,
        category: 'Servicios',
      },
      {
        type: 'servicio',
        name: 'Alineación y balanceo',
        description: 'Alineación de dirección y balanceo de ruedas.',
        price: 950,
        category: 'Servicios',
      },
      {
        type: 'servicio',
        name: 'Carga de batería',
        description: 'Carga lenta de batería de automóvil.',
        price: 350,
        category: 'Servicios',
      },
      {
        type: 'producto',
        name: 'Aceite de motor 5W-30 1 L',
        description: 'Aceite sintético para motor a gasolina.',
        price: 680,
        unit: 'litro',
        category: 'Hogar y Ferretería',
      },
      {
        type: 'producto',
        name: 'Filtro de aire universal',
        description: 'Filtro de aire de alto flujo.',
        price: 390,
        unit: 'unidad',
        category: 'Hogar y Ferretería',
      },
    ],
  },
  {
    slug: 'cafeteria-aroma',
    owner: 'yoel',
    name: 'Cafetería Aroma',
    category: 'Gastronomía',
    description: 'Café de especialidad, desayunos ligeros y bebidas calientes.',
    address: 'Calle 21 #410, Vedado, La Habana',
    email: 'hola@cafeteriaaroma.cu',
    phones: ['+53 5 555 0109'],
    latitude: 23.135,
    longitude: -82.384,
    items: [
      {
        type: 'producto',
        name: 'Café espresso',
        description: 'Espresso doble de café cubano.',
        price: 80,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Cappuccino',
        description: 'Café con leche espumada y canela.',
        price: 140,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Café con leche',
        description: 'Café con leche condensada al estilo cubano.',
        price: 110,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Tostada con mantequilla',
        description: 'Pan tostado con mantequilla y mermelada.',
        price: 70,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Sándwich de pollo',
        description: 'Sándwich de pollo desmenuzado con vegetales.',
        price: 260,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
      {
        type: 'producto',
        name: 'Café en grano 250 g',
        description: 'Café tostado en grano de origen local.',
        price: 340,
        unit: 'paquete',
        category: 'Bebidas',
      },
      {
        type: 'producto',
        name: 'Chocolate caliente',
        description: 'Bebida de chocolate con leche.',
        price: 160,
        unit: 'unidad',
        category: 'Comida Preparada',
      },
    ],
  },
  {
    slug: 'floristeria-jardin',
    owner: 'yoel',
    name: 'Floristería Jardín',
    category: 'Flores y Regalos',
    description: 'Ramos, arreglos florales, plantas ornamentales y decoración para eventos.',
    address: 'Calle 17 #602, Vedado, La Habana',
    email: 'pedidos@floristeriajardin.cu',
    phones: ['+53 5 555 0110', '+53 7 833 1210'],
    latitude: 23.1345,
    longitude: -82.3825,
    items: [
      {
        type: 'producto',
        name: 'Ramo de rosas rojas x12',
        description: 'Doce rosas rojas con envoltura y lazo.',
        price: 650,
        unit: 'unidad',
        category: 'Flores y Regalos',
      },
      {
        type: 'producto',
        name: 'Arreglo floral mixto',
        description: 'Composición de flores de temporada en base de mimbre.',
        price: 850,
        unit: 'unidad',
        category: 'Flores y Regalos',
      },
      {
        type: 'producto',
        name: 'Orquídea en maceta',
        description: 'Orquídea phalaenopsis en maceta decorativa.',
        price: 700,
        unit: 'unidad',
        category: 'Flores y Regalos',
      },
      {
        type: 'producto',
        name: 'Tarjeta de felicitación',
        description: 'Tarjeta artesanal con mensaje personalizado.',
        price: 80,
        unit: 'unidad',
        category: 'Flores y Regalos',
      },
      {
        type: 'servicio',
        name: 'Decoración floral para eventos',
        description: 'Montaje floral para bodas, cumpleaños y ceremonias.',
        price: 1800,
        category: 'Servicios',
      },
    ],
  },
  {
    slug: 'moda-caribe',
    owner: 'yaima',
    name: 'Tienda de ropa Moda Caribe',
    category: 'Moda y Accesorios',
    description: 'Ropa casual y de verano, calzado y arreglos de costura.',
    address: 'Calle 42 #115, Playa, La Habana',
    email: 'moda@caribe.cu',
    phones: ['+53 5 555 0111'],
    latitude: 23.11,
    longitude: -82.438,
    items: [
      {
        type: 'producto',
        name: 'Camiseta de algodón',
        description: 'Camiseta básica de algodón peinado.',
        price: 380,
        unit: 'unidad',
        category: 'Moda',
      },
      {
        type: 'producto',
        name: 'Pantalón vaquero',
        description: 'Pantalón jean clásico de corte recto.',
        price: 950,
        unit: 'unidad',
        category: 'Moda',
      },
      {
        type: 'producto',
        name: 'Vestido de verano',
        description: 'Vestido ligero estampado, tallas S a XL.',
        price: 1200,
        unit: 'unidad',
        category: 'Moda',
      },
      {
        type: 'producto',
        name: 'Gorra bordada',
        description: 'Gorra con bordado artesanal.',
        price: 320,
        unit: 'unidad',
        category: 'Moda',
      },
      {
        type: 'producto',
        name: 'Sandalias de cuero',
        description: 'Sandalias cómodas hechas a mano.',
        price: 1100,
        unit: 'unidad',
        category: 'Moda',
      },
      {
        type: 'servicio',
        name: 'Arreglo de costura',
        description: 'Ajuste de ruedos, cierres y costuras en general.',
        price: 250,
        category: 'Servicios',
      },
    ],
  },
  {
    slug: 'tecnologia-pc',
    owner: 'raul',
    name: 'Tecnología y Servicios PC',
    category: 'Tecnología',
    description: 'Reparación de computadoras, accesorios y soporte técnico a domicilio.',
    address: 'Calle 19 #255, Vedado, La Habana',
    email: 'soporte@tecnologiapc.cu',
    phones: ['+53 5 555 0112', '+53 7 833 1212'],
    latitude: 23.1375,
    longitude: -82.3875,
    items: [
      {
        type: 'servicio',
        name: 'Reparación de laptops',
        description: 'Diagnóstico y reparación de hardware y software.',
        price: 1200,
        category: 'Tecnología',
      },
      {
        type: 'servicio',
        name: 'Instalación de sistema operativo',
        description: 'Instalación y configuración de sistema y programas básicos.',
        price: 900,
        category: 'Tecnología',
      },
      {
        type: 'servicio',
        name: 'Limpieza interna de PC',
        description: 'Limpieza de polvo y cambio de pasta térmica.',
        price: 650,
        category: 'Tecnología',
      },
      {
        type: 'producto',
        name: 'Mouse inalámbrico USB',
        description: 'Mouse inalámbrico ergonómico con receptor USB.',
        price: 520,
        unit: 'unidad',
        category: 'Tecnología',
      },
      {
        type: 'producto',
        name: 'Cable HDMI 2 m',
        description: 'Cable HDMI de alta velocidad de 2 metros.',
        price: 290,
        unit: 'unidad',
        category: 'Tecnología',
      },
      {
        type: 'producto',
        name: 'Memoria USB 64 GB',
        description: 'Memoria flash USB 3.0 de 64 GB.',
        price: 780,
        unit: 'unidad',
        category: 'Tecnología',
      },
    ],
  },
  {
    slug: 'bodega-el-sol',
    owner: 'maria',
    name: 'Bodega El Sol',
    category: 'Alimentación',
    description: 'Bodega temporalmente cerrada por remodelación.',
    address: 'Calle 5 #12, Lawton, La Habana',
    email: 'bodegaelsol@demo.buenprecio.app',
    phones: ['+53 5 555 0113'],
    latitude: 23.102,
    longitude: -82.356,
    active: false,
    items: [
      {
        type: 'producto',
        name: 'Lata de frijoles negros',
        description: 'Frijoles negros cocidos en lata de 400 g.',
        price: 150,
        unit: 'unidad',
        category: 'Granos y Abarrotes',
      },
      {
        type: 'producto',
        name: 'Salsa de tomate 500 g',
        description: 'Salsa de tomate natural.',
        price: 185,
        unit: 'unidad',
        category: 'Granos y Abarrotes',
        available: false,
      },
    ],
  },
];

const DEMO_APPLICATIONS: { user: string; status: 'pending' | 'approved' | 'rejected'; createdDaysAgo: number; reviewedDaysAgo?: number }[] = [
  { user: 'maria', status: 'approved', createdDaysAgo: 70, reviewedDaysAgo: 68 },
  { user: 'carlos', status: 'approved', createdDaysAgo: 65, reviewedDaysAgo: 63 },
  { user: 'ana', status: 'approved', createdDaysAgo: 55, reviewedDaysAgo: 54 },
  { user: 'luis', status: 'approved', createdDaysAgo: 50, reviewedDaysAgo: 48 },
  { user: 'yoel', status: 'approved', createdDaysAgo: 40, reviewedDaysAgo: 39 },
  { user: 'yaima', status: 'approved', createdDaysAgo: 30, reviewedDaysAgo: 28 },
  { user: 'raul', status: 'approved', createdDaysAgo: 25, reviewedDaysAgo: 24 },
  { user: 'diana', status: 'pending', createdDaysAgo: 3 },
  { user: 'ernesto', status: 'pending', createdDaysAgo: 1 },
  { user: 'roberto', status: 'rejected', createdDaysAgo: 12, reviewedDaysAgo: 10 },
];

const DEMO_PRICE_REPORTS: { business: string; item: string; by: string; price: number; note: string }[] = [
  {
    business: 'bodega-la-esquina',
    item: 'Arroz grano largo',
    by: 'laura',
    price: 40,
    note: 'En el mercado de 19 y B lo encontré a 40 CUP.',
  },
  {
    business: 'carniceria-el-criollo',
    item: 'Pollo entero fresco',
    by: 'pedro',
    price: 88,
    note: 'Mejor precio en el mercado agropecuario.',
  },
  {
    business: 'cafeteria-aroma',
    item: 'Café espresso',
    by: 'sofia',
    price: 70,
    note: 'La cafetería de la esquina lo tiene a 70 CUP.',
  },
  {
    business: 'peluqueria-estilo',
    item: 'Corte de cabello unisex',
    by: 'miguel',
    price: 300,
    note: 'Cerca de mi casa cobran 300 CUP.',
  },
  {
    business: 'panaderia-el-trigal',
    item: 'Pan de flauta',
    by: 'laura',
    price: 20,
    note: 'Panadería de 23 y 12.',
  },
  {
    business: 'bodega-la-esquina',
    item: 'Aceite de girasol',
    by: 'pedro',
    price: 295,
    note: 'Oferta por litro este fin de semana.',
  },
];

const PHOTO_COLORS: [string, string][] = [
  ['#059669', '#064e3b'],
  ['#0ea5e9', '#075985'],
  ['#f59e0b', '#92400e'],
  ['#ef4444', '#7f1d1d'],
  ['#8b5cf6', '#4c1d95'],
  ['#ec4899', '#831843'],
  ['#14b8a6', '#134e4a'],
  ['#6366f1', '#312e81'],
  ['#84cc16', '#365314'],
  ['#f97316', '#7c2d12'],
];

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function wrapTitle(value: string): string[] {
  const words = value.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (`${current} ${word}`.length <= 26) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length > 2) {
    const second = `${lines.slice(1).join(' ')}`;
    return [lines[0], second.length > 28 ? `${second.slice(0, 25)}...` : second];
  }
  return lines;
}

function buildSvg(label: string, title: string, seed: string): string {
  const [from, to] = PHOTO_COLORS[hashString(seed) % PHOTO_COLORS.length];
  const lines = wrapTitle(title);
  const titleLines = lines
    .map(
      (line, index) =>
        `<text x="64" y="${390 + index * 54}" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="42" font-weight="800" fill="#ffffff">${escapeXml(line)}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="800" height="800" fill="url(#bg)"/>
  <circle cx="690" cy="110" r="170" fill="#ffffff" opacity="0.12"/>
  <circle cx="90" cy="720" r="190" fill="#000000" opacity="0.12"/>
  <text x="64" y="120" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="26" font-weight="700" letter-spacing="2" fill="#ffffff" opacity="0.85">${escapeXml(label.toUpperCase())}</text>
  ${titleLines}
  <text x="64" y="736" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="24" font-weight="600" fill="#ffffff" opacity="0.8">Buen Precio · La Habana</text>
</svg>
`;
}

function getOrThrow<K, V>(map: Map<K, V>, key: K, label: string): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`No se encontró ${label}: ${String(key)}`);
  }
  return value;
}

async function ensureCategory(kind: 'negocio' | 'item', name: string) {
  const existing = await db.query.categories.findFirst({
    where: and(eq(categories.kind, kind), eq(categories.name, name)),
  });
  if (!existing) {
    await db.insert(categories).values({ name, kind });
  }
}

async function ensureProductCategory(name: string) {
  const existing = await db.query.productCategories.findFirst({ where: eq(productCategories.name, name) });
  if (!existing) {
    await db.insert(productCategories).values({ name });
  }
}

async function writeSeedImages(): Promise<number> {
  const seedDir = join(UPLOADS_DIR, 'seed');
  await rm(seedDir, { recursive: true, force: true });
  await mkdir(seedDir, { recursive: true });

  let files = 0;
  for (const business of DEMO_BUSINESSES) {
    await writeFile(
      join(seedDir, `biz-${business.slug}.svg`),
      buildSvg(business.category, business.name, `biz-${business.slug}`),
      'utf8',
    );
    files += 1;
    for (const item of business.items) {
      const fileName = `item-${business.slug}-${slugify(item.name)}.svg`;
      await writeFile(join(seedDir, fileName), buildSvg(item.category, item.name, `${business.slug}-${item.name}`), 'utf8');
      files += 1;
    }
  }
  return files;
}

async function main() {
  const adminEmail = (env.ADMIN_EMAIL ?? 'admin@buenprecio.app').toLowerCase();
  const admin = await db.query.users.findFirst({ where: eq(users.email, adminEmail) });
  if (!admin) {
    throw new Error(`No existe el administrador ${adminEmail}. Ejecuta primero "npm run seed:admin -w @buenprecio/api".`);
  }

  // Limpieza idempotente de datos demo previos (el borrado de usuarios elimina en cascada
  // solicitudes, negocios, teléfonos, ítems y reportes de precio).
  const previousDemoUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(like(users.email, `%${DEMO_DOMAIN}`));
  const previousIds = previousDemoUsers.map((row) => row.id);
  if (previousIds.length > 0) {
    const previousBusinesses = await db
      .select({ id: businesses.id })
      .from(businesses)
      .where(inArray(businesses.ownerId, previousIds));
    await db.update(priceReports).set({ reportedBy: null }).where(inArray(priceReports.reportedBy, previousIds));
    await db.delete(users).where(inArray(users.id, previousIds));
    // Limpia los archivos locales de documentos demo (la BD los borra en cascada).
    for (const business of previousBusinesses) {
      await rm(join(UPLOADS_DIR, 'documents', business.id), { recursive: true, force: true });
    }
  }

  for (const name of BUSINESS_CATEGORIES) {
    await ensureCategory('negocio', name);
  }
  for (const name of EXTRA_PRODUCT_CATEGORIES) {
    await ensureProductCategory(name);
  }

  const businessCategoryRows = await db.select().from(categories).where(eq(categories.kind, 'negocio'));
  const businessCategoryByName = new Map(businessCategoryRows.map((row) => [row.name, row.id]));
  const productCategoryRows = await db.select().from(productCategories);
  const productCategoryByName = new Map(productCategoryRows.map((row) => [row.name, row.id]));

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const userValues: NewUser[] = DEMO_USERS.map((user, index) => ({
    name: user.name,
    email: `${user.key}${DEMO_DOMAIN}`,
    passwordHash,
    role: user.role,
    status: user.status ?? 'active',
    createdAt: daysAgo(90 - index * 2),
    updatedAt: daysAgo(90 - index * 2),
  }));
  const insertedUsers = await db
    .insert(users)
    .values(userValues)
    .returning({ id: users.id, email: users.email });
  const userIdByEmail = new Map(insertedUsers.map((row) => [row.email, row.id]));
  const userIdByKey = new Map(
    DEMO_USERS.map((user) => [user.key, getOrThrow(userIdByEmail, `${user.key}${DEMO_DOMAIN}`, 'usuario')]),
  );

  await db.insert(producerApplications).values(
    DEMO_APPLICATIONS.map((application) => ({
      userId: getOrThrow(userIdByKey, application.user, 'usuario de solicitud'),
      status: application.status,
      reviewedBy: application.status === 'pending' ? null : admin.id,
      createdAt: daysAgo(application.createdDaysAgo),
      reviewedAt: application.reviewedDaysAgo == null ? null : daysAgo(application.reviewedDaysAgo),
    })),
  );

  const businessValues = DEMO_BUSINESSES.map((business, index) => ({
    ownerId: getOrThrow(userIdByKey, business.owner, 'propietario'),
    name: business.name,
    description: business.description,
    categoryId: getOrThrow(businessCategoryByName, business.category, 'tipo de negocio'),
    address: business.address,
    phone: business.phones[0],
    email: business.email,
    latitude: business.latitude,
    longitude: business.longitude,
    photoUrl: `/uploads/seed/biz-${business.slug}.svg`,
    active: business.active ?? true,
    createdAt: daysAgo(60 - index * 3),
    updatedAt: daysAgo(3),
  }));
  const insertedBusinesses = await db
    .insert(businesses)
    .values(businessValues)
    .returning({ id: businesses.id, name: businesses.name });
  const businessIdByName = new Map(insertedBusinesses.map((row) => [row.name, row.id]));
  const businessIdBySlug = new Map(
    DEMO_BUSINESSES.map((business) => [business.slug, getOrThrow(businessIdByName, business.name, 'negocio')]),
  );

  const phoneValues = DEMO_BUSINESSES.flatMap((business) =>
    business.phones.map((phone, position) => ({
      businessId: getOrThrow(businessIdBySlug, business.slug, 'negocio'),
      phone,
      position,
    })),
  );
  await db.insert(businessPhones).values(phoneValues);

  const itemIdByKey = new Map<string, string>();
  let itemCount = 0;
  for (const business of DEMO_BUSINESSES) {
    const businessId = getOrThrow(businessIdBySlug, business.slug, 'negocio');
    const itemValues: NewBusinessItem[] = business.items.map((item, index) => ({
      businessId,
      type: item.type,
      name: item.name,
      description: item.description,
      price: item.price,
      unit: item.type === 'servicio' ? null : (item.unit ?? 'unidad'),
      photoUrl: `/uploads/seed/item-${business.slug}-${slugify(item.name)}.svg`,
      categoryId: getOrThrow(productCategoryByName, item.category, 'categoría de producto'),
      available: item.available ?? true,
      regulated: item.regulated ?? false,
      createdAt: daysAgo(30 - (index % 12)),
      updatedAt: daysAgo(2),
    }));
    const insertedItems = await db
      .insert(businessItems)
      .values(itemValues)
      .returning({ id: businessItems.id, name: businessItems.name });
    for (const row of insertedItems) {
      itemIdByKey.set(`${business.slug}|${row.name}`, row.id);
      itemCount += 1;
    }
  }

  await db.insert(priceReports).values(
    DEMO_PRICE_REPORTS.map((report, index) => ({
      itemId: getOrThrow(itemIdByKey, `${report.business}|${report.item}`, 'ítem de reporte'),
      reportedBy: getOrThrow(userIdByKey, report.by, 'usuario de reporte'),
      price: report.price,
      note: report.note,
      createdAt: daysAgo(index + 1),
    })),
  );

  const businessNameBySlug = new Map(DEMO_BUSINESSES.map((business) => [business.slug, business.name]));
  const regulatedItemKeys = new Set(
    DEMO_BUSINESSES.flatMap((business) =>
      business.items.filter((item) => item.regulated).map((item) => `${business.slug}|${item.name}`),
    ),
  );
  const finance = await seedDemoFinance({
    businessIdBySlug,
    businessNameBySlug,
    itemIdByKey,
    userIdByKey,
    regulatedItemKeys,
  });

  const imageCount = await writeSeedImages();

  process.stdout.write(
    [
      'Datos demo cargados correctamente:',
      `  Usuarios: ${DEMO_USERS.length} (contraseña para todos: ${DEMO_PASSWORD})`,
      `  Tipos de negocio: ${BUSINESS_CATEGORIES.length}`,
      `  Negocios: ${DEMO_BUSINESSES.length} (${DEMO_BUSINESSES.filter((b) => b.active === false).length} inactivo)`,
      `  Ítems: ${itemCount} (${regulatedItemKeys.size} regulados)`,
      `  Solicitudes de productor: ${DEMO_APPLICATIONS.length}`,
      `  Reportes de precio: ${DEMO_PRICE_REPORTS.length}`,
      `  Fichas de costos: ${finance.costSheets}`,
      `  Registros de precio: ${finance.priceRecords}`,
      `  Obligaciones tributarias: ${finance.taxObligations}`,
      `  Documentos: ${finance.documents} (${finance.documentLinks} vínculos)${
        finance.skippedDocuments > 0 ? ` · ${finance.skippedDocuments} omitidos sin almacenamiento` : ''
      }`,
      `  Registros de auditoría: ${finance.auditLogs}`,
      `  Imágenes SVG: ${imageCount}`,
      '',
      'Cuentas de prueba:',
      `  Productor: maria${DEMO_DOMAIN} / ${DEMO_PASSWORD}`,
      `  Consumidor: laura${DEMO_DOMAIN} / ${DEMO_PASSWORD}`,
      `  Consumidor suspendido: victor${DEMO_DOMAIN} / ${DEMO_PASSWORD}`,
      `  Admin: ${adminEmail} (sin cambios)`,
      '',
    ].join('\n'),
  );
}

try {
  await main();
} finally {
  await closeDb();
}
