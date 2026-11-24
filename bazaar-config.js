const standaloneBazaar = window.location.hostname === "kisaan-bazaar-raghavpokar07.vercel.app";

window.KISAAN_VAANI_CONFIG = {
  apiBaseUrl: standaloneBazaar ? "https://kisaan-vaani-api.onrender.com" : "",
  farmerAppUrl: standaloneBazaar ? "https://kisaan-vaani-api.onrender.com" : "/",
  bazaarHomeUrl: standaloneBazaar ? "/" : "/bazaar"
};
