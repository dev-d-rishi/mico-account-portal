import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  DocumentReference,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebaseClient";
import { getAdminMessaging } from "@/lib/firebaseAdmin";

type NotificationChannel = "push" | "in_app" | "sms";
type NotificationStatus = "pending" | "processing" | "sent" | "failed";

type NotificationEventType = "BOOKING_CREATED" | "BOOKING_REMINDER" | "OTP_VERIFIED";

type NotificationDoc = {
  userId: string;
  eventType: NotificationEventType;
  title: string;
  message: string;
  channels: NotificationChannel[];
  status: NotificationStatus;
  attemptCount: number;
  maxAttempts: number;
  scheduledAt: string;
  nextAttemptAt: string;
  sentAt: string | null;
  lastError: string | null;
  bookingId: string | null;
  metadata: Record<string, string>;
  createdAt: string;
  updatedAt: string;
};

type NotifyPayload = {
  userId: string;
  bookingId?: string;
  serviceTime?: string;
};

type NotifyInput = {
  eventType: NotificationEventType;
  payload: NotifyPayload;
};

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];

const toIso = (date: Date) => date.toISOString();

const addMs = (date: Date, ms: number) => new Date(date.getTime() + ms);

const getRetryDelayMs = (attemptCount: number) =>
  RETRY_DELAYS_MS[Math.min(attemptCount, RETRY_DELAYS_MS.length - 1)];

const buildNotification = (
  eventType: NotificationEventType,
  payload: NotifyPayload
): NotificationDoc => {
  const now = new Date();

  if (eventType === "BOOKING_CREATED") {
    return {
      userId: payload.userId,
      eventType,
      title: "Booking Confirmed",
      message: "Your booking is confirmed. We will notify you before service.",
      channels: ["in_app", "push"],
      status: "pending",
      attemptCount: 0,
      maxAttempts: MAX_ATTEMPTS,
      scheduledAt: toIso(now),
      nextAttemptAt: toIso(now),
      sentAt: null,
      lastError: null,
      bookingId: payload.bookingId ?? null,
      metadata: {},
      createdAt: toIso(now),
      updatedAt: toIso(now),
    };
  }

  if (eventType === "BOOKING_REMINDER") {
    const scheduledAt = payload.serviceTime
      ? new Date(new Date(payload.serviceTime).getTime() - 60 * 60 * 1000)
      : now;

    return {
      userId: payload.userId,
      eventType,
      title: "Booking Reminder",
      message: "Your car wash is in about 1 hour. Please keep your vehicle ready.",
      channels: ["in_app", "push"],
      status: "pending",
      attemptCount: 0,
      maxAttempts: MAX_ATTEMPTS,
      scheduledAt: toIso(scheduledAt),
      nextAttemptAt: toIso(scheduledAt),
      sentAt: null,
      lastError: null,
      bookingId: payload.bookingId ?? null,
      metadata: {},
      createdAt: toIso(now),
      updatedAt: toIso(now),
    };
  }

  return {
    userId: payload.userId,
    eventType: "OTP_VERIFIED",
    title: "Welcome Bonus",
    message: "You received a 15% welcome discount. Book your first service now!",
    channels: ["in_app", "push"],
    status: "pending",
    attemptCount: 0,
    maxAttempts: MAX_ATTEMPTS,
    scheduledAt: toIso(now),
    nextAttemptAt: toIso(now),
    sentAt: null,
    lastError: null,
    bookingId: null,
    metadata: {},
    createdAt: toIso(now),
    updatedAt: toIso(now),
  };
};

const getUserTokens = async (userId: string): Promise<string[]> => {
  const userSnap = await getDoc(doc(db, "users", userId));
  if (!userSnap.exists()) return [];
  const userData = userSnap.data();
  const tokens = Array.isArray(userData?.fcmTokens) ? userData.fcmTokens : [];
  return tokens.map((entry: { token?: string }) => entry?.token).filter(Boolean);
};

const removeInvalidTokens = async (userId: string, badTokens: string[]) => {
  if (badTokens.length === 0) return;
  const userRef = doc(db, "users", userId);
  await runTransaction(db, async (transaction) => {
    const userSnap = await transaction.get(userRef);
    if (!userSnap.exists()) return;
    const data = userSnap.data();
    const existingTokens = Array.isArray(data?.fcmTokens) ? data.fcmTokens : [];
    const filtered = existingTokens.filter(
      (entry: { token?: string }) => !badTokens.includes(String(entry?.token || ""))
    );
    transaction.update(userRef, {
      fcmTokens: filtered,
      updatedAt: new Date().toISOString(),
    });
  });
};

const sendPush = async (
  userId: string,
  notification: Pick<NotificationDoc, "title" | "message" | "eventType" | "bookingId">
) => {
  const tokens = await getUserTokens(userId);
  if (tokens.length === 0) {
    return { ok: false, error: "NO_TOKENS" };
  }

  const messaging = getAdminMessaging();
  const result = await messaging.sendEachForMulticast({
    tokens,
    notification: {
      title: notification.title,
      body: notification.message,
    },
    data: {
      type: notification.eventType,
      bookingId: notification.bookingId ?? "",
    },
  });

  const invalidTokenCodes = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
  ]);

  const badTokens: string[] = [];
  result.responses.forEach((response, idx) => {
    if (response.success) return;
    const code = response.error?.code || "";
    if (invalidTokenCodes.has(code)) {
      badTokens.push(tokens[idx]);
    }
  });
  await removeInvalidTokens(userId, badTokens);

  if (result.successCount === 0) {
    return { ok: false, error: "ALL_TOKENS_FAILED" };
  }
  return { ok: true, error: null };
};

const claimNotificationForSend = async (notificationRef: DocumentReference) => {
  return runTransaction(db, async (transaction) => {
    const snap = await transaction.get(notificationRef);
    if (!snap.exists()) return null;
    const data = snap.data() as NotificationDoc;
    if (data.status === "sent") return null;
    if (data.status === "processing") return null;
    const now = new Date();
    if (new Date(data.nextAttemptAt).getTime() > now.getTime()) return null;
    transaction.update(notificationRef, {
      status: "processing",
      updatedAt: toIso(now),
    });
    return data;
  });
};

export const notify = async ({ eventType, payload }: NotifyInput) => {
  const notification = buildNotification(eventType, payload);
  const notificationRef = await addDoc(
    collection(db, "users", payload.userId, "notifications"),
    notification
  );

  const isImmediate = new Date(notification.scheduledAt).getTime() <= Date.now();
  if (!isImmediate || !notification.channels.includes("push")) {
    return { notificationId: notificationRef.id, status: "pending" as const };
  }

  const result = await sendPush(payload.userId, notification);
  const now = new Date();
  if (result.ok) {
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(notificationRef);
      if (!snap.exists()) return;
      transaction.update(notificationRef, {
        status: "sent",
        sentAt: toIso(now),
        updatedAt: toIso(now),
      });
    });
    return { notificationId: notificationRef.id, status: "sent" as const };
  }

  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(notificationRef);
    if (!snap.exists()) return;
    const data = snap.data() as NotificationDoc;
    const nextAttemptAt = addMs(now, getRetryDelayMs(data.attemptCount));
    const nextAttemptCount = data.attemptCount + 1;
    transaction.update(notificationRef, {
      status: nextAttemptCount >= data.maxAttempts ? "failed" : "pending",
      attemptCount: nextAttemptCount,
      nextAttemptAt: toIso(nextAttemptAt),
      lastError: result.error,
      updatedAt: toIso(now),
    });
  });

  return { notificationId: notificationRef.id, status: "pending" as const };
};

export const processScheduledNotifications = async (batchSize = 50) => {
  const nowIso = toIso(new Date());
  const dueQuery = query(
    collectionGroup(db, "notifications"),
    where("status", "in", ["pending", "failed"]),
    where("nextAttemptAt", "<=", nowIso),
    limit(batchSize)
  );
  const snap = await getDocs(dueQuery);
  if (snap.empty) {
    return { processed: 0, sent: 0, failed: 0, skipped: 0 };
  }

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const notificationDoc of snap.docs) {
    const userId = notificationDoc.ref.parent.parent?.id;
    if (!userId) {
      skipped++;
      continue;
    }

    const claimedData = await claimNotificationForSend(notificationDoc.ref);
    if (!claimedData) {
      skipped++;
      continue;
    }

    const result = await sendPush(userId, claimedData);
    const now = new Date();
    if (result.ok) {
      await runTransaction(db, async (transaction) => {
        const latest = await transaction.get(notificationDoc.ref);
        if (!latest.exists()) return;
        const latestData = latest.data() as NotificationDoc;
        if (latestData.status !== "processing") return;
        transaction.update(notificationDoc.ref, {
          status: "sent",
          sentAt: toIso(now),
          updatedAt: toIso(now),
        });
      });
      sent++;
      continue;
    }

    await runTransaction(db, async (transaction) => {
      const latest = await transaction.get(notificationDoc.ref);
      if (!latest.exists()) return;
      const latestData = latest.data() as NotificationDoc;
      if (latestData.status !== "processing") return;
      const nextAttemptCount = latestData.attemptCount + 1;
      const shouldFail = nextAttemptCount >= latestData.maxAttempts;
      transaction.update(notificationDoc.ref, {
        status: shouldFail ? "failed" : "pending",
        attemptCount: nextAttemptCount,
        nextAttemptAt: toIso(addMs(now, getRetryDelayMs(latestData.attemptCount))),
        lastError: result.error,
        updatedAt: toIso(now),
      });
    });
    failed++;
  }

  return { processed: snap.size, sent, failed, skipped };
};

export const enqueueBookingReminder = async (payload: NotifyPayload) => {
  return notify({ eventType: "BOOKING_REMINDER", payload });
};

export const sendBookingCreatedNotification = async (payload: NotifyPayload) => {
  return notify({ eventType: "BOOKING_CREATED", payload });
};

export const sendOtpVerifiedNotification = async (payload: NotifyPayload) => {
  return notify({ eventType: "OTP_VERIFIED", payload });
};
