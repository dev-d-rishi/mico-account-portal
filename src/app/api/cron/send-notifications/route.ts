import { NextResponse } from "next/server";
import { processScheduledNotifications } from "@/lib/services/notificationService";

/**
 * CRON: Send scheduled notifications
 * Runs every 5 minutes
 */
export async function GET() {
  try {
    const result = await processScheduledNotifications(100);

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("CRON_SEND_NOTIFICATION_ERROR", error);
    return NextResponse.json(
      { success: false, error: String(error) },
      { status: 500 }
    );
  }
}