const ZONA = "America/Santiago";

/** 4500 -> "$4.500"; -3000 -> "-$3.000". Sin Intl para no depender del locale. */
export function clp(monto: number): string {
  const entero = Math.round(Math.abs(monto));
  const conPuntos = String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${monto < 0 ? "-" : ""}$${conPuntos}`;
}

const formateador = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONA,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const dos = (n: number) => String(n).padStart(2, "0");

/**
 * Fecha y hora de Chile con su offset real: -03:00 en horario de verano y
 * -04:00 en invierno. Ej: "2026-12-14T21:00:00-03:00".
 */
export function isoSantiago(fecha: Date): string {
  const p: Record<string, string> = {};
  for (const parte of formateador.formatToParts(fecha)) p[parte.type] = parte.value;

  const localMs = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const utcMs = Math.floor(fecha.getTime() / 1000) * 1000;
  const offset = Math.round((localMs - utcMs) / 60000);
  const abs = Math.abs(offset);
  const signo = offset < 0 ? "-" : "+";

  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}` +
    `${signo}${dos(Math.floor(abs / 60))}:${dos(abs % 60)}`;
}
