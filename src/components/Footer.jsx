import { Instagram, Linkedin } from "lucide-react";
import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-brand-block">
          <Link className="footer-logo" to="/" aria-label="NexTech home">
            <img src="/images/nextech-logo.png" alt="NexTech" />
          </Link>
          <p>Digital services to bring your ideas to life.</p>
          <div className="footer-socials">
            <a
              href="https://www.instagram.com/bwn.fficial/"
              aria-label="Instagram"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Instagram size={18} />
            </a>
            <a
              href="https://www.linkedin.com/in/buildwithnex-nex-2978b3458/"
              aria-label="LinkedIn"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Linkedin size={18} />
            </a>
          </div>
        </div>

        <div className="footer-links">
          <div className="footer-link-group">
            <h4>Discover</h4>
            <Link to="/services">Explore Services</Link>
            <Link to="/marketplace">Marketplace</Link>
            <Link to="/about">About NexTech</Link>
          </div>
        </div>

        <div className="footer-support-info">
          <div className="footer-link-group">
            <h4>Get Help</h4>
            <Link to="/contact">Contact Us</Link>
            <Link to="/messages">Messages</Link>
          </div>
          <div className="footer-link-group">
            <h4>Information</h4>
            <span className="footer-unavailable" aria-disabled="true">Privacy Policy</span>
            <span className="footer-unavailable" aria-disabled="true">Terms and Conditions</span>
          </div>
        </div>
      </div>

      <div className="footer-bottom">
        <span>© 2026 NexTech. All rights reserved.</span>
        <span className="footer-project-cta">Have a project? <Link to="/contact">Let's talk.</Link></span>
        <span className="footer-maker-credit">Made by <strong>BuildWithNex</strong></span>
      </div>
    </footer>
  );
}
