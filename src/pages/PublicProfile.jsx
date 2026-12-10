import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowUpRight, BriefcaseBusiness, Globe2, MapPin } from "lucide-react";
import { fetchPublicProfile } from "../lib/publicProfile.js";

// Keeps a value only when it is a non-empty string after trimming.
function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Keeps only the non-empty string entries of a list field (skills, languages, links).
function cleanList(value) {
  return Array.isArray(value) ? value.map(cleanText).filter(Boolean) : [];
}

// The public profile page other signed-in or anonymous visitors reach at /profile/:username.
// It renders exactly the fields the owner saved during "Set up your profile" and simply omits
// anything the owner left empty, so a partly completed profile still looks intentional.
export default function PublicProfile() {
  const { username } = useParams();
  const requestedUsername = cleanText(username);
  const [status, setStatus] = useState("loading");
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;

    if (!requestedUsername) {
      setStatus("not-found");
      setProfile(null);
      setMessage("This profile link does not include a username.");
      return () => {
        active = false;
      };
    }

    setStatus("loading");
    setProfile(null);
    setMessage("");
    fetchPublicProfile(requestedUsername)
      .then((result) => {
        if (!active) return;
        if (!result) {
          setStatus("not-found");
          setMessage(`We couldn’t find a NexTech profile for “${requestedUsername}”.`);
          return;
        }
        setStatus("ready");
        setProfile(result);
      })
      .catch((error) => {
        if (!active) return;
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "This profile could not be loaded.");
      });

    return () => {
      active = false;
    };
  }, [requestedUsername]);

  if (status === "loading") {
    return (
      <main className="market-section public-profile-page">
        <p className="public-profile-status" role="status">Loading profile…</p>
      </main>
    );
  }

  if (status === "not-found" || status === "error") {
    const notFound = status === "not-found";
    return (
      <main className="market-section public-profile-page public-profile-empty">
        <span className="market-eyebrow">{notFound ? "PROFILE NOT FOUND" : "PROFILE UNAVAILABLE"}</span>
        <h1>{notFound ? "Profile not found" : "This profile can’t be shown right now"}</h1>
        <p>{message}</p>
        <Link className="market-button market-button-primary" to="/services">Explore services <ArrowUpRight size={15} /></Link>
      </main>
    );
  }

  const displayName = cleanText(profile.display_name) || requestedUsername;
  const professionalTitle = cleanText(profile.professional_title);
  const about = cleanText(profile.about);
  const country = cleanText(profile.country);
  const city = cleanText(profile.city);
  const experience = cleanText(profile.experience);
  const skills = cleanList(profile.skills);
  const languages = cleanList(profile.languages);
  const portfolioLinks = cleanList(profile.portfolio_links);
  const profilePictureUrl = cleanText(profile.profile_picture_url);
  const location = [city, country].filter(Boolean).join(", ");
  const hasDetails = Boolean(about || skills.length || experience || languages.length || portfolioLinks.length);

  return (
    <main className="market-section public-profile-page">
      <header className="public-profile-card">
        <span className="public-profile-avatar">
          {profilePictureUrl
            ? <img src={profilePictureUrl} alt="" />
            : <span aria-hidden="true">{displayName.charAt(0).toUpperCase() || "N"}</span>}
        </span>
        <div className="public-profile-heading">
          <span className="market-eyebrow">NEXTECH PROFILE</span>
          <h1>{displayName}</h1>
          <p className="public-profile-handle">@{requestedUsername}</p>
          {professionalTitle && <p className="public-profile-title">{professionalTitle}</p>}
          {location && <p className="public-profile-location"><MapPin size={14} /> {location}</p>}
        </div>
      </header>

      <div className="public-profile-body">
        {about && (
          <section className="public-profile-panel">
            <h2>About</h2>
            <p className="public-profile-about">{about}</p>
          </section>
        )}

        {skills.length > 0 && (
          <section className="public-profile-panel">
            <h2>Skills and technologies</h2>
            <div className="public-profile-skills">{skills.map((skill) => <span key={skill}>{skill}</span>)}</div>
          </section>
        )}

        {experience && (
          <section className="public-profile-panel">
            <h2>Experience</h2>
            <p className="public-profile-experience"><BriefcaseBusiness size={15} /> {experience}</p>
          </section>
        )}

        {languages.length > 0 && (
          <section className="public-profile-panel">
            <h2><Globe2 size={15} aria-hidden="true" /> Languages</h2>
            <div className="public-profile-skills">{languages.map((language) => <span key={language}>{language}</span>)}</div>
          </section>
        )}

        {portfolioLinks.length > 0 && (
          <section className="public-profile-panel">
            <h2>Portfolio links</h2>
            <ul className="public-profile-links">
              {portfolioLinks.map((url) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer noopener">{url} <ArrowUpRight size={13} /></a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!hasDetails && (
          <p className="public-profile-status">This profile hasn’t been filled in yet.</p>
        )}
      </div>
    </main>
  );
}
