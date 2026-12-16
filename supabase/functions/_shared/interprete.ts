// Convierte una frase dictada en gastos e ingresos, sin servicios externos.
//
//   "gasté 4500 en sushi y 2 lucas en un café"
//     → gastos: sushi $4.500 (comida), café $2.000 (café)
//   "me llegó la mesada, 150 lucas"
//     → ingresos: mesada $150.000
//
// Pasos: (1) separar en palabras, (2) pasar números escritos a cifras ("dos mil
// quinientos" → 2500), (3) encontrar los montos con chilenismos (lucas, gambas,
// palos), (4) cortar la frase en tramos ("y", comas, "más"), (5) a cada monto le
// toca la descripción de su tramo, y la categoría sale de un diccionario.

import { type Categoria, CATEGORIAS, type TipoIngreso, TIPOS_INGRESO } from "./categorias.ts";

const MONTO_MAXIMO = 100_000_000;

export interface Gasto {
  monto: number;
  categoria: Categoria;
  descripcion: string;
}

export interface Ingreso {
  monto: number;
  tipo: TipoIngreso;
  descripcion: string;
}

export interface Movimientos {
  gastos: Gasto[];
  ingresos: Ingreso[];
}

// ---------------------------------------------------------------------------
// Utilidades de texto

/** minúsculas y sin tildes, para comparar ("Café" → "cafe"). */
export const clave = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ñ/g, "n");

interface Token {
  texto: string; // como venía, en minúsculas
  k: string; // clave sin tildes
  num?: number; // si es un número (ya convertido)
  usado?: boolean; // si quedó dentro de un monto
}

const tok = (texto: string, num?: number): Token => ({ texto, k: clave(texto), num });

function separarPalabras(frase: string): Token[] {
  const s = frase
    .toLowerCase()
    .replace(/[“”"«»¿?¡!()]/g, " ")
    .replace(/\$\s*/g, " ") // "$4.500" → "4.500"
    .replace(/(\d)\s*(k|lk|lks)\b/g, "$1 lucas") // "5k" → "5 lucas"
    .replace(/(\d)\s*(?:clp|pesos?)\b/g, "$1 pesos")
    // Comas y puntos que no están entre dígitos son separadores.
    .replace(/(?<!\d)[.,;:]|[.,;:](?!\d)/g, " , ")
    .replace(/\s+\+\s+/g, " , ");
  return s.split(/\s+/).filter(Boolean).map((p) => tok(p));
}

/** "4500" → 4500, "4.500" → 4500, "1.000.000" → 1e6, "4,5" → 4.5. */
export function leerCifra(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ""));
  if (/^\d+[.,]\d{1,2}$/.test(s)) return Number(s.replace(",", "."));
  return null;
}

// ---------------------------------------------------------------------------
// Números escritos con palabras

const UNIDADES: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
  dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21,
  veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
};
const DECENAS: Record<string, number> = {
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
};
const CENTENAS: Record<string, number> = {
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600,
  seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800,
  novecientos: 900, novecientas: 900,
};
const esPalabraNumero = (k: string) =>
  k in UNIDADES || k in DECENAS || k in CENTENAS || k === "mil" || k === "millon" ||
  k === "millones";

const UNIDAD_MILES = new Set(["luca", "lucas", "mil", "lukas", "luka"]);
const UNIDAD_MILLON = new Set(["palo", "palos", "millon", "millones"]);
const UNIDAD_CIEN = new Set(["gamba", "gambas"]);
const UNIDAD_PESO = new Set(["peso", "pesos"]);
const esUnidad = (k: string) =>
  UNIDAD_MILES.has(k) || UNIDAD_MILLON.has(k) || UNIDAD_CIEN.has(k) || UNIDAD_PESO.has(k);

/** Reemplaza secuencias como "dos mil quinientos" por un token con num = 2500. */
function convertirPalabras(ts: Token[]): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < ts.length) {
    const t = ts[i];
    // "mil" o "millones" después de una cifra son unidad ("4 mil"), no número.
    const previoEsCifra = out.length > 0 && out[out.length - 1].num !== undefined;
    if (!esPalabraNumero(t.k) || (previoEsCifra && (t.k === "mil" || UNIDAD_MILLON.has(t.k)))) {
      const c = leerCifra(t.k);
      out.push(c === null ? t : tok(t.texto, c));
      i++;
      continue;
    }
    let total = 0, actual = 0, j = i, palabras = 0;
    while (j < ts.length) {
      const k = ts[j].k;
      if (k in UNIDADES) actual += UNIDADES[k];
      else if (k in DECENAS) {
        actual += DECENAS[k];
        // "treinta y cinco"
        if (ts[j + 1]?.k === "y" && ts[j + 2] && ts[j + 2].k in UNIDADES && UNIDADES[ts[j + 2].k] < 10) {
          actual += UNIDADES[ts[j + 2].k];
          j += 2;
        }
      } else if (k in CENTENAS) actual += CENTENAS[k];
      else if (k === "mil") {
        total += (actual || 1) * 1000;
        actual = 0;
      } else if (k === "millon" || k === "millones") {
        total = (total + (actual || 1)) * 1_000_000;
        actual = 0;
      } else break;
      j++;
      palabras++;
    }
    const valor = total + actual;
    const siguiente = ts[j]?.k ?? "";
    // "un café", "una bebida" o "la once" no son montos: "un"/"una"/"once" solos
    // solo cuentan como número si vienen antes de una unidad ("una luca").
    const ambigua = palabras === 1 && ["un", "una", "uno", "once"].includes(t.k);
    if (ambigua && !esUnidad(siguiente) && siguiente !== "y") {
      out.push(t);
      i++;
      continue;
    }
    out.push(tok(ts.slice(i, j).map((x) => x.texto).join(" "), valor));
    i = j;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Montos

interface Monto {
  valor: number;
  desde: number; // índice del primer token
  hasta: number; // índice después del último
  chico?: boolean; // número suelto < 100 sin unidad ("2 en café"): quizá lucas
}

const esMedia = (ts: Token[], i: number) =>
  ts[i]?.k === "y" && (ts[i + 1]?.k === "media" || ts[i + 1]?.k === "medio");

function buscarMontos(ts: Token[]): Monto[] {
  const montos: Monto[] = [];
  let i = 0;
  while (i < ts.length) {
    const t = ts[i], sig = ts[i + 1]?.k ?? "";
    let m: Monto | null = null;

    if (t.num !== undefined) {
      const n = t.num;
      if (UNIDAD_MILES.has(sig)) {
        let v = n * 1000, h = i + 2;
        if (esMedia(ts, h)) { v += 500; h += 2; }
        else if (ts[h]?.num !== undefined && ts[h].num! >= 100 && ts[h].num! < 1000 && Number.isInteger(ts[h].num)) {
          v += ts[h].num!; h += 1; // "3 lucas 500", "4 mil quinientos"
        }
        m = { valor: v, desde: i, hasta: h };
      } else if (UNIDAD_MILLON.has(sig)) {
        let v = n * 1_000_000, h = i + 2;
        if (esMedia(ts, h)) { v += 500_000; h += 2; }
        m = { valor: v, desde: i, hasta: h };
      } else if (UNIDAD_CIEN.has(sig)) {
        m = { valor: n * 100, desde: i, hasta: i + 2 };
      } else if (UNIDAD_PESO.has(sig)) {
        m = { valor: n, desde: i, hasta: i + 2 };
      } else if (Number.isInteger(n) && n >= 100) {
        m = { valor: n, desde: i, hasta: i + 1 };
      } else if (Number.isInteger(n) && n > 0) {
        m = { valor: n, desde: i, hasta: i + 1, chico: true };
      }
    } else if ((t.k === "media" || t.k === "medio") && (sig === "luca" || sig === "luka")) {
      m = { valor: 500, desde: i, hasta: i + 2 };
    } else if ((t.k === "medio") && (sig === "palo" || sig === "millon")) {
      m = { valor: 500_000, desde: i, hasta: i + 2 };
    } else if (t.k === "luca" || t.k === "luka") {
      const media = esMedia(ts, i + 1);
      m = { valor: media ? 1500 : 1000, desde: i, hasta: media ? i + 3 : i + 1 };
    } else if (t.k === "palo") {
      m = { valor: 1_000_000, desde: i, hasta: i + 1 };
    } else if (t.k === "gamba") {
      m = { valor: 100, desde: i, hasta: i + 1 };
    }

    if (m) {
      for (let x = m.desde; x < m.hasta; x++) ts[x].usado = true;
      montos.push(m);
      i = m.hasta;
    } else i++;
  }
  return montos;
}

// ---------------------------------------------------------------------------
// Tramos de la frase

const SEPARADORES = new Set([",", "y", "e", "mas", "ademas", "tambien", "luego", "despues", "aparte", "+"]);

interface Tramo {
  ts: Token[];
  montos: Monto[];
}

function cortarTramos(ts: Token[], montos: Monto[]): Tramo[] {
  const tramos: Tramo[] = [];
  let actual: Token[] = [];
  let ms: Monto[] = [];
  let mi = 0;
  for (let i = 0; i < ts.length; i++) {
    while (mi < montos.length && montos[mi].desde === i) {
      ms.push({ ...montos[mi], desde: actual.length, hasta: actual.length + (montos[mi].hasta - montos[mi].desde) });
      mi++;
    }
    const t = ts[i];
    if (!t.usado && SEPARADORES.has(t.k)) {
      tramos.push({ ts: actual, montos: ms });
      actual = [];
      ms = [];
    } else actual.push(t);
  }
  tramos.push({ ts: actual, montos: ms });
  return tramos.filter((t) => t.ts.length > 0);
}

// ---------------------------------------------------------------------------
// Descripción, categoría e ingresos

const RELLENO = new Set([
  "gaste", "gastamos", "pague", "pagamos", "compre", "compramos", "me", "se", "salio", "salieron",
  "costo", "costaron", "fue", "fueron", "en", "un", "una", "unos", "unas", "el", "la", "los",
  "las", "lo", "de", "del", "por", "para", "al", "a", "con", "y", "o", "otro", "otra", "hoy",
  "ayer", "recien", "igual", "nomas", "como", "que", "anota", "anotar", "agrega", "agregar",
  "registra", "pon", "gasto", "son", "es", "eran", "era", "total", "cada", "mi", "mis", "su",
  "llego", "llegaron", "recibi", "pagaron", "depositaron", "transfirieron", "dieron", "regalaron",
  "pasaron", "abonaron", "cayo", "cayeron", "gane", "devolvieron", "vendi", "ingreso",
  "plata", "dinero", "pesos", "lucas", "luca", "pedi", "pedimos", "fui", "fuimos", "le", "les",
  "pase", "cobraron", "cobro", "cargue", "tome", ",",
]);

// Verbos que no aportan a la descripción aunque estén al medio.
const VERBOS = new Set([
  "gaste", "gastamos", "pague", "pagamos", "compre", "compramos", "pedi", "pedimos", "cobraron",
  "cargue", "pase", "fui", "fuimos",
]);

function limpiarBordes(palabras: string[]): string[] {
  let a = 0, b = palabras.length;
  while (a < b && RELLENO.has(clave(palabras[a]))) a++;
  while (b > a && RELLENO.has(clave(palabras[b - 1]))) b--;
  return palabras.slice(a, b);
}

/** Frases y palabras por categoría. Gana la coincidencia más larga. */
const DICCIONARIO: Record<Categoria, string[]> = {
  delivery: [
    "delivery", "rappi", "uber eats", "ubereats", "pedidos ya", "pedidosya", "a domicilio",
    "didi food", "justo", "cornershop", "despacho",
  ],
  café: [
    "cafe", "cafecito", "cafeteria", "capuchino", "cappuccino", "latte", "espresso", "expreso",
    "cortado", "mokaccino", "moccaccino", "starbucks", "juan valdez", "te", "tecito", "mate",
    "flat white", "americano",
  ],
  snacks: [
    "snack", "snacks", "dulce", "dulces", "chocolate", "galleta", "galletas", "bebida", "bebidas",
    "jugo", "agua mineral", "agua", "papas", "papitas", "papas fritas", "chicle", "kiosko",
    "quiosco", "helado", "sopaipilla", "sopaipillas", "mani", "super 8", "super8", "energetica",
    "red bull", "monster", "mote con huesillo", "cabritas", "golosinas", "coca", "coca cola",
    "barra", "barrita", "cuchufli", "berlin", "queque", "kuchen", "pastel", "donut", "dona",
  ],
  comida: [
    "almuerzo", "almorce", "comida", "cena", "comi", "once", "desayuno", "sushi", "completo",
    "completos", "empanada", "empanadas", "sandwich", "sanguche", "churrasco", "barros luco",
    "italiano", "pizza", "hamburguesa", "burger", "mcdonalds", "mc donalds", "kfc",
    "burger king", "casino", "menu", "colacion", "restaurante", "restoran", "chorrillana",
    "pollo", "ramen", "tacos", "taco", "kebab", "shawarma", "poke", "fuente de soda", "pasta",
    "lomito", "as", "chacarero", "pan amasado", "picada", "cazuela", "ensalada", "wok",
    "comida china", "chino", "fajitas", "burrito",
  ],
  transporte: [
    "micro", "metro", "bip", "tarjeta bip", "carga bip", "uber", "didi", "cabify", "indriver",
    "taxi", "colectivo", "bencina", "combustible", "estacionamiento", "peaje", "tag", "bus",
    "pasaje", "pasajes", "tren", "efe", "scooter", "bici", "red", "transantiago", "copec",
    "shell", "petrobras", "aramco", "transporte", "locomocion", "auto",
  ],
  supermercado: [
    "supermercado", "super", "lider", "jumbo", "unimarc", "tottus", "santa isabel", "acuenta",
    "ekono", "mayorista", "feria", "almacen", "minimarket", "verduleria", "carniceria",
    "panaderia", "pan", "mercaderia", "frutas", "verduras", "huevos", "leche", "abarrotes",
  ],
  suscripciones: [
    "netflix", "spotify", "icloud", "disney", "hbo", "max", "prime video", "amazon prime",
    "youtube premium", "youtube", "chatgpt", "claude", "plan", "plan del celular", "celular",
    "entel", "movistar", "wom", "claro", "gimnasio", "gym", "smartfit", "suscripcion",
    "crunchyroll", "apple music", "game pass", "playstation plus", "mensualidad", "google one",
  ],
  salud: [
    "farmacia", "remedio", "remedios", "medicamento", "medicamentos", "cruz verde", "salcobrand",
    "ahumada", "doctor", "doctora", "medico", "dentista", "consulta", "examenes",
    "examen de sangre", "isapre", "fonasa", "kine", "kinesiologo", "psicologo", "psicologa",
    "optica", "vitaminas", "bono", "clinica", "urgencia", "paracetamol", "ibuprofeno",
  ],
  ocio: [
    "carrete", "copete", "copetes", "cerveza", "cervezas", "chela", "chelas", "piscola",
    "piscolas", "vino", "pisco", "ron", "bar", "pub", "disco", "entrada", "entradas", "cine",
    "concierto", "recital", "juego", "juegos", "steam", "videojuego", "salida", "bowling",
    "karaoke", "teatro", "museo", "estadio", "partido", "ticketmaster", "puntoticket", "trago",
    "tragos", "botilleria", "fiesta", "previa", "pichanga", "cancha", "pool", "flipper",
    "carretear", "vodka", "whisky", "terremoto",
  ],
  ropa: [
    "ropa", "polera", "poleras", "pantalon", "pantalones", "jeans", "zapatillas", "zapatos",
    "chaqueta", "poleron", "polerones", "calcetines", "zara", "h&m", "mochila", "gorro", "jockey",
    "accesorio", "accesorios", "camisa", "vestido", "falda", "short", "buzo", "parka", "cinturon",
    "lentes de sol", "aros", "collar", "reloj",
  ],
  hogar: [
    "hogar", "casa", "aseo", "detergente", "cloro", "confort", "papel higienico", "luz",
    "cuenta de la luz", "cuenta del agua", "cuenta de agua", "agua de la casa", "gas", "internet",
    "arriendo", "gastos comunes", "sodimac", "easy", "ikea", "homecenter", "ampolleta",
    "sabanas", "mueble", "muebles", "lavaloza", "shampoo", "jabon", "pasta de dientes",
    "toalla",
  ],
  otros: [],
};

const ENTRADAS_DICCIONARIO = Object.entries(DICCIONARIO).flatMap(([cat, frases]) =>
  frases.map((f) => ({ cat: cat as Categoria, partes: f.split(" ") }))
);

export function categorizar(texto: string): Categoria {
  const ps = clave(texto).split(/\s+/).filter(Boolean);
  let mejor: { cat: Categoria; largo: number; pos: number } | null = null;
  let hayDelivery = false;
  for (const { cat, partes } of ENTRADAS_DICCIONARIO) {
    for (let i = 0; i + partes.length <= ps.length; i++) {
      if (!partes.every((p, j) => ps[i + j] === p)) continue;
      if (cat === "delivery") hayDelivery = true;
      if (!mejor || partes.length > mejor.largo || (partes.length === mejor.largo && i < mejor.pos)) {
        mejor = { cat, largo: partes.length, pos: i };
      }
      break;
    }
  }
  // "sushi por rappi" es delivery aunque "sushi" sea comida. "uber" solo (sin
  // "eats") ya quedó como transporte porque "uber eats" es la frase más larga.
  if (hayDelivery && mejor?.cat !== "transporte") return "delivery";
  return mejor?.cat ?? "otros";
}

const tieneVerbo = (ts: Token[]) => {
  const k = clave(ts.map((x) => x.texto).join(" "));
  return contiene(k, VERBO_GASTO) || contiene(k, VERBO_INGRESO);
};

const VERBO_INGRESO = [
  "me llego", "me llegaron", "me cayo", "me cayeron", "recibi", "me pagaron", "me depositaron",
  "me transfirieron", "me dieron", "me regalaron", "me pasaron", "me abonaron", "gane", "vendi",
  "me devolvieron", "devolucion", "reembolso", "ingreso", "me entro", "me entraron", "cobre",
];
const VERBO_GASTO = ["gaste", "pague", "compre", "me cobraron", "me salio", "costo", "gastamos"];

const contiene = (texto: string, frases: string[]) => {
  const t = ` ${texto} `;
  return frases.some((f) => t.includes(` ${f} `));
};

function tipoIngreso(k: string): TipoIngreso | null {
  if (contiene(k, VERBO_GASTO)) return null;
  if (contiene(k, ["mesada"])) return "mesada";
  if (contiene(k, ["practica", "sueldo", "remuneracion"])) return "practica";
  if (contiene(k, VERBO_INGRESO)) return "extra";
  return null;
}

// ---------------------------------------------------------------------------

/** Convierte la frase en gastos e ingresos. */
export function interpretar(frase: string): Movimientos {
  const ts = convertirPalabras(separarPalabras(frase));
  const montos = buscarMontos(ts);
  const conUnidad = montos.some((m) =>
    !m.chico && (UNIDAD_MILES.has(ts[m.desde].k) || UNIDAD_MILES.has(ts[m.desde + 1]?.k ?? ""))
  );

  // 1. Tramos y sus montos. Un número chico (< 100, sin unidad) solo es monto si
  //    el tramo no tiene otro y la frase habla en lucas: "5 lucas en almuerzo y 2
  //    en café" → 2.000. En "2 completos por 3 lucas" el 2 es cantidad.
  const tramos = cortarTramos(ts, montos).map((t) => {
    const grandes = t.montos.filter((m) => !m.chico);
    if (grandes.length) return { ...t, montos: grandes };
    const chico = t.montos[0];
    return chico && conUnidad
      ? { ...t, montos: [{ ...chico, valor: chico.valor * 1000, chico: false }] }
      : { ...t, montos: [] };
  });

  // 2. Los tramos sin monto se pegan al siguiente que tenga ("sushi y café, 6
  //    lucas"; "me llegó la mesada, 150 lucas"); si no hay siguiente, al anterior.
  const unidos: Tramo[] = [];
  let pendiente: Token[] = [];
  for (const t of tramos) {
    if (t.montos.length === 0) {
      pendiente = pendiente.length ? [...pendiente, tok("y"), ...t.ts] : [...t.ts];
      continue;
    }
    // "me pagaron la práctica y gasté 5 lucas en almuerzo": el primer tramo no
    // trae monto y el segundo tiene su propio verbo, así que no se juntan.
    if (pendiente.length && tieneVerbo(t.ts)) pendiente = [];
    const corrimiento = pendiente.length;
    unidos.push({
      ts: [...pendiente, ...t.ts],
      montos: t.montos.map((m) => ({ ...m, desde: m.desde + corrimiento, hasta: m.hasta + corrimiento })),
    });
    pendiente = [];
  }
  if (pendiente.length && unidos.length) {
    const ultimo = unidos[unidos.length - 1];
    ultimo.ts = [...ultimo.ts, tok("y"), ...pendiente];
  }

  // 3. Cada monto con su descripción.
  const gastos: Gasto[] = [];
  const ingresos: Ingreso[] = [];
  for (const t of unidos) {
    const ms = t.montos;
    // Con varios montos en un tramo ("sushi 4500 café 2000"), a cada monto le
    // tocan las palabras de su lado: antes si la frase parte con palabras,
    // después si parte con un monto ("4500 sushi 2000 café").
    const montoPrimero = ms[0].desde === 0 ||
      t.ts.slice(0, ms[0].desde).every((x) => RELLENO.has(x.k));
    ms.forEach((m, n) => {
      let palabras: Token[];
      if (ms.length === 1) palabras = t.ts.filter((x, i) => i < m.desde || i >= m.hasta);
      else if (montoPrimero) palabras = t.ts.slice(m.hasta, ms[n + 1]?.desde ?? t.ts.length);
      else palabras = t.ts.slice(n === 0 ? 0 : ms[n - 1].hasta, m.desde);
      const texto = palabras.filter((x) => !x.usado && !VERBOS.has(x.k)).map((x) => x.texto);
      const k = clave(texto.join(" "));
      const tipo = tipoIngreso(clave(t.ts.map((x) => x.texto).join(" ")));
      const desc = limpiarBordes(texto).slice(0, 4).join(" ");

      if (tipo) {
        ingresos.push({
          monto: m.valor,
          tipo,
          descripcion: tipo === "mesada" ? "mesada" : tipo === "practica" ? "práctica" : desc || "ingreso extra",
        });
      } else if (!desc && gastos.length && /\b(otr[oa]s?|lo mismo)\b/.test(k)) {
        // "una piscola 5 lucas y otra 5 lucas": repite la anterior.
        const previo = gastos[gastos.length - 1];
        gastos.push({ ...previo, monto: m.valor });
      } else {
        const categoria = categorizar(k);
        gastos.push({ monto: m.valor, categoria, descripcion: desc || categoria });
      }
    });
  }

  return validarMovimientos({ gastos, ingresos });
}

// ---------------------------------------------------------------------------
// Validación final: ningún monto raro llega a la base.

function montoValido(x: unknown): x is number {
  return typeof x === "number" && Number.isInteger(x) && x > 0 && x <= MONTO_MAXIMO;
}

function limpiarDescripcion(x: unknown, respaldo: string): string {
  const s = typeof x === "string" ? x.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  return s || respaldo;
}

export function validarMovimientos(entrada: unknown): Movimientos {
  const obj = (entrada ?? {}) as Record<string, unknown>;
  const gastos: Gasto[] = [];
  const ingresos: Ingreso[] = [];

  for (const g of Array.isArray(obj.gastos) ? obj.gastos : []) {
    const { monto, categoria, descripcion } = (g ?? {}) as Record<string, unknown>;
    if (!montoValido(monto) || !CATEGORIAS.includes(categoria as Categoria)) continue;
    gastos.push({
      monto,
      categoria: categoria as Categoria,
      descripcion: limpiarDescripcion(descripcion, categoria as string),
    });
  }

  for (const i of Array.isArray(obj.ingresos) ? obj.ingresos : []) {
    const { monto, tipo, descripcion } = (i ?? {}) as Record<string, unknown>;
    if (!montoValido(monto) || !TIPOS_INGRESO.includes(tipo as TipoIngreso)) continue;
    ingresos.push({
      monto,
      tipo: tipo as TipoIngreso,
      descripcion: limpiarDescripcion(descripcion, tipo as string),
    });
  }

  return { gastos, ingresos };
}
