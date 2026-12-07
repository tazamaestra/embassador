import { describe, expect, it } from "vitest";
import { calcularHoras, comprasDePedidosPagados, esLineaCuarteron, esLineaLibra } from "./capacitacion";
import { DatoInvalido, generarClave, normalizarDocumento, validarCapacitacion, validarCliente } from "./clientes";
import { armarLineas, PedidoInvalido, totalDe, validarContacto, validarEntrega } from "./pedidos";
import { aPedidoWeb, comprasSimuladas, normalizar } from "./servidor/inventario";
import { aPedidoInventario } from "./servidor/pedidos";
import { products } from "./content";
import type { Capacitacion, CompraInventario, Pedido } from "./types";

const compra = (cantidad: number, esCuarteron = true, fecha = "2026-10-01"): CompraInventario => ({
  id: String(Math.random()), fecha, producto: "x", gramos: esCuarteron ? 2500 : 340,
  cantidad, totalCop: null, esCuarteron, esLibra: false,
});
const libras = (cantidad: number, fecha = "2026-10-01"): CompraInventario => ({
  id: String(Math.random()), fecha, producto: "x", gramos: 450, cantidad, totalCop: null, esCuarteron: false, esLibra: true,
});
const HOY = new Date("2026-11-18T12:00:00Z");
const cap = (horas: number): Capacitacion => ({ id: "c", clienteId: "x", fecha: "2026-10-02", horas, tema: "t", notas: "" });

describe("horas de capacitación", () => {
  const bolsa = (cantidad: number, gramos: number, fecha = "2026-10-01"): CompraInventario => ({
    id: String(Math.random()), fecha, producto: "x", gramos, cantidad, totalCop: null, esCuarteron: false, esLibra: gramos === 450,
  });
  const sesion = (horas: number, fecha: string): Capacitacion => ({ id: fecha, clienteId: "x", fecha, horas, tema: "t", notas: "" });

  it("cada 7.500 g (3 cuarterones) dan 1 hora, sin decimales", () => {
    expect(calcularHoras([compra(2)], [], HOY).ganadas).toBe(0);
    expect(calcularHoras([compra(3)], [], HOY).ganadas).toBe(1);
    expect(calcularHoras([compra(5, true, "2026-09-01"), compra(3)], [], HOY).ganadas).toBe(2);
  });

  it("todas las presentaciones suman sus gramos", () => {
    // 3 bolsas de 340 g = 1.020 g
    expect(calcularHoras([bolsa(3, 340)], [], HOY)).toMatchObject({ gramos: 1020, cuarterones: 0, gramosHaciaCuarteron: 1020 });
    // 4 de 450 + 2 de 220 + 1 de 340 = 2.580 g → 1 cuarterón y 80 g
    const h = calcularHoras([bolsa(4, 450), bolsa(2, 220), bolsa(1, 340)], [], HOY);
    expect(h).toMatchObject({ gramos: 2580, cuarterones: 1, gramosHaciaCuarteron: 80, ganadas: 0, faltanParaSiguiente: 4920 });
  });

  it("el cuarterón viejo de 2.250 g cuenta como uno de 2.500 g", () => {
    const viejo: CompraInventario = { ...compra(3), gramos: 2250 };
    expect(calcularHoras([viejo], [], HOY)).toMatchObject({ gramos: 7500, ganadas: 1 });
  });

  it("resta las horas usadas y dice cuánto falta para la siguiente", () => {
    const h = calcularHoras([compra(7)], [cap(1.5)], HOY);
    expect(h).toMatchObject({ cuarterones: 7, base: 2, regalo: 0, ganadas: 2, usadas: 1.5, disponibles: 0.5, faltanParaSiguiente: 5000 });
  });

  it("al usar todas las horas se cierra el ciclo y los gramos sobrantes pasan al siguiente", () => {
    // 9.000 g = 1 hora + 1.500 g; redime la hora el 2026-10-05
    const h = calcularHoras([bolsa(20, 450, "2026-10-01")], [sesion(1, "2026-10-05")], HOY);
    expect(h).toMatchObject({ gramos: 1500, ganadas: 0, usadas: 0, disponibles: 0, redimidas: 1 });
    expect(h.ciclo).toEqual({ desde: "2026-10-05", vence: "2027-04-05" });
  });

  it("a los 6 meses de la primera compra se vence todo", () => {
    const hoy = new Date("2027-03-15T12:00:00Z");
    const h = calcularHoras([compra(4, true, "2026-09-10")], [], hoy);
    expect(h).toMatchObject({ gramos: 0, ganadas: 0, disponibles: 0, vencidas: 1 });
    expect(h.ciclo).toEqual({ desde: null, vence: null });
    // La compra siguiente abre un ciclo nuevo.
    const h2 = calcularHoras([compra(4, true, "2026-09-10"), compra(3, true, "2027-03-12")], [], hoy);
    expect(h2).toMatchObject({ gramos: 7500, ganadas: 1, vencidas: 1 });
    expect(h2.ciclo.desde).toBe("2027-03-12");
  });

  it("8 cuarterones (20.000 g) en un mismo mes dan 1 hora de regalo: 2 + 1 = 3", () => {
    const h = calcularHoras([compra(5, true, "2026-09-03"), compra(3, true, "2026-09-25")], [], HOY);
    expect(h).toMatchObject({ cuarterones: 8, base: 2, regalo: 1, ganadas: 3 });
    expect(h.regaloPorMes).toEqual([{ mes: "2026-09", gramos: 20000, horas: 1 }]);
  });

  it("8 cuarterones repartidos en dos meses no dan regalo", () => {
    const h = calcularHoras([compra(5, true, "2026-09-30"), compra(3, true, "2026-10-01")], [], HOY);
    expect(h).toMatchObject({ base: 2, regalo: 0, ganadas: 2 });
  });

  it("16 en un mes dan 2 horas de regalo", () => {
    expect(calcularHoras([compra(16, true, "2026-08-10")], [], HOY)).toMatchObject({ base: 5, regalo: 2, ganadas: 7 });
  });

  it("cuenta cuánto lleva el mes en curso hacia el regalo", () => {
    const h = calcularHoras([compra(3, true, "2026-11-02"), bolsa(5, 450, "2026-11-15"), compra(9, true, "2026-10-01")], [], HOY);
    expect(h.mesActual).toEqual({ mes: "2026-11", gramos: 9750, faltanParaRegalo: 10250 });
  });

  it("los pedidos pagados que aún no están en ventas suman sus gramos", () => {
    const pedido = (estado: Pedido["estado"], extra: Partial<Pedido> = {}): Pedido => ({
      id: "p", creadoEn: "2026-12-07T15:00:00Z", clienteId: "x", email: "", nombre: "", telefono: "", linea: "", ciudad: "",
      departamento: "", notas: "", totalCop: 90000, estado, referencia: "P-000013", origen: "cuenta",
      items: [
        { cafe: "la-esperanza", nombre: "Casa Roja", presentacion: "mediana", pesoG: 340, cantidad: 2, precioCop: 30000, molienda: "grano" },
        { cafe: "la-esperanza", nombre: "Casa Roja", presentacion: "mediana", pesoG: 340, cantidad: 1, precioCop: 30000, molienda: "molido" },
      ],
      ...extra,
    });
    const hoy = new Date("2026-12-08T12:00:00Z");
    expect(calcularHoras(comprasDePedidosPagados([pedido("pagado")]), [], hoy).gramos).toBe(1020);
    // Sin pagar, o ya pasado a ventas (llega como compra), no se cuenta aquí.
    expect(comprasDePedidosPagados([pedido("pendiente"), pedido("confirmado")])).toEqual([]);
    expect(comprasDePedidosPagados([pedido("entregado")])).toEqual([]);
    expect(comprasDePedidosPagados([pedido("entregado", { enVentas: true })])).toEqual([]);
    expect(comprasDePedidosPagados([pedido("entregado", { enVentas: false })])).toHaveLength(2);
  });

  it("reconoce el cuarterón por gramos o por el texto", () => {
    expect(esLineaCuarteron(2500, "")).toBe(true);
    expect(esLineaCuarteron(2250, "")).toBe(true); // peso anterior
    expect(esLineaCuarteron(340, "cuarterón")).toBe(false);
    expect(esLineaCuarteron(null, "Chambrana Cuarterón")).toBe(true);
    expect(esLineaCuarteron(null, "Casa Roja 2.500 g")).toBe(true);
    expect(esLineaCuarteron(null, "Casa Roja 2.250 g")).toBe(true);
    expect(esLineaCuarteron(null, "Casa Roja 340 g")).toBe(false);
  });

  it("reconoce la libra (450 g) pero no la bolsa pequeña", () => {
    expect(esLineaLibra(450, "")).toBe(true);
    expect(esLineaLibra(220, "")).toBe(false);
    expect(esLineaLibra(null, "Chambrana libra")).toBe(true);
    expect(esLineaLibra(null, "Casa Roja 450 g")).toBe(true);
    expect(esLineaLibra(null, "Casa Roja 220 g")).toBe(false);
  });
});

describe("compras simuladas", () => {
  it("el mismo NIT da siempre las mismas compras, y otro NIT otras", () => {
    const a = comprasSimuladas("900123456", HOY);
    expect(comprasSimuladas("900123456", HOY)).toEqual(a);
    expect(comprasSimuladas("123456789", HOY)).not.toEqual(a);
  });

  it("trae un mes con hora de regalo y no inventa fechas futuras", () => {
    for (const nit of ["900123456", "1088123", "800555222-1"]) {
      const compras = comprasSimuladas(nit, HOY);
      expect(calcularHoras(compras, [], HOY).regalo).toBeGreaterThanOrEqual(1);
      expect(compras.every((c) => c.fecha <= "2026-11-18")).toBe(true);
    }
  });
});

describe("compras del inventario", () => {
  it("acepta nombres de campo distintos", () => {
    const c = normalizar({ codigo: "F-1", date: "2026-09-01", descripcion: "Chambrana", peso_g: "2250", qty: "2", valor: "300.000" }, 0);
    expect(c).toMatchObject({ id: "F-1", fecha: "2026-09-01", gramos: 2250, cantidad: 2, totalCop: 300000, esCuarteron: true });
  });

  it("lee montos en formato colombiano y en inglés", () => {
    expect(normalizar({ total: "$1.250.000" }, 0).totalCop).toBe(1250000);
    expect(normalizar({ total: "1,250,000.50" }, 0).totalCop).toBe(1250000.5);
    expect(normalizar({ total: 45000 }, 0).totalCop).toBe(45000);
    expect(normalizar({ total: "12,5" }, 0).totalCop).toBe(12.5);
  });
});

describe("clientes", () => {
  it("normaliza el NIT o la cédula", () => {
    expect(normalizarDocumento(" 900.123.456-7 ")).toBe("900123456-7");
  });

  it("exige correo, nombre y documento al crear", () => {
    expect(() => validarCliente({ nombre: "Ana", documento: "123456" })).toThrow(DatoInvalido);
    const d = validarCliente({ email: "ANA@Cafe.co", nombre: " Ana ", documento: "1.234.567" });
    expect(d).toMatchObject({ email: "ana@cafe.co", nombre: "Ana", documento: "1234567" });
  });

  it("al editar solo valida lo que llega", () => {
    expect(validarCliente({ telefono: "300" }, true)).toEqual({ telefono: "300" });
  });

  it("valida las capacitaciones: fecha, horas de media en media, tema", () => {
    expect(validarCapacitacion({ fecha: "2026-11-18", horas: 1.5, tema: "Molienda" }).horas).toBe(1.5);
    for (const horas of [0, 0.3, 13, "x"]) {
      expect(() => validarCapacitacion({ fecha: "2026-11-18", horas, tema: "x" })).toThrow(DatoInvalido);
    }
    expect(() => validarCapacitacion({ fecha: "ayer", horas: 1, tema: "x" })).toThrow(DatoInvalido);
  });

  it("genera claves de 12 caracteres", () => {
    expect(generarClave()).toMatch(/^[A-Za-z2-9]{12}$/);
  });
});

describe("pedidos", () => {
  const [cafe] = products;

  it("pone el precio del catálogo y suma la misma presentación", () => {
    const l = armarLineas(
      [{ cafe: cafe.id, presentacion: "bolsa", cantidad: 1, precioCop: 1 }, { cafe: cafe.id, cantidad: 2 }],
      products
    );
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ cantidad: 3, precioCop: cafe.precioCop });
    expect(totalDe(l)).toBe(cafe.precioCop * 3);
  });

  it("rechaza cafés, presentaciones o cantidades raras", () => {
    expect(() => armarLineas([], products)).toThrow(PedidoInvalido);
    expect(() => armarLineas([{ cafe: "nope", cantidad: 1 }], products)).toThrow(PedidoInvalido);
    expect(() => armarLineas([{ cafe: cafe.id, presentacion: "kilo", cantidad: 1 }], products)).toThrow(PedidoInvalido);
    expect(() => armarLineas([{ cafe: cafe.id, cantidad: 0 }], products)).toThrow(PedidoInvalido);
  });

  it("un pedido desde la cuenta solo pide la entrega", () => {
    expect(validarEntrega({ linea: "Cra 1 #2-3", ciudad: "Pereira", departamento: "Risaralda" })).toEqual({
      linea: "Cra 1 #2-3", ciudad: "Pereira", departamento: "Risaralda", notas: "",
    });
    expect(() => validarEntrega({ ciudad: "Pereira", departamento: "Risaralda" })).toThrow(PedidoInvalido);
  });

  it("exige los datos de envío", () => {
    const ok = { nombre: "Ana", email: "a@b.co", telefono: "3001234567", linea: "Cra 1", ciudad: "Pereira", departamento: "Risaralda" };
    expect(validarContacto(ok).notas).toBe("");
    expect(() => validarContacto({ ...ok, email: "x" })).toThrow(PedidoInvalido);
    expect(() => validarContacto({ ...ok, linea: "" })).toThrow(PedidoInvalido);
  });
});

describe("contrato con el inventario", () => {
  const cliente = {
    id: "u1", email: "ana@cafe.co", nombre: "Ana", telefono: "300", negocio: "Café", documento: "900123456-7", inventarioId: null,
    ciudad: "Pereira", notas: "", activo: true, creadoEn: "",
  };
  const base = {
    referencia: "PED-ABC123", origen: "cuenta" as const, cliente,
    contacto: { nombre: "Ana · Café", email: "ana@cafe.co", telefono: "300" },
    entrega: { linea: "Calle 1", ciudad: "Pereira", departamento: "Risaralda", notas: "" },
    items: [{ cafe: "santa-rita", nombre: "Chambrana", presentacion: "negocio" as const, pesoG: 2500, cantidad: 3, precioCop: 150000 }],
    totalCop: 450000,
  };

  it("arma el POST /pedidos con cliente registrado o ocasional", () => {
    const c = aPedidoInventario(base);
    expect(c).toMatchObject({
      referencia_web: "PED-ABC123", origen: "cuenta", cliente: { tipo: "registrado", documento: "900123456-7" },
      entrega: { direccion: "Calle 1" }, total: 450000, moneda: "COP",
    });
    expect(c.items[0]).toEqual({ producto: "santa-rita", nombre: "Chambrana", presentacion: "cuarteron", gramos: 2500, cantidad: 3, precio_unitario: 150000 });
    expect(aPedidoInventario({ ...base, cliente: null }).cliente).toEqual({ tipo: "ocasional" });
  });

  it("si el cliente está vinculado, manda su ID del inventario", () => {
    const id = "3f2b8c1e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";
    expect(aPedidoInventario({ ...base, cliente: { ...cliente, inventarioId: id } }).cliente)
      .toEqual({ tipo: "registrado", id, documento: "900123456-7" });
    expect(aPedidoInventario({ ...base, cliente: { ...cliente, documento: "", inventarioId: id } }).cliente)
      .toEqual({ tipo: "registrado", id });
  });

  it("lee el pedido que devuelve el inventario", () => {
    const enviado = aPedidoInventario(base);
    const p = aPedidoWeb({ id: "x", numero: "P-000123", referencia_web: "PED-ABC123", origen: "cuenta", estado: "entregado", creado_en: "2026-11-18T10:00:00Z", total: 450000, entrega: enviado.entrega, items: enviado.items }, "u1");
    expect(p).toMatchObject({ referencia: "P-000123", estado: "entregado", totalCop: 450000, linea: "Calle 1", clienteId: "u1" });
    expect(p.items[0]).toEqual(base.items[0]);
  });

  it("muestra el nombre del café en las compras del contrato", () => {
    const c = normalizar({ id: "V-1", fecha: "2026-11-08", producto: "santa-rita", presentacion: "cuarteron", gramos: 2250, cantidad: 2, total: 300000 }, 0);
    expect(c).toMatchObject({ producto: "Chambrana · cuarterón", esCuarteron: true, cantidad: 2 });
  });
});
