import { clp } from "./formato.ts";

interface ConMonto {
  descripcion: string;
  monto: number;
}

/** Un ingreso ya guardado: mes al que se imputó y cuánto pasar a ahorro. */
export interface IngresoGuardado extends ConMonto {
  mes: string; // "2027-01"
  a_ahorro: number;
}

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const nombreMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1] ?? mes;

const lista = (items: ConMonto[]) =>
  items.map((i) => `${i.descripcion} ${clp(i.monto)}`).join(", ");

function fraseRestante(restante: number): string {
  return restante >= 0
    ? `Te quedan ${clp(restante)} este mes.`
    : `Te pasaste por ${clp(-restante)} este mes.`;
}

/**
 * "Anotado: sushi $4.500, café $2.000. Te quedan $151.500 este mes."
 * Con ingresos: "Anotado ingreso: práctica $500.000, cuenta para enero.
 * Pasa $400.000 a ahorro. Te quedan $30.000 este mes."
 */
export function fraseAnotado(
  gastos: ConMonto[],
  ingresos: IngresoGuardado[],
  restante: number,
  mesActual: string,
): string {
  const partes: string[] = [];
  if (gastos.length) partes.push(`Anotado: ${lista(gastos)}.`);

  if (ingresos.length) {
    const items = ingresos.map((i) =>
      `${i.descripcion} ${clp(i.monto)}` +
      (i.mes !== mesActual ? `, cuenta para ${nombreMes(i.mes)}` : "")
    );
    partes.push(`${gastos.length ? "Ingreso" : "Anotado ingreso"}: ${items.join("; ")}.`);
    const ahorro = ingresos.reduce((s, i) => s + i.a_ahorro, 0);
    if (ahorro > 0) partes.push(`Pasa ${clp(ahorro)} a ahorro.`);
  }

  partes.push(fraseRestante(restante));
  return partes.join(" ");
}

/** "Borré: sushi $4.500, café $2.000. Te quedan $156.000 este mes." */
export function fraseDeshecho(gastos: ConMonto[], ingresos: ConMonto[], restante: number): string {
  return `Borré: ${lista([...gastos, ...ingresos])}. ${fraseRestante(restante)}`;
}
