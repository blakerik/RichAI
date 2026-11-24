# Loadline Assurance: non-functional testing website

A static marketing site for a non-functional testing (NFT) consultancy, with a built-in **NFR Generator**.

No build step, framework or backend. Open `index.html` in a browser, or host the folder on any static host (GitHub Pages, Netlify, Cloudflare Pages, Azure Static Web Apps, S3).

## Structure

| File | Purpose |
|---|---|
| `index.html` | Page content: hero, services, approach, NFR generator, about, contact |
| `css/styles.css` | Styles (responsive, automatic light/dark mode, print view for NFRs) |
| `js/nfr-generator.js` | The NFR engine: workload model, requirement rules, CSV/Markdown export |
| `js/main.js` | UI wiring: nav, form, filters, exports, contact form |

## NFR Generator

Inputs: system type, business criticality, hosting, volumes (concurrent users, transactions/hour, think time, growth, data size), response-time targets, compliance regimes and categories.

It derives:
- **Throughput** from concurrency using Little's Law, `X = N / (R + Z)`, assuming 8 interactions per business transaction, unless you enter a transactions/hour figure.
- **Forecast peak**: current × (1 + growth)^horizon.
- **Availability, RTO/RPO, soak duration, stress multiplier, pen-test cadence** from the criticality tier.

It then outputs SMART requirements across Performance, Scalability, Availability, Resilience/DR, Security, Accessibility, Observability, Maintainability, Compatibility and Data. Each requirement has an ID, acceptance criteria, a verification method and a MoSCoW priority. You can filter by category and export to CSV (Excel/Jira), Markdown (Confluence/GitHub), the clipboard or print.

To change the rules, edit `buildRequirements()` in `js/nfr-generator.js`. To change the tier defaults, edit `PROFILES`.

## Before going live

- Replace the business name **Loadline Assurance** (a placeholder) in `index.html`.
- Set `CONTACT_EMAIL` in `js/main.js`. The contact form currently opens the visitor's email client. To receive submissions without that, point the form at a service such as Formspree or Netlify Forms.
- Review the About section copy so it reflects your own experience.
