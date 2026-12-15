// GET /resumen/<TOKEN_RESUMEN>
// Sin headers: el widget no puede mandar claves. Solo devuelve totales.

import { secretosIguales } from "../_shared/auth.ts";
import { db } from "../_shared/db.ts";
import { json, tokenDeRuta } from "../_shared/http.ts";
import { armarResumen, type DatosMes } from "../_shared/resumen.ts";

const LARGO_MINIMO_TOKEN = 32;

Deno.serve(async (req) => {
  if (req.method !== "GET") return json(405, { error: "usa GET" });

  const esperado = Deno.env.get("TOKEN_RESUMEN") ?? "";
  if (esperado.length < LARGO_MINIMO_TOKEN) {
    console.error(`resumen: TOKEN_RESUMEN debe tener al menos ${LARGO_MINIMO_TOKEN} caracteres`);
    return json(500, { error: "configuración incompleta" });
  }

  const token = tokenDeRuta(new URL(req.url).pathname);
  if (!(await secretosIguales(token, esperado))) {
    return json(404, { error: "no encontrado" });
  }

  const ahora = new Date();
  const { data, error } = await db().rpc("resumen_mes", { p_ahora: ahora.toISOString() });
  if (error || !data) {
    console.error("resumen: error", error);
    return json(500, { error: "no pude leer los datos" });
  }

  return json(200, armarResumen(data as DatosMes, ahora));
});
