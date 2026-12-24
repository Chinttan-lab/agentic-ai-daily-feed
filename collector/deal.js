// Reads the round out of a funding story: amount, round name, lead investor, valuation.
//
// A wrong figure is worse than a missing one, so these are strict patterns over the
// publisher's own headline and summary, never a guess: every detail can be checked against
// the words on the same card. Anything unclear is left out. A story without a clear amount
// gets no deal at all, and the app shows it as an ordinary story.

const CURRENCY = String.raw`(?:(?:US|HK|NZ|[ACS])?\$|[€£₹])`;
const UNIT = String.raw`(?:thousand|million|billion|trillion|crore|mn|bn|tn|[kmbt])`;
const MONEY = String.raw`(${CURRENCY})\s?(\d[\d,]*(?:\.\d+)?)[\s-]?(${UNIT})\b`;
const money = () => new RegExp(MONEY, 'gi');

const SUFFIX = { t: 'T', b: 'B', m: 'M', k: 'K' };
const SIZE = { K: 1e3, M: 1e6, ' crore': 1e7, B: 1e9, T: 1e12 };

function readMoney([, currency, digits, unit]) {
  const word = unit.toLowerCase();
  const suffix =
    word === 'crore' ? ' crore' : word === 'thousand' ? 'K' : SUFFIX[word[0]];
  const number = digits.replace(/,/g, '');
  const symbol = currency.toUpperCase();
  return {
    // Digits as published, so "€978.14k" is never rounded.
    text: `${symbol}${digits}${suffix}`,
    key: `${symbol.replace('US$', '$')}${Math.round(Number(number) * SIZE[suffix])}`,
    size: Number(number) * SIZE[suffix],
  };
}

// Only these words may stand between the verb and the amount. "Raises its valuation to $5B"
// and "raises stakes in $2B lawsuit" must not match.
const QUALIFIERS = {
  over: 'Over',
  'more than': 'Over',
  nearly: 'Nearly',
  almost: 'Nearly',
  around: 'About',
  about: 'About',
  approximately: 'About',
  roughly: 'About',
  'up to': 'Up to',
};
const QUALIFIER = `(?:(${Object.keys(QUALIFIERS).join('|')})\\s+)?`;
const FILLER = String.raw`(?:(?:an?|another|an additional|fresh|new|massive|whopping|first)\s+)?`;
const RAISES = new RegExp(String.raw`\braises\s+${FILLER}${QUALIFIER}${MONEY}`, 'gi');
// These verbs also fit contracts and orders, so the story must speak of funding as well.
const GETS = new RegExp(
  String.raw`\b(?:lands|secures|closes|bags|nabs|snags|scores|grabs|announces|completes)\s+${FILLER}${QUALIFIER}${MONEY}`,
  'gi',
);
const FUNDING =
  /\b(?:series [a-n]\d?|(?:pre-?)?seed|(?:funding|financing|investment) round|growth capital|has raised|in (?:new )?funding|round (?:was |is )?(?:co-|jointly )?led by)\b/i;

// Purchases, debt, share sales and customer deals.
const NOT_A_ROUND =
  /\b(?:acqui\w+|buys?|bought|merg\w+|takeover|ipo|public offering|bonds?|notes|debt|loans?|credit (?:line|facility)|contracts?|orders?|settlement|lawsuit|grants?|prize)\b|\?/i;
// Money that has not arrived, when it comes before the amount.
const NOT_YET =
  /\b(?:in talks|reportedly|reports?|sources|seek\w*|aims?|eyes|eyeing|plans?|looking to|hopes|rumou?r\w*|if|could|may|might)\b/i;
const NOT_AFTER_AMOUNT = /^\s*(?:valuation|deal|in (?:revenue|sales|arr|orders)|arr|revenue)\b/i;
// An investor raising its own fund is not a startup's round.
const INVESTOR_HEADLINE =
  /\b(?:investors?|vc|venture (?:capital )?(?:firm|fund)|(?:its |new |first |debut |second |third |\w+-stage |across \w+ )funds?|fund [ivx\d]+)\b|\bto (?:back|invest in)\b|\bfor (?:[\w-]+ ){0,3}(?:startups|founders|companies)$|\b(?:capital|ventures|vc|a16z|andreessen horowitz|sequoia|accel|lightspeed|general catalyst|founders fund|khosla|greylock|benchmark) (?:raises|closes|secures|lands)\b/i;
const OWN_FUND =
  /\b(?:close|closing) (?:of|for) (?:its|a|the) (?:[\w-]+ ){0,5}fund\b|\b(?:raised|announced|launched|closed) (?:an?|its) (?:[\w$€£.-]+ ){0,5}fund\b(?!ing)|\bto (?:back|invest in|buy into) (?:[\w-]+ ){0,4}startups\b|\bthe (?:[\w-]+ ){0,2}(?:venture(?: capital)?|vc|investment) firm (?:has |just |is )?(?:rais|clos|announc)/i;

// Splits only after a lowercase word, a bracket or a figure, so "D. E. Shaw" stays whole.
const sentences = (text) => text.split(/(?<=(?:[a-z]{2}|[)\d%”"])[.!])\s+(?=[A-Z“"])/);

function readAmount({ headline, summary }) {
  if (NOT_A_ROUND.test(headline) || INVESTOR_HEADLINE.test(headline)) return null;
  if (OWN_FUND.test(summary) || /\bin talks\b/i.test(summary)) return null;
  const funding = FUNDING.test(`${headline}. ${summary}`);
  const matches = [...headline.matchAll(RAISES), ...(funding ? headline.matchAll(GETS) : [])];
  // Two raises in one headline is a round-up.
  if (matches.length !== 1) return null;
  const [match] = matches;
  if (NOT_YET.test(headline.slice(0, match.index))) return null;
  if (NOT_AFTER_AMOUNT.test(headline.slice(match.index + match[0].length))) return null;
  const [, qualifier, ...parts] = match;
  return { ...readMoney([match[0], ...parts]), note: QUALIFIERS[qualifier?.toLowerCase()] ?? '' };
}

const ROUND = /\b(pre-?seed|seed|series ([a-n]\d?))\b( extension)?/gi;
// Words that turn to an earlier round.
const EARLIER =
  /\b(?:after|since|follow\w*|previous\w*|earlier|last|prior|adds to|led|months?|years?|combines?|loan)\b/i;

const roundName = ([, name, letter, extension]) =>
  (letter ? `Series ${letter.toUpperCase()}` : /^pre/i.test(name) ? 'Pre-seed' : 'Seed') +
  (extension ? ' extension' : '');

/** The round named right beside the amount, if there is only one. */
function readRound(texts, amount) {
  for (const text of texts) {
    const names = new Set();
    for (const found of text.matchAll(money())) {
      if (readMoney(found).key !== amount.key) continue;
      const end = found.index + found[0].length;
      for (const round of text.matchAll(ROUND)) {
        const after = round.index >= end;
        const between = after
          ? text.slice(end, round.index)
          : text.slice(round.index + round[0].length, found.index);
        // Another figure in between, unless it is the same sum in brackets.
        const clear = between.replace(/\([^)]*\)/g, '');
        if (between.length > 70 || EARLIER.test(clear) || clear.search(money()) >= 0) continue;
        // Before the amount only "Series B of $50M" is safe.
        if (!after && !/^(?: round| funding)*(?: of| worth)? $/i.test(clear)) continue;
        names.add(roundName(round));
      }
    }
    if (names.size === 1) return [...names][0];
    if (names.size > 1) return '';
  }
  // "The Series A round was led by…" names it too.
  for (const [index, text] of texts.entries()) {
    const own = text.match(THIS_ROUND);
    const names = own ? [...own[0].matchAll(ROUND)] : [];
    if (names.length === 1 && !(index > 1 && turnsAway(texts[index - 1], amount))) {
      return roundName(names[0]);
    }
  }
  return '';
}

/** Whether a sentence just told us about some other round, which "the round" may then mean. */
function turnsAway(text, amount) {
  const sums = [...(text ?? '').matchAll(money())].map((found) => readMoney(found).key);
  return sums.length > 0 && !sums.includes(amount.key) && !/\bvalu/i.test(text);
}

const LED = String.raw`(?:co-|jointly )?led by `;
const THIS_ROUND = new RegExp(
  String.raw`^(?:The|This) (?:(?:new|latest|oversubscribed|funding|financing|investment|equity|growth|seed|pre-?seed|series [a-n]\d?) )*(?:round|investment|financing|funding|raise|seed|series [a-n]\d?),? (?:which )?(?:was |is )?${LED}`,
  'i',
);
const ROUND_LED = new RegExp(
  String.raw`\b(?:round|investment|financing|funding|raise|seed|series [a-n]\d?),? (?:that was |which was )?${LED}`,
  'i',
);
const LEADER_FIRST = /^(.+?) (?:co-|jointly )?led the (?:round|funding|investment|financing)\b/;
// Where the list of leads stops.
const LIST_END =
  /,? (?:with|alongside|and included?|including|values?|valuing|at an?|to (?:help|expand|build|fund|scale)|as|bringing|which|who|that|while|after|on|joined|plus|marks?|for)\b|;|[.!]$| [–—-] /;
const NAME = /^(?:the )?(?=\S*[\p{Lu}\d])[\p{L}\d][\p{L}\d.&’'+-]*(?: (?:(?=\S*[\p{Lu}\d&])[\p{L}\d&(][\p{L}\d.&’'+)-]*|of|for|the|de|du|des))*$/u;
const DESCRIPTION = /^.*\b(?:investors?|firms?|funds?|company|group|backers?|giant|vc|bank) (?=[\p{Lu}\d])/u;

/** "A", "A and B", or "A and others". Empty when the names are not certain. */
function readNames(text) {
  // "Planet A. Beiersdorf joined": the full stop may end the name or the sentence.
  if (/[\p{L}]{2,} \p{Lu}\. \p{Lu}/u.test(text)) return '';
  const cut = /\s*\[…\]\s*$|…$/.test(text);
  let names = text.replace(/\s*\[…\]\s*$|…$/, '');
  const end = names.search(LIST_END);
  const complete = !cut || end >= 0;
  if (end >= 0) names = names.slice(0, end);
  let parts = names.split(/, and |, | and /).map((name) => name.trim()).filter(Boolean);
  // The last name may be cut short by the publisher's own "[…]", so it does not count.
  const dangling = /(?:,| and)\s*$/.test(names);
  if (!complete && !dangling) parts = parts.slice(0, -1);
  const known = parts
    .map((name) => name.replace(DESCRIPTION, '').replace(/^the /, ''))
    .filter((name) => NAME.test(name) && name.length <= 40);
  // The first name leads the list. If it is unclear, so is the rest.
  if (!known.length || !parts[0].endsWith(known[0])) return '';
  if (complete && parts.length === 1) return known[0];
  if (complete && parts.length === 2 && known.length === 2) return known.join(' and ');
  return `${known[0]} and others`;
}

function readLead(texts, amount) {
  for (const [index, text] of texts.entries()) {
    const own = text.match(THIS_ROUND);
    const first = text.match(LEADER_FIRST);
    if (own || first) {
      if (index > 1 && turnsAway(texts[index - 1], amount)) return '';
      return readNames(own ? text.slice(own[0].length) : first[1]);
    }
    const led = text.match(ROUND_LED);
    if (!led) continue;
    // "…raised $50M, after a $10M seed led by X" is about the earlier round.
    const before = [...text.slice(0, led.index).matchAll(money())].filter(
      (found) => text[found.index - 1] !== '(',
    );
    if (!before.length || readMoney(before.at(-1)).key !== amount.key) continue;
    const between = text.slice(before.at(-1).index, led.index);
    if (EARLIER.test(between)) continue;
    return readNames(text.slice(led.index + led[0].length));
  }
  return '';
}

const AT = `(?:an? )?(?:(?:post-money|new|whopping) )?${QUALIFIER}`;
const VALUATIONS = [
  new RegExp(String.raw`\bvaluation of ${AT}${MONEY}`, 'gi'),
  new RegExp(String.raw`(?<!which )\b(?:is|now|company|startup|it|round) (?:now )?valued at ${AT}${MONEY}`, 'gi'),
  new RegExp(String.raw`\b(?:values|valuing) (?:the |it\b)?(?:[\w-]+ ){0,3}?at ${AT}${MONEY}`, 'gi'),
  new RegExp(String.raw`\b(?:at|with|to|reaches|hits) ${AT}${MONEY}(?: post-money)? valuation\b`, 'gi'),
];
const SOMEONE_ELSE = /\b(?:rivals?|compet\w+|like|such as|backed by|alongside)\b/i;
const OLD_VALUE = /\b(?:pre-money|previous\w*|earlier|last|was|were|up from|formerly|once|prior|if|could|would)\b/i;

function readValuation(texts, amount) {
  const found = new Map();
  for (const text of texts) {
    for (const pattern of VALUATIONS) {
      for (const match of text.matchAll(pattern)) {
        if (OLD_VALUE.test(text.slice(Math.max(0, match.index - 40), match.index + match[0].length)))
          return '';
        if (SOMEONE_ELSE.test(text.slice(0, match.index))) continue;
        const [, qualifier, ...parts] = match;
        const value = readMoney([match[0], ...parts]);
        const note = QUALIFIERS[qualifier?.toLowerCase()];
        found.set(value.key, { ...value, text: note ? `${note} ${value.text}` : value.text });
      }
    }
  }
  if (found.size !== 1) return '';
  const [value] = found.values();
  return value.size > amount.size ? value.text : '';
}

/** The round in a funding story, or null when the amount is not certain. */
export function readDeal(story) {
  if (story.category !== 'Funding') return null;
  const amount = readAmount(story);
  if (!amount) return null;
  const texts = [story.headline, ...sentences(story.summary)];
  return {
    amount: amount.text,
    // "Over", "Nearly", "About" or "Up to", when the publisher says so.
    amount_note: amount.note,
    round: readRound(texts, amount),
    lead: readLead(texts, amount),
    valuation: readValuation(texts, amount),
  };
}

/** Adds the deal to each story that has one. The publisher's words stay as they are. */
export const addDeals = (stories) =>
  stories.map(({ deal: _old, ...story }) => {
    const deal = readDeal(story);
    return deal ? { ...story, deal } : story;
  });
