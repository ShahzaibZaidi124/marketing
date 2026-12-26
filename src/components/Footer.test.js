import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const footerSource = readFileSync(join(here, "Footer.jsx"), "utf8");
const appSource = readFileSync(join(here, "..", "App.jsx"), "utf8");

test("footer links target existing NexTech routes", () => {
  for (const [href, label, routePattern] of [
    ["/services", "Explore Services", /<Route path="\/services"/],
    ["/marketplace", "Marketplace", /<Route path="\/marketplace"/],
    ["/about", "About NexTech", /<Route path="\/about"/],
    ["/contact", "Contact Us", /<Route path="\/contact"/],
    ["/messages", "Messages", /<Route path="\/messages"/],
  ]) {
    assert.ok(footerSource.includes(`to="${href}">${label}</Link>`), `${label} must link to ${href}`);
    assert.match(appSource, routePattern, `${href} must have an application route`);
  }
});

test("footer uses the full NexTech logo and links to the specified social profiles", () => {
  assert.match(footerSource, /src="\/images\/nextech-logo\.png" alt="NexTech"/);
  assert.match(footerSource, /href="https:\/\/www\.instagram\.com\/bwn\.fficial\/"[\s\S]*?target="_blank"[\s\S]*?rel="noopener noreferrer"/);
  assert.match(footerSource, /href="https:\/\/www\.linkedin\.com\/in\/buildwithnex-nex-2978b3458\/"[\s\S]*?aria-label="LinkedIn"[\s\S]*?target="_blank"[\s\S]*?rel="noopener noreferrer"[\s\S]*?<Linkedin size=\{18\} \/>/);
  assert.doesNotMatch(footerSource, /linkedin\.com\/feed\//);
  assert.doesNotMatch(footerSource, /mailto:|TechStudio/);
});

test("footer shows unavailable legal labels without creating fake links", () => {
  assert.match(footerSource, /<span className="footer-unavailable" aria-disabled="true">Privacy Policy<\/span>/);
  assert.match(footerSource, /<span className="footer-unavailable" aria-disabled="true">Terms and Conditions<\/span>/);
  assert.doesNotMatch(footerSource, /Help Center/);
  assert.match(footerSource, /© 2026 NexTech\. All rights reserved\./);
  assert.match(footerSource, /Have a project\? <Link to="\/contact">Let's talk\.<\/Link>/);
});
