import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@^2.120.0";

/**
 * Clave con permisos de service role. Supabase la entrega en distintas
 * variables según la versión del proyecto: las claves nuevas (sb_secret_...)
 * en SUPABASE_SECRET_KEYS / SUPABASE_SECRET_KEY y la clásica en
 * SUPABASE_SERVICE_ROLE_KEY.
 */
function claveServicio(): string {
  const varias = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (varias) {
    try {
      const claves = JSON.parse(varias) as Record<string, unknown>;
      const clave = claves.default ?? Object.values(claves)[0];
      if (typeof clave === "string" && clave) return clave;
    } catch {
      // formato inesperado: probar las otras variables
    }
  }
  const clave = Deno.env.get("SUPABASE_SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!clave) throw new Error("Falta la clave de servicio de Supabase");
  return clave;
}

let cliente: SupabaseClient | undefined;

export function db(): SupabaseClient {
  if (!cliente) {
    const url = Deno.env.get("SUPABASE_URL");
    if (!url) throw new Error("Falta SUPABASE_URL");
    cliente = createClient(url, claveServicio(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cliente;
}
