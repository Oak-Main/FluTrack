import { escapeHtml } from '../../../src/scripts/util.js';
import { icon } from '../../../src/scripts/icons.js';
import { signupBand, revisedOn } from '../../lib/partials.mjs';
import { organizationLd, datasetLd, webApplicationLd, faqLd } from '../../lib/seo.mjs';
import {
  aeoUpdatedLine,
  aeoHeaderAsides,
  signalsComparedSection,
  whenToUseSection,
  syncedFaqSection,
  HOME_FAQS,
} from '../../lib/aeo.mjs';

/**
 * About page — mission, editorial stance (E-E-A-T), independence, funding,
 * and contact. Static, sterile data-visualizer voice; no medical guidance.
 */
export default function about(ctx) {
  const { disclaimers } = ctx;

  const body = `
  <article id="about-flutrack">
  <header class="section section--tight page-header">
    <div class="page-header__bg" aria-hidden="true"></div>
    <div class="container">
      <div class="container--narrow">
        <h1>Dense CDC data, one plain-English answer</h1>
        ${aeoUpdatedLine()}
        <p class="lede aeo-bluf" style="margin-top: var(--space-md)"><strong>FluTrack (flufollower.com)</strong> is an independent respiratory surveillance tracker published by Oak and Main Developers LLC that translates weekly public-domain CDC flu, RSV, and COVID-19 feeds into a plain-English 0–4 state index and trend. Updated for CDC FluView 2026–2027 Season Week 48 (week ending Dec. 5, 2026), FluTrack discloses a 1-to-2 week reporting lag, is not affiliated with the CDC, and never provides medical advice.</p>
      </div>
      ${aeoHeaderAsides()}
    </div>
  </header>

  <section class="section section--tight" id="what-flutrack-is" aria-labelledby="what-flutrack-title">
    <div class="container container--narrow prose">
      <h2 id="what-flutrack-title">What FluTrack is</h2>
      <p>FluTrack (flufollower.com) summarizes weekly Centers for Disease Control and Prevention surveillance streams—including state emergency-department visit shares, Acute Respiratory Illness activity ratings, and wastewater viral activity across influenza, RSV, and COVID-19—into one transparent 0–4 respiratory index and directional trend. The public-domain feeds are authoritative yet difficult to read quickly, so FluTrack closes that last mile by describing what the data shows without telling readers what to do about it.</p>
      <h3>Who it's for</h3>
      <p>FluTrack is built for the person deciding whether to visit an older relative this weekend, the parent weighing a crowded indoor gathering, the manager watching for a wave of sick days, and anyone who wants to know whether respiratory illness is climbing or easing where they live. Getting that answer requires no epidemiology degree, no paid subscription, and no login.</p>
    </div>
  </section>

  <section class="section section--tight" id="editorial-principle-and-corrections" aria-labelledby="editorial-principle-title">
    <div class="container container--narrow prose">
      <h2 id="editorial-principle-title">Our editorial principle: a neutral data visualizer</h2>
      <p>FluTrack operates strictly as a neutral data-visualization utility rather than a publisher of opinion or clinical guidance, publishing only what public CDC surveillance shows without forecasting beyond it or advising on vaccination, testing, or treatment. Whenever underlying federal data is thin, unsettled, or within the one-to-two-week reporting lag before weekly figures stabilize, FluTrack labels those limits plainly instead of papering over them.</p>
      <h3>How we show our work</h3>
      <p>Every respiratory level on FluTrack traces directly back to its inputs, with every signal weight and threshold documented on our <a href="/methodology/">methodology</a> and <a href="/data-sources/">data sources</a> pages. Each reading states whether it is live or sample data, dates every figure to its observation week, and uses U.S. Government public-domain sources exclusively so anyone can audit or reproduce the same inputs.</p>
      <h3>Corrections</h3>
      <p>Public surveillance figures are routinely revised as late reports arrive, so FluTrack's numbers move with restated CDC releases on the next weekly refresh. When we discover an error in how we computed or described a figure, we correct it promptly and note material changes publicly; if something looks wrong, please <a href="/contact/">tell us</a>.</p>
    </div>
  </section>

  ${signalsComparedSection({ compact: true })}

  ${whenToUseSection({ compact: true })}

  <section class="section section--tight" id="independence-funding-and-contact" aria-labelledby="independence-title">
    <div class="container container--narrow prose">
      <h2 id="independence-title">Independence from the CDC and how FluTrack is funded</h2>
      <p>FluTrack (flufollower.com) is an independent project published by Oak and Main Developers LLC with no CDC affiliation, funding relationship, or special data access, reading the same open public-domain feeds available to anyone. The service remains free to use through advertising and clearly disclosed affiliate links that never alter index calculations, while optional surge-alert emails stay strictly zero-spam and privacy-respecting.</p>
      <div class="callout">
        <p class="callout__title">${icon('check')} Independent, not official</p>
        <p class="text-secondary">${escapeHtml(disclaimers.notAffiliated)}</p>
      </div>
      <h3>Funding transparency</h3>
      <p>Revenue from advertising or clearly labeled affiliate links never influences the respiratory levels we report or how we describe CDC figures. Read the full terms on our <a href="/affiliate-disclosure/">affiliate disclosure</a> and <a href="/privacy/">privacy policy</a> pages.</p>
      <div class="callout callout--warn" role="note">
        <p class="callout__title">${icon('clock')} Not medical advice</p>
        <p>${escapeHtml(disclaimers.notMedical)}</p>
      </div>
      <h3>Get in touch</h3>
      <p>Questions, corrections, press inquiries, and partnership ideas are all welcome. <a href="/contact/">Contact us</a> and a real person will read it.</p>
    </div>
  </section>

  ${syncedFaqSection({ id: 'about-flutrack-faq', compact: true })}
  </article>

  ${signupBand()}
  `;

  return {
    title: 'About',
    description:
      "What FluTrack is and how we turn public-domain CDC respiratory data into one plain-English state threat level — independent, free, not medical advice.",
    path: '/about/',
    mdAlternate: '/about.md',
    lastmod: revisedOn('/about/'),
    body,
    changefreq: 'monthly',
    priority: 0.5,
    jsonld: [organizationLd(), datasetLd(), webApplicationLd(), faqLd(HOME_FAQS)],
  };
}
