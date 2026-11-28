import { API_BASE_URL } from "./apiConfig";

async function post(path, body, signal) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/pharmacies/${path}`, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Unable to connect. Check your connection and try again.");
  }
  if (!response.ok) {
    const messages = {
      422: path === "locations"
        ? "Enter a Canadian city, optionally followed by province, or a full postal code."
        : "Search settings are invalid. Please start a new location search.",
      410: "Your location selection expired. Search for your location again.",
      429: "Search rate limit reached. Please wait before trying again.",
      502: "The location provider could not complete your search. Please try again later.",
      503: "Search is busy or temporarily unavailable. Please try again later.",
      504: "The location provider timed out. Please try again later.",
    };
    const error = new Error(messages[response.status] || "Unable to complete your search. Please try again later.");
    error.status = response.status;
    error.invalidLocation = path === "locations" && response.status === 422;
    const retryAfter = response.headers.get("Retry-After");
    if (/^\d+$/.test(retryAfter)) error.message += ` Wait at least ${retryAfter} seconds.`;
    throw error;
  }
  try {
    return await response.json();
  } catch {
    throw new Error("The server returned an unreadable response. Please try again later.");
  }
}

export function findLocations(query, signal) {
  return post("locations", { query }, signal);
}

export function findPharmacies(locationId, signal) {
  return post("search", { location_id: locationId, radius_m: 10000, limit: 20 }, signal);
}
