import { createRoot } from "react-dom/client";
import "@fontsource-variable/roboto-flex/wdth.css";
import "./tokens.css";
import "./app.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(<App />);

// the first visit reloads once so the service worker can switch on multi-threading
if (import.meta.env.PROD) navigator.serviceWorker?.register("./sw.js").then(() => navigator.serviceWorker.ready).then(() => {
  if (!crossOriginIsolated && !window.appBusy && !sessionStorage.getItem("coi")) { sessionStorage.setItem("coi", "1"); location.reload(); }
}).catch(() => {});
