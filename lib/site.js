// One place for the links and numbers the whole site uses.
export const SITE = {
  // The live website address. The copier and master programs talk to this, so it must be public.
  siteUrl: "https://winners-circle-university.vercel.app",
  // Download link for the WCU Copier, the program clients add to MT5 so our trades copy onto
  // their account. Leave it empty while the copier is in testing: pages then send people to the waitlist.
  copierUrl: "",
  // Share of new profit Winners Circle takes.
  performanceFeePct: 30,
  // How often the fee is worked out: "week" or "month".
  feePeriod: "week",
  // Smallest balance a client's MT5 account needs.
  minDepositUsd: 50,
  // Formspree form that collects waitlist emails.
  formspree: "https://formspree.io/f/xpwveaza",
  supportEmail: "support@winners-circle-university.com",
  // Free signals channel
  telegramUrl: "https://t.me/GoldenPipsTrading",
  // Social profiles for the links page (/links). Paste full profile links; empty ones are hidden.
  socials: {
    instagram: "",
    tiktok: "",
    x: "",
    youtube: "",
  },
};

// "weekly" / "monthly", for sentences
export const FEE_EVERY = `${SITE.feePeriod}ly`;
