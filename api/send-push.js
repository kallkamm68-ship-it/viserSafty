import admin from "firebase-admin";

let initialized = false;
function init() {
  if (initialized) return;
  const json = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!json) return;
  const serviceAccount = JSON.parse(json);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
  initialized = true;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).send("Method Not Allowed");
    return;
  }

  init();
  if (!initialized) {
    res.status(500).json({ error: "Server configuration missing" });
    return;
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const { residencyId, flatId, title, body: notifBody, data } = body;
    if (!residencyId) {
      res.status(400).json({ error: "Missing residencyId" });
      return;
    }

    const db = admin.firestore();

    const tokens = [];
    const residencyDoc = await db.collection("residencies").doc(residencyId).get();
    if (residencyDoc.exists) {
      const d = residencyDoc.data();
      if (d.adminFcmToken) tokens.push(d.adminFcmToken);
    }

    async function collect(col) {
      let ref = db.collection("residencies").doc(residencyId).collection(col);
      if (flatId) ref = ref.where("flatId", "==", flatId);
      const snap = await ref.get();
      snap.forEach((doc) => {
        const t = doc.data().fcmToken;
        if (t) tokens.push(t);
      });
    }
    await collect("residents");
    await collect("guards");

    if (tokens.length === 0) {
      res.status(200).json({ success: true, sent: 0, failed: 0 });
      return;
    }

    const message = {
      notification: {
        title: title || "New Visitor",
        body: notifBody || "You have a new visitor request",
      },
      data: data || {},
      tokens,
      webpush: {
        headers: { Urgency: "high" },
        fcmOptions: { link: data?.url || "/" },
      },
      android: { priority: "high" },
    };

    const response = await admin.messaging().sendEachForMulticast(message);
    res.status(200).json({ success: true, sent: response.successCount, failed: response.failureCount });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
