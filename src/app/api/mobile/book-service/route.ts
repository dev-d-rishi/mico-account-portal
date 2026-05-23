import { NextResponse } from "next/server";
import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  doc,
  getDoc,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebaseClient";
import {
  enqueueBookingReminder,
  sendBookingCreatedNotification,
} from "@/lib/services/notificationService";

const normalizeSlotKey = (date: string, time: string) => `${date}|${time}`;

const toNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const getVehiclePricing = (carPricing: any, vehicleSize: string) => {
  if (!carPricing || typeof carPricing !== "object") return null;
  if (vehicleSize && carPricing[vehicleSize]) return carPricing[vehicleSize];
  const normalizedSize = String(vehicleSize || "").toLowerCase();
  const fallbackKey = Object.keys(carPricing).find(
    (k) => k.toLowerCase() === normalizedSize
  );
  if (fallbackKey) return carPricing[fallbackKey];
  return null;
};

const buildServiceDateTime = (date: string, time: string) => {
  const [timePart, meridian] = time.split(" ");
  const [h, m] = timePart.split(":").map(Number);

  let hours = h;
  const minutes = m;

  if (meridian === "PM" && hours < 12) hours += 12;
  if (meridian === "AM" && hours === 12) hours = 0;

  return new Date(
    `${date}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(
      2,
      "0"
    )}:00`
  );
};

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const {
      userId,
      userName,
      userPhone,
      vehicle,
      address,
      service,
      date,
      time,
      totalTime,
      payment,
      addOns,
      coupon,
      idempotencyKey,
      slotKey,
    } = body;

    if (!userId || !vehicle || !address || !service || !date || !time) {
      return NextResponse.json(
        { success: false, message: "Missing required fields" },
        { status: 400 }
      );
    }

    const requestIdempotencyKey =
      (typeof idempotencyKey === "string" && idempotencyKey.trim()) ||
      req.headers.get("x-idempotency-key") ||
      null;

    if (requestIdempotencyKey) {
      const existingQuery = query(
        collection(db, "bookings"),
        where("userId", "==", userId),
        where("idempotencyKey", "==", requestIdempotencyKey)
      );
      const existingSnap = await getDocs(existingQuery);
      if (!existingSnap.empty) {
        const existingDoc = existingSnap.docs[0];
        return NextResponse.json({
          success: true,
          bookingId: existingDoc.id,
          data: existingDoc.data(),
          idempotentReplay: true,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const normalizedSlotKey =
      typeof slotKey === "string" && slotKey.trim()
        ? slotKey.trim()
        : normalizeSlotKey(date, time);

    const normalizedPayment = {
      method: payment?.method ?? "UPI",
      status: payment?.status ?? "pending",
      paymentId: payment?.paymentId ?? payment?.razorpayPaymentId ?? null,
      provider: payment?.provider ?? "internal",
      razorpay: payment?.razorpay
        ? {
            orderId: payment.razorpay.orderId ?? payment.razorpayOrderId ?? null,
            paymentId:
              payment.razorpay.paymentId ?? payment.razorpayPaymentId ?? null,
            signature:
              payment.razorpay.signature ?? payment.razorpaySignature ?? null,
          }
        : {
            orderId: payment?.razorpayOrderId ?? null,
            paymentId: payment?.razorpayPaymentId ?? null,
            signature: payment?.razorpaySignature ?? null,
          },
    };

    // Server-authoritative pricing
    const serviceId = service?.id;
    if (!serviceId) {
      return NextResponse.json(
        { success: false, message: "Invalid service payload" },
        { status: 400 }
      );
    }

    const serviceSnap = await getDoc(doc(db, "services", serviceId));
    if (!serviceSnap.exists()) {
      return NextResponse.json(
        { success: false, message: "Service not found" },
        { status: 404 }
      );
    }

    const serviceData = serviceSnap.data();
    const vehicleSize = String(vehicle?.size ?? "");
    const pricingEntry = getVehiclePricing(serviceData?.car_pricing, vehicleSize);
    const serverBasePrice = toNumber(pricingEntry?.price);
    if (serverBasePrice <= 0) {
      return NextResponse.json(
        { success: false, message: "Service not available for selected vehicle" },
        { status: 400 }
      );
    }

    const requestedAddOns = Array.isArray(addOns) ? addOns : [];
    let addOnsTotal = 0;
    if (requestedAddOns.length > 0) {
      const allowedAddons = new Set(
        Array.isArray(serviceData?.allowed_addons) ? serviceData.allowed_addons : []
      );
      for (const addOn of requestedAddOns) {
        const addOnId = addOn?.id;
        if (!addOnId || !allowedAddons.has(addOnId)) {
          return NextResponse.json(
            { success: false, message: "Invalid add-on selection" },
            { status: 400 }
          );
        }
        const addOnSnap = await getDoc(doc(db, "addons", addOnId));
        if (!addOnSnap.exists()) {
          return NextResponse.json(
            { success: false, message: "Add-on not found" },
            { status: 404 }
          );
        }
        const addOnData = addOnSnap.data();
        const addOnPrice = toNumber(
          getVehiclePricing(addOnData?.price, vehicleSize)?.price
        );
        addOnsTotal += addOnPrice;
      }
    }

    let firstTimeDiscountAmount = 0;
    let couponDiscountAmount = 0;
    const subtotal = serverBasePrice + addOnsTotal;

    const userRef = doc(db, "users", userId);
    const userSnap = await getDoc(userRef);
    const userData = userSnap.exists() ? userSnap.data() : null;

    if (userData?.discounts?.redeemed === false) {
      const percentage = toNumber(userData?.discounts?.percentage);
      if (percentage > 0) {
        firstTimeDiscountAmount = Math.floor((subtotal * percentage) / 100);
      }
    }

    if (coupon?.code) {
      const couponQuery = query(
        collection(db, "coupons"),
        where("code", "==", String(coupon.code)),
        where("active", "==", true)
      );
      const couponSnap = await getDocs(couponQuery);
      if (!couponSnap.empty) {
        const couponDoc = couponSnap.docs[0].data();
        const amountAfterFirstDiscount = Math.max(subtotal - firstTimeDiscountAmount, 0);
        const minAmount = toNumber(couponDoc?.minAmount);
        const isEligible = !minAmount || amountAfterFirstDiscount >= minAmount;
        const isExpired =
          couponDoc?.expiry && new Date(couponDoc.expiry).getTime() < Date.now();

        if (isEligible && !isExpired) {
          if (couponDoc.type === "percentage") {
            const percentageDiscount = (amountAfterFirstDiscount * toNumber(couponDoc.value)) / 100;
            const maxDiscount = toNumber(couponDoc.maxDiscount);
            couponDiscountAmount = maxDiscount
              ? Math.min(percentageDiscount, maxDiscount)
              : percentageDiscount;
          } else if (couponDoc.type === "flat") {
            couponDiscountAmount = toNumber(couponDoc.value);
          }
          couponDiscountAmount = Math.floor(couponDiscountAmount);
        }
      }
    }

    const serverTotalPrice = Math.max(
      subtotal - firstTimeDiscountAmount - couponDiscountAmount,
      0
    );

    const bookingData = {
      userId,
      userName: userName ?? "",
      userPhone: userPhone ?? "",

      vehicle,
      address,
      service,
      addOns: addOns ?? [],
      date,
      time,
      slotKey: normalizedSlotKey,

      totalPrice: serverTotalPrice,
      totalTime: totalTime ?? 0,
      payment: normalizedPayment,

      status: "pending",
      cancellation: {
        cancelledAt: null,
        cancelledBy: null,
        cancelReason: null,
      },

      assignedTo: {
        workerId: null,
        workerName: null,
      },

      idempotencyKey: requestIdempotencyKey,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const docRef = await addDoc(collection(db, "bookings"), bookingData);

    if (userId) {
      await sendBookingCreatedNotification({
        userId,
        bookingId: docRef.id,
      });

      const serviceDateTime = buildServiceDateTime(date, time);
      await enqueueBookingReminder({
        userId,
        bookingId: docRef.id,
        serviceTime: serviceDateTime.toISOString(),
      });
    }
    // 🔑 Mark discount as redeemed in DB (one-time)
    if (userId) {
      if (userSnap.exists()) {
        if (userData?.discounts && userData.discounts.redeemed === false) {
          await updateDoc(userRef, {
            discounts: {
              ...userData.discounts,
              redeemed: true,
            },
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      bookingId: docRef.id,
      data: bookingData,
    });
  } catch (error: unknown) {
    console.error("BOOK SERVICE POST ERROR:", error);
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");

    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Missing userId" },
        { status: 400 }
      );
    }

    const bookingsRef = collection(db, "bookings");

    // NO orderBy → NO Firestore index required
    const q = query(bookingsRef, where("userId", "==", userId));

    interface BookingData {
      id: string;
      [key: string]: unknown;
    }

    const results: BookingData[] = [];
    const snapshot = await getDocs(q);

    snapshot.forEach((doc) =>
      results.push({
        id: doc.id,
        ...doc.data(),
      })
    );

    // Sort manually instead of Firestore (no index needed)
    results.sort((a, b) => {
      const t1 = new Date(a.createdAt as string).getTime();
      const t2 = new Date(b.createdAt as string).getTime();
      return t2 - t1; // newest first
    });

    return NextResponse.json({
      success: true,
      bookings: results,
    });
  } catch (error: unknown) {
    console.error("BOOK SERVICE GET ERROR:", error);
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}
