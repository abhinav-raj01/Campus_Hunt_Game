import { render } from "preact";
import "./styles.css";
import { App } from "./app";

render(<App />, document.getElementById("app")!);

// Offline shell + cached model/wasm (production only; the dev server must not be cached).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  addEventListener(
    "load",
    () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}),
  );
}
