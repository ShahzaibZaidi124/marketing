import { useState } from "react";
import { ArrowRight, ArrowUpRight, ChevronDown, Code2 } from "lucide-react";

export default function ServiceCard({ service }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article className={`service-card${expanded ? " service-card-expanded" : ""}`}>
      <div className="service-preview">
        <img src={service.image} alt={`NexTech preview for ${service.category.toLowerCase()}`} loading="lazy" />
        <span className="service-sample-badge">NEXTECH SERVICE</span>
        <span className="service-category-badge">{service.category}</span>
        <div className="service-preview-overlay" aria-hidden="true">
          <span className="service-preview-brand"><Code2 size={13} /> {service.previewBrand}</span>
          <span className="service-preview-title">{service.previewHeadline}</span>
          <span className="service-preview-link">Discover more <ArrowRight size={12} /></span>
        </div>
      </div>
      <div className="service-card-content">
        <div className="sample-seller"><img className="seller-avatar" src="/images/nextech-icon.png" alt="" loading="lazy" /><span><small>Offered by</small><strong>{service.seller}</strong></span></div>
        <h3>{service.title}</h3>
        <p>{service.description}</p>
        <div className="service-card-meta"><span>Starting at</span><strong>PKR {new Intl.NumberFormat("en-PK").format(service.price)}</strong></div>
        {expanded && <p className="service-expanded-note">Compare the Basic, Standard and Premium packages on the service page, then order the one that fits your project.</p>}
        <div className="service-card-actions">
          <button className="market-button market-button-outline service-view-button" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Hide Details" : "View Service"} <ChevronDown size={15} />
          </button>
          {expanded && <a className="service-contact-link" href={`mailto:hello@techstudio.pk?subject=${encodeURIComponent(`Service inquiry: ${service.title}`)}`}>Contact NexTech <ArrowUpRight size={14} /></a>}
        </div>
      </div>
    </article>
  );
}
