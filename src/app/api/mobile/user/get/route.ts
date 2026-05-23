import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import { collection, query, where, getDocs, doc, getDoc } from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";

/**
 * GET /api/mobile/user/get
 * Fetches user data by phone or userId
 */
export async function GET(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN user/get", auth.error);
    }

    const { searchParams } = new URL(req.url);
    const phone = searchParams.get("phone");
    const userId = searchParams.get("userId");

    if (!phone && !userId) {
      return NextResponse.json(
        {
          data: null,
          error: "Either phone or userId is required",
          message: "Either phone or userId is required",
          success: false,
        },
        { status: 400 }
      );
    }

    let userData = null;
    let docId = null;

    if (userId) {
      const userRef = doc(db, "users", userId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        userData = userSnap.data();
        docId = userSnap.id;
      }
    } else if (phone) {
      const usersRef = collection(db, "users");
      const q = query(usersRef, where("phone", "==", phone));
      const userQuerySnapshot = await getDocs(q);
      
      if (!userQuerySnapshot.empty) {
        const userDoc = userQuerySnapshot.docs[0];
        userData = userDoc.data();
        docId = userDoc.id;
      }
    }

    if (!userData) {
      return NextResponse.json(
        { data: null, error: "User not found", message: "User not found", success: false },
        { status: 404 }
      );
    }

    return NextResponse.json({
      data: {
        user: {
          id: docId,
          ...userData,
        },
      },
      error: null,
      success: true,
      user: {
        id: docId,
        ...userData,
      },
    });
  } catch (error) {
    console.error("GET_USER_ERROR", error);
    return NextResponse.json(
      {
        data: null,
        error: String(error),
        message: "Failed to fetch user",
        success: false,
      },
      { status: 500 }
    );
  }
}
