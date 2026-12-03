import { useEffect } from "preact/hooks";
import * as S from "../state.ts";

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
