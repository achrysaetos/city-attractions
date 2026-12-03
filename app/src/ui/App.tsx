import * as S from "../state.ts";

export function App() {
  return <h1 class="sr-only">Wander · {S.city.value.name}</h1>;
}
