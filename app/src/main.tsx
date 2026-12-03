import { render } from "preact";
import "./style.css";
import "./traveler.css";
import * as S from "./state.ts";
import { App } from "./ui/App.tsx";

declare global {
  interface Window {
    /** Test hook for the Playwright specs in app/e2e. */
    __wander: { map: import("maplibre-gl").Map | null; state: typeof S };
  }
}

// The city fetch starts here, before the map chunk has even downloaded.
S.start();
window.__wander = { map: null, state: S };
render(<App />, document.getElementById("ui")!);

Promise.all([import("./map/MapController.ts"), import("./map/savedLayer.ts"), import("./map/planLayer.ts"), import("maplibre-gl/dist/maplibre-gl.css")]).then(
  ([{ MapController }, { installSavedLayer }, { installPlanLayer }]) => {
    const controller = new MapController(document.getElementById("map")!);
    installSavedLayer(controller.map);
    installPlanLayer(controller.map);
    window.__wander.map = controller.map;
  },
  () => S.setMapIssue("style"),
);
