export function getOrCreateClientId(): string {
  if (typeof window === "undefined") {
    return "server";
  }
  const key = "cozycast:clientId";
  let id = window.sessionStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    window.sessionStorage.setItem(key, id);
  }
  return id;
}
