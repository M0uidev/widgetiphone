import { clp } from "./formato.ts";

interface ConMonto {
  descripcion: string;
  monto: number;
}

const lista = (items: ConMonto[]) =>
  items.map((i) => `${i.descripcion} ${clp(i.monto)}`).join(", ");

function fraseRestante(restante: number): string {
  return restante >= 0
    ? `Te quedan ${clp(restante)} este mes.`
    : `Te pasaste por ${clp(-restante)} este mes.`;
}

/** "Anotado: sushi $4.500, café $2.000. Te quedan $151.500 este mes." */
export function fraseAnotado(gastos: ConMonto[], ingresos: ConMonto[], restante: number): string {
  const partes: string[] = [];
  if (gastos.length) partes.push(`Anotado: ${lista(gastos)}.`);
  if (ingresos.length) {
    partes.push(`${gastos.length ? "Ingreso" : "Anotado ingreso"}: ${lista(ingresos)}.`);
  }
  partes.push(fraseRestante(restante));
  return partes.join(" ");
}

/** "Borré: sushi $4.500, café $2.000. Te quedan $156.000 este mes." */
export function fraseDeshecho(gastos: ConMonto[], ingresos: ConMonto[], restante: number): string {
  return `Borré: ${lista([...gastos, ...ingresos])}. ${fraseRestante(restante)}`;
}
