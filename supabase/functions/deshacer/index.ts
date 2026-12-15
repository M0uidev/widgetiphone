// POST /deshacer
// Header: X-Secreto: <SECRETO_ATAJO>
// Borra el último dictado completo (todos sus gastos e ingresos).

import { secretosIguales } from "../_shared/auth.ts";
import { db } from "../_shared/db.ts";
import { fraseDeshecho } from "../_shared/frases.ts";
import { texto } from "../_shared/http.ts";
import { armarResumen, type DatosMes } from "../_shared/resumen.ts";

interface Borrado {
  descripcion: string;
  monto: number;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return texto(405, "Usa POST.");

  if (!(await secretosIguales(req.headers.get("x-secreto"), Deno.env.get("SECRETO_ATAJO")))) {
    return texto(401, "No autorizado.");
  }

  const { data, error } = await db().rpc("deshacer_ultimo");
  if (error) {
    console.error("deshacer: error", error);
    return texto(500, "No pude deshacer. Intenta de nuevo.");
  }
  if (!data) return texto(200, "No hay nada que deshacer.");

  const { gastos, ingresos, resumen } = data as {
    gastos: Borrado[];
    ingresos: Borrado[];
    resumen: DatosMes;
  };
  const { restante } = armarResumen(resumen, new Date());
  return texto(200, fraseDeshecho(gastos, ingresos, restante));
});
