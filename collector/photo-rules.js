// Which headlines the app has a photo for. A copy of RULES in the app's src/lib/photos.ts, which
// is private. When that list changes, copy it here. If the two differ, nothing breaks: a story
// gets a drawing that the app does not use, or keeps the headline poster.

const RULES = [
  ['notebook', /\b(to-?do|calendars?|schedul\w+|note-?taking|reminders?|resolutions)\b/i],
  ['callcenter', /\b(customer (support|service)|call cent(er|re)s?|phone calls?)\b/i],
  ['headset', /\b(VR|virtual reality|mixed reality|headsets?|smart glasses)\b/i],
  ['watch', /\b(smart ?watch(es)?|wearables?|fitness track\w+)\b/i],
  ['drone', /\b(drones?|quadcopters?|unmanned)\b/i],
  ['space', /\b(satellites?|rockets?|spacecraft|SpaceX|NASA|orbit(al)?|astronomy)\b/i],
  ['robot', /\b(robots?|robotics?|humanoids?|robotaxis?)\b/i],
  ['road', /\b(self-driving|autonomous (vehicles?|cars?|driving)|driverless|Waymo|cars?|automakers?)\b/i],
  ['health', /\b(health\w*|hospitals?|patients?|doctors?|medical|medicine|clinical|cancer|surg(ery|eries|ical|eons?)|dialysis)\b/i],
  ['lab', /\b(scien(ce|tists?|tific)|biolog\w+|chemistry|physics|drug discovery|proteins?|laborator\w+)\b/i],
  ['chip', /\b(chips?|chipmakers?|semiconductors?|GPUs?|TPUs?|processors?|wafers?|TSMC|foundry|HBM\w*|DRAM|memory chips?)\b/i],
  ['servers', /\b(data ?cent(er|re)s?|supercomput\w+|servers?|cloud (computing|providers?|costs?|region)|AI infrastructure|petaflops|compute)\b/i],
  ['power', /\b(electricity|power (grid|plants?|demand)|energy|nuclear|solar|wind farms?|gigawatts?|megawatts?)\b/i],
  ['camera', /\b(surveillance|privacy|facial recognition|spy(ing|ware)?|CCTV)\b/i],
  ['lock', /\b(cyber\w*|hack(s|ed|ers?|ing)?|security|secure|vulnerabilit(y|ies)|breach(es|ed)?|ransomware|malware|phishing|passwords?|encryption|cryptograph\w+|fraud|crypto wars?|flaws?|exploits?)\b/i],
  ['law', /\b(lawsuits?|sue[sd]?|suing|courts?|judges?|antitrust|legal|lawyers?|copyright|regulat(ors?|ions?|ory)|ruling|competition (regulator|watchdog)|law)\b/i],
  ['us', /\b(White House|Congress|Senat(e|ors?)|Washington|federal|Pentagon|US government|Trump|testimony|Democrats?|Republicans?)\b/i],
  ['europe', /\b(EU|European (Union|Commission|Parliament)|Brussels|GDPR|AI Act)\b/],
  ['flight', /\b(travel(ers?|lers?)?|tourism|airlines?|airports?|flights?|aviation)\b/i],
  ['shop', /\b(shopping|shoppers?|e-?commerce|retail(ers?)?|grocer\w+|supermarkets?)\b/i],
  ['school', /\b(students?|schools?|universit(y|ies)|teachers?|education|classrooms?|colleges?|homework)\b/i],
  ['mic', /\b(voice|speech|audio|podcasts?|music|songs?|singers?)\b/i],
  ['film', /\b(videos?|films?|movies?|Hollywood|animat\w+|photograph\w*|image (generat\w+|model))\b/i],
  ['news', /\b(newspapers?|journalis\w+|newsrooms?|publishers?|news outlets?)\b/i],
  ['books', /\b(books?|authors?|novels?|librar(y|ies)|sonnet for|poe(m|ms|try))\b/i],
  ['chess', /\b(chess|board games?)\b/i],
  ['code', /\b(cod(e|ing|ers?)|developers?|programm\w+|software engineer\w*|pull requests?|GitHub|Codex|Devin|Cursor|IDE)\b/i],
  ['phone', /\b(iPhones?|iPads?|iOS|Android|smartphones?|cell ?phones?|mobile|WhatsApp|app stores?)\b/i],
  ['market', /\b(IPO|stock (market|exchange)|Wall Street|Nasdaq|shares (rise|fall|jump|drop|slide)|goes public)\b/i],
  ['india', /\b(India|Indian|India[’']s|Delhi|Mumbai|Bengaluru)\b/],
  ['uk', /\b(UK|Britain|British|London)\b/],
  ['towers', /\b(acqui(re|res|red|ring|sition)|merg(er|es|ing)|buys|takeover|office in)\b/i],
  ['money', /\b(funding|venture capital|valuation|invest(ors?|ments?|s|ed|ing)?|revenue|profits?|pric(e|es|ing)|settlement|bank(s|ing|ers?)?|lend(ing|ers?)|loans?|fintech)\b/i],
  ['crowd', /\b(jobs|job (risks?|search|seekers?|loss(es)?|cuts?|market)|workers?|workforce|layoffs?|employees|unemployment|society)\b/i],
  ['board', /\b(benchmarks?|math|mathematic\w+|theorems?|roadmap)\b/i],
  ['office', /\b(boardrooms?|meetings?|CEOs?|executives?)\b/i],
  ['laptop', /\b(laptops?|PCs?|browsers?|(?<!big )tech|websites?|spreadsheets?|e-?mails?|MacBooks?|Mac (Studio|mini)|macOS|desktops?|productivity)\b/i],
];

/** The app shows its own photo for this headline, so it needs no drawing. */
export function hasPhoto(headline) {
  const theme = RULES.find(([, words]) => words.test(headline))?.[0];
  // An amount goes on the app's poster instead of a photo of coins.
  return theme !== undefined && !(theme === 'money' && /[$€£₹]\s?\d|\d%/.test(headline));
}
