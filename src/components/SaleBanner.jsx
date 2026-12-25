import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import SaleCountdown from "./SaleCountdown.jsx";

export default function SaleBanner() {
  return (
    <aside className="sale-banner" aria-label="NexTech New Year Sale 2027">
      <div className="sale-banner-inner">
        <div className="sale-banner-copy">
          <span className="sale-banner-tag">NexTech New Year Sale 2027</span>
          <div className="sale-banner-offer-row">
            <strong className="sale-banner-offer">20% OFF</strong>
            <span className="sale-banner-sub">Celebrate the New Year with special savings!</span>
          </div>
          <p className="sale-banner-dates">
            <span>Sale starts: 27 December 2026, 8:00 PM PKT.</span>
            <span>Sale ends: 2 January 2027, 11:59 PM PKT.</span>
          </p>
        </div>
        <div className="sale-banner-actions">
          <SaleCountdown variant="compact" />
          <Link className="market-button market-button-primary sale-banner-cta" to="/services">
            Explore Services <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </aside>
  );
}
