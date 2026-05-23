import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import { collection, query, where, getDocs, updateDoc } from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";

interface Vehicle {
  name: string;
  brand: string;
  active?: boolean;
}

/**
 * POST /api/mobile/user/vehicles/delete
 * Deletes a specific vehicle from the user profile
 */
export async function POST(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN user/vehicles/delete", auth.error);
    }

    const { vehicle, phone } = await req.json();

    if (!phone) {
      return NextResponse.json({ data: null, error: "Phone number is required.", message: "Phone number is required.", success: false }, { status: 400 });
    }
    if (!vehicle || !vehicle.name || !vehicle.brand) {
      return NextResponse.json({ data: null, error: "Vehicle details (name, brand) are required.", message: "Vehicle details (name, brand) are required.", success: false }, { status: 400 });
    }

    const q = query(collection(db, "users"), where("phone", "==", phone));
    const querySnapshot = await getDocs(q);

    if (querySnapshot.empty) {
      return NextResponse.json({ data: null, error: "User not found", message: "User not found", success: false }, { status: 404 });
    }

    const userDocRef = querySnapshot.docs[0].ref;
    const userData = querySnapshot.docs[0].data();
    const existingVehicles: Vehicle[] = userData.vehicles || [];

    const updatedVehicles = existingVehicles.filter(
      (v: Vehicle) => !(v.name === vehicle.name && v.brand === vehicle.brand)
    );

    // If the active vehicle was deleted, make the first remaining vehicle active
    if (updatedVehicles.length > 0 && !updatedVehicles.some(v => v.active)) {
        updatedVehicles[0].active = true;
    }

    await updateDoc(userDocRef, {
      vehicles: updatedVehicles,
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({
      error: null,
      success: true,
      message: "Vehicle deleted successfully",
      data: { vehicles: updatedVehicles },
    });
  } catch (error: any) {
    console.error("DELETE_VEHICLE_ERROR", error);
    return NextResponse.json(
      { data: null, error: error.message || "Failed to delete vehicle", message: error.message || "Failed to delete vehicle", success: false },
      { status: 500 }
    );
  }
}
