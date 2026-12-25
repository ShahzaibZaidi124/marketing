import React from "react";
import { ArrowRight, ArrowUpRight, Layers3, Mail, PenTool, WandSparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { useSiteSettings } from "../context/SiteSettingsContext.jsx";

const serviceList = [
  { Icon: PenTool, num: "01", title: "Digital experiences", text: "Custom-designed websites that make your idea feel entirely your own. Thoughtful strategy, original design, and the details that make it memorable." },
  { Icon: Layers3, num: "02", title: "Brand & identity", text: "A clear point of view, captured in a visual identity built to go wherever your next idea takes you." },
  { Icon: WandSparkles, num: "03", title: "Something a little different", text: "Have a specific challenge in mind? Tell us a little about it and we’ll find the right way to help." },
];

const nextechServices = [
  "Website Development",
  "E-commerce Development",
  "UI/UX Design",
  "Graphic Design",
  "Video Editing",
  "Digital Marketing",
  "App Development",
  "Content Writing",
];

const nextechBenefits = [
  "Multiple digital services in one place.",
  "Clear packages and pricing.",
  "Simple and convenient ordering.",
  "Customer-focused support.",
  "Solutions for different digital project needs.",
];

export function Services() {
  return (
    <main>
      <section className="page-hero info-hero"><div className="section-topline"><span>THOUGHTFUL WORK, GOOD PEOPLE</span><span>01 / WHAT WE DO</span></div><div className="page-hero-content"><span className="eyebrow">A little more hands-on</span><h1>For the ideas that<br /><span className="gradient-text">need their own thing.</span></h1><p>Some ideas deserve a beginning that’s made just for them.<br className="desktop-break" /> We’d love to hear what you have in mind.</p></div><div className="page-hero-bottom"><span>GOOD WORK STARTS WITH GOOD CONVERSATION</span><Link to="/contact">TELL US YOUR IDEA <ArrowUpRight size={12} /></Link></div></section>
      <section className="section offerings-section"><div className="section-heading-row compact-heading"><div><span className="eyebrow">Here’s where we can help</span><h2>Good work, thoughtfully made.</h2></div><p>A small, independent studio means you work with the people making the work. On purpose.</p></div><div className="offerings-grid">{serviceList.map(({ Icon, num, title, text }) => <article className="offering-card" key={num}><div className="offering-top"><span>{num} / THREE WAYS TO BEGIN</span><Icon size={20} /></div><div className="offering-bottom"><h3>{title}</h3><p>{text}</p><Link to="/contact" aria-label={`Ask us about ${title}`}><ArrowUpRight size={15} /></Link></div></article>)}</div></section>
      <section className="info-cta"><span className="eyebrow">The best place to start is a conversation</span><h2>Tell us the little bit<br />you already know.</h2><Link className="button button-primary" to="/contact">Let’s talk about it <ArrowRight size={15} /></Link></section>
    </main>
  );
}

export function About() {
  return (
    <main className="nextech-about-page">
      <section className="nextech-about-hero">
        <div className="nextech-about-container">
          <span className="nextech-about-eyebrow">ABOUT NEXTECH</span>
          <h1>Building Your Digital Future 🚀</h1>
          <p>Welcome to NexTech, your destination for digital services and creative solutions.</p>
          <p>We help individuals, startups and businesses bring their ideas to life through professional digital services. Whether you need a website, an online store, a mobile app or creative designs, NexTech makes it easier to explore services and find the right solution for your project.</p>
        </div>
      </section>

      <div className="nextech-about-container nextech-about-content">
        <section className="nextech-about-section">
          <div className="nextech-about-section-heading">
            <span className="nextech-about-eyebrow">OUR MISSION</span>
            <h2>Our Mission</h2>
          </div>
          <p>Our mission is to make digital services simple, accessible and clear for everyone. We aim to provide understandable service packages, a smooth ordering experience and helpful customer support.</p>
        </section>

        <section className="nextech-about-overview">
          <div className="nextech-about-section-heading">
            <span className="nextech-about-eyebrow">WHAT WE OFFER</span>
            <h2>What We Offer</h2>
          </div>
          <ul className="nextech-about-service-list">
            {nextechServices.map((service) => <li key={service}>{service}</li>)}
          </ul>
        </section>

        <section className="nextech-about-overview">
          <div className="nextech-about-section-heading">
            <span className="nextech-about-eyebrow">WHY NEXTECH</span>
            <h2>Why Choose NexTech?</h2>
          </div>
          <ul className="nextech-about-service-list">
            {nextechBenefits.map((benefit) => <li key={benefit}>{benefit}</li>)}
          </ul>
        </section>

        <section className="nextech-about-section">
          <div className="nextech-about-section-heading">
            <span className="nextech-about-eyebrow">OUR VISION</span>
            <h2>Our Vision</h2>
          </div>
          <p>We aim to grow NexTech into a trusted digital platform where people can discover services, connect with creative professionals and bring their ideas to life.</p>
        </section>

        <section className="nextech-about-callout">
          <span className="nextech-about-eyebrow">LET'S BUILD SOMETHING TOGETHER</span>
          <h2>Let's Build Something Together!</h2>
          <p>Your ideas deserve the right digital solutions. Explore our services and take the first step toward your digital future.</p>
          <Link className="nextech-about-market-link" to="/services">
            Explore Services <ArrowRight size={16} />
          </Link>
          <p className="nextech-about-signoff"><strong>NexTech — Your Digital Future Starts Here.</strong></p>
        </section>
      </div>
    </main>
  );
}

export function Contact() {
  const { settings } = useSiteSettings();
  return (
    <main className="contact-page section">
      <div className="section-topline"><span>ALWAYS ROOM FOR ANOTHER GOOD IDEA</span><span>01 / COME SAY HELLO</span></div>
      <div className="contact-layout"><div className="contact-copy"><span className="eyebrow"><Mail size={13} /> A good conversation starts anywhere</span><h1>Tell us what’s<br /><span className="gradient-text">on your mind.</span></h1><p>A project, a question, a half-formed idea. There’s no wrong way to say hello.</p><a className="contact-email" href={`mailto:${settings.contactEmail}`}>{settings.contactEmail} <ArrowUpRight size={17} /></a><div className="contact-location"><span>OUR STUDIO</span><span>Lahore, Pakistan<br />A little everywhere, too.</span></div></div>
        <ContactForm />
      </div>
    </main>
  );
}

function ContactForm() {
  const { settings } = useSiteSettings();
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState("");
  function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const message = String(data.get("message") || "").trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message) {
      setError("Please add your name, a valid email address and a short message.");
      return;
    }
    setError("");
    setSent(true);
  }
  if (sent) return <div className="contact-success"><span className="eyebrow">Demo preview · nothing was sent</span><h2>Your note wasn’t delivered.</h2><p>This site has no contact backend. Your details were not sent or saved; email NexTech directly if you want to reach someone.</p><a className="text-link" href={`mailto:${settings.contactEmail}`}>Email NexTech <ArrowUpRight size={14} /></a></div>;
  return <form className="contact-form" onSubmit={submit} noValidate><span className="eyebrow">A little more about it</span><label htmlFor="contact-name">Your name</label><input id="contact-name" name="name" placeholder="The name we should use" autoComplete="name" /><label htmlFor="contact-email">Email address</label><input id="contact-email" name="email" type="email" placeholder="you@somewhere.com" autoComplete="email" /><label htmlFor="contact-message">What’s on your mind?</label><textarea id="contact-message" name="message" rows="5" placeholder="Start wherever feels right..." />{error && <span className="form-error" role="alert">{error}</span>}<button className="button button-primary" type="submit">Preview note <ArrowRight size={15} /></button><span className="contact-form-note">Demo only. Nothing is sent or saved; don’t include sensitive information.</span></form>;
}
