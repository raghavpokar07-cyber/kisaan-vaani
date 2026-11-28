window.KISAAN_VAANI_CONFIG = {
  apiBaseUrl: "",
  farmerAppUrl: "/",
  bazaarHomeUrl: "/bazaar"
};

if (window.location.hostname === "kisaan-bazaar-raghavpokar07.vercel.app") {
  Object.assign(window.KISAAN_VAANI_CONFIG, {
    apiBaseUrl: "https://kisaan-vaani-api.onrender.com",
    farmerAppUrl: "https://kisaan-vaani-raghavpokar07.vercel.app",
    bazaarHomeUrl: "/"
  });
}
