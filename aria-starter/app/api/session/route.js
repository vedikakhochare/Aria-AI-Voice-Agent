import { NextResponse } from "next/server";
import { endSession } from "../../../lib/orderService";

export const runtime = "nodejs";

export async function DELETE(request) {
  const { sessionId } = await request
    .json()
    .catch(() => ({}));

  if (typeof sessionId !== "string") {
    return NextResponse.json(
      {
        error: "Session ID required",
      },
      {
        status: 400,
      }
    );
  }

  endSession(sessionId);

  return NextResponse.json({
    success: true,
  });
}