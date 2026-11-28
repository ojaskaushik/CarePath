import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  ArrowRight,
  Clock3,
  HeartPulse,
  MapPin,
  Navigation,
  ShieldCheck,
  Store,
} from "lucide-react";

import { findLocations, findPharmacies } from "../services/pharmacyApi";
import PharmacySearch from "../components/PharmacySearch";
import "../styles/pharmacies.css";

const benefits = [
  {
    icon: MapPin,
    title: "Search by Location",
    description:
      "Search a Canadian city or full postal code. Choose the right location when several match.",
  },
  {
    icon: Clock3,
    title: "Explore Pharmacy Details",
    description:
      "View addresses, contact details, and opening hours when available in OpenStreetMap.",
  },
  {
    icon: Store,
    title: "Discover Local Options",
    description:
      "Explore up to 20 pharmacy listings within 10 km of your selected location.",
  },
];

export default function Pharmacies() {
  const [state, setState] = useState({ status: "initial" });
  const active = useRef(null);
  const generation = useRef(0);
  const resultsRef = useRef(null);

  useEffect(() => () => {
    generation.current += 1;
    active.current?.abort();
  }, []);

  const cancel = () => {
    generation.current += 1;
    active.current?.abort();
    setState({ status: "initial" });
  };

  const search = async (query, selected = null, focusResults = false) => {
    // Candidate/retry controls disappear while loading. Focus a persistent
    // region only for those actions; later responses never move focus.
    if (focusResults) resultsRef.current?.focus();
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const version = ++generation.current;
    setState({ status: "loading" });
    try {
      let location = selected;
      if (!location) {
        const data = await findLocations(query, controller.signal);
        if (version !== generation.current) return;
        if (!Array.isArray(data?.locations)) throw new Error("The server returned invalid location results.");
        if (data.locations.length !== 1) {
          setState({ status: data.locations.length ? "candidates" : "no-location", query, locations: data.locations });
          return;
        }
        location = data.locations[0];
      }
      const data = await findPharmacies(location.id, controller.signal);
      if (version !== generation.current) return;
      if (!Array.isArray(data?.pharmacies)) throw new Error("The server returned invalid pharmacy results.");
      setState({ status: "results", location, pharmacies: data.pharmacies });
    } catch (error) {
      if (version !== generation.current || error.name === "AbortError") return;
      setState({ status: "error", message: error.message, invalidInput: error.invalidLocation, query, selected: error.status === 410 ? null : selected });
    }
  };

  return (
    <main className="care-pharmacies-page">
      <section className="care-pharmacies-hero">
        <div className="care-pharmacies-glow care-pharmacies-glow-right" />
        <div className="care-pharmacies-glow care-pharmacies-glow-left" />

        <div className="care-pharmacies-hero-container">
          <span className="care-pharmacies-badge">
            <Navigation size={16} />
            Pharmacy Finder
          </span>

          <h1 className="care-pharmacies-title">
            Pharmacy Search,
            <span>Closer to You.</span>
          </h1>

          <p className="care-pharmacies-intro">
            Find Canadian pharmacies using OpenStreetMap listings. Search within
            10 km of a city or postal-code centre, with up to 20 results.
          </p>

          <PharmacySearch
            onSearch={search}
            onEdit={cancel}
            loading={state.status === "loading"}
            inputError={state.status === "error" && state.invalidInput ? state.message : ""}
          />

          <div
            ref={resultsRef}
            role="region"
            aria-label="Pharmacy search results"
            tabIndex={-1}
            className="care-pharmacies-search-result"
          >
            <p role="status">
              {state.status === "initial" && "Enter a Canadian city or full postal code to begin. Searches are sent to public OpenStreetMap services; do not enter a home address or personal information."}
              {state.status === "loading" && "Searching for pharmacies…"}
              {state.status === "no-location" && "No matching Canadian location found. Check the spelling, add a province, or try a city instead of a postal code."}
              {state.status === "candidates" && "Several locations match. Choose your location below."}
              {state.status === "results" && `${state.pharmacies.length} pharmacies found near ${state.location.display_name}.`}
            </p>
            <div aria-busy={state.status === "loading"}>
              {state.status === "candidates" && (
                <section aria-labelledby="pharmacy-candidates-heading">
                  <h2 id="pharmacy-candidates-heading">Choose a location</h2>
                  <ul className="care-pharmacy-candidates">
                    {state.locations.map((location) => (
                      <li key={location.id}>
                        <button type="button" onClick={() => search(state.query, location, true)}>{location.display_name}</button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {state.status === "error" && (
                <>
                  {!state.invalidInput && <p role="alert" className="care-pharmacy-error">{state.message}</p>}
                  <button className="care-pharmacy-search-button" type="button" onClick={() => search(state.query, state.selected, true)}>Try again</button>
                </>
              )}
              {state.status === "results" && (
                <section aria-labelledby="pharmacy-results-heading">
                  <h2 id="pharmacy-results-heading">Pharmacy results</h2>
                  <p>Approximate straight-line distances from the selected location. Map centres may not be entrances.</p>
                  {!state.pharmacies.length && <p>No pharmacies found within 10 km. Try a nearby city or another postal code.</p>}
                  <div className="care-pharmacy-results-grid">
                    {state.pharmacies.map((pharmacy) => (
                      <article className="care-pharmacy-result-card" key={pharmacy.id}>
                        <h3>{pharmacy.name || "Name unavailable"}</h3>
                        {pharmacy.address && <p>{pharmacy.address}</p>}
                        <p>{(pharmacy.distance_m / 1000).toFixed(1)} km away (approximate)</p>
                        {pharmacy.phone && <p>Phone: {pharmacy.phone}</p>}
                        {pharmacy.opening_hours && <p>Opening hours (as listed): {pharmacy.opening_hours}</p>}
                        <a href={pharmacy.directions_url} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${pharmacy.name || "unnamed pharmacy"} (opens in a new tab)`}>Directions (new tab)</a>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
          <p className="care-pharmacy-attribution">
            Data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors (new tab)</a>.
            Listings and opening hours may be incomplete or outdated. Confirm details with the pharmacy before visiting.
          </p>
        </div>
      </section>

      <section className="care-pharmacies-benefits">
        <div className="care-pharmacies-benefits-container">
          <div className="care-pharmacies-benefits-header">
            <h2 className="care-pharmacies-benefits-title">
              Pharmacy Information,
              <span> Made Simple.</span>
            </h2>

            <p className="care-pharmacies-benefits-description">
              We're building tools to make exploring nearby
              pharmacy options easier and more convenient.
            </p>
          </div>

          <div className="care-pharmacies-benefits-grid">
            {benefits.map((benefit) => {
              const Icon = benefit.icon;

              return (
                <article
                  key={benefit.title}
                  className="care-pharmacies-benefit-card"
                >
                  <div className="care-pharmacies-benefit-icon">
                    <Icon size={27} strokeWidth={1.8} />
                  </div>

                  <h3 className="care-pharmacies-benefit-title">
                    {benefit.title}
                  </h3>

                  <p className="care-pharmacies-benefit-description">
                    {benefit.description}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="care-pharmacies-cta-section">
        <div className="care-pharmacies-cta">
          <HeartPulse
            size={38}
            className="care-pharmacies-cta-icon"
          />

          <h2 className="care-pharmacies-cta-title">
            Not sure where to start?
          </h2>

          <p className="care-pharmacies-cta-description">
            CarePath is building an accessible way to explore
            health information before deciding on your next step.
          </p>

          <Link
            to="/chat"
            className="care-pharmacies-cta-button"
          >
            Explore CarePath
            <ArrowRight size={19} />
          </Link>

          <p className="care-pharmacies-cta-disclaimer">
            <ShieldCheck size={15} />
            Educational information only. Not medical advice.
          </p>
        </div>
      </section>
    </main>
  );
}
