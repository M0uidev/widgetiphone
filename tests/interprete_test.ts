import { assertEquals } from "jsr:@std/assert@^1";
import { categorizar, interpretar, leerCifra } from "../supabase/functions/_shared/interprete.ts";

// [frase, gastos esperados como "descripcion|categoria|monto", ingresos "descripcion|tipo|monto"]
type Caso = [string, string[], string[]?];

const CASOS: Caso[] = [
  // Montos y chilenismos
  ["gasté 4500 en sushi y 2 lucas en un café", ["sushi|comida|4500", "café|café|2000"]],
  ["almuerzo 5 lucas", ["almuerzo|comida|5000"]],
  ["cinco lucas en almuerzo y dos en un café", ["almuerzo|comida|5000", "café|café|2000"]],
  ["Gasté $4.500 en sushi", ["sushi|comida|4500"]],
  ["3 lucas en el metro y 800 en una micro", ["metro|transporte|3000", "micro|transporte|800"]],
  ["luca y media en un completo", ["completo|comida|1500"]],
  ["una luca y media en un completo", ["completo|comida|1500"]],
  ["2 lucas y media en papas fritas", ["papas fritas|snacks|2500"]],
  ["3 lucas 500 en la farmacia", ["farmacia|salud|3500"]],
  ["4 mil 500 en un sándwich", ["sándwich|comida|4500"]],
  ["4 mil quinientos en el almuerzo", ["almuerzo|comida|4500"]],
  ["cuatro mil quinientos pesos en el almuerzo", ["almuerzo|comida|4500"]],
  ["4,5 lucas en bencina", ["bencina|transporte|4500"]],
  ["5 gambas en un chicle", ["chicle|snacks|500"]],
  ["media luca en un dulce", ["dulce|snacks|500"]],
  ["medio palo en el arriendo", ["arriendo|hogar|500000"]],
  ["un palo en el arriendo", ["arriendo|hogar|1000000"]],
  ["1.200.000 en un computador", ["computador|otros|1200000"]],
  ["treinta y cinco lucas en zapatillas", ["zapatillas|ropa|35000"]],
  ["veinte lucas en el supermercado", ["supermercado|supermercado|20000"]],
  ["mil pesos en un café", ["café|café|1000"]],
  ["un café de mil", ["café|café|1000"]],
  ["10k en el cine", ["cine|ocio|10000"]],
  ["once lucas en el carrete", ["carrete|ocio|11000"]],
  ["la once 3 lucas", ["once|comida|3000"]],

  // Varias cosas en una frase
  ["sushi 4500 café 2000", ["sushi|comida|4500", "café|café|2000"]],
  ["4500 sushi 2000 café", ["sushi|comida|4500", "café|café|2000"]],
  ["almuerzo 5 lucas más un café 2", ["almuerzo|comida|5000", "café|café|2000"]],
  ["almuerzo 5 lucas, café 2 lucas, uber 4 lucas", [
    "almuerzo|comida|5000", "café|café|2000", "uber|transporte|4000",
  ]],
  ["sushi y café, 6 lucas", ["sushi y café|comida|6000"]],
  ["2 completos por 3 lucas", ["completos|comida|3000"]],

  // Categorías
  ["pedí sushi por rappi 12 lucas", ["sushi por rappi|delivery|12000"]],
  ["uber eats 9 lucas", ["uber eats|delivery|9000"]],
  ["uber a la u 5 lucas", ["uber a la u|transporte|5000"]],
  ["netflix 7 lucas", ["netflix|suscripciones|7000"]],
  ["unas chelas 8 lucas", ["chelas|ocio|8000"]],
  ["remedios en la cruz verde 12 lucas", ["remedios en la cruz|salud|12000"]],
  ["cuenta de la luz 25 lucas", ["cuenta de la luz|hogar|25000"]],
  ["un libro 15 lucas", ["libro|otros|15000"]],

  // Frases como las escribe el dictado
  ["Gasté 4500 en sushi y 2 lucas en un café.", ["sushi|comida|4500", "café|café|2000"]],
  ["Me salió 3500 el almuerzo", ["almuerzo|comida|3500"]],
  ["Pagué 12.990 de Spotify", ["spotify|suscripciones|12990"]],
  ["Cargué la bip con 5 lucas", ["bip|transporte|5000"]],
  ["Le pasé 10 lucas a mi hermano", ["hermano|otros|10000"]],
  ["Me cobraron 8 lucas del gimnasio", ["gimnasio|suscripciones|8000"]],
  ["Una piscola 5 lucas y otra 5 lucas", ["piscola|ocio|5000", "piscola|ocio|5000"]],
  ["Gasté tres mil en el kiosko", ["kiosko|snacks|3000"]],
  ["4 lucas", ["otros|otros|4000"]],

  // Ingresos
  ["me llegó la mesada, 150 lucas", [], ["mesada|mesada|150000"]],
  ["me pagaron la práctica, 380 lucas", [], ["práctica|practica|380000"]],
  ["me transfirieron 20 lucas por un pituto", [], ["pituto|extra|20000"]],
  ["vendí unas zapatillas en 20 lucas", [], ["zapatillas|extra|20000"]],
  ["me llegó la devolución de impuestos, 45 lucas", [], ["devolución de impuestos|extra|45000"]],
  ["me pagaron la práctica y gasté 5 lucas en almuerzo", ["almuerzo|comida|5000"]],
  ["me llegó la mesada 150 lucas y gasté 4 lucas en sushi", ["sushi|comida|4000"], [
    "mesada|mesada|150000",
  ]],

  // Sin montos
  ["hola, cómo estás", []],
  ["un café", []],
  ["", []],
];

for (const [frase, gastos, ingresos = []] of CASOS) {
  Deno.test(`interpretar: "${frase}"`, () => {
    const r = interpretar(frase);
    assertEquals(r.gastos.map((g) => `${g.descripcion}|${g.categoria}|${g.monto}`), gastos);
    assertEquals(r.ingresos.map((i) => `${i.descripcion}|${i.tipo}|${i.monto}`), ingresos);
  });
}

Deno.test("cifras", () => {
  assertEquals(leerCifra("4500"), 4500);
  assertEquals(leerCifra("4.500"), 4500);
  assertEquals(leerCifra("1.000.000"), 1_000_000);
  assertEquals(leerCifra("4,5"), 4.5);
  assertEquals(leerCifra("abc"), null);
});

Deno.test("categorías", () => {
  assertEquals(categorizar("café con leche"), "café");
  assertEquals(categorizar("super 8"), "snacks");
  assertEquals(categorizar("supermercado"), "supermercado");
  assertEquals(categorizar("algo raro"), "otros");
});

Deno.test("montos absurdos no pasan", () => {
  assertEquals(interpretar("999999999999 en algo").gastos, []);
});
