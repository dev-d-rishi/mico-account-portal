import { db } from "@/lib/firebaseClient";
import { NextResponse } from "next/server";
import { doc, updateDoc, getDoc } from "firebase/firestore";
import { canTransition, isValidStatus } from "@/lib/orderLifecycle";

export async function POST(req: Request) {
  try {
    const { bookingId, status, cancelReason, cancelledBy } = await req.json();

    if (!bookingId || !status) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    const ref = doc(db, "bookings", bookingId);
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      return NextResponse.json(
        { error: "Booking not found" },
        { status: 404 }
      );
    }

    const existing = existingSnap.data();
    const currentStatus = existing?.status ?? "pending";
    const nextStatus = status;

    if (!isValidStatus(nextStatus)) {
      return NextResponse.json(
        { error: "Invalid status value" },
        { status: 400 }
      );
    }

    if (!canTransition(currentStatus, nextStatus)) {
      return NextResponse.json(
        {
          error: `Invalid status transition from ${currentStatus} to ${nextStatus}`,
        },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const updates: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: nowIso,
    };

    if (status === "cancelled") {
      updates.cancellation = {
        cancelledAt: nowIso,
        cancelledBy: cancelledBy ?? "admin",
        cancelReason: cancelReason ?? null,
      };
    }

    await updateDoc(ref, updates);

    const snap = await getDoc(ref);
    const updated = snap.data();

    return NextResponse.json(
      { message: "Slot updated successfully", booking: updated },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error updating slot:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
