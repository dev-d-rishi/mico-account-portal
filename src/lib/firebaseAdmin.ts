import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";

let initialized = false;

const initFirebaseAdmin = () => {
  if (initialized || getApps().length > 0) {
    initialized = true;
    return;
  }

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (serviceAccountJson) {
    const cred = JSON.parse(serviceAccountJson);
    initializeApp({ credential: cert(cred) });
  } else {
    initializeApp();
  }
  initialized = true;
};

export const getAdminMessaging = () => {
  initFirebaseAdmin();
  return getMessaging();
};
