// TRM del día, para mostrar en dólares los precios en pesos.
//
//   GET /api/trm → { valor: 3523.12, vigencia: "2026-12-05" }

import { NextResponse } from "next/server";
import { obtenerTrm } from "@/lib/servidor/trm";

export const dynamic = "force-dynamic";

export async function GET() {
  const trm = await obtenerTrm();
  if (!trm) return NextResponse.json({ error: "trm_no_disponible" }, { status: 503 });
  return NextResponse.json(trm);
}
