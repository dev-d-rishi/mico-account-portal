import { NextResponse } from "next/server";
import { db } from "@/lib/firebaseClient";
import { collection, query, where, getDocs, addDoc, doc, updateDoc, limit } from "firebase/firestore";
import { getOptionalMobileAuth } from "@/lib/mobileAuth";

/**
 * POST /api/mobile/activity/log
 * Logs or updates service view activity for a user
 */
export async function POST(req: Request) {
  try {
    const auth = getOptionalMobileAuth(req);
    if (auth.tokenPresent && !auth.isValid) {
      console.warn("MOBILE_AUTH_INVALID_TOKEN activity/log", auth.error);
    }

    const { phone, name, serviceViewed, selectedAddOns, interest } = await req.json();

    if (!phone || !serviceViewed || !interest) {
      return NextResponse.json({ data: null, error: "Missing required fields", message: "Missing required fields", success: false }, { status: 400 });
    }

    const activityRef = collection(db, "serviceActivity");
    
    // Check if user already has a record for this service
    const q = query(
      activityRef, 
      where("user.phone", "==", phone),
      where("serviceViewed.name", "==", serviceViewed.name),
      limit(1)
    );
    const existingSnapshot = await getDocs(q);

    const payload = {
      user: { name: name || "", phone },
      serviceViewed,
      selectedAddOns: selectedAddOns || [],
      interest,
      updatedAt: new Date().toISOString(),
    };

    if (!existingSnapshot.empty) {
      // Update existing record
      const existingDoc = existingSnapshot.docs[0];
      const docRef = doc(db, "serviceActivity", existingDoc.id);
      await updateDoc(docRef, payload);
      
      return NextResponse.json({
        data: null,
        error: null,
        success: true,
        message: "Service activity updated successfully",
      });
    }

    // Otherwise create a new one
    await addDoc(activityRef, {
      ...payload,
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({
      data: null,
      error: null,
      success: true,
      message: "Service activity logged successfully",
    });
  } catch (error: any) {
    console.error("LOG_SERVICE_ACTIVITY_ERROR", error);
    return NextResponse.json(
      { data: null, error: error.message || "Failed to log service activity", message: error.message || "Failed to log service activity", success: false },
      { status: 500 }
    );
  }
}
