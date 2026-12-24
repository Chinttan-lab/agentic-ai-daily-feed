import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDeals, readDeal } from './deal.js';

/** The deal as one line: amount | round | lead | valuation. */
const read = (headline, summary = '') => {
  const deal = readDeal({ category: 'Funding', headline, summary });
  if (!deal) return null;
  const amount = [deal.amount_note, deal.amount].filter(Boolean).join(' ');
  return [amount, deal.round, deal.lead, deal.valuation].join(' | ');
};

// Taken from stories published in December 2026, some shortened.
describe('real stories', () => {
  for (const [headline, summary, expected] of [
    [
      'Cyera, a cybersecurity startup focused on agent safety, raises $1B',
      'Cyera, which sells a software platform, is now valued at $20 billion.',
      '$1B |  |  | $20B',
    ],
    [
      'AI startup Petrichor raises €2.6 million in record-breaking Western Balkan pre-Seed round',
      'Petrichor has raised €2.6 million. The round was co-led by LAUNCHub Ventures and Day One Capital. “Every company knows […]',
      '€2.6M | Pre-seed | LAUNCHub Ventures and Day One Capital | ',
    ],
    [
      'Lord of the Rings-inspired Earendil raises €23 million for open-source AI agents',
      'Earendil has raised €23 million ($25 million) in Seed funding. The round was led by Union Square Ventures (USV), Accel and […]',
      '€23M | Seed | Union Square Ventures (USV) and others | ',
    ],
    [
      'Munich-based enmacc secures €75 million to accelerate the digitalisation of energy trading',
      'enmacc announced a €75 million Series C growth equity investment. The investment was led by the investment firm Sixth Street. Illuminate Financial is reinvesting, while the […]',
      '€75M | Series C | Sixth Street | ',
    ],
    [
      'Monzo announces nearly $500m round at a $9.4bn valuation to expand further in Europe',
      'Monzo says a nearly $500 million round led by D. E. Shaw Ventures values the bank at $9.4 billion and will fund its push.',
      'Nearly $500M |  | D. E. Shaw Ventures | $9.4B',
    ],
    [
      'Amsterdam’s GoDutch raises over €12 million in Series A, including over €5 million crowdfunded',
      'Existing investors, Luxembourg Finance House (lead investor of […]',
      'Over €12M | Series A |  | ',
    ],
    [
      'This “new kind of power company” raises €44 million to cut Europe’s industrial power bills',
      'BEO has raised €44 million in an oversubscribed Series A funding round. The round was led by QED Investors, with participation from Cherry Ventures, which led BEO’s €6.4 million Seed round, […]',
      '€44M | Series A | QED Investors | ',
    ],
    [
      'Coventry-based BYOHM raises €5.98 million to turn wastewater treatment into energy',
      'BYOHM has raised €5.98 million (£5 million) in a Series A funding round. The round was jointly led by TSP Ventures and a private family office.',
      '€5.98M | Series A | TSP Ventures and others | ',
    ],
    [
      // "Planet A. Beiersdorf" could be one name, so no lead is shown.
      'Aachen’s IonKraft raises €9 million in Series A funding',
      'The round was led by early-stage DeepTech investor Planet A. Beiersdorf and Henkel Ventures joined as new investors, […]',
      '€9M | Series A |  | ',
    ],
    [
      'Sweden’s TekSiC raises €978.14k to build a European supply of wafers',
      'TekSiC has raised around €978.14k. The round adds to a €1.42 million first round led by Turbine Capital, bringing the total to €2.40 million.',
      '€978.14K |  |  | ',
    ],
  ]) {
    it(headline, () => assert.equal(read(headline, summary), expected));
  }
});

describe('no deal', () => {
  for (const [headline, summary] of [
    ['Wolters Kluwer acquires Rotterdam legal AI startup Zeno for up to €30M'],
    ['T. Rowe Price raises $880M for late-stage startups'],
    ['Irish investor Yield Lab Europe raises €50 million to back AgriFoodTech startups'],
    ['Proximity Capital secures €40 million to back B2B software startups'],
    ['Lightspeed raises $9B across six funds'],
    ['Accel raises $650M', 'The storied venture firm has raised its sixteenth early-stage fund.'],
    ['Quantum Systems raises Series D capital with €10 billion valuation'],
    ['Einride secures over €18.72 million', 'It is a non-dilutive financing deal.'],
    ['Startup lands $200M contract with Pentagon', 'It closed a Series B last year.'],
    ['Startup lands $200M', 'The Pentagon will buy its drones.'],
    ['Anthropic in talks to raise $10B at $350B valuation'],
    ['OpenAI reportedly raises $100B'],
    ['Meta raises $30B in bond sale'],
    ['Amazon raises stake in Anthropic to $8B'],
    ['Lab raises its valuation to $5B'],
    ['Startup that raised $50M shuts down'],
    ['Biggest rounds this week: One raises $5B, Two raises $2B'],
  ]) {
    it(headline, () => assert.equal(read(headline, summary), null));
  }
});

describe('details that belong to something else are left out', () => {
  for (const [name, headline, summary, expected] of [
    [
      'an earlier round',
      'Foo raises $600M',
      'Foo raised its $600 million Series B, months after a $400 million Series A led by Jeff Bezos.',
      '$600M | Series B |  | ',
    ],
    ['an earlier round in the headline', 'Foo raises $50M a year after Series A', '', '$50M |  |  | '],
    [
      'the lead of a round just mentioned',
      'Foo raises $20M',
      'Foo raised a $5 million seed in 2024. The round was led by Accel.',
      '$20M |  |  | ',
    ],
    ['an old valuation', 'Foo raises $20M', 'Foo was last valued at $90 million.', '$20M |  |  | '],
    [
      'a valuation before the money',
      'Foo raises $20M',
      'The deal is at a $90 million pre-money valuation.',
      '$20M |  |  | ',
    ],
    [
      "a rival's valuation",
      'Foo raises $20M',
      'It competes with OpenAI, which is valued at $500 billion.',
      '$20M |  |  | ',
    ],
    ['a cut-off name', 'Foo raises $20M', 'The round was led by Kleiner […]', '$20M |  |  | '],
    [
      'a person introduced by a job',
      'Foo raises $20M',
      'The round was led by former Google CEO Eric Schmidt.',
      '$20M |  |  | ',
    ],
  ]) {
    it(name, () => assert.equal(read(headline, summary), expected));
  }
});

describe('other ways to say it', () => {
  for (const [headline, summary, expected] of [
    [
      'Foo raises $330M at a $6.6B valuation',
      'Foo raised a $330 million Series B led by CapitalG and Menlo Ventures.',
      '$330M | Series B | CapitalG and Menlo Ventures | $6.6B',
    ],
    [
      'Foo raises $4B',
      'The Series L round was led by Insight Partners, Fidelity Management & Research Company, and J.P. Morgan Asset Management.',
      '$4B | Series L | Insight Partners and others | ',
    ],
    ['Foo raises $600M', 'Sequoia led the round.', '$600M |  | Sequoia | '],
    ['Foo raises ₹350 crore', '', '₹350 crore |  |  | '],
    ['Foo raises US$50 million Series B extension', '', 'US$50M | Series B extension |  | '],
  ]) {
    it(headline, () => assert.equal(read(headline, summary), expected));
  }
});

it('adds deals to funding stories only, and changes nothing else', () => {
  const funding = { id: 'a', headline: 'Foo raises $5M', summary: '', category: 'Funding' };
  const other = { ...funding, id: 'b', category: 'Models' };
  const [first, second] = addDeals([funding, other]);
  assert.deepEqual(first, {
    ...funding,
    deal: { amount: '$5M', amount_note: '', round: '', lead: '', valuation: '' },
  });
  assert.deepEqual(second, other);
  // A corrected headline replaces the old deal.
  assert.deepEqual(addDeals([{ ...first, headline: 'Foo closes its office' }]), [
    { ...funding, headline: 'Foo closes its office' },
  ]);
});
