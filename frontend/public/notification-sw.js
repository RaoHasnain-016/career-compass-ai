self.addEventListener("push", (event) => {
  let id;
  try {
    id = event.data?.json()?.id;
  } catch {
    return;
  }
  if (typeof id !== "string" || !id || id.length > 120) return;
  event.waitUntil(self.registration.showNotification("Career Compass AI", {
    body: "A new update is available in your inbox.",
    tag: id,
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const destination = new URL("/notifications", self.location.origin);
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const openInbox = windows.find((client) => client.url === destination.href);
    if (openInbox) return openInbox.focus();
    return self.clients.openWindow(destination.href);
  })());
});
