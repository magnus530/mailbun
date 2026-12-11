import type { ParsedMail } from "mailparser";
import type { AddressDto, MessageCategory } from "@mailclient/shared";

// Gmail-style inbox categorization: 'promotions' (marketing) or 'primary'
// (everything else), decided once when a message is stored.
//
// It works as a score. A message is only considered at all if it is bulk
// mail (List-Unsubscribe or similar headers, or an unsubscribe footer in the
// body), so personal mail can never land in Promotions. Bulk mail then earns
// points for marketing signals in the sender, subject and body, and loses
// points for signs it's transactional or a social/account notification.
// PROMOTIONS_THRESHOLD points or more means Promotions.
//
// Every rule also works without headers: messages stored before headers
// were inspected are re-scored from sender, subject and body alone
// (migration 8), and body signals carry most of the weight anyway.

export const PROMOTIONS_THRESHOLD = 3;

export interface CategorizeInput {
  from: AddressDto[];
  subject: string;
  html: string | null;
  text: string | null;
  // Lowercase header name -> raw value. Null when only stored fields are
  // available (backfill).
  headers: Map<string, string> | null;
}

export interface PromotionScore {
  category: MessageCategory;
  score: number;
  reasons: string[];
}

// ---------------------------------------------------------------- gates

// Senders that are people, not companies. Bulk-looking mail from these is a
// forward or a personal list, never a promotion.
// Whole-domain match: live.vividseats.com is a company, live.com is not.
const PERSONAL_DOMAINS =
  /^((gmail|googlemail|ymail|rocketmail|msn|icloud|me|mac|aol|protonmail|zoho|fastmail|hey|purelymail)\.com|proton\.me|pm\.me|gmx\.(com|net|de)|(yahoo|hotmail|outlook|live)\.(com|co\.[a-z]{2}|[a-z]{2}))$/i;

const REPLY_OR_FORWARD = /^\s*(re|fwd?|aw|wg|sv|tr)\s*(\[\d+\])?\s*:/i;

// Mail you need to act on or keep. A strong penalty rather than a hard
// rule, so "NEW: Scan a receipt with Venmo" can still be marketing if the
// rest of the message is overwhelmingly promotional.
const TRANSACTIONAL_SUBJECT = new RegExp(
  [
    "receipt", "invoice", "your order", "order (confirm|confirmation|number|#|status|update)",
    "(has|have) shipped", "out for delivery", "(was|been|is) delivered", "delivery (update|attempt)",
    "payment (received|confirm|confirmation|due|failed|declined|reminder)", "notification of payment",
    "(account|monthly|billing|card) statement", "password", "passcode", "verification", "verify (your|email|it)",
    "security (alert|code|notice)", "sign[- ]?in", "log[- ]?in", "login", "new device", "two[- ]factor", "2fa",
    "one[- ]time (code|password)", "code for", "your code", "confirm your", "confirmation", "reservation",
    "booking (confirm|confirmation|reference)", "itinerary", "e-?ticket", "boarding pass", "refund",
    "your [\\w .-]{0,30}subscription", "user agreements?", "terms of (service|use)", "privacy (policy|notice)",
    "your (job )?application", "interview", "appointment", "past due", "overdue", "fraud", "scams?", "phishing",
    "(paid|sent|charged|requested|refunded) you", "you (paid|sent|received|requested)", "money (sent|received|request)",
    "your [\\w .-]{0,25}account (update|change|notice|activity)", "update to your [\\w .-]{0,25}account",
    "class action", "settlement", "legal notice", "recall",
  ].map((p) => `\\b${p}\\b`).join("|"),
  "i",
);

// Social networks and account/notification senders. Gmail files these under
// Social / Updates, not Promotions; here they stay in Primary.
const SOCIAL_DOMAINS =
  /(^|\.)(facebookmail\.com|linkedin\.com|instagram\.com|nextdoor\.com|redditmail\.com|reddit\.com|quora\.com|x\.com|twitter\.com|pinterest\.com|tiktok\.com|discord\.com|slack\.com|github\.com|google\.com|youtube\.com|apple\.com|microsoft\.com|.*\.edu|.*\.gov)$/i;
// …but their marketing arms are promotions like anyone else's.
// (Not mail./email.: those carry notifications, e.g. mail.instagram.com.)
const SOCIAL_MARKETING_SUBDOMAINS =
  /^(em|e|marketing|news|offers|promo|insideapple|engage|store|microsoftstore)\./i;

const NOTIFICATION_LOCALPART =
  /(^|[._-])(notifications?|notify|alerts?|alertnotifications|security|accounts?|messages|invitations?|friendsuggestion|follow-suggestions|stories-recap|posts-recaps?|unread-messages|drive-shares|calendar|support|help|billing|receipts?|orders?|order-update|shipping|shipment|auto-?confirm|confirm|verify|jobalerts?|jobs|careers|recruiting|talent|updates?-noreply|editors|digest)([._-]|$)/i;
// Job alerts are Updates, not Promotions.
const JOB_ALERT_SUBJECT =
  /\b(is hiring|hiring|jobs?|roles?|positions?|apply now|applicants?|internships?|interns?|engineer|developer|technician|analyst|assistant|associate)\b/i;

const NOTIFICATION_SUBDOMAIN = /(^|\.)(notifications?|alerts?|account|accounts|security|txn|transactional|receipts?)\./i;

// ---------------------------------------------------------------- signals

// Headers set by marketing-campaign tooling.
const CAMPAIGN_HEADERS = [
  "x-campaign",
  "x-campaignid",
  "x-campaign-id",
  "x-mailchimp-id",
  "x-mc-user",
  "x-marketing",
  "x-csa-complaints",
  "x-mailer-lid",
  "x-sfmc-stack", // Salesforce Marketing Cloud
  "x-rpcampaign", // Oracle Responsys
];

// Sender localparts that are marketing addresses.
const MARKETING_LOCALPART =
  /^(newsletters?|news|marketing|promo|promos|promotions|deals|offers|sales|shop|shopping|store|specials|coupons|rewards|insider|vip|members?|hello|info|email|mail|campaigns?|communications|comms|events|tickets|learn|product)([._+-]|$)/i;

// Labels marketing platforms use for their sending subdomains
// (email.rei.com, s.kohls.com, em.journeys.com, engage.canva.com, …).
const MARKETING_SUBDOMAIN_LABEL =
  /^(e\d?|em|eg|eml|email|emails|mail|mailer|mailing|mailings|news|newsletters?|info|marketing|mktg|mkt|promo|promos|offers|deals|shop|engage|reply|r|s|o|m|t|cd|live|member|members|inside|insideapple|itr|guest|go|click|comms|communications|campaigns?|hello|explore|discover|beauty|loyalty|rewards)$/i;

// Platforms that only send newsletters and marketing.
const MARKETING_PLATFORM_DOMAINS =
  /(^|\.)(ccsend\.com|sqspmail\.com|beehiiv\.com|substack\.com|mcsv\.net|mcdlv\.net|mailchimpapp\.net|rsgsv\.net|klaviyomail\.com|hubspotemail\.net|hs-email\.com|exacttarget\.com|cmail\d+\.com|createsend\d*\.com|e-dialog\.com|bfi0\.com|emarsys\.net|sailthru\.com|iterable\.com|braze\.com)$/i;

// Strong subject markers: discounts, sales, urgency.
const PROMO_SUBJECT_STRONG = new RegExp(
  [
    "\\d{1,3}\\s*%(\\s*-\\s*\\d{1,3}\\s*%)?\\s*off", "save( up to)? (\\$|\\d)", "save big", "savings?", "\\$\\d+(\\.\\d\\d)? off",
    "\\bsale\\b", "\\bdeals?\\b", "coupon", "promo( ?code)?", "discount", "clearance", "bogo", "free shipping",
    "free gifts?", "free\\s*\\*", "cash back", "limited[- ]time", "last chance", "last day", "final hours",
    "ends (today|tonight|soon|sunday|monday|midnight)", "(starts|on sale) (now|today|tomorrow)", "don.t miss",
    "exclusive", "\\boffers?\\b", "shop (now|our|the)", "\\bshop\\b", "new arrivals", "just dropped", "black friday",
    "cyber monday", "presale", "on sale", "early access", "flash sale", "doorbuster", "lowest prices?", "best price",
    "gift (guide|ideas)", "\\bgifts?\\b", "giftmas", "reward yourself", "earn \\$", "kohl.s cash", "get \\$\\d+",
    "free (trial|month|months)", "\\d+ (free )?months? (free|of [\\w+]+)", "on us\\b", "dropping (tonight|today|now|soon)",
    "new drop", "restock(ed)?",
  ].join("|"),
  "i",
);

// Weaker subject markers: seasonal, discovery and event-selling language.
const PROMO_SUBJECT_WEAK =
  /\b(holiday|christmas|season|trending|destinations?|getaway|discover|explore|introducing|new collection|now available|available now|tickets?|concerts?|events? near|lineup|in-demand|members?|membership|points|upgrade|try|recap|wrap(ped)? up|year in review|don't wait|hurry|you'll love|for you|\$\d+)\b/i;

const EMOJI = /\p{Extended_Pictographic}/u;

// Body phrases typical of marketing email.
const BODY_PROMO_PHRASES = [
  /shop now/i, /buy now/i, /order now/i, /book now/i, /get tickets/i, /\d{1,3}\s*%\s*off/i, /promo code/i,
  /use code/i, /offer (ends|expires|valid)/i, /exclusions apply/i, /restrictions apply/i, /while supplies last/i,
  /terms (and conditions )?apply/i, /limited[- ]time/i, /sale ends/i, /free shipping/i, /add to cart/i,
  /shop the/i, /see (all )?deals/i, /claim (your|now)/i, /redeem/i, /valid (through|until|thru)/i,
  /in-store/i, /online only/i, /new arrivals/i, /best ?sellers/i,
];
const VIEW_IN_BROWSER =
  /view (it |this (email |message )?)?(in|on) (a |your )?(web )?browser|view (it |this )?(as (a )?)?web ?page|view online|web version|having trouble (viewing|seeing)|email not displaying/i;
const BODY_UNSUBSCRIBE = new RegExp(
  [
    "unsubscribe", "opt[- ]out", "email preferences", "manage (your )?(email |communication |subscription )?preferences",
    "update (your )?preferences", "manage (your )?subscriptions?", "no longer wish to receive",
    "(you('re| are)|you were) receiving this", "you received this (email|message) because", "sent to you because",
    // Spanish, German, French, Portuguese, Italian.
    "dar(te|se) de baja", "est[aá]s recibiendo este", "abmelden", "abbestellen", "d[ée]sabonner", "d[ée]sinscri",
    "cancelar (a )?inscri[cç]", "annulla(re)? l.iscrizione",
  ].join("|"),
  "i",
);
// Bulk mail whose footer hides the unsubscribe link behind "click here":
// the link URLs still give it away, as do campaign-tracking parameters.
const HTML_UNSUBSCRIBE_LINK = /href=["'][^"']*(unsub|optout|opt-out|preferences|email-?prefs)[^"']*["']/i;
const CAMPAIGN_TRACKING = /[?&](amp;)?(utm_(source|medium|campaign)|cmpid|cmp|mkt_tok|_hsenc)=/gi;

// ---------------------------------------------------------------- scoring

function domainOf(address: string): string {
  return (address.split("@")[1] ?? "").toLowerCase();
}
function localOf(address: string): string {
  return (address.split("@")[0] ?? "").toLowerCase();
}

// Strip tags/scripts/styles so phrase checks see what the reader sees.
function visibleText(html: string | null, text: string | null): string {
  if (html) {
    return html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/\s+/g, " ");
  }
  return text ?? "";
}

export function scorePromotion(input: CategorizeInput): PromotionScore {
  const reasons: string[] = [];
  const primary = (why: string): PromotionScore => ({ category: "primary", score: 0, reasons: [why] });

  const sender = input.from[0]?.address ?? "";
  const domain = domainOf(sender);
  const local = localOf(sender);
  const subject = input.subject ?? "";
  const h = input.headers;
  const body = visibleText(input.html, input.text);

  // Gate 1: must be bulk mail.
  const precedence = (h?.get("precedence") ?? "").toLowerCase();
  const campaignHeader = !!h && CAMPAIGN_HEADERS.some((k) => h.has(k));
  const bulkByHeader = !!h && (h.has("list-unsubscribe") || precedence === "bulk" || precedence === "list" || campaignHeader);
  const html = input.html ?? "";
  const bulkByBody =
    BODY_UNSUBSCRIBE.test(body) ||
    HTML_UNSUBSCRIBE_LINK.test(html) ||
    (html.match(CAMPAIGN_TRACKING) ?? []).length >= 3;
  if (!bulkByHeader && !bulkByBody) return primary("not bulk mail");

  // Gate 2: things that are never promotions.
  if (REPLY_OR_FORWARD.test(subject)) return primary("reply or forward");
  if (PERSONAL_DOMAINS.test(domain)) return primary("personal sender");

  let score = 0;
  const add = (n: number, why: string) => {
    score += n;
    reasons.push(`${n > 0 ? "+" : ""}${n} ${why}`);
  };

  // Sender.
  if (campaignHeader) add(3, "campaign header");
  if (MARKETING_PLATFORM_DOMAINS.test(domain)) add(3, "newsletter/marketing platform");
  if (MARKETING_LOCALPART.test(local)) add(2, "marketing sender name");
  const labels = domain.split(".");
  const subLabels = labels.slice(0, -2);
  if (subLabels.some((l) => MARKETING_SUBDOMAIN_LABEL.test(l))) add(2, "marketing sending subdomain");
  const brand = labels.length >= 2 ? labels[labels.length - 2] : "";
  if (brand.length >= 2 && local.replace(/[^a-z0-9]/g, "").includes(brand.replace(/[^a-z0-9]/g, ""))) {
    add(1, "sender is the brand itself");
  }

  // Subject.
  if (PROMO_SUBJECT_STRONG.test(subject)) add(3, "sales language in subject");
  else if (PROMO_SUBJECT_WEAK.test(subject)) add(1, "marketing language in subject");
  if (EMOJI.test(subject)) add(1, "emoji in subject");

  // Body.
  const viewSource = input.html ?? input.text ?? "";
  if (VIEW_IN_BROWSER.test(viewSource)) add(2, "view-in-browser link");
  const phrases = BODY_PROMO_PHRASES.filter((re) => re.test(body)).length;
  if (phrases >= 3) add(2, `${phrases} promo phrases in body`);
  else if (phrases >= 1) add(1, `${phrases} promo phrase in body`);
  const prices = (body.match(/\$\s?\d[\d,]*(\.\d\d)?/g) ?? []).length;
  if (prices >= 3) add(1, `${prices} prices in body`);
  const images = input.html ? (input.html.match(/<img\b/gi) ?? []).length : 0;
  if (images >= 12) add(1, `${images} images`);

  // Counter-signals: transactional, social, account and notification mail.
  if (TRANSACTIONAL_SUBJECT.test(subject)) add(-5, "transactional subject");
  if (JOB_ALERT_SUBJECT.test(subject)) add(-3, "job alert");
  const socialMarketing = SOCIAL_MARKETING_SUBDOMAINS.test(domain);
  if (SOCIAL_DOMAINS.test(domain) && !socialMarketing) add(-8, "social/account service");
  if (NOTIFICATION_LOCALPART.test(local) || NOTIFICATION_SUBDOMAIN.test(domain)) add(-4, "notification sender");

  return { category: score >= PROMOTIONS_THRESHOLD ? "promotions" : "primary", score, reasons };
}

export function categorize(input: CategorizeInput): MessageCategory {
  return scorePromotion(input).category;
}

// mailparser's `headers` Map only holds a curated subset of headers — the bulk
// markers we rely on (List-Unsubscribe, X-Campaign, …) live only in
// `headerLines`, which carries every header verbatim.
function buildHeaderSet(parsed: ParsedMail): Map<string, string> {
  const map = new Map<string, string>();
  for (const h of parsed.headerLines) {
    const idx = h.line.indexOf(":");
    map.set(h.key.toLowerCase(), idx >= 0 ? h.line.slice(idx + 1).trim() : "");
  }
  return map;
}

/** Classification at sync time, with every header available. */
export function categorizeMessage(parsed: ParsedMail, from: AddressDto[]): MessageCategory {
  return categorize({
    from,
    subject: parsed.subject ?? "",
    html: parsed.html || null,
    text: parsed.text ?? null,
    headers: buildHeaderSet(parsed),
  });
}
