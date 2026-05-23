import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";

type FcmTokenEntry = {
  token: string;
  platform: "android" | "ios";
};

type UserBasePayload = {
  name: string;
  phone: string;
  whatsAppOptIn: boolean;
  updatedAt: string;
};

/**
 * POST /api/mobile/send-otp
 * Creates or updates user document before OTP verification
 * Also stores FCM token if provided (deduped)
 */
export async function POST(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN send-otp", auth.error);
    }

    const { phone, name, isWhatsAppUpdateEnabled, fcmToken, platform } =
      await req.json();

    if (!phone || phone.length !== 10 || !name) {
      return NextResponse.json(
        {
          data: null,
          success: false,
          error: "Invalid phone or name",
          message: "Invalid phone or name",
        },
        { status: 400 }
      );
    }

    const userRef = doc(db, "users", phone);
    const userSnap = await getDoc(userRef);

    const basePayload: UserBasePayload = {
      name,
      phone,
      whatsAppOptIn: Boolean(isWhatsAppUpdateEnabled),
      updatedAt: new Date().toISOString(),
    };

    const fcmPayload: FcmTokenEntry | null =
      fcmToken && platform
        ? {
            token: fcmToken,
            platform,
          }
        : null;

    if (!userSnap.exists()) {
      // 🆕 New user
      await setDoc(userRef, {
        ...basePayload,
        discounts: {
          percentage: 15,
          redeemed: false,
        },
        ...(fcmPayload && { fcmTokens: [fcmPayload] }),
        createdAt: new Date().toISOString(),
      });
    } else {
      // 🔁 Existing user (DEDUPE FCM TOKENS)
      const existingData = userSnap.data() as {
        fcmTokens?: FcmTokenEntry[];
      } | null;

      const existingTokens: FcmTokenEntry[] = Array.isArray(
        existingData?.fcmTokens
      )
        ? existingData!.fcmTokens!
        : [];

      let updatedTokens = existingTokens;

      if (fcmPayload) {
        updatedTokens = existingTokens.filter(
          (t) => t.token !== fcmPayload.token
        );
        updatedTokens.push(fcmPayload);
      }

      await updateDoc(userRef, {
        ...basePayload,
        ...(fcmPayload && { fcmTokens: updatedTokens }),
      });
    }

    return NextResponse.json({
      data: null,
      success: true,
      error: null,
      message: "User prepared for OTP verification",
    });
  } catch (error) {
    console.error("SEND_OTP_ERROR", error);
    return NextResponse.json(
      {
        data: null,
        success: false,
        error: String(error),
        message: "Failed to process send-otp",
      },
      { status: 500 }
    );
  }
}
