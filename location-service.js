(() => {
  const storageKey = "kv-current-location";
  const maxAgeMs = 24 * 60 * 60 * 1000;

  function isValid(location) {
    return Number.isFinite(location?.latitude)
      && location.latitude >= -90
      && location.latitude <= 90
      && Number.isFinite(location?.longitude)
      && location.longitude >= -180
      && location.longitude <= 180;
  }

  function getSaved() {
    let raw;
    try {
      raw = localStorage.getItem(storageKey);
    } catch (error) {
      console.warn("Saved location is unavailable on this device:", error.message);
      return null;
    }
    if (!raw) return null;
    try {
      const location = JSON.parse(raw);
      if (!isValid(location) || !Number.isFinite(location.timestamp)) return null;
      const age = Date.now() - location.timestamp;
      if (age < 0 || age > maxAgeMs) return null;
      return location;
    } catch (error) {
      console.warn("Saved location could not be read:", error.message);
      return null;
    }
  }

  function clear() {
    try {
      localStorage.removeItem(storageKey);
    } catch (error) {
      console.warn("Saved location could not be cleared:", error.message);
    }
  }

  async function request() {
    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      try {
        const permission = await navigator.permissions.query({ name: "geolocation" });
        if (permission.state === "denied") {
          clear();
          throw Object.assign(new Error("Location permission was denied."), { code: "denied" });
        }
      } catch (error) {
        if (error.code === "denied") throw error;
        console.warn("Location permission status is unavailable:", error.message);
      }
    }
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(Object.assign(new Error("Location services are unavailable."), { code: "unsupported" }));
        return;
      }
      navigator.geolocation.getCurrentPosition(position => {
        const location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          timestamp: Date.now()
        };
        try {
          localStorage.setItem(storageKey, JSON.stringify(location));
        } catch (error) {
          console.warn("Current location could not be saved on this device:", error.message);
        }
        resolve(location);
      }, error => {
        const code = error.code === 1 ? "denied" : error.code === 3 ? "timeout" : "unavailable";
        if (code === "denied") clear();
        reject(Object.assign(new Error(error.message || "Could not get your location."), { code }));
      }, { enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 });
    });
  }

  window.kvLocation = { getSaved, request, clear, isValid };
})();
