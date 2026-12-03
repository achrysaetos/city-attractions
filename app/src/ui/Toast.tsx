import { useEffect } from "preact/hooks";
import { online } from "../offline.ts";
import * as S from "../state.ts";
import { Icon } from "./icons.tsx";

export function Toast() {
  const t = S.toast.value;
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => S.dismissToast(t.id), t.action ? 9000 : 4500);
    return () => clearTimeout(timer);
  }, [t?.id]);
  return (
    <div class="toast-region" role="status" aria-live="polite">
      {t && (
        <div class="toast" key={t.id}>
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              class="toast-action"
              onClick={() => {
                S.dismissToast(t.id);
                t.action!.run();
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function MapStatus() {
  const loading = S.load.value.status === "loading";
  const issue = S.mapIssue.value;
  return (
    <>
      <div class={`progress${loading ? " is-on" : ""}`} aria-hidden="true" />
      {!online.value ? (
        <div class="map-issue is-quiet" role="status">
          Offline · places and map still work
        </div>
      ) : issue && (
        <div class="map-issue" role="alert">
          <Icon name="retry" size={16} />
          {issue === "style" ? "The map couldn't load. Places still work in the list and search." : "Map tiles aren't loading. Check your connection."}
        </div>
      )}
    </>
  );
}
