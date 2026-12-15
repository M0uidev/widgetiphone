import Anthropic from "npm:@anthropic-ai/sdk@^1.20.0";
import { type Categoria, CATEGORIAS, type TipoIngreso, TIPOS_INGRESO } from "./categorias.ts";

const MODELO = "claude-haiku-5-5";
const HERRAMIENTA = "anotar_movimientos";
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

const SISTEMA = `Anotas gastos e ingresos para una app de finanzas personales en Chile.
Recibes una frase dictada o escrita y la conviertes en movimientos llamando a la herramienta ${HERRAMIENTA} una sola vez.

MONTOS: pesos chilenos (CLP), enteros.
- "luca" = 1.000. "lucas" son miles: "2 lucas" = 2.000, "15 lucas" = 15.000.
- "luca y media" = 1.500, "2 lucas y media" = 2.500, "3 lucas 500" = 3.500.
- "gamba" = 100: "5 gambas" = 500.
- "palo" = 1.000.000: "medio palo" = 500.000.
- "4500", "4.500", "4 mil 500" y "4,5 mil" son 4.500. En Chile el punto separa miles; no es decimal.
- Nunca inventes un monto. Si algo no trae monto claro, déjalo fuera.

GASTOS: un elemento por cada cosa pagada.
Categorías:
- comida: almuerzo, sushi, completo, restaurante, comida al paso (no a domicilio)
- café: café, cafetería, té en un local
- snacks: dulces, bebida, galletas, papas fritas, kiosko
- delivery: pedidos por app o a domicilio (Rappi, Uber Eats, PedidosYa)
- transporte: micro, metro, Bip, Uber, Didi, taxi, colectivo, bencina, estacionamiento
- supermercado: supermercado, Líder, Jumbo, Unimarc, Tottus, feria, almacén
- suscripciones: Netflix, Spotify, iCloud, plan de celular, gimnasio, apps
- salud: farmacia, remedios, médico, dentista, exámenes
- ocio: carrete, copete, cine, conciertos, juegos, salidas
- ropa: ropa, zapatillas, accesorios
- hogar: cosas para la casa, aseo, cuentas de luz, agua, gas o internet
- otros: lo que no calce en ninguna
descripcion: 1 a 4 palabras en minúscula, como lo diría la persona ("sushi", "café", "uber a la u").

INGRESOS: cuando la persona dice que recibió plata.
- mesada: la mesada.
- practica: sueldo o pago de la práctica.
- extra: cualquier otra plata que llega (pitutos, regalos, ventas, devoluciones, transferencias).

Si la frase no trae ningún monto, llama la herramienta con las dos listas vacías.`;

const esquemaHerramienta: Anthropic.Tool = {
  name: HERRAMIENTA,
  description: "Registra los gastos y los ingresos que aparecen en la frase del usuario.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["gastos", "ingresos"],
    properties: {
      gastos: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["monto", "categoria", "descripcion"],
          properties: {
            monto: { type: "integer", description: "Monto en CLP, entero." },
            categoria: { type: "string", enum: [...CATEGORIAS] },
            descripcion: { type: "string", description: "1 a 4 palabras en minúscula." },
          },
        },
      },
      ingresos: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["monto", "tipo", "descripcion"],
          properties: {
            monto: { type: "integer", description: "Monto en CLP, entero." },
            tipo: { type: "string", enum: [...TIPOS_INGRESO] },
            descripcion: { type: "string", description: "1 a 4 palabras en minúscula." },
          },
        },
      },
    },
  },
};

export class ErrorInterpretacion extends Error {}

function montoValido(x: unknown): x is number {
  return typeof x === "number" && Number.isInteger(x) && x > 0 && x <= MONTO_MAXIMO;
}

function limpiarDescripcion(x: unknown, respaldo: string): string {
  const s = typeof x === "string" ? x.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  return s || respaldo;
}

/**
 * Revisa lo que devolvió Claude. Descarta elementos con datos inválidos en vez
 * de confiar en el esquema: un monto inventado o negativo nunca llega a la base.
 */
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

let cliente: Anthropic | undefined;

/** Convierte la frase en gastos e ingresos con Claude (tool use). */
export async function interpretar(frase: string): Promise<Movimientos> {
  // Solo ANTHROPIC_API_KEY (sin otras credenciales del entorno). El Atajo espera
  // la respuesta, así que se corta mucho antes de los 10 minutos del SDK.
  cliente ??= new Anthropic({
    apiKey: Deno.env.get("ANTHROPIC_API_KEY"),
    authToken: null,
    timeout: 20_000,
    maxRetries: 1,
  });

  const respuesta = await cliente.messages.create({
    model: MODELO,
    max_tokens: 2048,
    output_config: { effort: "low" },
    system: SISTEMA,
    tools: [esquemaHerramienta],
    tool_choice: { type: "tool", name: HERRAMIENTA },
    messages: [{ role: "user", content: frase }],
  });

  if (respuesta.stop_reason === "refusal") {
    throw new ErrorInterpretacion("Claude rechazó la solicitud");
  }
  if (respuesta.stop_reason === "max_tokens") {
    throw new ErrorInterpretacion("La respuesta de Claude quedó cortada");
  }

  const llamada = respuesta.content.find(
    (b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === HERRAMIENTA,
  );
  if (!llamada) throw new ErrorInterpretacion("Claude no llamó la herramienta");

  return validarMovimientos(llamada.input);
}
