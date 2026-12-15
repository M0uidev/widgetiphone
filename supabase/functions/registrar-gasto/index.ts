// POST /registrar-gasto
// Header: X-Secreto: <SECRETO_ATAJO>
// Body:   {"texto": "gasté 4500 en sushi y 2 lucas en un café"}
// Responde texto plano para que el Atajo lo lea en voz alta.

import { secretosIguales } from "../_shared/auth.ts";
import { interpretar } from "../_shared/claude.ts";
import { db } from "../_shared/db.ts";
import { fraseAnotado, type IngresoGuardado } from "../_shared/frases.ts";
import { texto } from "../_shared/http.ts";
import { armarResumen, type DatosMes } from "../_shared/resumen.ts";

const LARGO_MAXIMO = 1000;

Deno.serve(async (req) => {
  if (req.method !== "POST") return texto(405, "Usa POST.");

  if (!(await secretosIguales(req.headers.get("x-secreto"), Deno.env.get("SECRETO_ATAJO")))) {
    return texto(401, "No autorizado.");
  }

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return texto(400, "Envía un JSON con el campo texto.");
  }
  const frase = typeof (cuerpo as { texto?: unknown })?.texto === "string"
    ? (cuerpo as { texto: string }).texto.trim()
    : "";
  if (!frase) return texto(400, "No escuché nada. Intenta de nuevo.");
  if (frase.length > LARGO_MAXIMO) return texto(400, "Es muy largo. Dímelo en partes.");

  let movimientos;
  try {
    movimientos = await interpretar(frase);
  } catch (e) {
    console.error("registrar-gasto: error al interpretar", e);
    return texto(502, "No pude entenderlo ahora. Intenta de nuevo en un rato.");
  }

  const { gastos, ingresos } = movimientos;
  if (gastos.length === 0 && ingresos.length === 0) {
    return texto(422, "No entendí el monto. Repítelo, por ejemplo: cinco lucas en almuerzo.");
  }

  const { data, error } = await db().rpc("registrar_lote", {
    p_texto: frase,
    p_gastos: gastos,
    p_ingresos: ingresos,
  });
  if (error || !data) {
    console.error("registrar-gasto: error al guardar", error);
    return texto(500, "No pude guardarlo. Intenta de nuevo.");
  }

  const guardado = data as { ingresos: IngresoGuardado[]; resumen: DatosMes };
  const resumen = armarResumen(guardado.resumen, new Date());
  return texto(200, fraseAnotado(gastos, guardado.ingresos, resumen.restante, resumen.mes));
});
