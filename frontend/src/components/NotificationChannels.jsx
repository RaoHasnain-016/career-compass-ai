import { useEffect, useState } from "react";
import { get, put, del } from "../services/api";

const channelPath = "/student-updates/notification-channels";
const workerPath = "/notification-sw.js";

function applicationKey(value) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function hasBrowserPush() {
  return window.isSecureContext && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
}

async function localSubscription() {
  const registration = await navigator.serviceWorker.getRegistration(workerPath);
  if (!registration?.active?.scriptURL.endsWith(workerPath)) return null;
  return registration.pushManager.getSubscription();
}

export default function NotificationChannels() {
  const [data, setData] = useState(null);
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState(null);
  const browserSupportsPush = hasBrowserPush();
  const browserDenied = browserSupportsPush && Notification.permission === "denied";

  useEffect(() => {
    const controller = new AbortController();
    get(channelPath, { signal: controller.signal }).then(
      (next) => { if (!controller.signal.aborted) setData(next); },
      () => { if (!controller.signal.aborted) setNotice({ error: true, text: "Delivery settings could not be loaded." }); },
    );
    if (browserSupportsPush) localSubscription().then(
      (subscription) => { if (!controller.signal.aborted) setLocal(Boolean(subscription)); },
      () => {},
    );
    return () => controller.abort();
  }, [attempt, browserSupportsPush]);

  async function save(channel, action) {
    setBusy(channel);
    setNotice(null);
    try {
      setNotice({ text: await action() });
    } catch (error) {
      setNotice({ error: true, text: error.message || "Delivery settings could not be updated." });
    } finally {
      setBusy("");
    }
  }

  function email(enabled) {
    return save("email", async () => {
      setData(await put(channelPath, { email_enabled: enabled }));
      return enabled ? "Email updates enabled." : "Email updates disabled.";
    });
  }

  function enablePush() {
    return save("push", async () => {
      if (await Notification.requestPermission() !== "granted") {
        throw new Error("This browser did not grant permission. Your in-app notifications are still available.");
      }
      await navigator.serviceWorker.register(workerPath);
      const registration = await navigator.serviceWorker.ready;
      const previous = await registration.pushManager.getSubscription();
      const subscription = previous || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationKey(data.push_public_key),
      });
      try {
        const { endpoint, keys } = subscription.toJSON();
        await put(`${channelPath}/push`, { endpoint, keys });
      } catch (error) {
        if (!previous) await subscription.unsubscribe().catch(() => {});
        throw error;
      }
      setData((current) => ({ ...current, push_subscribed: true }));
      setLocal(true);
      return "Browser push enabled on this device.";
    });
  }

  function disablePush() {
    return save("push", async () => {
      await del(`${channelPath}/push`);
      setData((current) => ({ ...current, push_subscribed: false }));
      if (browserSupportsPush) {
        const subscription = await localSubscription();
        if (subscription) await subscription.unsubscribe();
      }
      setLocal(false);
      return "The account’s browser subscription was removed.";
    });
  }

  return <section className="notification-channels" aria-labelledby="notification-channels-title">
    <h3 id="notification-channels-title">Delivery channels</h3>
    <p>In-app notifications are available in your inbox.</p>
    {!data && !notice && <p role="status">Checking delivery settings…</p>}
    {notice && <p className="cc-status" role={notice.error ? "alert" : "status"}>{notice.text}
      {!data && <button className="cc-btn secondary" type="button" onClick={() => { setNotice(null); setAttempt(attempt + 1); }}>Retry</button>}
    </p>}
    {data && <div className="cc-grid two">
      <section className="notification-channel">
        <h4>Email</h4>
        <p>{!data.email_available ? "Email delivery is unavailable." : !data.email_verified ? "Verify your account email to enable delivery." : "Send eligible updates to your verified account email."}</p>
        <button className="cc-btn secondary" type="button" disabled={Boolean(busy) || (!data.email_enabled && (!data.email_available || !data.email_verified))}
          onClick={() => { void email(!data.email_enabled); }}>{data.email_enabled ? "Disable email" : "Enable email"}</button>
      </section>
      <section className="notification-channel">
        <h4>Browser push</h4>
        <p>{!data.push_available ? "Browser push delivery is unavailable." : browserDenied ? "Browser notification permission is blocked." :
          !browserSupportsPush ? "This browser cannot subscribe on this connection." : "Allow alerts on this device. Lock-screen alerts use generic text."}</p>
        <div className="cc-actions">
          {!(local && data.push_subscribed) && <button className="cc-btn secondary" type="button"
            disabled={Boolean(busy) || !data.push_available || !data.push_public_key || !browserSupportsPush || browserDenied}
            onClick={() => { void enablePush(); }}>{data.push_subscribed ? "Use this device" : "Enable on this device"}</button>}
          {data.push_subscribed && <button className="cc-btn secondary" type="button" disabled={Boolean(busy)}
            onClick={() => { void disablePush(); }}>Remove registered browser</button>}
        </div>
      </section>
    </div>}
  </section>;
}
