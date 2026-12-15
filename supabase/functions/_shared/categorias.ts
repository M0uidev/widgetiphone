export const CATEGORIAS = [
  "comida",
  "café",
  "snacks",
  "delivery",
  "transporte",
  "supermercado",
  "suscripciones",
  "salud",
  "ocio",
  "ropa",
  "hogar",
  "otros",
] as const;
export type Categoria = (typeof CATEGORIAS)[number];

// Un gasto es hormiga si es de una de estas categorías y el monto es menor al
// umbral de config. El cálculo real lo hace el trigger en la base de datos;
// esta lista existe para el prompt y la documentación.
export const CATEGORIAS_HORMIGA: readonly Categoria[] = [
  "café",
  "snacks",
  "delivery",
  "transporte",
  "ocio",
];

export const TIPOS_INGRESO = ["mesada", "practica", "extra"] as const;
export type TipoIngreso = (typeof TIPOS_INGRESO)[number];
