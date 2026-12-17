import { ArrowRight, Moon, Sun } from "lucide-react";
import AnimatedNumber from "../AnimatedNumber.jsx";

const kwText = n => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const fmt = n => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

function Breakdown({ arrays }) {
  return <table className="ds-breakdown" aria-label="Array breakdown">
    <thead>
      <tr>
        <th scope="col">Surface<small>Tilt · Azimuth</small></th>
        <th scope="col">Panels<small>kW DC</small></th>
        <th scope="col">Factor</th>
        <th scope="col">kWh<small>Year 1</small></th>
      </tr>
    </thead>
    <tbody>
      {arrays.map(a => <tr key={a.surfaceId}>
        <th scope="row">{a.name}<small>{a.tiltDeg}° · {a.azimuthDeg}°</small></th>
        <td>{a.count}<small>{a.kw}</small></td>
        <td>{a.factor}×{a.shadeLoss > 0.005 && <small>−{Math.round(a.shadeLoss * 100)}% shade</small>}</td>
        <td>{fmt(a.annualKwh)}</td>
      </tr>)}
    </tbody>
  </table>;
}

export default function DesignResults({ est, panel, date, time, sun, rate, costPerWatt, onApplyDesign }) {
  const { kw, panels, annualKwh } = est;
  const daylight = sun.altitudeDeg > 0;
  const SunIcon = daylight ? Sun : Moon;
  const day = new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { dateStyle: "medium" });
  return <section className="card sticky-results reveal ds-results" id="designer-results" aria-label="Design estimate">
    <h2 className="mono ds-label"><Sun size={18} aria-hidden="true" /> Design estimate</h2>
    <div className="ds-total" aria-live="polite" aria-atomic="true">
      <span aria-hidden="true"><AnimatedNumber value={kw} format={kwText} /></span>
      <span className="ds-sr">{kwText(kw)}</span> <small>kW DC</small>
    </div>
    <div className="ds-note">{panels} {panels === 1 ? "module" : "modules"} × {panel.watts} W</div>
    <dl>
      <div><dt>Annual production</dt><dd>{fmt(annualKwh)} kWh</dd></div>
      {est.offsetPct != null && <div><dt>Usage offset</dt><dd>{fmt(est.offsetPct)}%</dd></div>}
      {est.shadeAvg > 0.005 && <div><dt>Self-shading loss</dt><dd>−{fmt(est.shadeAvg * 100)}%</dd>
        <small>Hourly sun-path ray cast against the modeled house.</small></div>}
      {rate > 0 && <div><dt>Annual energy value</dt><dd>${fmt(est.annualSavings)}</dd>
        <small>Assumes every kWh offsets the retail rate.</small></div>}
      <div><dt>Estimated cost</dt><dd>${fmt(est.grossCost)}</dd>
        <small>At ${costPerWatt.toFixed(2)}/W before incentives</small></div>
    </dl>
    {onApplyDesign && <button className="btn btn-gold" disabled={kw <= 0}
      onClick={() => onApplyDesign({ kw, panels, annualKwh })}>
      Send to Residential sizing <ArrowRight size={17} aria-hidden="true" />
    </button>}
    {panels > 0 && <>
      <Breakdown arrays={est.arrays} />
      <p className="ds-note">Factor compares sunlight on each surface with a horizontal panel.</p>
    </>}
    <div className="ds-sun">
      <SunIcon size={18} aria-hidden="true" />
      <div>Sun preview · {day} · {time}
        <small>{daylight ? `${fmt(sun.altitudeDeg)}° altitude · ${fmt(sun.azimuthDeg)}° azimuth` : "Below the horizon"} · Solar time</small>
      </div>
    </div>
    <p className="ds-note">Year one only. A 25-year projection also needs panel degradation and future electricity rates.</p>
    <p className="ds-note">Preliminary estimate: sun-path orientation factor and hourly self-shading from the modeled house (no trees or neighboring buildings). Use the Residential calculator for the full financial model.</p>
  </section>;
}
