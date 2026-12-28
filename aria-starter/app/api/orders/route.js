import { NextResponse } from "next/server";
import { getDemoOrders } from "../../../lib/orderService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    {
      orders: getDemoOrders(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}