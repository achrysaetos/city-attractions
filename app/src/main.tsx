import { render } from "preact";
import "./style.css";
import "./traveler.css";
import { basemapStyle } from "./map/basemap.ts";
import { loadFirstStyle } from "./map/firstStyle.ts";
import { registerServiceWorker } from "./offline.ts";
import * as S from "./state.ts";
import { dark } from "./theme.ts";
import { App } from "./ui/App.tsx";

declare global {
  interface Window {
    /** Test hook for the Playwright specs in app/e2e. */
    __wander: { map: import("maplibre-gl").Map | null; state: typeof S };
  }
}

// The city and basemap fetches start here, before the map chunk has even downloaded.
S.start();
void loadFirstStyle(basemapStyle(dark.peek())).catch(() => {});
window.__wander = { map: null, state: S };
render(<App />, document.getElementById("ui")!);

/** Offline at launch leaves the list and search working; the map comes up when the connection returns. */
function bootMap(): void {
  Promise.all([import("./map/MapController.ts"), loadFirstStyle(basemapStyle(dark.peek())), import("./map/savedLayer.ts"), import("./map/planLayer.ts"), import("maplibre-gl/dist/maplibre-gl.css")]).then(
    ([{ MapController }, basemap, { installSavedLayer }, { installPlanLayer }]) => {
      const controller = new MapController(document.getElementById("map")!, basemap);
      installSavedLayer(controller.map);
      installPlanLayer(controller.map);
      window.__wander.map = controller.map;
      controller.map.once("idle", () => setTimeout(registerServiceWorker, 1000));
    },
    () => {
      S.setMapIssue("style");
      addEventListener("online", bootMap, { once: true });
    },
  );
}
bootMap();
