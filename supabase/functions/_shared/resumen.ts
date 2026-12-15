import { isoSantiago } from "./formato.ts";

/** Lo que devuelve la función SQL resumen_mes(). */
export interface DatosMes {
  mes: string;
  dia: number;
  dias_mes: number;
  libre_mes: number;
  gastado_libre: number;
  hormiga: { total: number; veces: number };
  por_categoria: { categoria: string; total: number; veces: number }[];
  ultimos_14_dias: { fecha: string; total: number }[];
}

export type Estado = "bien" | "rapido" | "pasado";

/** Lo que lee el widget. Solo totales. */
export interface Resumen {
  actualizado: string;
  mes: string;
  dia: number;
  dias_mes: number;
  libre_mes: number;
  gastado_libre: number;
  restante: number;
  estado: Estado;
  ritmo_fin_mes: number;
  hormiga: { total: number; veces: number };
  por_categoria: { categoria: string; total: number; veces: number }[];
  ultimos_14_dias: { fecha: string; total: number }[];
}

export function calcularEstado(
  d: Pick<DatosMes, "dia" | "dias_mes" | "libre_mes" | "gastado_libre">,
): Estado {
  if (d.libre_mes - d.gastado_libre < 0) return "pasado";
  if (d.gastado_libre > (d.libre_mes * d.dia) / d.dias_mes) return "rapido";
  return "bien";
}

/** Proyección del gasto a fin de mes al ritmo actual, redondeada a miles. */
export function ritmoFinMes(d: Pick<DatosMes, "dia" | "dias_mes" | "gastado_libre">): number {
  if (d.dia <= 0) return 0;
  return Math.round(((d.gastado_libre / d.dia) * d.dias_mes) / 1000) * 1000;
}

export function armarResumen(d: DatosMes, ahora: Date): Resumen {
  const base = {
    dia: Number(d.dia),
    dias_mes: Number(d.dias_mes),
    libre_mes: Number(d.libre_mes),
    gastado_libre: Number(d.gastado_libre),
  };
  return {
    actualizado: isoSantiago(ahora),
    mes: d.mes,
    dia: base.dia,
    dias_mes: base.dias_mes,
    libre_mes: base.libre_mes,
    gastado_libre: base.gastado_libre,
    restante: base.libre_mes - base.gastado_libre,
    estado: calcularEstado(base),
    ritmo_fin_mes: ritmoFinMes(base),
    hormiga: { total: Number(d.hormiga.total), veces: Number(d.hormiga.veces) },
    por_categoria: (d.por_categoria ?? []).map((c) => ({
      categoria: c.categoria,
      total: Number(c.total),
      veces: Number(c.veces),
    })),
    ultimos_14_dias: (d.ultimos_14_dias ?? []).map((x) => ({
      fecha: x.fecha,
      total: Number(x.total),
    })),
  };
}
