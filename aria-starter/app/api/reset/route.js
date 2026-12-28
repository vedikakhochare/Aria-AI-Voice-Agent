import { NextResponse } from "next/server";
import { resetDemoData } from "../../../lib/orderService";

export const runtime = "nodejs";

export async function POST() {
  return NextResponse.json(resetDemoData());
}