// Horas de capacitación. Funciones puras: las usan el servidor (resumen del
// cliente), el panel, el pedido desde la cuenta y las pruebas.
//
//   · Todo se cuenta en gramos: cada compra suma cantidad × gramos de la
//     bolsa (220 g, 340 g, 450 g…). Cada 2.500 g son 1 cuarterón
//     (el cuarterón comprado cuenta 2.500 g, también los viejos de 2.250 g).
//   · Base: 1 hora por cada 7.500 g (3 cuarterones).
//   · Regalo: 1 hora más por cada 20.000 g (8 cuarterones) comprados dentro de
//     un mismo mes calendario.
//   · Ciclos: los gramos y las horas se acumulan desde la primera compra.
//     - Cuando las sesiones registradas usan todas las horas ganadas, el
//       ciclo se cierra (horas redimidas). Los gramos que aún no daban una
//       hora pasan al ciclo siguiente.
//     - Si pasan 6 meses desde el inicio del ciclo, todo se vence: horas no
//       redimidas y gramos acumulados. El ciclo nuevo empieza con la
//       siguiente compra.

import type { Capacitacion, CompraInventario, HorasCapacitacion, Pedido } from "./types";

/** Gramos del cuarterón (la presentación para cafeterías o negocios). */
export const GRAMOS_CUARTERON = 2500;

/** Cuántos cuarterones hay que acumular por cada hora de capacitación. */
export const CUARTERONES_POR_HORA = 3;

/** Gramos por hora de capacitación (3 cuarterones). */
export const GRAMOS_POR_HORA = GRAMOS_CUARTERON * CUARTERONES_POR_HORA;

/** Cuarterones en un mismo mes que dan 1 hora de regalo. */
export const CUARTERONES_MES_REGALO = 8;

/** Gramos en un mismo mes que dan 1 hora de regalo (8 cuarterones). */
export const GRAMOS_MES_REGALO = GRAMOS_CUARTERON * CUARTERONES_MES_REGALO;

/** Meses que dura un ciclo desde su primera compra. */
export const MESES_CICLO = 6;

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
 * los trae; si no, por el texto ("libra", "450 g").
 */
export function esLineaLibra(gramos: number | null, texto: string): boolean {
  if (gramos !== null) return gramos === GRAMOS_LIBRA;
  return /\blibras?\b|\b450\s*g/i.test(texto);
}

/** Gramos de una unidad de la línea: los que trae, o los que dice el producto. */
export function gramosPorUnidad(c: CompraInventario): number {
  if (c.esCuarteron) return GRAMOS_CUARTERON;
  if (c.gramos !== null && c.gramos > 0) return c.gramos;
  if (c.esLibra) return GRAMOS_LIBRA;
  const m = c.producto.match(/(\d{1,2}[.,]?\d{3}|\d{2,4})\s*g(?:r|rs)?\b/i);
  return m ? Number(m[1].replace(/[.,]/g, "")) : 0;
}

/** Gramos que suma la línea: cantidad × gramos por unidad. */
export const gramosDeCompra = (c: CompraInventario) => Math.max(0, c.cantidad) * gramosPorUnidad(c);

/**
 * Pedidos de la web ya pagados que el inventario todavía no pasó a ventas:
 * sus gramos cuentan desde que se pagan. Cuando pasan a ventas salen de aquí
 * y llegan como compras, así no se cuentan dos veces.
 *   · "pagado": aún no se entregó, así que no puede estar en ventas.
 *   · "entregado": solo si el inventario dice que no está en ventas.
 */
export function comprasDePedidosPagados(pedidos: Pedido[]): CompraInventario[] {
  return pedidos
    .filter((p) => p.origen !== "inventario")
    .filter((p) => p.estado === "pagado" || (p.estado === "entregado" && p.enVentas === false))
    .flatMap((p) =>
      p.items.map((l, i): CompraInventario => ({
        id: `${p.referencia}-${i + 1}`,
        fecha: p.creadoEn.slice(0, 10),
        producto: `${l.nombre} · ${l.pesoG.toLocaleString("es-CO")} g · pedido ${p.referencia}`,
        gramos: l.pesoG,
        cantidad: l.cantidad,
        totalCop: l.precioCop * l.cantidad,
        esCuarteron: l.presentacion === "negocio",
        esLibra: l.pesoG === GRAMOS_LIBRA,
      }))
    );
}

/** "2026-11-18" → "2026-11". */
const mesDe = (fecha: string) => fecha.slice(0, 7);

/** "2026-11-18" + 6 meses → "2027-05-18" (fin de mes si el día no existe). */
export function sumarMeses(fecha: string, meses: number): string {
  const [a, m, d] = fecha.slice(0, 10).split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

type Evento =
  | { tipo: "compra"; fecha: string; gramos: number }
  | { tipo: "sesion"; fecha: string; horas: number };

export function calcularHoras(
  compras: CompraInventario[],
  capacitaciones: Capacitacion[],
  hoy: Date = new Date()
): HorasCapacitacion {
  const hoyIso = hoy.toISOString().slice(0, 10);

  // Compras y sesiones en orden; el mismo día, primero las compras. Las
  // compras sin fecha van al principio.
  const eventos: Evento[] = [
    ...compras.map((c): Evento => ({ tipo: "compra", fecha: c.fecha, gramos: gramosDeCompra(c) })).filter((e) => e.tipo === "compra" && e.gramos > 0),
    ...capacitaciones.map((c): Evento => ({ tipo: "sesion", fecha: c.fecha, horas: Math.max(0, c.horas) })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tipo === b.tipo ? 0 : a.tipo === "compra" ? -1 : 1));

  // Estado del ciclo en curso.
  let inicio: string | null = null;
  let gramos = 0;
  let porMes = new Map<string, number>();
  let usadas = 0;
  let vencidas = 0;
  let redimidas = 0;

  const base = () => Math.floor(gramos / GRAMOS_POR_HORA);
  const regalo = () => [...porMes.values()].reduce((s, g) => s + Math.floor(g / GRAMOS_MES_REGALO), 0);
  const ganadas = () => base() + regalo();

  const vencerSiToca = (fecha: string) => {
    if (inicio && fecha && fecha >= sumarMeses(inicio, MESES_CICLO)) {
      vencidas += Math.max(0, ganadas() - usadas);
      inicio = null;
      gramos = 0;
      porMes = new Map();
      usadas = 0;
    }
  };

  for (const e of eventos) {
    vencerSiToca(e.fecha);
    if (e.tipo === "compra") {
      if (!inicio && e.fecha) inicio = e.fecha;
      gramos += e.gramos;
      if (e.fecha) porMes.set(mesDe(e.fecha), (porMes.get(mesDe(e.fecha)) ?? 0) + e.gramos);
    } else {
      usadas = redondear(usadas + e.horas);
      const g = ganadas();
      // Usó todas las horas ganadas: se cierra el ciclo y los gramos
      // sobrantes pasan al siguiente, que arranca ese día.
      if (g > 0 && usadas >= g) {
        redimidas += g;
        gramos -= base() * GRAMOS_POR_HORA;
        porMes = new Map();
        usadas = redondear(usadas - g);
        inicio = gramos > 0 ? e.fecha : null;
      }
    }
  }
  vencerSiToca(hoyIso);

  const mesActual = mesDe(hoyIso);
  const gramosMes = porMes.get(mesActual) ?? 0;
  const regaloPorMes = [...porMes.entries()]
    .map(([mes, g]) => ({ mes, gramos: g, horas: Math.floor(g / GRAMOS_MES_REGALO) }))
    .filter((m) => m.horas > 0)
    .sort((a, b) => b.mes.localeCompare(a.mes));
  const g = ganadas();

  return {
    gramos,
    cuarterones: Math.floor(gramos / GRAMOS_CUARTERON),
    gramosHaciaCuarteron: gramos % GRAMOS_CUARTERON,
    base: base(),
    regalo: regalo(),
    ganadas: g,
    usadas,
    disponibles: redondear(g - usadas),
    faltanParaSiguiente: GRAMOS_POR_HORA - (gramos % GRAMOS_POR_HORA),
    ciclo: { desde: inicio, vence: inicio ? sumarMeses(inicio, MESES_CICLO) : null },
    redimidas,
    vencidas,
    mesActual: {
      mes: mesActual,
      gramos: gramosMes,
      faltanParaRegalo: GRAMOS_MES_REGALO - (gramosMes % GRAMOS_MES_REGALO),
    },
    regaloPorMes,
  };
}
