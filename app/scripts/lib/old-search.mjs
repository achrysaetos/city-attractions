// The search filter shipped in PR 1 (app/src/main.ts), kept only to score the baseline.
export const oldSearch = (places, query) => {
  const q = query.trim().toLowerCase();
  return q.length < 2 ? [] : places.filter((p) => p.name.toLowerCase().includes(q) || p.local?.toLowerCase().includes(q)).slice(0, 8);
};
