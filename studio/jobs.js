// Every picture in the shop: which piece, which cream, where the camera stands.
const C = {
  raspberry: [.40, .018, .085], rani: [.44, .012, .17], vermilion: [.52, .055, .028], saffron: [.66, .27, .022], vanilla: [.78, .60, .39],
  pistachio: [.20, .33, .13], peacock: [.010, .155, .18], iris: [.16, .085, .34], plum: [.12, .018, .13]
};
const S = [.40, 1.9, 1.4, 1];
const LOOK = {
  solitaire: { cream: C.raspberry, target: [.05, .92, 0], dist: 7.2, el: .5, swirl: S },
  halo: { cream: C.vanilla, stone: 2, target: [.05, .95, 0], dist: 7.4, el: .5, swirl: S, seed: 1.5 },
  eternity: { cream: C.iris, target: [0, .85, 0], dist: 6.6, el: .5, swirl: S, seed: 4 },
  rope: { cream: C.peacock, target: [.1, .75, .1], dist: 8, el: .5, swirl: S, seed: 2.2 },
  jhumka: { cream: C.rani, stone: 1, target: [0, .92, 0], dist: 9.6, el: .33, swirl: S, seed: 3 },
  studs: { cream: C.pistachio, stone: 1, target: [.05, .25, .15], dist: 6.6, el: .75, swirl: S, seed: 5 },
  hoops: { cream: C.vermilion, target: [0, .8, 0], dist: 8.8, el: .45, swirl: S, seed: 6 },
  pearls: { cream: C.plum, stone: 2, target: [0, .1, .1], dist: 11.5, el: .85, swirl: [.28, 1.6, 1.2, 1], seed: 1 },
  pendant: { cream: C.saffron, stone: 3, target: [0, .1, -.1], dist: 9.5, el: .85, swirl: [.26, 1.7, 1.1, 1], seed: 2 },
  tennis: { cream: C.peacock, target: [0, .1, 0], dist: 8.8, el: .75, swirl: [.30, 1.8, 1.0, 1], seed: 3.4 },
  bangles: { cream: C.raspberry, target: [0, .55, 0], dist: 10.5, el: .42, swirl: [.40, 1.7, 1.9, 1], seed: 7 },
  chain: { cream: C.vanilla, target: [0, .1, 0], dist: 8.8, el: .75, swirl: [.30, 1.8, 1.0, 1], seed: 8 }
};
const HERO = { cream: [.33, .010, .058], stone: 2, target: [0, .85, .2], dist: 8.6, el: .42, swirl: [.46, 1.7, 1.6, 1], seed: .6, shift: [-.62, 0] };
const job = (scene, more) => ({ scene, name: scene, ...LOOK[scene], ...more });
// Second picture of each piece: closer, from another side
const CLOSE = {
  solitaire: [[0, 1.45, .1], 4.2, .55, .72], halo: [[.05, 1.45, .1], 4.4, .5, .85], eternity: [[-.3, .9, .4], 4.4, -.5, .5], rope: [[.4, .7, .5], 5.2, .45, .55],
  jhumka: [[.95, .85, .4], 6, .35, .30], studs: [[.72, .3, .5], 4, .3, .85], hoops: [[0, .9, 0], 6.6, -.35, .42], pearls: [[0, .25, 1.6], 5, .35, .7],
  pendant: [[0, .6, .95], 5, .4, .8], tennis: [[0, .1, .75], 5.2, .3, .62], bangles: [[.3, .6, 1.2], 6, .45, .32], chain: [[0, .1, .75], 5.2, -.3, .62]
};
const STONE_CREAM = [C.iris, C.vanilla, [.33, .010, .058], C.saffron], METALS = ["yellow", "rose", "white"], STONES = ["diamond", "ruby", "emerald", "sapphire"];
const BIG = ["halo", "jhumka", "pearls", "pendant"], all = [...BIG, ...Object.keys(LOOK).filter(s => !BIG.includes(s))];
const BATCHES = {
  draft: { sheet: ["halo", "pendant"].map(s => job(s, { w: 640, h: 640, spp: 50 })), cols: 2 },
  products: all.map(s => { const big = BIG.includes(s), n = big ? 1400 : 1100; return job(s, { w: n, h: n, spp: big ? 140 : 115, out: [["", n], ["-s", 560, .84]] }); }),
  hero: [0, -1, 1, -2, 2, -3, 3, -4, 4].map(i => ({ scene: "hero", name: "hero-" + (i + 4), ...HERO, light: i * .16, w: 2000, h: 1125, spp: 72, out: [["", 2000, .84]] })),
  tall: [...[0, -1, 1, -2, 2].map(i => ({ scene: "hero", name: "hero-tall-" + (i + 2), ...HERO, light: i * .3, target: [.1, .9, .2], shift: [0, .42], dist: 10.5, w: 900, h: 1350, spp: 85, out: [["", 900, .84]] })),
    { scene: "bare", name: "cream-vanilla", cream: C.vanilla, target: [5, 0, 1.5], dist: 9, el: .6, swirl: [.55, 1.5, .5, 1], seed: 2.6, w: 1800, h: 900, spp: 70, out: [["", 1800, .82]] },
    { scene: "bare", name: "cream-plum", cream: C.plum, target: [10, 0, 2.5], dist: 9, el: .6, swirl: [.55, 1.5, .5, 1], seed: 5.1, w: 1800, h: 1000, spp: 70, out: [["", 1800, .82]] }],
  designer: METALS.flatMap((m, a) => STONES.map((s, b) => job("solitaire", { name: `ring-${m}-${s}`, metal: a, stone: b, cream: STONE_CREAM[b], w: 840, h: 840, spp: 95, out: [["", 840]] }))),
  close: all.map(s => job(s, { name: s + "-close", target: CLOSE[s][0], dist: CLOSE[s][1], az: CLOSE[s][2], el: CLOSE[s][3], ap: .07, w: 940, h: 940, spp: 95, out: [["", 940]] })).concat(job("pendant", { w: 1400, h: 1400, spp: 140, out: [["", 1400], ["-s", 560, .84]] }))
};
// Only the pictures that were improved after the last check
BATCHES.plum = BATCHES.tall.filter(j => j.name === "cream-plum");
BATCHES.polish = [...BATCHES.tall.filter(j => j.scene === "bare"), ...BATCHES.close.filter(j => /^(hoops|tennis|chain)-close/.test(j.name))];
