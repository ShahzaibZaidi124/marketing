import { useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Check,
  Clock3,
  Code2,
  Flag,
  MonitorSmartphone,
} from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import ReportForm from "../components/ReportForm.jsx";
import CatalogFallbackNotice from "../components/CatalogFallbackNotice.jsx";
import { serviceDetailsByCategory, servicePackages } from "../data/services.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useMarketplace } from "../context/MarketplaceContext.jsx";
import { useSaleCountdown } from "../components/SaleCountdown.jsx";
import { getSalePricing } from "../lib/saleCountdown.js";

const frequentlyAskedQuestions = [
  {
    question: "What information does NexTech need?",
    answer: "Share your goals, content, brand assets and any references you have. The exact requirements are confirmed with the NexTech team before an order begins.",
  },
  {
    question: "Can I request changes?",
    answer: "Yes. Every package includes minor corrections as revisions. The number of revisions is listed for each package, and larger changes can be agreed before work starts.",
  },
  {
    question: "How long does delivery take?",
    answer: "Delivery time is listed on each package. Actual timing depends on the agreed scope and on how quickly your content and feedback are ready.",
  },
  {
    question: "Is anything charged separately?",
    answer: "Hosting, domains, paid third-party services and advertising are excluded from package prices unless separately agreed with NexTech.",
  },
];

function ServiceGallery({ service, images, selectedImage, onSelectImage }) {
  return (
    <section className="service-gallery" aria-label="Service image gallery">
      <div className="service-gallery-main">
        <img src={images[selectedImage].src} alt={images[selectedImage].alt} />
        <span className="browse-sample-badge">NEXTECH SERVICE</span>
      </div>
      <div className="service-gallery-thumbnails" aria-label="Choose a preview image">
        {images.map((image, index) => (
          <button
            className={index === selectedImage ? "service-gallery-thumb active" : "service-gallery-thumb"}
            key={image.src}
            type="button"
            aria-label={`Show preview ${index + 1} for ${service.category}`}
            aria-pressed={index === selectedImage}
            onClick={() => onSelectImage(index)}
          >
            <img src={image.src} alt="" loading="lazy" />
          </button>
        ))}
      </div>
    </section>
  );
}

function formatPackagePrice(price) {
  return `PKR ${new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 }).format(price)}`;
}

function hasValidPrice(price) {
  return price !== null && price !== undefined && price !== "" && Number.isFinite(Number(price)) && Number(price) >= 0;
}

function PricingPackage({ packageOption, selected, onSelect, serviceId, nowMs }) {
  const isMonthly = packageOption.billingPeriod === "monthly";
  const pricing = hasValidPrice(packageOption.price) ? getSalePricing(packageOption.price, nowMs) : null;
  const inputId = `service-package-${serviceId}-${packageOption.id}`;
  return (
    <article className={`service-package${selected ? " service-package-selected" : ""}`}>
      <input
        id={inputId}
        type="radio"
        name="service-package"
        value={packageOption.id}
        checked={selected}
        onChange={onSelect}
      />
      <label className="service-package-select" htmlFor={inputId}>
        <span className="service-package-top">
          <span><strong>{packageOption.name}</strong><small>{isMonthly ? "Monthly" : "One-time"}</small></span>
          <span className="service-package-radio" aria-hidden="true"><span /></span>
        </span>
        {pricing?.discountActive ? (
          <span className="service-package-sale-pricing">
            <span className="service-package-original-price"><s>{formatPackagePrice(pricing.originalPrice)}</s></span>
            <span className="service-package-sale-line">
              <strong className="service-package-price service-package-discounted-price">{formatPackagePrice(pricing.price)}</strong>
              <span className="service-package-discount-badge">-20%</span>
              {isMonthly && <small className="service-package-monthly">/ month</small>}
            </span>
          </span>
        ) : (
          <span className="service-package-price">{pricing ? formatPackagePrice(pricing.originalPrice) : "Price unavailable"}{isMonthly ? " / month" : ""}</span>
        )}
        <span className="service-package-summary">{packageOption.summary}</span>
        <span className="service-package-divider" />
        <span className="service-package-delivery"><Clock3 size={15} /> {packageOption.deliveryDays}-day delivery</span>
        <span className="service-package-features">
          {packageOption.features.map((feature) => <span key={feature}><Check size={14} /> {feature}</span>)}
        </span>
        <span className="service-package-action">{selected ? "Selected package" : "Select package"}</span>
      </label>
      <Link
        className="market-button market-button-primary service-package-order-button"
        to={`/services/${serviceId}/order?package=${packageOption.id}`}
      >
        Order {packageOption.name}
      </Link>
    </article>
  );
}

export default function ServiceDetails() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { services, savedServiceIds, toggleSavedService, recordRecentlyViewed, usingReferenceCatalog, catalogError } = useMarketplace();
  const saleCountdown = useSaleCountdown();
  const packageParam = searchParams.get("package");
  const service = services.find((item) => item.id === id);
  const details = service?.details || (service ? serviceDetailsByCategory[service.categoryId] : undefined);
  const packageOptions = service?.packages || servicePackages;
  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedPackageId, setSelectedPackageId] = useState(packageParam || "basic");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportNotice, setReportNotice] = useState("");
  const { user, loading: authLoading } = useAuth();
  const selectedPackage = packageOptions.find((item) => item.id === selectedPackageId) || packageOptions[0];
  const selectedPricing = selectedPackage && hasValidPrice(selectedPackage.price)
    ? getSalePricing(selectedPackage.price, saleCountdown.nowMs)
    : null;

  useEffect(() => {
    setSelectedImage(0);
    setSelectedPackageId(packageOptions.some((item) => item.id === packageParam) ? packageParam : packageOptions[0]?.id || "");
    setReportOpen(false);
    setReportNotice("");
  }, [id, packageParam, packageOptions]);

  useEffect(() => {
    if (service) recordRecentlyViewed(service.id);
  }, [service, recordRecentlyViewed]);

  if (!service) {
    return (
      <main className="service-detail-not-found">
        <span className="market-eyebrow">SERVICE NOT FOUND</span>
        <h1>This service isn’t available.</h1>
        <p>Browse the NexTech catalog to find the service that fits your project.</p>
        <Link className="market-button market-button-primary" to="/services">Explore Services <ArrowUpRight size={15} /></Link>
      </main>
    );
  }

  if (!details) {
    return (
      <main className="service-detail-not-found">
        <span className="market-eyebrow">SERVICE DETAILS UNAVAILABLE</span>
        <h1>Details for this service aren’t ready.</h1>
        <p>Return to Explore Services to browse NexTech services.</p>
        <Link className="market-button market-button-primary" to="/services">Explore Services <ArrowUpRight size={15} /></Link>
      </main>
    );
  }

  const galleryImages = [
    { src: service.image, alt: `NexTech preview for ${service.category}` },
    ...(details.galleryImages).map((src, index) => ({
      src,
      alt: `${service.category} concept ${index + 1}`,
    })),
  ];

  return (
    <main className="market-section service-details-page">
      <nav className="service-breadcrumb" aria-label="Breadcrumb">
        <Link to="/">Home</Link><span aria-hidden="true">/</span>
        <Link to="/services">Explore Services</Link><span aria-hidden="true">/</span>
        <span aria-current="page">{service.category}</span>
      </nav>

      <header className="service-detail-heading">
        <span className="service-detail-category">{service.category}</span>
        <h1>{details.detailTitle}</h1>
        <div className="browse-seller service-detail-seller">
          <img src="/images/nextech-icon.png" alt="" />
          <span><small>Offered by</small><strong>{service.seller}</strong></span>
        </div>
        <p className="service-detail-description">{service.description}</p>
        <span className="service-detail-sample-note">Official NexTech service · Final scope is confirmed with the NexTech team before work begins</span>
        <button
          className="market-button market-button-outline service-save-button"
          type="button"
          aria-pressed={savedServiceIds.includes(service.id)}
          onClick={() => toggleSavedService(service.id)}
        >
          {savedServiceIds.includes(service.id) ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
          {savedServiceIds.includes(service.id) ? "Saved to your shortlist" : "Save service"}
        </button>
      </header>

      <ServiceGallery
        service={service}
        images={galleryImages}
        selectedImage={selectedImage}
        onSelectImage={setSelectedImage}
      />

      {usingReferenceCatalog && <CatalogFallbackNotice error={catalogError} />}
      <p className="service-package-intro">Compare the Basic, Standard and Premium packages on the service page, then order the one that fits your project.</p>
      <section className="service-detail-section service-pricing-section" id="packages">
        <div className="service-detail-section-heading">
          <span className="market-eyebrow">Choose what fits your project</span>
          <h2>Packages and pricing</h2>
          <p>{service.billingPeriod === "monthly"
            ? "Billed monthly. There is no automatic renewal — you decide each month whether to continue."
            : "One-time pricing per package."}</p>
        </div>
        <div className="service-package-grid">
          {packageOptions.map((packageOption) => (
            <PricingPackage
              key={packageOption.id}
              packageOption={packageOption}
              serviceId={service.id}
              selected={selectedPackageId === packageOption.id}
              onSelect={() => setSelectedPackageId(packageOption.id)}
              nowMs={saleCountdown.nowMs}
            />
          ))}
        </div>
        {selectedPackage && <div className="selected-package-summary">
          <span>
            Selected: <strong>{selectedPackage.name}</strong> ·{" "}
            {selectedPricing?.discountActive ? (
              <span className="selected-package-price-sale">
                <s>{formatPackagePrice(selectedPricing.originalPrice)}</s>
                <strong>{formatPackagePrice(selectedPricing.price)}</strong>
                <small className="service-package-discount-badge">-20%</small>
                {selectedPackage.billingPeriod === "monthly" && <span>/ month</span>}
              </span>
            ) : selectedPricing
              ? <>{formatPackagePrice(selectedPricing.originalPrice)}{selectedPackage.billingPeriod === "monthly" ? " / month" : ""}</>
              : "Price unavailable"}
            {" "}· {selectedPackage.deliveryDays} days
          </span>
          <Link className="market-button market-button-primary" to={`/services/${service.id}/order?package=${selectedPackage.id}`}>Place Order <ArrowRight size={15} /></Link>
        </div>}
      </section>

      <section className="service-detail-section service-about-section">
        <div className="service-detail-section-heading"><span className="market-eyebrow">A closer look</span><h2>About this service</h2></div>
        <p className="service-about-copy">{details.about}</p>
        <div className="service-detail-lists">
          <div>
            <h3>What’s included</h3>
            <ul className="service-included-list">{details.features.map((feature) => <li key={feature}><Check size={15} /> {feature}</li>)}</ul>
          </div>
          <div>
            <h3>Technologies and approach</h3>
            <p className="service-responsive-note"><MonitorSmartphone size={17} /> The tools and approach used for this service.</p>
            <div className="service-tech-list">{details.technologies.map((technology) => <span key={technology}><Code2 size={13} /> {technology}</span>)}</div>
          </div>
        </div>
        <p className="service-detail-disclaimer">Confirm final requirements, scope and integrations with the NexTech team before your project begins.</p>
      </section>

      <section className="service-detail-section seller-profile-section">
        <div className="service-detail-section-heading"><span className="market-eyebrow">The team behind the project</span><h2>About NexTech</h2></div>
        <div className="seller-profile-card">
          <div className="seller-profile-main">
            <img className="seller-profile-image" src="/images/nextech-icon.png" alt="" />
            <div className="seller-profile-copy">
              <span className="seller-profile-label">NexTech team</span>
              <h3>{service.seller}</h3>
              <p>{details.sellerBio}</p>
            </div>
            <div className="seller-profile-actions">
              <Link className="market-button market-button-outline seller-contact-button" to="/messages">
                Message NexTech <ArrowUpRight size={14} />
              </Link>
            </div>
          </div>
          <div className="seller-profile-skills">
            <h4>Skills</h4>
            <div>{details.skills.map((skill) => <span key={skill}>{skill}</span>)}</div>
          </div>
          <p className="seller-contact-note">Messages are sent to the NexTech team, who manage every project on the platform.</p>
        </div>
      </section>

      <section className="service-detail-section service-faq-section">
        <div className="service-detail-section-heading"><span className="market-eyebrow">Good to know</span><h2>Frequently asked questions</h2></div>
        <div className="service-faq-list">
          {frequentlyAskedQuestions.map(({ question, answer }) => (
            <details className="service-faq-item" key={question}>
              <summary>{question}<span aria-hidden="true">+</span></summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="service-detail-section service-report-section">
        <div className="service-detail-section-heading"><span className="market-eyebrow">Something not right?</span><h2>Report this service</h2><p>Tell the NexTech team if this listing breaks our guidelines. Reports are private and reviewed by the team.</p></div>
        {reportNotice && <p className="report-notice" role="status">{reportNotice}</p>}
        {authLoading
          ? <p className="report-hint" role="status">Checking your account…</p>
          : !user
            ? <p className="report-hint">Sign in to your NexTech account to report this service.</p>
            : reportOpen
              ? <ReportForm
                targetType="service"
                targetId={service.id}
                onCancel={() => setReportOpen(false)}
                onSubmitted={() => {
                  setReportOpen(false);
                  setReportNotice("Thanks. Your report was submitted and the NexTech team will review it.");
                }}
              />
              : <button
                className="market-button market-button-outline service-report-button"
                type="button"
                onClick={() => { setReportNotice(""); setReportOpen(true); }}
              >
                <Flag size={15} /> Report this service
              </button>}
      </section>
    </main>
  );
}
