import { NextResponse } from "next/server";
import { doc, updateDoc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebaseClient";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { bookingId, workerName, workerId } = body;

    if (!bookingId || !workerId || !workerName) {
      return NextResponse.json(
        { success: false, message: "Missing required fields" },
        { status: 400 }
      );
    }

    const ref = doc(db, "bookings", bookingId);
    const bookingSnap = await getDoc(ref);
    if (!bookingSnap.exists()) {
      return NextResponse.json(
        { success: false, message: "Booking not found" },
        { status: 404 }
      );
    }
    const booking = bookingSnap.data();
    const status = booking?.status ?? "pending";

    if (status === "completed" || status === "cancelled") {
      return NextResponse.json(
        { success: false, message: "Cannot assign worker for completed/cancelled booking" },
        { status: 409 }
      );
    }

    if (status !== "confirmed") {
      return NextResponse.json(
        { success: false, message: "Worker can only be assigned when booking is confirmed" },
        { status: 409 }
      );
    }

    // TEMP FIX: static worker until worker system is created
    const workerAssignment = {
      workerId,
      workerName
    };

    await updateDoc(ref, {
      assignedTo: workerAssignment,
      status: "assigned",
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({
      success: true,
      message: "Worker assigned successfully",
    });
  } catch (error) {
    console.error("ASSIGN WORKER ERROR:", error);
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Failed to assign worker",
      },
      { status: 500 }
    );
  }
}