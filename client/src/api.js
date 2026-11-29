export const SLOTS = [['morning', 'Morning (fasting)'], ['after_breakfast', 'After breakfast'], ['after_lunch', 'After lunch'], ['after_dinner', 'After dinner']];
export const slotLabel = (k) => SLOTS.find((s) => s[0] === k)?.[1] ?? k;

export async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Something went wrong.');
  return data;
}
