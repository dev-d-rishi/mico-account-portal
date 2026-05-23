import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import { collection, query, where, getDocs, updateDoc } from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";

interface Address {
  house: string;
  pincode: string;
  active?: boolean;
}

/**
 * POST /api/mobile/user/addresses/update
 * Adds or updates a user address and sets it as active
 */
export async function POST(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN user/addresses/update", auth.error);
    }

    const { address, phone } = await req.json();

    if (!phone) {
      return NextResponse.json({ data: null, error: "Phone number is required.", message: "Phone number is required.", success: false }, { status: 400 });
    }
    if (!address || !address.house || !address.pincode) {
      return NextResponse.json({ data: null, error: "Address details are required.", message: "Address details are required.", success: false }, { status: 400 });
    }

    const q = query(collection(db, "users"), where("phone", "==", phone));
    const querySnapshot = await getDocs(q);

    if (querySnapshot.empty) {
      return NextResponse.json({ data: null, error: "User not found", message: "User not found", success: false }, { status: 404 });
    }

    const userDocRef = querySnapshot.docs[0].ref;
    const userData = querySnapshot.docs[0].data();
    const existingAddresses: Address[] = userData.addresses || [];

    let updatedAddresses;
    const addressIndex = existingAddresses.findIndex(
      (a: Address) => a.house === address.house && a.pincode === address.pincode
    );

    if (addressIndex !== -1) {
      updatedAddresses = existingAddresses.map((a: Address, i: number) => ({
        ...a,
        active: i === addressIndex,
      }));
    } else {
      updatedAddresses = existingAddresses.map((a: Address) => ({
        ...a,
        active: false,
      }));
      updatedAddresses.push({ ...address, active: true });
    }

    await updateDoc(userDocRef, {
      addresses: updatedAddresses,
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({
      error: null,
      success: true,
      message: addressIndex !== -1 ? "Address activated successfully" : "Address added and set as active",
      data: { addresses: updatedAddresses },
    });
  } catch (error: any) {
    console.error("UPDATE_ADDRESS_ERROR", error);
    return NextResponse.json(
      { data: null, error: error.message || "Failed to update address", message: error.message || "Failed to update address", success: false },
      { status: 500 }
    );
  }
}
