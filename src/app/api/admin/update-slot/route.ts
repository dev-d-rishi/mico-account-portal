import { db } from "@/lib/firebaseClient";
import { NextResponse } from "next/server";
import { doc, updateDoc, getDoc, deleteField } from "firebase/firestore";

const normalizeSlotKey = (date: string, time: string) => `${date}|${time}`;

export async function POST(req: Request) {
  try {
    const { bookingId, date, time, slotKey, workerId, workerName } = await req.json();

    if (!bookingId || !date || !time) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    const ref = doc(db, "bookings", bookingId);

    await updateDoc(ref, {
      date,
      time,
      slotKey:
        typeof slotKey === "string" && slotKey.trim()
          ? slotKey.trim()
          : normalizeSlotKey(date, time),
      assignedTo: workerId
        ? {
            workerId,
            workerName,
          }
        : deleteField(),
      updatedAt: new Date().toISOString(),
    });

    const snap = await getDoc(ref);
    const updated = snap.data();

    return NextResponse.json({
      success: true,
      bookingId: bookingId,
      data: updated,
    });
  } catch (error) {
    console.error("Error updating slot:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
