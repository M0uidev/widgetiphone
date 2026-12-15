import { assertEquals } from "jsr:@std/assert@^1";
import { validarMovimientos } from "../supabase/functions/_shared/claude.ts";
import { clp, isoSantiago } from "../supabase/functions/_shared/formato.ts";
import { fraseAnotado, fraseDeshecho } from "../supabase/functions/_shared/frases.ts";
import { tokenDeRuta } from "../supabase/functions/_shared/http.ts";
import { secretosIguales } from "../supabase/functions/_shared/auth.ts";
import { armarResumen, type DatosMes } from "../supabase/functions/_shared/resumen.ts";

const base: DatosMes = {
  mes: "2026-12",
  dia: 14,
  dias_mes: 31,
  libre_mes: 200000,
  gastado_libre: 48500,
  hormiga: { total: 32000, veces: 14 },
  por_categoria: [{ categoria: "café", total: 12500, veces: 5 }],
  ultimos_14_dias: [{ fecha: "2026-12-01", total: 3500 }],
};

Deno.test("el ejemplo de la especificación", () => {
  const r = armarResumen(base, new Date("2026-12-15T00:00:00Z"));
  assertEquals(r.actualizado, "2026-12-14T21:00:00-03:00");
  assertEquals(r.restante, 151500);
  assertEquals(r.estado, "bien");
  assertEquals(r.ritmo_fin_mes, 107000);
  assertEquals(Object.keys(r), [
    "actualizado",
    "mes",
    "dia",
    "dias_mes",
    "libre_mes",
    "gastado_libre",
    "restante",
    "estado",
    "ritmo_fin_mes",
    "hormiga",
    "por_categoria",
    "ultimos_14_dias",
  ]);
});

Deno.test("estado rápido y pasado", () => {
  const ahora = new Date();
  // 200.000 * 14 / 31 = 90.322: gastar 90.323 ya es ir rápido
  assertEquals(armarResumen({ ...base, gastado_libre: 90323 }, ahora).estado, "rapido");
  assertEquals(armarResumen({ ...base, gastado_libre: 90322 }, ahora).estado, "bien");
  assertEquals(armarResumen({ ...base, gastado_libre: 200001 }, ahora).estado, "pasado");
  assertEquals(armarResumen({ ...base, gastado_libre: 200001 }, ahora).restante, -1);
});

Deno.test("mes sin gastos ni ingresos", () => {
  const r = armarResumen({
    ...base,
    dia: 1,
    libre_mes: 0,
    gastado_libre: 0,
    hormiga: { total: 0, veces: 0 },
    por_categoria: [],
  }, new Date());
  assertEquals([r.restante, r.estado, r.ritmo_fin_mes], [0, "bien", 0]);
  assertEquals(r.por_categoria, []);
});

Deno.test("offset de Santiago en verano e invierno", () => {
  assertEquals(isoSantiago(new Date("2026-07-15T16:00:00Z")), "2026-07-15T12:00:00-04:00");
  assertEquals(isoSantiago(new Date("2026-01-15T16:00:00Z")), "2026-01-15T13:00:00-03:00");
  // medianoche local se escribe 00, no 24
  assertEquals(isoSantiago(new Date("2026-12-15T03:00:00Z")), "2026-12-15T00:00:00-03:00");
});

Deno.test("formato CLP", () => {
  assertEquals(clp(4500), "$4.500");
  assertEquals(clp(151500), "$151.500");
  assertEquals(clp(1000000), "$1.000.000");
  assertEquals(clp(800), "$800");
  assertEquals(clp(-3000), "-$3.000");
});

Deno.test("frases para leer en voz alta", () => {
  const gastos = [{ descripcion: "sushi", monto: 4500 }, { descripcion: "café", monto: 2000 }];
  assertEquals(
    fraseAnotado(gastos, [], 151500, "2026-12"),
    "Anotado: sushi $4.500, café $2.000. Te quedan $151.500 este mes.",
  );
  assertEquals(
    fraseAnotado(
      [],
      [{ descripcion: "mesada", monto: 150000, mes: "2026-12", a_ahorro: 0 }],
      30000,
      "2026-12",
    ),
    "Anotado ingreso: mesada $150.000. Te quedan $30.000 este mes.",
  );
  assertEquals(
    fraseAnotado(
      [],
      [{ descripcion: "práctica", monto: 500000, mes: "2027-01", a_ahorro: 400000 }],
      12000,
      "2026-12",
    ),
    "Anotado ingreso: práctica $500.000, cuenta para enero. Pasa $400.000 a ahorro. " +
      "Te quedan $12.000 este mes.",
  );
  assertEquals(
    fraseAnotado(
      gastos.slice(0, 1),
      [{ descripcion: "pituto", monto: 20000, mes: "2026-12", a_ahorro: 16000 }],
      -2000,
      "2026-12",
    ),
    "Anotado: sushi $4.500. Ingreso: pituto $20.000. Pasa $16.000 a ahorro. " +
      "Te pasaste por $2.000 este mes.",
  );
  assertEquals(
    fraseDeshecho(gastos, [], 158000),
    "Borré: sushi $4.500, café $2.000. Te quedan $158.000 este mes.",
  );
});

Deno.test("token en la ruta", () => {
  assertEquals(tokenDeRuta("/resumen/abc"), "abc");
  assertEquals(tokenDeRuta("/functions/v1/resumen/abc/"), "abc");
  assertEquals(tokenDeRuta("/resumen"), null);
  assertEquals(tokenDeRuta("/resumen/abc/otra"), null);
});

Deno.test("comparación de secretos", async () => {
  assertEquals(await secretosIguales("a".repeat(40), "a".repeat(40)), true);
  assertEquals(await secretosIguales("a".repeat(40), "a".repeat(39)), false);
  assertEquals(await secretosIguales(null, "x"), false);
  assertEquals(await secretosIguales("", ""), false);
  assertEquals(await secretosIguales("x", undefined), false);
});

Deno.test("validación de lo que devuelve Claude", () => {
  const r = validarMovimientos({
    gastos: [
      { monto: 4500, categoria: "comida", descripcion: "  sushi  " },
      { monto: -10, categoria: "café", descripcion: "negativo" },
      { monto: 2000.5, categoria: "café", descripcion: "decimal" },
      { monto: 2000, categoria: "inventada", descripcion: "x" },
      { monto: 2000, categoria: "café", descripcion: "" },
    ],
    ingresos: [
      { monto: 150000, tipo: "mesada", descripcion: "mesada" },
      { monto: 150000, tipo: "sueldo", descripcion: "x" },
    ],
  });
  assertEquals(r.gastos, [
    { monto: 4500, categoria: "comida", descripcion: "sushi" },
    { monto: 2000, categoria: "café", descripcion: "café" },
  ]);
  assertEquals(r.ingresos, [{ monto: 150000, tipo: "mesada", descripcion: "mesada" }]);
  assertEquals(validarMovimientos(null), { gastos: [], ingresos: [] });
});
