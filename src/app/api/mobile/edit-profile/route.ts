import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import { doc, getDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";

type EditProfileUpdate = {
  updatedAt: ReturnType<typeof serverTimestamp>;
  name?: string;
  email?: string;
  alternatePhone?: string;
  gender?: string;
};

/**
 * POST /api/mobile/edit-profile
 * Updates user profile details
 */
export async function POST(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN edit-profile", auth.error);
    }

    const { phone, name, email, alternatePhone, gender } = await req.json();

    if (!phone || phone.length !== 10) {
      return NextResponse.json(
        { data: null, success: false, error: "Invalid phone number", message: "Invalid phone number" },
        { status: 400 }
      );
    }

    // Build update object safely (partial updates)
    const updateData: EditProfileUpdate = {
      updatedAt: serverTimestamp(),
    };

    if (name) updateData.name = name.trim();
    if (email) updateData.email = email.trim().toLowerCase();
    if (alternatePhone) updateData.alternatePhone = alternatePhone;
    if (gender) updateData.gender = gender;

    if (Object.keys(updateData).length === 1) {
      return NextResponse.json(
        { data: null, success: false, error: "No data provided to update", message: "No data provided to update" },
        { status: 400 }
      );
    }

    const userRef = doc(db, "users", phone);
    const userSnap = await getDoc(userRef);

    if (!userSnap.exists()) {
      return NextResponse.json({ data: null, success: false, error: "User not found", message: "User not found" }, { status: 404 });
    }

    if (userSnap.data()?.deleted === true) {
      return NextResponse.json(
        { data: null, success: false, error: "Account is deleted", message: "Account is deleted" },
        { status: 403 }
      );
    }

    await updateDoc(userRef, updateData);

    return NextResponse.json({
      data: null,
      success: true,
      error: null,
      message: "Profile updated successfully",
    });
  } catch (error) {
    console.error("EDIT_PROFILE_ERROR", error);
    return NextResponse.json(
      { data: null, success: false, error: String(error), message: "Failed to update profile" },
      { status: 500 }
    );
  }
}
