import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import { collection, query, where, getDocs, doc, updateDoc } from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";

interface Vehicle {
  name: string;
  brand: string;
  active?: boolean;
  type?: string;
}

/**
 * POST /api/mobile/user/vehicles/update
 * Adds or updates a user vehicle and marks it as active
 */
export async function POST(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN user/vehicles/update", auth.error);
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

    let updatedVehicles;
    const vehicleIndex = existingVehicles.findIndex(
      (v: Vehicle) => v.name === vehicle.name && v.brand === vehicle.brand
    );

    if (vehicleIndex !== -1) {
      // Make this vehicle active, deactivate others
      updatedVehicles = existingVehicles.map((v: Vehicle, i: number) => ({
        ...v,
        active: i === vehicleIndex,
      }));
    } else {
      // Add new vehicle and make it active
      updatedVehicles = existingVehicles.map((v: Vehicle) => ({
        ...v,
        active: false,
      }));
      updatedVehicles.push({ ...vehicle, active: true });
    }

    await updateDoc(userDocRef, {
      vehicles: updatedVehicles,
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({
      error: null,
      success: true,
      message: vehicleIndex !== -1 ? "Vehicle activated successfully" : "Vehicle added and set as active",
      data: { vehicles: updatedVehicles },
    });
  } catch (error: any) {
    console.error("UPDATE_VEHICLE_ERROR", error);
    return NextResponse.json(
      { data: null, error: error.message || "Failed to update vehicle", message: error.message || "Failed to update vehicle", success: false },
      { status: 500 }
    );
  }
}
