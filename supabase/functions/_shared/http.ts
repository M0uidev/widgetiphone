const SIN_CACHE = { "Cache-Control": "no-store" };

/** Respuesta en texto plano: el Atajo la lee en voz alta tal cual. */
export function texto(status: number, mensaje: string): Response {
  return new Response(mensaje, {
    status,
    headers: { ...SIN_CACHE, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function json(status: number, cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...SIN_CACHE, "Content-Type": "application/json; charset=utf-8" },
  });
}

/**
 * Saca el token de una ruta como /resumen/<token> (o /functions/v1/resumen/<token>).
 * Acepta una barra final. Devuelve null si no hay token o sobra algo después.
 */
export function tokenDeRuta(pathname: string, funcion = "resumen"): string | null {
  const partes = pathname.split("/").filter(Boolean);
  const i = partes.lastIndexOf(funcion);
  if (i === -1 || partes.length !== i + 2) return null;
  try {
    return decodeURIComponent(partes[i + 1]);
  } catch {
    return null;
  }
}
