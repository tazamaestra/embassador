// TRM del día (pesos colombianos por dólar), la oficial de la
// Superintendencia Financiera publicada en datos.gov.co. Se guarda en memoria
// una hora para no consultar la API en cada pedido.

const URL_TRM =
  "https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde%20DESC&$limit=1";
const UNA_HORA = 60 * 60 * 1000;

export interface Trm {
  /** COP por 1 USD. */
  valor: number;
  /** Día desde el que rige (AAAA-MM-DD). */
  vigencia: string;
}

let cache: { trm: Trm; en: number } | null = null;

/** La TRM vigente. null = la API no respondió y no hay una guardada. */
export async function obtenerTrm(): Promise<Trm | null> {
  if (cache && Date.now() - cache.en < UNA_HORA) return cache.trm;
  try {
    const r = await fetch(URL_TRM, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const [fila] = (await r.json()) as { valor?: string; vigenciadesde?: string }[];
    const valor = Number(fila?.valor);
    if (!Number.isFinite(valor) || valor <= 0) throw new Error("TRM sin valor");
    const trm = { valor, vigencia: String(fila.vigenciadesde ?? "").slice(0, 10) };
    cache = { trm, en: Date.now() };
    return trm;
  } catch (e) {
    console.error("[trm] No se pudo consultar la TRM:", e);
    // Mejor una TRM de hace un rato que ninguna.
    return cache?.trm ?? null;
  }
}
