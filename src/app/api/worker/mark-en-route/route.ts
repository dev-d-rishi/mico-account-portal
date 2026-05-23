import { NextResponse } from "next/server";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebaseClient";
import { canTransition } from "@/lib/orderLifecycle";

export async function POST(req: Request) {
  try {
    const { bookingId } = await req.json();
    if (!bookingId) {
      return NextResponse.json({ success: false, error: "Missing bookingId" }, { status: 400 });
    }

    const ref = doc(db, "bookings", bookingId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return NextResponse.json({ success: false, error: "Booking not found" }, { status: 404 });
    }

    const booking = snap.data();
    if (!booking?.assignedTo?.workerId) {
      return NextResponse.json(
        { success: false, error: "Booking is not assigned to any worker" },
        { status: 409 }
      );
    }
    const currentStatus = booking?.status ?? "pending";
    const nextStatus = "worker_en_route";
    if (!canTransition(currentStatus, nextStatus)) {
      return NextResponse.json(
        { success: false, error: `Invalid status transition from ${currentStatus} to ${nextStatus}` },
        { status: 409 }
      );
    }

    await updateDoc(ref, {
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({ success: true, data: { bookingId, status: nextStatus }, error: null });
  } catch (error) {
    console.error("WORKER_MARK_EN_ROUTE_ERROR:", error);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
