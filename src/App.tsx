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
import { places, length, solve } from "./domain";
const sample = [1, 2, 3, 4, 5, 6];
export default function App({ state, send }: Props) {
  const [ids, set] = useState(sample);
  const [optimized, opt] = useState(false);
  const route = optimized ? solve(ids) : ids;
  const km = length(route);
  function toggle(id: number) {
    opt(false);
    set(ids.includes(id) ? ids.filter((n) => n !== id) : [...ids, id]);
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
            set(sample);
            opt(false);
          }}
        >
          Load sample
        </button>
      </div>
      <div className="layout">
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
              className="pin"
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
              <div className="row" key={id}>
                <span>{i + 1}</span>
                {places[id].name}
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
            disabled={ids.length < 2}
            onClick={() => send({ type: "dispatch", ids: route })}
          >
            Save run <MoveUpRight />
          </button>
        </aside>
      </div>
      <p className="muted">
        Select map pins to add or remove stops. Choose at least two. Distances
        use a fictional city grid.
      </p>
      {state.trips.map((t) => (
        <div className="panel spread" key={t.id}>
          <b className="row">
            <Check size={16} />
            Run #{t.id} · {t.km.toFixed(1)} km
          </b>
          <small>{t.ids.map((i) => places[i].name).join(" → ")}</small>
          <button
            onClick={() => {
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
