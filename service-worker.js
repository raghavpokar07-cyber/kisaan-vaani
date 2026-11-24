self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Kisaan Vaani", body: "You have a farm reminder." };
  }
  event.waitUntil(self.registration.showNotification(payload.title || "Kisaan Vaani", {
    body: payload.body || "You have a farm reminder.",
    icon: "/assets/farm-field.jpg",
    badge: "/assets/farm-field.jpg",
    data: { url: payload.url || "/" },
    tag: payload.tag || "farm-reminder"
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url || "/"));
});
