import { ArrowRight, Code2 } from "lucide-react";
import { Link } from "react-router-dom";

export default function ServiceCard({ service }) {
  return (
    <article className="service-card">
      <Link className="service-preview" to={`/services/${service.id}`} aria-label={`View ${service.title}`}>
        <img src={service.image} alt={`NexTech preview for ${service.category.toLowerCase()}`} loading="lazy" />
        <span className="service-sample-badge">NEXTECH SERVICE</span>
        <span className="service-category-badge">{service.category}</span>
        <div className="service-preview-overlay" aria-hidden="true">
          <span className="service-preview-brand"><Code2 size={13} /> {service.previewBrand}</span>
          <span className="service-preview-title">{service.previewHeadline}</span>
          <span className="service-preview-link">Discover more <ArrowRight size={12} /></span>
        </div>
      </Link>
      <div className="service-card-content">
        <div className="sample-seller"><img className="seller-avatar" src="/images/nextech-icon.png" alt="" loading="lazy" /><span><small>Offered by</small><strong>{service.seller}</strong></span></div>
        <h3><Link to={`/services/${service.id}`}>{service.title}</Link></h3>
        <p>{service.description}</p>
        <div className="service-card-meta"><span>Starting at</span><strong>PKR {new Intl.NumberFormat("en-PK").format(service.price)}</strong></div>
        <div className="service-card-actions">
          <Link className="market-button market-button-outline service-view-button" to={`/services/${service.id}`}>
            View Service <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </article>
  );
}
