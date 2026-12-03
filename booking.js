(() => {
  const page = document.querySelector("[data-booking-api-base]");
  const status = document.querySelector("#booking-system-status");
  const flightList = document.querySelector("#published-flight-list");
  const requestForm = document.querySelector("#route-request-form");
  if (!page || !status || !flightList || !requestForm) return;

  const apiBase = page.dataset.bookingApiBase.trim();
  const requestButton = requestForm.querySelector('button[type="submit"]');
  const apiTokenKey = "ua-ptfs.discord.access-token";

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function accessToken() {
    return sessionStorage.getItem(apiTokenKey);
  }

  function formatDate(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "Time to be announced";
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(date) + " UTC";
  }

  function makeFlightCard(flight) {
    const card = document.createElement("article");
    card.className = "published-flight-card";

    const route = document.createElement("div");
    route.className = "published-flight-route";
    const callsign = document.createElement("span");
    callsign.className = "published-flight-callsign";
    callsign.textContent = flight.callsign;
    const airports = document.createElement("strong");
    airports.textContent = `${flight.departureIcao} → ${flight.arrivalIcao}`;
    route.append(callsign, airports);

    const details = document.createElement("div");
    details.className = "published-flight-details";
    const departure = document.createElement("span");
    departure.textContent = formatDate(flight.departureAt);
    const aircraft = document.createElement("span");
    aircraft.textContent = flight.aircraftType;
    const seats = document.createElement("span");
    seats.textContent = `${flight.seatsAvailable} seat${flight.seatsAvailable === 1 ? "" : "s"} available`;
    details.append(departure, aircraft, seats);

    const bookButton = document.createElement("button");
    bookButton.className = "button button-blue published-flight-book";
    bookButton.type = "button";
    bookButton.textContent = flight.seatsAvailable > 0 ? "Book a seat" : "Fully booked";
    bookButton.disabled = flight.seatsAvailable <= 0;
    bookButton.addEventListener("click", () => bookFlight(flight.id, bookButton));

    card.append(route, details, bookButton);
    return card;
  }

  async function apiRequest(path, options = {}) {
    const { authenticated = false, ...requestOptions } = options;
    const headers = new Headers(requestOptions.headers || {});
    if (requestOptions.body) headers.set("Content-Type", "application/json");
    const token = accessToken();
    if (token && authenticated) headers.set("Authorization", `Bearer ${token}`);

    const response = await fetch(new URL(path, apiBase), {
      ...requestOptions,
      headers,
    });

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error("Your Discord sign-in may have expired. Sign in again and retry.");
      }
      if (response.status === 403) {
        throw new Error("The booking API rejected this request. Check your account permissions.");
      }
      throw new Error(`The booking service returned an error (${response.status}). Please try again later.`);
    }

    return response.status === 204 ? null : response.json();
  }

  async function loadPublishedFlights() {
    flightList.replaceChildren();
    const loading = document.createElement("p");
    loading.className = "booking-loading";
    loading.textContent = "Loading published flights…";
    flightList.append(loading);

    try {
      const result = await apiRequest("/api/flights?status=published");
      if (!result || !Array.isArray(result.flights)) {
        throw new Error("The booking service returned an unexpected flights response.");
      }

      const publishedFlights = result.flights.filter((flight) =>
        flight &&
        typeof flight.id === "string" &&
        flight.status === "published" &&
        typeof flight.callsign === "string" &&
        typeof flight.departureIcao === "string" &&
        typeof flight.arrivalIcao === "string" &&
        typeof flight.aircraftType === "string" &&
        Number.isInteger(flight.seatsAvailable) &&
        flight.seatsAvailable >= 0
      );

      flightList.replaceChildren();
      if (!publishedFlights.length) {
        const empty = document.createElement("div");
        empty.className = "booking-empty-state";
        const title = document.createElement("h3");
        title.textContent = "No published flights to show yet";
        const description = document.createElement("p");
        description.textContent = "Flights appear here after operations creates and publishes them.";
        empty.append(title, description);
        flightList.append(empty);
        setStatus("Booking service connected. There are no created and published flights available yet.");
        return;
      }

      for (const flight of publishedFlights) flightList.append(makeFlightCard(flight));
      setStatus("Showing flights that have been created and published by operations.");
    } catch (error) {
      flightList.replaceChildren();
      setStatus(error instanceof Error ? error.message : "Could not load published flights.", true);
    }
  }

  async function bookFlight(flightId, button) {
    if (!accessToken()) {
      setStatus("Sign in with Discord using the button at the top of the page before booking.", true);
      return;
    }

    button.disabled = true;
    try {
      await apiRequest(`/api/flights/${encodeURIComponent(flightId)}/bookings`, {
        method: "POST",
        authenticated: true,
        body: JSON.stringify({}),
      });
      button.textContent = "Request received";
      setStatus("Your booking request was accepted by the booking service.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not submit your booking.", true);
      button.disabled = false;
    }
  }

  requestForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!accessToken()) {
      setStatus("Sign in with Discord using the button at the top of the page before requesting a route.", true);
      return;
    }

    const formData = new FormData(requestForm);
    const departureIcao = String(formData.get("departureIcao")).trim().toUpperCase();
    const arrivalIcao = String(formData.get("arrivalIcao")).trim().toUpperCase();
    if (departureIcao === arrivalIcao) {
      setStatus("Departure and arrival airports must be different.", true);
      return;
    }

    requestButton.disabled = true;
    setStatus("Sending your route suggestion…");
    try {
      await apiRequest("/api/flight-requests", {
        method: "POST",
        authenticated: true,
        body: JSON.stringify({
          departureIcao,
          arrivalIcao,
          preferredDate: formData.get("preferredDate") || null,
          aircraftType: String(formData.get("aircraftType")).trim(),
          notes: String(formData.get("notes")).trim(),
        }),
      });
      requestForm.reset();
      setStatus("Route suggestion sent for staff review. It is not a flight booking and will not appear in the schedule unless operations creates and publishes it.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not submit your route suggestion.", true);
    } finally {
      requestButton.disabled = false;
    }
  });

  if (!apiBase) {
    requestButton.disabled = true;
    return;
  }

  let parsedApiBase;
  try {
    parsedApiBase = new URL(apiBase);
  } catch {
    setStatus("The booking API address is not configured correctly.", true);
    requestButton.disabled = true;
    return;
  }

  if (parsedApiBase.protocol !== "https:" && parsedApiBase.hostname !== "localhost") {
    setStatus("The booking API must use HTTPS.", true);
    requestButton.disabled = true;
    return;
  }

  setStatus("Connecting to the booking service…");
  requestButton.disabled = false;
  loadPublishedFlights();
})();
