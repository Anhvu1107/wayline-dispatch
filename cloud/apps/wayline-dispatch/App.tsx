import { useCanEdit } from "../../shared/AccountPanel";
import type { Props } from "./main";

import { useState } from "react";
import {
  Route,
  Warehouse,
  ArrowDown,
  MoveUpRight,
  Waypoints,
  Check,
} from "lucide-react";
import { places, length, solve, itinerary, runCSV } from "./domain";
const sample = [1, 2, 3, 4, 5, 6];
export default function App({ state, send }: Props) {
  const readOnly = !useCanEdit();
  const [ids, set] = useState(sample);
  const [optimized, opt] = useState(false);
  const route = optimized ? solve(ids) : ids;
  const [departure, depart] = useState("09:00");
  const [hover, mark] = useState<number>();
  const km = length(route);
  const legs = itinerary(route, departure);
  function move(index: number, delta: number) {
    const copy = [...route];
    copy.splice(index, 1);
    copy.splice(index + delta, 0, route[index]);
    set(copy);
    opt(false);
  }
  function toggle(id: number) {
    opt(false);
    set(route.includes(id) ? route.filter((n) => n !== id) : [...route, id]);
  }
  return (
    <main className="stack">
      <header className="spread">
        <div className="brand">
          <Route />
          Wayline
        </div>
        <div className="pill">
          <Warehouse size={16} /> North terminal &nbsp; / &nbsp; Depot 01
        </div>
      </header>
      <div className="spread">
        <h1>Route planner</h1>
        <button
          onClick={() => {
            depart("09:00");
            set(sample);
            opt(false);
          }}
        >
          Load sample
        </button>
      </div>
      <div className="layout">
        <div className="stack dispatch">
          <section className="map">
            <svg
              viewBox="0 0 720 510"
              role="img"
              aria-label="Schematic city map and closed delivery route"
            >
              <defs>
                <pattern
                  id="streets"
                  width="84"
                  height="61"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(-18)"
                >
                  <rect width="84" height="61" fill="#fffef7" />
                  <rect width="77" height="55" fill="#e6e6dc" rx="5" />
                  <path d="M32 0V55M0 29H32" stroke="#f9f9f2" strokeWidth="3" />
                </pattern>
              </defs>
              <rect width="720" height="510" fill="url(#streets)" />
              <path
                fill="#c1dbb4"
                d="M34 90l98 -32 36 104-99 33zM456 260l120 -39 25 74-120 39zM72 450l93 -29 40 101H95z"
              />
              <path
                d="M-30 340Q120 480 290 228T780 155"
                fill="none"
                stroke="#b1dbe4"
                strokeWidth="38"
              />
              <path
                d="M-30 200L750 411M300 -10L490 540M50 20L620 560"
                stroke="#fffdf4"
                strokeWidth="11"
              />
              {["OAK PARK", "MIDTOWN", "RIVERSIDE"].map((l, i) => (
                <text
                  key={l}
                  x={[45, 294, 558][i]}
                  y={[71, 312, 53][i]}
                  fontSize="13"
                  fontWeight="700"
                  fill="#737e6c"
                  letterSpacing="2"
                >
                  {l}
                </text>
              ))}
              <polyline
                points={[0, ...route, 0]
                  .map((i) => places[i].x + "," + places[i].y)
                  .join(" ")}
                fill="none"
                stroke="#175342"
                strokeWidth="5"
                strokeLinejoin="round"
                strokeDasharray={optimized ? "" : "10 5"}
              />
            </svg>
            {places.map(({ id, name, x, y }) => (
              <button
                disabled={!id}
                key={id}
                title={name}
                aria-label={name}
                aria-pressed={route.includes(id)}
                className={hover === id ? "pin selected" : "pin"}
                onFocus={() => mark(id)}
                onBlur={() => mark(undefined)}
                onMouseEnter={() => mark(id)}
                onMouseLeave={() => mark(undefined)}
                onClick={() => toggle(id)}
                style={{ left: x / 7.2 + "%", top: y / 5.1 + "%" }}
              >
                {!id ? (
                  <Warehouse />
                ) : route.includes(id) ? (
                  route.indexOf(id) + 1
                ) : (
                  "+"
                )}
              </button>
            ))}
          </section>
          <div className="spread timeline">
            <label className="row">
              Leave at
              <input
                aria-label="Departure time"
                type="time"
                value={departure}
                onChange={(e) => {
                  if (e.target.value) depart(e.target.value);
                }}
              />
            </label>
            <b>Return · {legs.at(-1)!.eta}</b>
            {route.length >= 2 && (
              <a
                className="button"
                download="dispatch.csv"
                href={
                  "data:text/csv;charset=utf-8," +
                  encodeURIComponent(runCSV(route, departure))
                }
              >
                Export CSV
              </a>
            )}
          </div>
        </div>
        <aside className="stack panel">
          <div className="spread">
            <h2>Run sheet</h2>
            <span className="pill">{ids.length} stops</span>
          </div>
          <div className="metric">
            <strong>{km.toFixed(1)} km</strong>
            <p>
              {optimized
                ? (length(ids) - km).toFixed(1) + " km saved"
                : "Round trip · Straight line"}
            </p>
          </div>
          <button disabled={ids.length < 2} onClick={() => opt(!optimized)}>
            <Waypoints />
            {optimized ? "Restore order" : "Optimize route"}
          </button>
          <div className="list">
            {route.map((id, i) => (
              <div
                className={hover === id ? "row selected" : "row"}
                key={id}
                onMouseEnter={() => mark(id)}
                onMouseLeave={() => mark(undefined)}
              >
                <span>{i + 1}</span>
                <div className="stop">
                  {places[id].name}
                  <small>
                    {legs[i].eta} · {legs[i].km.toFixed(1)} km
                  </small>
                </div>
                <button
                  disabled={!i}
                  aria-label={"Move " + places[id].name + " up"}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </button>
                <button
                  disabled={i === route.length - 1}
                  aria-label={"Move " + places[id].name + " down"}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <button
                  aria-label={"Remove " + places[id].name}
                  onClick={() => toggle(id)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <small className="row">
            <ArrowDown size={14} />
            Return to North terminal
          </small>
          <button
            className="primary"
            disabled={readOnly || ids.length < 2}
            onClick={() => send({ type: "dispatch", ids: route, departure })}
          >
            Save run <MoveUpRight />
          </button>
        </aside>
      </div>
      <p className="muted">
        Select map pins to add or remove stops. Choose at least two. Distances
        use a fictional city grid. Arrival estimates assume 25 km/h and five
        minutes per stop.
      </p>
      {state.trips.map((t) => (
        <div className="panel spread" key={t.id}>
          <b className="row">
            <Check size={16} />
            Run #{t.id} · {t.km.toFixed(1)} km · {t.departure ?? "09:00"}
          </b>
          <small>{t.ids.map((i) => places[i].name).join(" → ")}</small>
          <button
            onClick={() => {
              depart(t.departure ?? "09:00");
              set(t.ids);
              opt(false);
            }}
          >
            Load run
          </button>
        </div>
      ))}
    </main>
  );
}
