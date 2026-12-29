import { test } from 'node:test';
import assert from 'node:assert/strict';
import home from '../build/pages/home.mjs';
import { statePage } from '../build/pages/state.mjs';
import { metroPage, metros } from '../build/pages/metro.mjs';
import methodology from '../build/pages/content/methodology.mjs';
import dataSources from '../build/pages/content/data-sources.mjs';
import faq from '../build/pages/content/faq.mjs';
import statesPage from '../build/pages/content/states.mjs';
import season from '../build/pages/content/season.mjs';
import medicalDisclaimer from '../build/pages/content/medical-disclaimer.mjs';
import editorialPolicy from '../build/pages/content/editorial-policy.mjs';
import { site, disclaimers } from '../build/lib/site.mjs';
import { datasetLd, webApplicationLd } from '../build/lib/seo.mjs';
import { layout } from '../build/lib/layout.mjs';
import { states } from '../src/scripts/states-data.js';
import { computeModel } from '../src/scripts/model.js';
import { stateChip } from '../src/scripts/render.js';
import { escapeHtml } from '../src/scripts/util.js';

function context(kind = 'live', overrides = {}) {
  const weekEnding = overrides.weekEnding || '2026-09-26';
  const provenance = {
    kind, live: kind === 'live', weekEnding, now: '2026-10-09T12:00:00Z',
    sources: ['NSSP Emergency Department Visits', 'Acute Respiratory Illness (ARI) Activity Level'],
    ...overrides.provenance,
  };
  const signals = {
    weekEnding, ariLevel: 1, edCombinedSeries: [1, 1.1, 1.2, 1.5],
    wastewaterSeries: [], positivityCombined: null, provenance,
    pathogens: {
      influenza: { edPercentSeries: [0.2, 0.2, 0.3, 0.4], wastewaterSeries: [], positivitySeries: [] },
      covid: { edPercentSeries: [0.5, 0.5, 0.5, 0.5], wastewaterSeries: [], positivitySeries: [] },
      rsv: { edPercentSeries: [0.3, 0.2, 0.2, 0.1], wastewaterSeries: [], positivitySeries: [] },
    },
    ...overrides.signals,
  };
  const model = computeModel(signals, provenance);
  return {
    site, disclaimers, states, weekEnding, provenance,
    models: new Map(states.map((s) => [s.abbr, { model, signals }])),
    national: { state: { name: 'United States', abbr: 'US', slug: '' }, model, signals },
    render: { stateChip },
  };
}

function plain(html) { return String(html).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); }

test('public source explanations distinguish implemented live inputs and unavailable positivity', () => {
  const ctx = context();
  for (const page of [home(ctx), metroPage(ctx, metros[0]), methodology(ctx), dataSources(ctx), faq(ctx), season(ctx), medicalDisclaimer(ctx)]) {
    assert.match(plain(page.body), /Acute Respiratory Illness/i, page.path);
    assert.match(plain(page.body), /positivity.*(?:no live adapter|unavailable live)|(?:no live adapter|unavailable live).*positivity/i, page.path);
    assert.match(plain(page.body), /(?:illustrative|labeled) sample/i, page.path);
    assert.match(plain(page.body), /mean of up to three prior observations/i, page.path);
  }
  assert.match(datasetLd().description, /NREVSS positivity is unavailable live/);
  assert.doesNotMatch(webApplicationLd().description, /this week|current|city hospital admissions/i);
  const documentedSources = plain(dataSources(ctx).body);
  assert.match(documentedSources, /updated October 2, 2026.*September 28, 2026.*about 200 sites/);
  assert.match(documentedSources, /This notice alone does not establish why a September 26 observation is missing/);
  assert.match(documentedSources, /Iowa's NSSP feed ended on May 6, 2026.*May 9, 2026 and later show Data Unavailable/);
  assert.match(documentedSources, /Missouri's ARI baseline.*March 2&ndash;8.*separate from FluTrack's editorial index thresholds/);
  assert.match(documentedSources, /provider name or contract notice alone does not establish a dataset's license/);
  for (const page of [dataSources(ctx), faq(ctx), editorialPolicy(ctx)]) {
    assert.match(plain(page.body), /(?:also excludes|also drops) Verily-marked rows/);
    assert.doesNotMatch(plain(page.body), /WastewaterSCAN.*also referenced as SCAN or Verily/);
  }
  const policy = plain(editorialPolicy(ctx).body);
  assert.match(policy, /may ship either a live or sample snapshot/);
  assert.match(policy, /lists the actual contributors and unavailable inputs/);
  assert.match(policy, /direction requires enough comparable history/);
  assert.match(policy, /Explicitly unknown readings remain unverified even inside a live bundle/);
  const seasonalContext = plain(season(ctx).body);
  assert.match(seasonalContext, /national respiratory summary published October 2, 2026.*COVID-19 activity remains elevated in some regions but is declining nationally/);
  assert.match(seasonalContext, /not a current-week measurement or a trend for the selected state/);
  assert.match(season(ctx).body, /href="https:\/\/www\.cdc\.gov\/respiratory-viruses\/data\/"/);
});

test('the national Week 47 report keeps CDC releases separate and stays archived on the season page', () => {
  const current = context('live', { weekEnding: '2026-11-28' });
  const archive = season(current);
  for (const page of [home(current), archive]) {
    assert.match(page.body, /id="cdc-week-47"/);
    const copy = plain(page.body);
    assert.match(copy, /Dec\. 2 release.*0\.82%.*week ending Nov\. 28.*0\.68%.*week ending Nov\. 21/);
    assert.match(copy, /wastewater activity high.*sampling coverage varies/i);
    assert.match(copy, /hospitalizations as low but increasing/);
    const fluParagraph = page.body.match(/<p>(CDC’s Dec\. 4 FluView report[^]*?)<\/p>/)?.[1];
    assert.ok(fluParagraph, 'missing the dated FluView paragraph');
    assert.equal(plain(fluParagraph),
      'CDC’s Dec. 4 FluView report found that 3.6% of reported U.S. emergency department visits had a flu discharge diagnosis in the week ending Nov. 28. ' +
      'FluView counted 18,673 U.S. hospital admissions with laboratory-confirmed flu that week. FluView Week 47');
    assert.match(copy, /17,955.*preliminary release.*18,732.*Dec\. 4 update/);
    for (const source of ['rdmq-nq56', 'atcp-73re', '2026-week-47.html', 'mpgq-jmmr', 'ua7e-t2fy']) {
      assert.ok(page.body.includes(source), source);
    }
  }
  for (const ctx of [context('sample', { weekEnding: '2026-11-28' }), context('live', { weekEnding: '2026-12-05' })]) {
    assert.doesNotMatch(home(ctx).body, /(?:id="|href="#)cdc-week-47"/);
    assert.match(season(ctx).body, /id="cdc-week-47"/);
  }
});

test('the national Week 48 report separates observations, preliminary admissions and forecasts', () => {
  const current = context('live', { weekEnding: '2026-12-05' });
  const archive = season(current);
  const homepage = home(current);
  assert.match(homepage.body, /href="#cdc-week-48"/);
  assert.match(homepage.body, /aria-labelledby="cdc-week-48"/);
  assert.match(homepage.body, /href="\/season\/2026-27\/#cdc-week-47"/);
  for (const page of [homepage, archive]) {
    assert.match(page.body, /id="cdc-week-48"/);
    const copy = plain(page.body);
    assert.match(copy, /0\.97% of reported U\.S\. emergency department visits.*Dec\. 5.*0\.82%.*Nov\. 28.*prior release/);
    assert.match(copy, /8,300 preliminary admissions.*Fewer than 80%.*separate hospital files/);
    assert.match(copy, /Wastewater\. CDC’s national COVID-19 wastewater viral activity index rose from 9\.27 in the week ending Nov\. 28 to 11\.17 in the week ending Dec\. 5\. CDC rated both weeks High\./);
    assert.match(copy, /Forecast for the week ending Dec\. 19.*projected 1\.3%.*10,200 hospital admissions.*model estimates/);
  }
  assert.equal(archive.lastmod, '2026-12-29');
  assert.ok(archive.body.indexOf('id="cdc-week-48"') < archive.body.indexOf('id="cdc-week-47"'));
  for (const ctx of [context('sample', { weekEnding: '2026-12-05' }), context('live', { weekEnding: '2026-12-12' })]) {
    assert.doesNotMatch(home(ctx).body, /(?:id="|href="#)cdc-week-48"/);
    assert.match(season(ctx).body, /id="cdc-week-48"/);
  }
});

test('Week 49 editorial context keeps dated observations, modeled direction, forecasts and holiday timing separate', () => {
  const current = context('live', { weekEnding: '2026-12-12' });
  const homepage = home(current);
  const archive = season(current);
  assert.match(homepage.body, /href="#cdc-week-49"/);
  assert.match(homepage.body, /id="cdc-covid-direction-update" aria-labelledby="cdc-covid-direction-dec-16"/);
  assert.match(archive.body, /id="cdc-covid-direction-dec-16"/);
  for (const page of [homepage, archive]) {
    const copy = plain(page.body);
    assert.match(copy, /Influenza accounted for 3\.4%.*6\.0 per 100,000/);
    assert.match(copy, /National COVID-19 observations\..*1\.0%.*Dec\. 12/);
    assert.match(copy, /Comparison with the week before \(Week 48 ending Dec\. 5\)\..*0\.97%.*11\.17 \(High\)/);
    assert.match(copy, /Modeled COVID-19 direction.*Dec\. 21, 2026.*Dec\. 18 release.*40 states.*Dec\. 16.*21 states.*Dec\. 9.*Dec\. 15.*California, Ohio and Pennsylvania/);
    assert.match(copy, /modeled categories describe direction, not case counts or illness severity.*coverage checks.*count may differ.*national COVID-19 activity as low/);
    assert.ok([...page.body.matchAll(/href="([^"]+)"/g)].some(([, href]) => href === 'https://data.cdc.gov/Public-Health-Surveillance/CDC-Epidemic-Trends-and-Rt/5dqz-y4ea'));
    assert.match(page.body, /<time datetime="2026-12-21">Dec\. 21, 2026<\/time>/);
    assert.match(copy, /National wastewater level \(Week 49 ending Dec\. 12\)\..*Dec\. 18 update.*11\.48 \(High\) for Dec\. 6–12.*Dec\. 5 from 11\.17 to 11\.35 \(High\)/);
    assert.match(copy, /not a percentage increase in infections.*recent weeks can change.*own wastewater input and combined index do not use this national median/);
    assert.doesNotMatch(copy, /yet to be verified/);
    assert.match(copy, /Forecast for the week ending Dec\. 26.*1\.1%.*10,200 hospital admissions.*forecast estimates/);
    assert.match(copy, /Holiday publication schedule.*Week 50 for Dec\. 29.*COVID-19 epidemic-trend model and national wastewater updates for Dec\. 29 rather than Dec\. 25/);
    assert.match(copy, /San Mateo County COVID-19 wastewater update County observation through Dec\. 12\..*Dec\. 18, 2026.*medium and rising through Dec\. 12.*test positivity, emergency department visits, hospitalizations and deaths/);
    assert.match(copy, /Earlier county report\..*Dec\. 11 report.*same wastewater category.*Dec\. 5/);
    assert.match(copy, /county signal cannot establish individual infection counts or a nationwide surge.*national summary rated overall U\.S\. COVID-19 activity low.*California and U\.S\. indices using CDC surveillance inputs/);
    for (const date of ['2026-12-12', '2026-12-05']) {
      assert.match(page.body, new RegExp(`<time datetime="${date}">`));
    }
    for (const day of ['18', '11']) {
      assert.ok(page.body.includes(`https://smchealth.org/respiratory-virus-update-dec-${day}-2026/`));
    }
  }
  assert.equal(archive.lastmod, '2026-12-29');
  assert.ok(archive.body.indexOf('id="cdc-week-49"') < archive.body.indexOf('id="cdc-week-48"'));
  for (const ctx of [context('sample', { weekEnding: '2026-12-12' }), context('live', { weekEnding: '2026-12-05' }), context('live', { weekEnding: '2026-12-19' })]) {
    assert.doesNotMatch(home(ctx).body, /id="cdc-week-49"/);
    assert.doesNotMatch(home(ctx).body, /id="san-mateo-covid-week-49"/);
    assert.doesNotMatch(home(ctx).body, /id="cdc-covid-direction-dec-16"/);
    assert.match(season(ctx).body, /id="cdc-covid-direction-dec-16"/);
    assert.match(season(ctx).body, /id="cdc-week-49"/);
    assert.match(season(ctx).body, /id="san-mateo-covid-week-49"/);
  }
});

test('December 24 NJ surveillance is dated local context independent of the CDC index', () => {
  for (const weekEnding of ['2026-12-19', '2026-12-26']) {
    const live = context('live', { weekEnding });
    const homepage = home(live);
    const archive = season(live);
    assert.match(homepage.body, /href="#new-jersey-covid-week-50"/);
    for (const page of [homepage, archive]) {
      assert.match(page.body, /id="new-jersey-covid-week-50"/);
      const copy = plain(page.body);
      assert.match(copy, /2026-12-26.*Dec\. 24 report.*Dec\. 19, 2026.*6\.1%.*3\.6%.*Dec\. 12/);
      assert.match(copy, /79 New Jersey emergency departments.*latest two wastewater weeks may be incomplete.*do not feed FluTrack’s CDC-based index/);
      assert.match(copy, /Federal publication schedule:.*published FluView Week 50 on Dec\. 29, 2026/);
      assert.match(copy, /1\.1%.*week ending Dec\. 12.*1\.3%.*week ending Dec\. 19, 2026/);
      assert.match(copy, /visit shares, not infection counts or FluTrack’s unweighted state average/);
      assert.match(copy, /Jan\. 4, 2027.*Jan\. 5, 2027/);
      assert.match(copy, /No new numerical wastewater or epidemic-trend model readings/);
      assert.ok(page.body.includes('https://www.cdc.gov/fluview/surveillance/2026-week-50.html'));
      assert.match(page.body, /id="cdc-national-update-dec-29"/);
      assert.ok(page.body.includes('https://phm.njlincs.net/Message/GetMessageContent?messageId=122025'));
    }
  }
  for (const ctx of [context('sample', { weekEnding: '2026-12-19' }), context('live', { weekEnding: '2026-12-12' }), context('live', { weekEnding: '2027-01-02' })]) {
    assert.doesNotMatch(home(ctx).body, /(?:id="|href="#)new-jersey-covid-week-50"/);
    assert.match(season(ctx).body, /id="new-jersey-covid-week-50"/);
    assert.doesNotMatch(home(ctx).body, /id="cdc-national-update-dec-29"/);
    assert.match(season(ctx).body, /id="cdc-national-update-dec-29"/);
  }
});

test('December 23 Colorado state surveillance stays dated, geographically scoped, and independent of CDC readings', () => {
  const co = states.find((s) => s.abbr === 'CO');
  const nj = states.find((s) => s.abbr === 'NJ');
  for (const weekEnding of ['2026-12-19', '2026-12-26']) {
    const live = context('live', { weekEnding });
    for (const page of [home(live), season(live), statePage(live, co)]) {
      assert.equal((page.body.match(/id="colorado-covid-week-50"/g) || []).length, 1);
      const copy = plain(page.body);
      assert.match(copy, /Dec\. 23 release reported 230 COVID-19 hospital admissions.*Dec\. 19, 2026.*up 19% from 193.*Dec\. 12/);
      assert.match(copy, /8\.9% from 8\.1%.*1\.6%.*up from 1\.2%/);
      assert.match(copy, /Colorado state surveillance observations, not nationwide estimates.*separate from CDC’s preliminary admissions series.*rather than FluTrack’s prior-observation mean.*do not feed FluTrack’s CDC-based index/);
      const hrefs = [...page.body.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
      assert.ok(hrefs.some((href) => href === 'https://cdphe.colorado.gov/viral-respiratory-diseases-report'));
      for (const item of ['f6c55532cd904eebb2165b537e8e1945', '243dacd32c234f7d9dd0dd8957620b50', 'c2a017a62e5c4ab1a766cc391edb888f']) {
        assert.ok(hrefs.some((href) => href === `https://www.arcgis.com/home/item.html?id=${item}`));
      }
      assert.doesNotMatch(JSON.stringify(page.jsonld), /Colorado COVID-19 surveillance update|230 COVID-19 hospital admissions/);
    }
    assert.doesNotMatch(statePage(live, nj).body, /id="colorado-covid-week-50"/);
  }
  for (const ctx of [context('sample', { weekEnding: '2026-12-19' }), context('live', { weekEnding: '2026-12-12' }), context('live', { weekEnding: '2027-01-02' })]) {
    assert.doesNotMatch(home(ctx).body, /id="colorado-covid-week-50"/);
    assert.doesNotMatch(statePage(ctx, co).body, /id="colorado-covid-week-50"/);
    assert.match(season(ctx).body, /id="colorado-covid-week-50"/);
  }
});

test('metro body, metadata and FAQ retain state geography and separate measurements', () => {
  const ctx = context();
  for (const metro of metros) {
    const page = metroPage(ctx, metro);
    const state = states.find((s) => s.abbr === metro.stateAbbr);
    assert.match(page.body, /not an independent city measurement/);
    assert.ok(page.description.includes(`${state.name} state surveillance`));
    assert.match(page.description, /No independent city measurement/);
    assert.doesNotMatch(page.body, /most complete public|contributing.*right now|published at.*state level/);
    assert.match(page.body, /Hospital admissions, case counts and test positivity are separate measures/);
    const webPage = page.jsonld.find((node) => node['@type'] === 'WebPage');
    assert.equal(webPage.description, page.description);
    assert.equal(webPage.temporalCoverage, '2026-09-26');
    assert.equal('datePublished' in webPage, false);
    assert.equal('dateModified' in webPage, false);
  }
});

test('visible FAQ answers and FAQ structured data use the same content', () => {
  const ctx = context();
  for (const page of [faq(ctx), methodology(ctx), ...metros.map((metro) => metroPage(ctx, metro))]) {
    const node = page.jsonld.find((item) => item['@type'] === 'FAQPage');
    const visible = [...page.body.matchAll(/<details class="faq-item"><summary>([\s\S]*?)<\/summary><div class="faq-item__body">([\s\S]*?)<\/div><\/details>/g)];
    assert.equal(visible.length, node.mainEntity.length, page.path);
    node.mainEntity.forEach((item, i) => {
      assert.equal(visible[i][1], escapeHtml(item.name), `${page.path}: question ${i}`);
      assert.equal(plain(visible[i][2]), item.acceptedAnswer.text, `${page.path}: answer ${i}`);
    });
  }
});

test('sample and stale metro contexts cannot advertise current city conditions', () => {
  for (const ctx of [context('sample'), context('live', { weekEnding: '2026-08-01' })]) {
    const page = metroPage(ctx, metros[0]);
    assert.doesNotMatch(page.description, /current|this week|right now/i);
    assert.match(page.body, /Sample data|stale/i);
    assert.match(page.body, /sample, missing, insufficient or stale data cannot support a current-week conclusion/);
    assert.match(page.body, /No data does not mean no illness/);
  }
});

test('a missing metro pathogen remains unavailable while state context stays dated', () => {
  const ctx = context('live', { signals: { pathogens: {} } });
  const page = metroPage(ctx, metros[0]);
  const pathogenRegion = page.body.match(/data-region="pathogen-tiles">([\s\S]*?)<\/div>\s*<\/div>/)?.[1] || '';
  assert.match(pathogenRegion, /No data/);
  assert.doesNotMatch(pathogenRegion, /Holding steady|Minimal|Low/);
  assert.match(page.body, /Observation period ending/);
});

test('unavailable sources cannot become inputs on the home or metro reading', () => {
  const ctx = context('live', {
    provenance: {
      metrics: {
        edVisits: { status: 'unavailable', contributes: false },
        wastewater: { status: 'unavailable', contributes: false },
        positivity: { status: 'unavailable', contributes: false },
      },
    },
    signals: { positivityCombined: 95, wastewaterSeries: [80, 90, 100] },
  });
  for (const page of [home(ctx), metroPage(ctx, metros[0])]) {
    const ledger = page.body.slice(page.body.indexOf('data-region="signal-rows"'), page.body.indexOf('</section>', page.body.indexOf('data-region="signal-rows"')));
    assert.match(ledger, /Acute respiratory illness activity/);
    assert.doesNotMatch(ledger, /signal-row__name">Combined.*ED visits|signal-row__name">Wastewater|signal-row__name">Laboratory/);
    assert.match(ledger, /positivity is unavailable/);
  }
});

test('metro readings use the selected state instead of a different national trend', () => {
  const ctx = context();
  ctx.national.model = computeModel({ edCombinedSeries: [9, 12, 13, 16], pathogens: {} }, ctx.provenance);
  const page = metroPage(ctx, metros[0]);
  const stateModel = ctx.models.get('GA').model;
  const readout = page.body.match(/id="threat-reading">([^<]+)<\/p>/)?.[1];
  assert.equal(readout, stateModel.label);
  assert.notEqual(readout, ctx.national.model.label);
});

test('national and state map metadata describe dated respiratory coverage, including sample provenance', () => {
  const ctx = context('sample');
  const homepage = home(ctx);
  assert.match(homepage.body, /unweighted rollup of available state signals/);
  assert.match(homepage.body, /data-region="provenance-strip"/);
  const imageAlt = layout(homepage).match(/property="og:image:alt" content="([^"]+)"/)?.[1];
  assert.match(imageAlt, /combined respiratory index.*illustrative U\.S\. map/);
  assert.doesNotMatch(imageAlt, /local respiratory threat|current activity|Minimal|Very High/);
  const page = statesPage(ctx);
  assert.match(page.title, /^US flu map: flu, COVID-19 and RSV by state$/);
  assert.doesNotMatch(page.description, /current|every state.*data/i);
  assert.match(page.body, /Sample data/);
  assert.match(page.body, /observation period ending/);
  assert.match(page.body, /no data does not mean no illness/i);
});

test('static source badges name only actual national contributors, even when other states supplied wastewater', () => {
  const ctx = context('live', { provenance: { sources: ['NSSP Emergency Department Visits', 'NWSS wastewater'] } });
  const page = home(ctx);
  const strip = page.body.match(/data-region="provenance-strip"[\s\S]*?<\/div>\s*<\/div>/)?.[0] || '';
  assert.match(strip, /<span>NSSP<\/span>/);
  assert.doesNotMatch(strip, /<span>NWSS<\/span>/);
});

test('missing home and metro readings never acquire a Minimal severity wrapper', () => {
  const ctx = context('live', { signals: { ariLevel: null, edCombinedSeries: [], wastewaterSeries: [], pathogens: {} } });
  const hero = home(ctx).body.match(/<div class="hero__bg"[^>]*>/)?.[0];
  assert.ok(hero);
  assert.doesNotMatch(hero, /data-sev=/);
  const sticky = metroPage(ctx, metros[0]).body.match(/<span class="status-strip__level"[^>]*>/)?.[0];
  assert.ok(sticky);
  assert.doesNotMatch(sticky, /data-sev=/);
});

test('explicitly unverified inputs retain unknown presentation on home, metro and both static maps', () => {
  const ctx = context('live', { signals: { provenance: { kind: 'unknown', kindExplicit: true } } });
  assert.ok(Number.isFinite(ctx.national.model.level), 'arithmetic remains available for review');
  for (const page of [home(ctx), metroPage(ctx, metros[0]), statesPage(ctx)]) {
    const coloredReadings = [...page.body.matchAll(/<(?:div|span|g|a)[^>]+(?:hero__bg|status-strip__level|class="us-tile|class="state-chip)[^>]*>/g)];
    assert.ok(coloredReadings.length > 0, `${page.path}: inspected the rendered severity wrappers`);
    for (const [element] of coloredReadings) assert.doesNotMatch(element, /data-sev=/, `${page.path}: no severity color on ${element}`);
    if (page.path !== '/states/') {
      assert.match(page.body, /Unverified provenance/);
      const glance = page.body.match(/data-region="glance-level">([\s\S]*?)<\/dd>/)?.[1];
      if (glance) assert.match(glance, /Unknown/);
      assert.doesNotMatch(page.body, /id="threat-reading">(?:Minimal|Low|Moderate|High|Very High)<\/p>/);
    }
  }
});
