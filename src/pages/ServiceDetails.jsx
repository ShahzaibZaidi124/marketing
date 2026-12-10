import { useEffect, useState } from "react";
import {
  ArrowLeft,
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
import { serviceDetailsByCategory, servicePackages } from "../data/services.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useMarketplace } from "../context/MarketplaceContext.jsx";

const frequentlyAskedQuestions = [
  {
    question: "What information does the developer need?",
    answer: "Share your website goals, preferred pages, content, brand assets and any reference sites you have. The exact requirements should be confirmed with the developer before an order begins.",
  },
  {
    question: "Is the website mobile responsive?",
    answer: "Responsive design is included in all three sample packages. Confirm the final supported layouts and browser requirements with the developer.",
  },
  {
    question: "Can I request changes?",
    answer: "Yes, discuss feedback and revisions with the developer. Revision scope and timing should be agreed before work starts; no revision count is promised in these sample listings.",
  },
  {
    question: "How long does delivery take?",
    answer: "The sample estimates are 3 days for Basic, 5 days for Standard and 7 days for Premium. Actual timing depends on the agreed scope and when project content is ready.",
  },
];

function ServiceGallery({ service, images, selectedImage, onSelectImage, isSellerService }) {
  return (
    <section className="service-gallery" aria-label="Service portfolio gallery">
      <div className="service-gallery-main">
        <img src={images[selectedImage].src} alt={images[selectedImage].alt} />
        <span className="browse-sample-badge">{isSellerService ? "SELLER PREVIEW" : "SAMPLE PREVIEW"}</span>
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

function PricingPackage({ packageOption, selected, onSelect, isSellerService }) {
  return (
    <label className={`service-package${selected ? " service-package-selected" : ""}`}>
      <input
        type="radio"
        name="service-package"
        value={packageOption.id}
        checked={selected}
        onChange={onSelect}
      />
      <span className="service-package-top">
        <span><strong>{packageOption.name}</strong><small>{isSellerService ? "Seller preview" : "Sample price"}</small></span>
        <span className="service-package-radio" aria-hidden="true"><span /></span>
      </span>
      <span className="service-package-price">PKR {new Intl.NumberFormat("en-PK").format(packageOption.price)}</span>
      <span className="service-package-summary">{packageOption.summary}</span>
      <span className="service-package-divider" />
      <span className="service-package-delivery"><Clock3 size={15} /> {packageOption.deliveryDays}-day delivery</span>
      <span className="service-package-features">
        {packageOption.features.map((feature) => <span key={feature}><Check size={14} /> {feature}</span>)}
      </span>
      <span className="service-package-action">{selected ? "Selected package" : "Select package"}</span>
    </label>
  );
}

export default function ServiceDetails() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { allServices, savedServiceIds, toggleSavedService, recordRecentlyViewed } = useMarketplace();
  const packageParam = searchParams.get("package");
  const service = allServices.find((item) => item.id === id);
  const isSellerService = Boolean(service?.ownerUsername);
  const details = service?.details || (service ? serviceDetailsByCategory[service.categoryId] : undefined);
  const packageOptions = service?.packages || servicePackages;
  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedPackageId, setSelectedPackageId] = useState(packageParam || "basic");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportNotice, setReportNotice] = useState("");
  const { user, loading: authLoading } = useAuth();
  const selectedPackage = packageOptions.find((item) => item.id === selectedPackageId) || packageOptions[0];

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
        <p>Browse the current sample listings to find a website service that fits your project.</p>
        <Link className="market-button market-button-primary" to="/services">Explore Services <ArrowUpRight size={15} /></Link>
      </main>
    );
  }

  if (!details) {
    return (
      <main className="service-detail-not-found">
        <span className="market-eyebrow">SERVICE DETAILS UNAVAILABLE</span>
        <h1>Details for this service aren’t ready.</h1>
        <p>Return to Explore Services to browse available listings.</p>
        <Link className="market-button market-button-primary" to="/services">Explore Services <ArrowUpRight size={15} /></Link>
      </main>
    );
  }

  const galleryImages = isSellerService && service.images?.length
    ? service.images.map((image) => ({ src: image.url, alt: `${service.title} — ${image.name}` }))
    : [
        { src: service.image, alt: `Sample website preview for ${service.category}` },
        ...(service.galleryImages || details.galleryImages).map((src, index) => ({
          src,
          alt: `Sample ${service.category.toLowerCase()} portfolio concept ${index + 1}`,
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
        <h1>{isSellerService ? service.title : details.detailTitle}</h1>
        <div className="browse-seller service-detail-seller">
          <img src={service.sellerImage} alt="" />
          <span><small>{isSellerService ? "Seller" : "Sample seller"}</small><strong>{service.seller}</strong></span>
        </div>
        <p className="service-detail-description">{service.description}</p>
        <span className="service-detail-sample-note">{isSellerService ? "Seller-created service · Demo listing, not permanently published" : "Sample listing · Seller level, reviews and ratings are not provided"}</span>
        <button
          className="market-button market-button-outline service-save-button"
          type="button"
          aria-pressed={savedServiceIds.includes(service.id)}
          onClick={() => toggleSavedService(service.id)}
        >
          {savedServiceIds.includes(service.id) ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
          {savedServiceIds.includes(service.id) ? "Saved to your demo list" : "Save service"}
        </button>
      </header>

      <ServiceGallery
        service={service}
        images={galleryImages}
        selectedImage={selectedImage}
        onSelectImage={setSelectedImage}
        isSellerService={isSellerService}
      />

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
            <p className="service-responsive-note"><MonitorSmartphone size={17} /> {isSellerService ? "Technologies and approach shared by the seller." : "Responsive design is included in each sample package."}</p>
            <div className="service-tech-list">{details.technologies.map((technology) => <span key={technology}><Code2 size={13} /> {technology}</span>)}</div>
          </div>
        </div>
        {!isSellerService && <p className="service-detail-disclaimer">Sample listing details are for demonstration. Confirm requirements, scope and integrations with a developer before proceeding.</p>}
      </section>

      {isSellerService && service.requirements?.length > 0 && (
        <section className="service-detail-section seller-service-customer-requirements">
          <div className="service-detail-section-heading"><span className="market-eyebrow">Before the work begins</span><h2>What the seller needs from you</h2></div>
          <ul>{service.requirements.map((requirement) => <li key={requirement}><Check size={15} /> {requirement}</li>)}</ul>
        </section>
      )}

      <section className="service-detail-section seller-profile-section">
        <div className="service-detail-section-heading"><span className="market-eyebrow">The person behind the project</span><h2>Seller profile</h2></div>
        <div className="seller-profile-card">
          <div className="seller-profile-main">
            <img className="seller-profile-image" src={service.sellerImage} alt="" />
            <div className="seller-profile-copy">
              <span className="seller-profile-label">{isSellerService ? "Seller profile preview" : "Sample seller profile"}</span>
              {isSellerService && service.ownerUsername
                ? <h3><Link className="seller-profile-name-link" to={`/profile/${service.ownerUsername}`}>{service.seller}</Link></h3>
                : <h3>{service.seller}</h3>}
              <p>{details.sellerBio}</p>
            </div>
            <div className="seller-profile-actions">
              <Link className="market-button market-button-outline seller-contact-button" to="/messages">
                Message NexTech <ArrowUpRight size={14} />
              </Link>
              {isSellerService && service.ownerUsername && (
                <Link className="market-button market-button-primary seller-public-profile-button" to={`/profile/${service.ownerUsername}`}>
                  View public profile <ArrowUpRight size={14} />
                </Link>
              )}
            </div>
          </div>
          <div className="seller-profile-skills">
            <h4>Skills</h4>
            <div>{details.skills.map((skill) => <span key={skill}>{skill}</span>)}</div>
          </div>
          <p className="seller-contact-note">Messages are sent to the NexTech team, who manage every project on the platform.</p>
        </div>
        {!isSellerService && <>
          <div className="seller-portfolio-heading"><h3>Portfolio examples</h3><span>Sample concepts · Not client work</span></div>
          <div className="seller-portfolio-grid">
            {details.portfolio.map((example) => (
              <article className="seller-portfolio-card" key={example.title}>
                <img src={example.image} alt="" loading="lazy" />
                <div><span>Sample concept</span><h4>{example.title}</h4><p>{example.description}</p></div>
              </article>
            ))}
          </div>
        </>}
      </section>

      <section className="service-detail-section service-pricing-section" id="packages">
        <div className="service-detail-section-heading"><span className="market-eyebrow">Choose what fits your project</span><h2>Packages and pricing</h2><p>{isSellerService ? "Seller-entered package details · Demo preview only." : "All prices shown are samples for demonstration."}</p></div>
        <div className="service-package-grid">
          {packageOptions.map((packageOption) => (
            <PricingPackage
              key={packageOption.id}
              packageOption={packageOption}
              selected={selectedPackageId === packageOption.id}
              onSelect={() => setSelectedPackageId(packageOption.id)}
              isSellerService={isSellerService}
            />
          ))}
        </div>
        {selectedPackage && <div className="selected-package-summary">
          <span>Selected: <strong>{selectedPackage.name}</strong> · PKR {new Intl.NumberFormat("en-PK").format(selectedPackage.price)} · {selectedPackage.deliveryDays} days</span>
          <Link className="market-button market-button-primary" to={`/services/${service.id}/order?package=${selectedPackage.id}`}>Place Order <ArrowRight size={15} /></Link>
        </div>}
      </section>

      {!isSellerService && <section className="service-detail-section service-faq-section">
        <div className="service-detail-section-heading"><span className="market-eyebrow">Good to know</span><h2>Frequently asked questions</h2></div>
        <div className="service-faq-list">
          {frequentlyAskedQuestions.map(({ question, answer }) => (
            <details className="service-faq-item" key={question}>
              <summary>{question}<span aria-hidden="true">+</span></summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>}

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
