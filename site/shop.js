// ---------- Edit your shop here: name, rates, pieces, quotes and contact details ----------

const SHOP = {
  name: "Resham",
  phone: "+91 00000 00000",
  email: "hello@example.com",
  address: "12 Example Road, Bengaluru 560001",
  hours: "Tuesday to Sunday, 11 am to 8 pm",
  open: { days: [0, 2, 3, 4, 5, 6], slots: ["11:00", "12:30", "14:00", "15:30", "17:00", "18:30"] } // 0 is Sunday
};

// Rupees per gram, and tax. Sample rates: put today's real rates here and every price follows.
const RATES = { "22K gold": 12000, "18K gold": 9800, "Platinum": 5200 };
let GST = 0.03;

// weight in grams, making is a share of the metal value, stones in rupees
// tone picks the page colour; big makes the picture take four places on the wall.
// The wall is four across, so keep the order as big + 4 small, 2 small + big + 2 small, big + big to leave no gaps.
const PIECES = [
  { id: "panna", photo: "halo", name: "Panna", means: "emerald", type: "Rings", kind: "Emerald halo ring", tone: "vanilla", big: true, metal: "18K gold", weight: 4.8, making: .18, stones: 186000, set: "2.4 ct oval emerald, 22 diamonds", size: "ring",
    about: "A deep green oval held in a ring of twenty-two small diamonds. It stands tall on a plain band, so nothing competes with the colour." },
  { id: "tara", photo: "solitaire", name: "Tara", means: "star", type: "Rings", kind: "Diamond solitaire ring", tone: "raspberry", metal: "18K gold", weight: 3.6, making: .16, stones: 245000, set: "1.2 ct round diamond", size: "ring",
    about: "One round diamond, four fine claws and light from every side. The setting is raised so a wedding band can sit flush beneath it." },
  { id: "anant", photo: "eternity", name: "Anant", means: "endless", type: "Rings", kind: "Diamond eternity band", tone: "iris", metal: "18K gold", weight: 4.1, making: .20, stones: 98000, set: "26 round diamonds, 1.3 ct in all", size: "ring",
    about: "Twenty-six matched diamonds with no beginning and no end, held between two slim gold rails that keep the edges smooth on your hand." },
  { id: "saath", photo: "rope", name: "Saath", means: "together", type: "Rings", kind: "Pair of twisted bands", tone: "peacock", metal: "18K gold", weight: 8.4, making: .15, stones: 0, set: "One yellow gold, one rose gold", size: "ring",
    about: "Three strands of gold twisted into a rope, made as a pair in yellow and rose. Share them, or stack them on one hand." },
  { id: "manik", photo: "studs", name: "Manik", means: "ruby", type: "Earrings", kind: "Ruby flower studs", tone: "pistachio", metal: "18K gold", weight: 6.2, making: .20, stones: 132000, set: "2 rubies, 16 diamonds",
    about: "Eight diamond petals around a ruby. Each stone sits in its own gold collar, the old way, so the edges catch the light." },
  { id: "lehar", photo: "hoops", name: "Lehar", means: "wave", type: "Earrings", kind: "Twisted gold hoops", tone: "vermilion", metal: "22K gold", weight: 9.6, making: .14, stones: 0, set: "All gold, no stones",
    about: "A square bar of gold turned on itself until it ripples. Light enough for every day, bright enough to wear alone." },
  { id: "dhaara", photo: "tennis", name: "Dhaara", means: "stream", type: "Bangles and bracelets", kind: "Diamond line bracelet", tone: "peacock", metal: "18K gold", weight: 12.8, making: .18, stones: 312000, set: "38 round diamonds, 4.6 ct in all", size: "wrist",
    about: "Thirty-eight diamonds, each in its own basket, linked so closely that the bracelet pours over your wrist." },
  { id: "rani", photo: "jhumka", name: "Rani", means: "queen", type: "Earrings", kind: "Ruby and pearl jhumkas", tone: "rani", big: true, metal: "22K gold", weight: 21.5, making: .22, stones: 64000, set: "Rubies, diamonds and seed pearls",
    about: "Fluted gold bells with a band of rubies and a fringe of pearls that moves when you do. The flower at the top can be worn alone as a stud." },
  { id: "utsav", photo: "bangles", name: "Utsav", means: "celebration", type: "Bangles and bracelets", kind: "Set of three bangles", tone: "raspberry", metal: "22K gold", weight: 38, making: .16, stones: 42000, set: "One in pearl, one in ruby, one in gold", size: "bangle",
    about: "Pearl, ruby and beaded gold, made to be worn together and heard at weddings. Each bangle is also lovely alone." },
  { id: "kadi", photo: "chain", name: "Kadi", means: "link", type: "Necklaces", kind: "Gold link chain", tone: "vanilla", metal: "22K gold", weight: 18.6, making: .12, stones: 0, set: "All gold, no stones", size: "length",
    about: "Long, rounded links with real weight to them. Every link is closed and polished by hand, so it lies flat and never snags." },
  { id: "moti", photo: "pearls", name: "Moti", means: "pearl", type: "Necklaces", kind: "Two-strand pearl necklace", tone: "plum", big: true, metal: "18K gold", weight: 7.2, making: .20, stones: 148000, set: "87 pearls, emerald and diamond clasp", size: "length",
    about: "Two rows of round pearls, knotted one by one, meeting at a flower of diamonds with an emerald heart. Wear the clasp in front." },
  { id: "neelam", photo: "pendant", name: "Neelam", means: "blue sapphire", type: "Necklaces", kind: "Sapphire pendant", tone: "saffron", big: true, metal: "18K gold", weight: 11.4, making: .18, stones: 268000, set: "5.1 ct step-cut sapphire, 1 diamond", size: "length",
    about: "A long, step-cut sapphire in a double gold frame. The flat facets show the blue like deep water, with a single diamond above." }
];

const SIZES = {
  ring: { label: "Ring size", options: Array.from({ length: 19 }, (_, i) => String(i + 6)), start: "12" },
  length: { label: "Length", options: ["16 inch", "18 inch", "20 inch"], start: "16 inch" },
  wrist: { label: "Length", options: ["6.5 inch", "7 inch", "7.5 inch"], start: "7 inch" },
  bangle: { label: "Bangle size", options: ["2.2", "2.4", "2.6", "2.8", "2.10"], start: "2.6" }
};

// The ring designer. Stone prices are for one carat.
const DESIGN = {
  metals: { yellow: { name: "Yellow gold", metal: "18K gold", weight: 3.6 }, rose: { name: "Rose gold", metal: "18K gold", weight: 3.6 }, white: { name: "Platinum", metal: "Platinum", weight: 5.2 } },
  stones: { diamond: { name: "Diamond", tone: "iris", carat: 210000 }, ruby: { name: "Ruby", tone: "vanilla", carat: 96000 }, emerald: { name: "Emerald", tone: "wine", carat: 78000 }, sapphire: { name: "Sapphire", tone: "saffron", carat: 72000 } },
  carats: { "0.75": .68, "1.00": 1, "1.50": 1.75, "2.00": 2.7 }, // how each size multiplies the one-carat price
  making: .16
};

// One a day, in order. All are out of copyright, with the work they come from.
const QUOTES = [
  ["A thing of beauty is a joy for ever.", "John Keats", "Endymion"],
  ["Dumb jewels often in their silent kind more than quick words do move a woman's mind.", "William Shakespeare", "The Two Gentlemen of Verona"],
  ["Full many a gem of purest ray serene the dark unfathomed caves of ocean bear.", "Thomas Gray", "Elegy Written in a Country Churchyard"],
  ["To love oneself is the beginning of a lifelong romance.", "Oscar Wilde", "An Ideal Husband"],
  ["He who would search for pearls must dive below.", "John Dryden", "All for Love"],
  ["My crown is in my heart, not on my head.", "William Shakespeare", "Henry VI, Part 3"],
  ["Infinite riches in a little room.", "Christopher Marlowe", "The Jew of Malta"],
  ["The butterfly counts not months but moments, and has time enough.", "Rabindranath Tagore", "Fireflies"],
  ["Rich and rare were the gems she wore.", "Thomas Moore", "Irish Melodies"],
  ["How far that little candle throws his beams!", "William Shakespeare", "The Merchant of Venice"],
  ["Beauty is truth, truth beauty.", "John Keats", "Ode on a Grecian Urn"],
  ["Earth laughs in flowers.", "Ralph Waldo Emerson", "Hamatreya"],
  ["All that glisters is not gold.", "William Shakespeare", "The Merchant of Venice"],
  ["I can resist everything except temptation.", "Oscar Wilde", "Lady Windermere's Fan"]
];
