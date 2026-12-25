import { useEffect, useState } from "react";
import { SALE_PHASE, getSaleCountdown } from "../lib/saleCountdown.js";

const units = [
  { key: "days", label: "Days" },
  { key: "hours", label: "Hours" },
  { key: "minutes", label: "Minutes" },
  { key: "seconds", label: "Seconds" },
];

const pad = (value) => String(value).padStart(2, "0");

export default function SaleCountdown({ variant = "compact" }) {
  const [countdown, setCountdown] = useState(() => getSaleCountdown(Date.now()));

  useEffect(() => {
    const timer = setInterval(() => setCountdown(getSaleCountdown(Date.now())), 1000);
    return () => clearInterval(timer);
  }, []);

  if (countdown.phase === SALE_PHASE.ENDED) {
    return (
      <p className={`sale-countdown sale-countdown-${variant} sale-countdown-ended`}>
        Sale Ended
      </p>
    );
  }

  const status = countdown.phase === SALE_PHASE.BEFORE ? "Sale starts in" : "Sale ends in";

  return (
    <div className={`sale-countdown sale-countdown-${variant}`} role="timer" aria-live="off">
      <span className="sale-countdown-status">{status}</span>
      <div className="sale-countdown-units">
        {units.map(({ key, label }) => (
          <span className="sale-countdown-unit" key={key}>
            <strong className="sale-countdown-value">{pad(countdown[key])}</strong>
            <span className="sale-countdown-label">{label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
