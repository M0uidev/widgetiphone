const codificador = new TextEncoder();

async function huella(valor: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", codificador.encode(valor)));
}

/**
 * Compara dos secretos sin filtrar por tiempo cuántos caracteres coinciden.
 * Devuelve false si el esperado no está configurado.
 */
export async function secretosIguales(
  recibido: string | null | undefined,
  esperado: string | null | undefined,
): Promise<boolean> {
  if (!esperado || !recibido) return false;
  const [a, b] = await Promise.all([huella(recibido), huella(esperado)]);
  let diferencia = 0;
  for (let i = 0; i < a.length; i++) diferencia |= a[i] ^ b[i];
  return diferencia === 0;
}
