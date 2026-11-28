import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import Pharmacies from "./Pharmacies";
import Features from "../components/Features";
import { readFileSync } from "node:fs";
import { API_BASE_URL } from "../services/apiConfig";

const toronto = { id: "a".repeat(32), display_name: "Toronto, Ontario, Canada" };
const ottawa = { id: "b".repeat(32), display_name: "Ottawa, Ontario, Canada" };
const pharmacy = { id: "node/1", name: "Example Pharmacy", address: "1 Example Street", distance_m: 1250, phone: "555-0100", opening_hours: "Mo-Fr 09:00-17:00", directions_url: "https://www.google.com/maps/dir/?api=1&destination=43,-79" };
const reply = (data, status = 200, headers = {}) => ({ ok: status === 200, status, json: async () => data, headers: new Headers(headers) });
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
let fetchMock;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
function setup() {
  const view = render(<MemoryRouter><Pharmacies /></MemoryRouter>);
  return { ...view, input: screen.getByRole("textbox", { name: "City or postal code" }), button: screen.getByRole("button", { name: "Find Pharmacies" }) };
}
function submit(input, query = "Toronto") {
  fireEvent.change(input, { target: { value: query } });
  fireEvent.click(screen.getByRole("button", { name: "Find Pharmacies" }));
}
function successful(locations = [toronto], pharmacies = [pharmacy]) {
  fetchMock.mockResolvedValueOnce(reply({ locations })).mockResolvedValueOnce(reply({ pharmacies }));
}

it("shows instructions, accessible search, attribution and limitations without fetching", () => {
  const { input } = setup();
  expect(screen.getByRole("status").textContent).toContain("Enter a Canadian city");
  expect(input.getAttribute("aria-describedby")).toBe("pharmacy-search-note");
  expect(screen.getByRole("link", { name: /OpenStreetMap contributors/ }).href).toBe("https://www.openstreetmap.org/copyright");
  expect(screen.getByText(/Listings and opening hours may be incomplete/)).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("submits a trimmed query and displays fields and external directions", async () => {
  successful(); const { input } = setup(); submit(input, "  Toronto  ");
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(fetchMock.mock.calls[0][0]).toBe(`${API_BASE_URL}/api/v1/pharmacies/locations`);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ query: "Toronto" });
  expect(fetchMock.mock.calls[1][0]).toBe(`${API_BASE_URL}/api/v1/pharmacies/search`);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ location_id: toronto.id, radius_m: 10000, limit: 20 });
  for (const [, options] of fetchMock.mock.calls) expect(options.credentials).toBe("omit");
  expect(screen.getByText("1.3 km away (approximate)")).toBeTruthy();
  expect(screen.getByText(pharmacy.address)).toBeTruthy();
  expect(screen.getByText(`Phone: ${pharmacy.phone}`)).toBeTruthy();
  expect(screen.getByText(`Opening hours (as listed): ${pharmacy.opening_hours}`)).toBeTruthy();
  const link = screen.getByRole("link", { name: /Directions to Example Pharmacy/ });
  expect(link.getAttribute("href")).toBe(pharmacy.directions_url);
  expect(link.getAttribute("rel")).toContain("noopener");
});

it("waits for a location choice when ambiguous", async () => {
  successful([toronto, ottawa]); const { input } = setup(); submit(input);
  const choice = await screen.findByRole("button", { name: ottawa.display_name });
  expect(fetchMock).toHaveBeenCalledTimes(1); fireEvent.click(choice);
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).location_id).toBe(ottawa.id);
});

it("shows loading and prevents duplicate submissions", async () => {
  const pending = deferred(); fetchMock.mockReturnValueOnce(pending.promise);
  const { input, button } = setup(); submit(input);
  expect(button.disabled).toBe(true);
  expect(screen.getByRole("status").textContent).toContain("Searching");
  fireEvent.submit(button.closest("form")); fireEvent.click(button);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(reply({ locations: [] })));
  expect(button.disabled).toBe(false);
});

it("shows no matching location without searching pharmacies", async () => {
  fetchMock.mockResolvedValueOnce(reply({ locations: [] }));
  const { input } = setup(); submit(input);
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("No matching Canadian location"));
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("shows an empty pharmacy result", async () => {
  successful([toronto], []); const { input } = setup(); submit(input);
  expect(await screen.findByText(/No pharmacies found within 10 km/)).toBeTruthy();
});

it("does not invent missing fields", async () => {
  successful([toronto], [{ ...pharmacy, name: null, address: null, phone: null, opening_hours: null }]);
  const { input } = setup(); submit(input);
  await screen.findByRole("heading", { name: "Name unavailable" });
  expect(screen.queryByText(/^Phone:/)).toBeNull();
  expect(screen.queryByText(/^Opening hours/)).toBeNull();
  expect(screen.queryByText(pharmacy.address)).toBeNull();
});

it("rejects blank input and links its error to the input", () => {
  const { input, button } = setup(); fireEvent.click(button);
  expect(screen.getByRole("alert").textContent).toContain("Please enter");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([422, 429, 502, 503, 504])("handles HTTP %s without automatic retries", async (status) => {
  fetchMock.mockResolvedValueOnce(reply({}, status, { "Retry-After": "60" }));
  const { input } = setup(); submit(input);
  expect((await screen.findByRole("alert")).textContent).toContain("Wait at least 60 seconds");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("retries a network failure only when requested", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch")); successful();
  const { input } = setup(); submit(input);
  expect((await screen.findByRole("alert")).textContent).toContain("Check your connection");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("retries a selected location without repeating geocoding", async () => {
  fetchMock.mockResolvedValueOnce(reply({ locations: [toronto, ottawa] })).mockResolvedValueOnce(reply({}, 503)).mockResolvedValueOnce(reply({ pharmacies: [pharmacy] }));
  const { input } = setup(); submit(input);
  fireEvent.click(await screen.findByRole("button", { name: ottawa.display_name }));
  await screen.findByRole("alert"); fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(fetchMock.mock.calls[2][0]).toContain("/search");
});

it("re-geocodes an expired selection", async () => {
  fetchMock.mockResolvedValueOnce(reply({ locations: [toronto, ottawa] })).mockResolvedValueOnce(reply({}, 410));
  successful(); const { input } = setup(); submit(input);
  fireEvent.click(await screen.findByRole("button", { name: toronto.display_name }));
  await screen.findByRole("alert"); fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(fetchMock.mock.calls[2][0]).toContain("/locations");
});

it.each(["geocoding", "pharmacies"])("ignores stale %s responses after a newer search", async (stage) => {
  const pending = deferred();
  if (stage === "pharmacies") fetchMock.mockResolvedValueOnce(reply({ locations: [toronto] }));
  fetchMock.mockReturnValueOnce(pending.promise);
  const { input } = setup(); submit(input);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(stage === "pharmacies" ? 2 : 1));
  const signal = fetchMock.mock.calls.at(-1)[1].signal;
  successful([ottawa], []); submit(input, "Ottawa");
  await screen.findByText(/No pharmacies found within 10 km/);
  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve(reply(stage === "pharmacies" ? { pharmacies: [pharmacy] } : { locations: [toronto] })));
  expect(screen.getByRole("status").textContent).toContain(ottawa.display_name);
  expect(screen.queryByRole("heading", { name: pharmacy.name })).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(stage === "pharmacies" ? 4 : 3);
});

it("aborts on unmount", () => {
  fetchMock.mockReturnValueOnce(new Promise(() => {}));
  const { input, unmount } = setup(); submit(input);
  const signal = fetchMock.mock.calls[0][1].signal; unmount();
  expect(signal.aborted).toBe(true);
});

it("links the homepage pharmacy feature to the finder", () => {
  render(<MemoryRouter><Features /></MemoryRouter>);
  expect(screen.getByRole("link", { name: /^Find Nearby Pharmacies/ }).getAttribute("href")).toBe("/pharmacies");
});

it("accepts a full Canadian postal-code search", async () => {
  successful(); const { input } = setup(); submit(input, "m5v 2t6");
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).query).toBe("m5v 2t6");
});

it.each([null, { locations: null }])("shows a safe error for an invalid response %j", async (data) => {
  fetchMock.mockResolvedValueOnce(reply(data));
  const { input } = setup(); submit(input);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Pharmacy results" })).toBeNull();
});

it("ignores an older request failure after newer results arrive", async () => {
  let reject;
  fetchMock.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  const { input } = setup(); submit(input);
  successful([ottawa], []); submit(input, "Ottawa");
  await screen.findByText(/No pharmacies found within 10 km/);
  await act(async () => reject(new TypeError("Old request failed")));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain(ottawa.display_name);
});

it("announces loading outside the busy results region, then announces results once", async () => {
  const pending = deferred(); fetchMock.mockReturnValueOnce(pending.promise);
  const { input } = setup(); submit(input);
  const status = screen.getByRole("status");
  const region = screen.getByRole("region", { name: "Pharmacy search results" });
  expect(status.textContent).toBe("Searching for pharmacies…");
  expect(status.closest('[aria-busy="true"]')).toBeNull();
  expect(region.querySelector("[aria-busy]").getAttribute("aria-busy")).toBe("true");
  fetchMock.mockResolvedValueOnce(reply({ pharmacies: [pharmacy] }));
  await act(async () => pending.resolve(reply({ locations: [toronto] })));
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(status.textContent).toContain("1 pharmacies found");
  expect(region.querySelector("[aria-busy]").getAttribute("aria-busy")).toBe("false");
});

it.each(["success", "error"])("keeps candidate-selection focus on a stable region through %s", async (outcome) => {
  const pending = deferred();
  fetchMock.mockResolvedValueOnce(reply({ locations: [toronto, ottawa] })).mockReturnValueOnce(pending.promise);
  const { input } = setup(); submit(input);
  const choice = await screen.findByRole("button", { name: ottawa.display_name });
  choice.focus(); fireEvent.click(choice);
  const region = screen.getByRole("region", { name: "Pharmacy search results" });
  expect(document.activeElement).toBe(region);
  expect(screen.queryByRole("button", { name: ottawa.display_name })).toBeNull();
  await act(async () => pending.resolve(outcome === "success" ? reply({ pharmacies: [pharmacy] }) : reply({}, 503)));
  expect(document.activeElement).toBe(region);
  if (outcome === "error") {
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe("");
  } else {
    expect(screen.getByRole("heading", { name: pharmacy.name })).toBeTruthy();
  }
});

it("does not move focus on a normal search or when a user moves away during loading", async () => {
  const pending = deferred(); fetchMock.mockReturnValueOnce(pending.promise);
  const { input } = setup(); input.focus(); submit(input);
  expect(document.activeElement).toBe(input);
  fetchMock.mockResolvedValueOnce(reply({ pharmacies: [pharmacy] }));
  const attribution = screen.getByRole("link", { name: /OpenStreetMap contributors/ });
  attribution.focus();
  await act(async () => pending.resolve(reply({ locations: [toronto] })));
  await screen.findByRole("heading", { name: pharmacy.name });
  expect(document.activeElement).toBe(attribution);
});

it("does not reclaim focus after candidate selection if the user returns to the input", async () => {
  const pending = deferred();
  fetchMock.mockResolvedValueOnce(reply({ locations: [toronto, ottawa] })).mockReturnValueOnce(pending.promise);
  const { input } = setup(); submit(input);
  const choice = await screen.findByRole("button", { name: ottawa.display_name });
  choice.focus(); fireEvent.click(choice);
  input.focus();
  await act(async () => pending.resolve(reply({ pharmacies: [pharmacy] })));
  expect(document.activeElement).toBe(input);
});

it("preserves meaningful focus when retry disappears", async () => {
  const pending = deferred();
  fetchMock.mockResolvedValueOnce(reply({}, 503)).mockReturnValueOnce(pending.promise);
  const { input } = setup(); submit(input);
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus(); fireEvent.click(retry);
  const region = screen.getByRole("region", { name: "Pharmacy search results" });
  expect(document.activeElement).toBe(region);
  await act(async () => pending.resolve(reply({ locations: [] })));
  expect(document.activeElement).toBe(region);
  expect(screen.getByRole("status").textContent).toContain("No matching Canadian location");
});

it("associates location validation errors with the input and clears them on edit", async () => {
  fetchMock.mockResolvedValueOnce(reply({}, 422));
  const { input } = setup(); submit(input, "invalid postcode");
  const error = await screen.findByRole("alert");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.getAttribute("aria-describedby")).toBe(error.id);
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  fireEvent.change(input, { target: { value: "Toronto" } });
  expect(input.getAttribute("aria-invalid")).toBe("false");
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([429, 502, 503, 504, "network"])("does not mark location input invalid for %s errors", async (error) => {
  if (error === "network") fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  else fetchMock.mockResolvedValueOnce(reply({}, error));
  const { input } = setup(); submit(input);
  await screen.findByRole("alert");
  expect(input.getAttribute("aria-invalid")).toBe("false");
  expect(input.getAttribute("aria-describedby")).toBe("pharmacy-search-note");
});

it("does not attribute search-endpoint validation failures to location text", async () => {
  fetchMock.mockResolvedValueOnce(reply({ locations: [toronto] })).mockResolvedValueOnce(reply({}, 422));
  const { input } = setup(); submit(input);
  expect((await screen.findByRole("alert")).textContent).toContain("Search settings are invalid");
  expect(input.getAttribute("aria-invalid")).toBe("false");
});


it("keeps placeholder and CTA text contrast at or above 4.5:1", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync("src/styles/pharmacies.css", "utf8");
  document.head.append(style);
  try {
    const { input } = setup();
    const cta = screen.getByRole("link", { name: "Explore CarePath" });
    const rule = (selector) => [...style.sheet.cssRules].find((entry) => entry.selectorText === selector);
    const luminance = (colour) => {
      const probe = document.createElement("span");
      probe.style.color = colour;
      const channels = probe.style.color.match(/[0-9.]+/g).slice(0, 3).map(Number);
      const linear = channels.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return linear.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    };
    const contrast = (foreground, background) => {
      const values = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
      return (values[1] + 0.05) / (values[0] + 0.05);
    };
    const placeholderStyle = rule(".care-pharmacy-input::placeholder").style;
    expect(placeholderStyle.opacity).toBe("1");
    const placeholder = placeholderStyle.color;
    const formBackground = getComputedStyle(input.closest("form")).backgroundColor;
    expect(contrast(placeholder, formBackground)).toBeGreaterThanOrEqual(4.5);
    const ctaStyle = getComputedStyle(cta);
    expect(contrast(ctaStyle.color, ctaStyle.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    const hoverBackground = rule(".care-pharmacies-cta-button:hover").style.backgroundColor;
    expect(contrast(ctaStyle.color, hoverBackground)).toBeGreaterThanOrEqual(4.5);
  } finally {
    style.remove();
  }
});
