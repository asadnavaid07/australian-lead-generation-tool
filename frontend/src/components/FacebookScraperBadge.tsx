import React from "react";
import { Lead } from "../types";

/** Shown on leads that got a contact detail from our Facebook page scraper. */
export const FacebookScraperBadge: React.FC<{ lead: Lead }> = ({ lead }) => {
  if (!lead.facebook_scraped) return null;

  const fromFacebook = (value: string) =>
    Boolean(value) && lead.evidence.some((e) => e.source_name === "facebook_page" && e.value === value);
  const contacts = [
    fromFacebook(lead.phone) && "mobile",
    fromFacebook(lead.email_published) && "email",
  ].filter(Boolean);

  return (
    <span
      className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap bg-blue-50 text-blue-700 border border-blue-200/70"
      title="Contact details found by the Facebook page scraper"
    >
      Facebook scraper{contacts.length > 0 && `: ${contacts.join(" + ")}`}
    </span>
  );
};
