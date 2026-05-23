import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import {
  doc,
  getDoc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";
import { sendOtpVerifiedNotification } from "@/lib/services/notificationService";

/**
 * POST /api/mobile/verify-otp
 * Marks user as OTP verified and sends welcome bonus notification (first time only)
 */
export async function POST(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN verify-otp", auth.error);
    }

    const { phone } = await req.json();

    if (!phone || phone.length !== 10) {
      return NextResponse.json(
        {
          data: null,
          success: false,
          error: "Invalid phone number",
          message: "Invalid phone number",
        },
        { status: 400 }
      );
    }

    const userRef = doc(db, "users", phone);
    const userSnap = await getDoc(userRef);

    if (!userSnap.exists()) {
      return NextResponse.json(
        {
          data: null,
          success: false,
          error: "User not found",
          message: "User not found",
        },
        { status: 404 }
      );
    }

    const userData = userSnap.data();

    const isFirstVerification = userData?.otpVerified !== true;

    const userDiscount = userData?.discounts ?? userData?.discount;
    /* ------------------------------------------------------------------ */
    /* 🔔 SEND WELCOME BONUS NOTIFICATION (FIRST TIME ONLY)               */
    /* ------------------------------------------------------------------ */
    if (
      isFirstVerification &&
      userDiscount?.percentage === 15 &&
      userDiscount?.redeemed === false
    ) {
      await sendOtpVerifiedNotification({ userId: phone });
    }

    /* ------------------------------------------------------------------ */
    /* ✅ MARK OTP VERIFIED                                                */
    /* ------------------------------------------------------------------ */
    await updateDoc(userRef, {
      otpVerified: true,
      updatedAt: serverTimestamp(),
    });

    return NextResponse.json({
      data: {
        user: {
          id: userSnap.id,
          ...userData,
          otpVerified: true,
        },
      },
      success: true,
      error: null,
      user: {
        id: userSnap.id,
        ...userData,
        otpVerified: true,
      },
    });
  } catch (error) {
    console.error("VERIFY_OTP_ERROR", error);
    return NextResponse.json(
      {
        data: null,
        success: false,
        error: String(error),
        message: "Failed to verify OTP",
      },
      { status: 500 }
    );
  }
}