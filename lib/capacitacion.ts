// Horas de capacitación. Funciones puras: las usan el servidor (resumen del
// cliente), el panel y las pruebas.
//
//   · Libras: cada 5 libras (bolsas de 450 g) cuentan como 1 cuarterón.
//   · Base: 1 hora por cada 3 cuarterones, sumando todas las compras.
//   · Regalo: 1 hora más por cada 8 cuarterones comprados dentro de un
//     mismo mes calendario. Así 8 cuarterones en un mes dan 2 + 1 = 3 horas.

import type { Capacitacion, CompraInventario, HorasCapacitacion } from "./types";

/** Cuántos cuarterones hay que comprar por cada hora de capacitación. */
export const CUARTERONES_POR_HORA = 3;

/** Cuarterones en un mismo mes que dan 1 hora de regalo. */
export const CUARTERONES_MES_REGALO = 8;

/** Gramos del cuarterón (la presentación para cafeterías o negocios). */
export const GRAMOS_CUARTERON = 2500;

/** Libras que equivalen a un cuarterón para las horas. */
export const LIBRAS_POR_CUARTERON = 5;

/** Gramos de la libra (la bolsa normal). */
export const GRAMOS_LIBRA = 450;

/** Peso anterior del cuarterón: las compras viejas del inventario siguen contando. */
export const GRAMOS_CUARTERON_ANTERIOR = 2250;

/**
 * ¿Esta línea del inventario es de cuarterones? Por gramos si los trae
 * (2.500 g, o 2.250 g de antes); si no, por el texto del producto
 * ("cuarterón", "2.500 g", "2250g").
 */
export function esLineaCuarteron(gramos: number | null, texto: string): boolean {
  if (gramos !== null) return gramos === GRAMOS_CUARTERON || gramos === GRAMOS_CUARTERON_ANTERIOR;
  return /cuarter[oó]n|2[.,]?(250|500)\s*g/i.test(texto);
}

/**
 * ¿Esta línea del inventario es de libras (bolsa de 450 g)? Por gramos si
 * los trae; si no, por el texto ("libra", "450 g"). La bolsa pequeña no cuenta.
 */
export function esLineaLibra(gramos: number | null, texto: string): boolean {
  if (gramos !== null) return gramos === GRAMOS_LIBRA;
  return /\blibras?\b|\b450\s*g/i.test(texto);
}

/** Libras → cuarterones completos (5 libras = 1 cuarterón). */
const deLibras = (libras: number) => Math.floor(libras / LIBRAS_POR_CUARTERON);

/** "2026-11-18" → "2026-11". */
const mesDe = (fecha: string) => fecha.slice(0, 7);

export function calcularHoras(
  compras: CompraInventario[],
  capacitaciones: Capacitacion[],
  hoy: Date = new Date()
): HorasCapacitacion {
  // Cuarterones y libras, en total y por mes (las líneas sin fecha cuentan
  // para la base, no para el regalo). Las libras se suman y cada 5 hacen un
  // cuarterón: en el total, con todas las libras; en el mes, con las del mes.
  const porMes = new Map<string, { cuarterones: number; libras: number }>();
  let directos = 0;
  let libras = 0;
  for (const c of compras) {
    if (!c.esCuarteron && !c.esLibra) continue;
    const cantidad = Math.max(0, c.cantidad);
    if (c.esCuarteron) directos += cantidad;
    else libras += cantidad;
    if (c.fecha) {
      const m = porMes.get(mesDe(c.fecha)) ?? { cuarterones: 0, libras: 0 };
      if (c.esCuarteron) m.cuarterones += cantidad;
      else m.libras += cantidad;
      porMes.set(mesDe(c.fecha), m);
    }
  }
  const cuarteronesDeLibras = deLibras(libras);
  const cuarterones = directos + cuarteronesDeLibras;
  const equivalentes = (m: { cuarterones: number; libras: number }) => m.cuarterones + deLibras(m.libras);

  const regaloPorMes = [...porMes.entries()]
    .map(([mes, m]) => ({ mes, cuarterones: equivalentes(m), horas: Math.floor(equivalentes(m) / CUARTERONES_MES_REGALO) }))
    .filter((m) => m.horas > 0)
    .sort((a, b) => b.mes.localeCompare(a.mes));

  const base = Math.floor(cuarterones / CUARTERONES_POR_HORA);
  const regalo = regaloPorMes.reduce((s, m) => s + m.horas, 0);
  const ganadas = base + regalo;
  const usadas = Math.round(capacitaciones.reduce((s, c) => s + c.horas, 0) * 100) / 100;

  const mesActual = hoy.toISOString().slice(0, 7);
  const mesEnCurso = porMes.get(mesActual) ?? { cuarterones: 0, libras: 0 };
  const delMes = equivalentes(mesEnCurso);

  return {
    cuarterones,
    cuarteronesDeLibras,
    libras,
    librasHaciaCuarteron: libras % LIBRAS_POR_CUARTERON,
    base,
    regalo,
    ganadas,
    usadas,
    disponibles: Math.round((ganadas - usadas) * 100) / 100,
    faltanParaSiguiente: CUARTERONES_POR_HORA - (cuarterones % CUARTERONES_POR_HORA),
    mesActual: {
      mes: mesActual,
      cuarterones: delMes,
      libras: mesEnCurso.libras,
      faltanParaRegalo: CUARTERONES_MES_REGALO - (delMes % CUARTERONES_MES_REGALO),
    },
    regaloPorMes,
  };
}
