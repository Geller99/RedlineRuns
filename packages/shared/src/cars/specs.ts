// Factory horsepower for every car on the roster, as the maker rated it (the version the game models);
// a boosted classic shows its built number.
// Shown on Beat My Run cards and nowhere in the physics: the sim tunes each car by tier, not by this number.
export const CAR_HP: Readonly<Record<string, number>> = {
  "corvette-z06": 505, "mustang-gt": 460, "supra-mk4": 320, "rx-7-fd": 255, "challenger-hellcat": 717,
  "lexus-lfa": 553, "skyline-gt-r": 276, "civic-type-r": 315, "lancer-evo": 286, "impreza-sti": 305,
  "bmw-m3-e46": 333, "bmw-m5-e60": 500, "audi-r8": 562, "911-gt3": 502, "ferrari-458": 562, huracan: 602,
  "viper-acr": 645, "camaro-zl1": 650, "amg-gt": 469, "mclaren-720s": 710, "gr-yaris": 257, "golf-r": 315,
  "infiniti-g37-coupe": 330, "infiniti-g37x": 328, "infiniti-q60-red-sport-400": 400, "infiniti-q50-red-sport-400": 400,
  "nissan-350z": 287, "nissan-370z-nismo": 350, "nissan-z-performance": 400, "nissan-gt-r-r35": 565,
  "nissan-silvia-s15": 247, "nissan-skyline-r32-gt-r": 276, "toyota-gr-supra": 382, "toyota-chaser-jzx100": 276,
  "toyota-mr2-turbo": 200, "toyota-gr86": 228, "toyota-gr-corolla": 300, "lexus-is-f": 416, "lexus-rc-f": 472,
  "lexus-lc-500": 471, "honda-s2000-ap1": 240, "honda-integra-type-r-dc2": 195, "acura-nsx-na1": 270,
  "acura-nsx-nc1": 573, "mazda-rx-8": 232, "mazda-mx-5-nd": 181, "mitsubishi-3000gt-vr-4": 320, "subaru-brz": 228,
  "bmw-m2-g87": 453, "bmw-m3-g80-competition": 503, "bmw-m4-f82": 425, "bmw-m5-f90-competition": 617,
  "bmw-335i-e92": 300, "audi-rs3": 401, "audi-rs6-avant": 591, "mercedes-c63-amg-w204": 451,
  "mercedes-e63-s-w213": 603, "porsche-911-turbo-s-992": 640, "porsche-cayman-gt4": 414,
  "volkswagen-gti-mk7": 220, "ford-mustang-shelby-gt350": 526, "ford-mustang-shelby-gt500": 760,
  "ford-focus-rs": 350, "chevrolet-corvette-c8-stingray": 495, "chevrolet-corvette-c8-z06": 670,
  "chevrolet-camaro-ss": 455, "pontiac-gto": 400, "cadillac-ct5-v-blackwing": 668, "dodge-charger-scat-pack": 485,
  "dodge-challenger-demon-170": 1025, "ferrari-f8-tributo": 710, "lamborghini-aventador-svj": 759,
  // Kami. The boosted classics show their built power, not the factory number.
  "ford-gt": 660, "lamborghini-gallardo-superleggera": 562, "porsche-carrera-gt": 603, "ferrari-enzo": 651,
  "ford-gt40": 850, "ferrari-f40": 760, "lamborghini-countach": 780, "shelby-cobra-427": 820, "buick-gnx": 700,
  "supra-mk4-10s": 1000, "honda-civic-eg-hatch": 650, "mustang-cobra-terminator": 1100,
  // Boosted versions: their built power.
  "infiniti-g37-twin-turbo": 600, "corvette-z06-twin-turbo": 900, "chevrolet-corvette-c8-twin-turbo": 1000,
  "mustang-gt-procharged": 750, "chevrolet-camaro-ss-turbo": 800, "nissan-350z-twin-turbo": 500, "mazda-mx-5-turbo": 300,
  "toyota-gr86-supercharged": 340, "bmw-m3-e46-supercharged": 500, "honda-civic-ek-procharged": 400,
  "bmw-m550d": 400, "audi-r10-tdi": 650, "infiniti-g37-procharged": 560, "infiniti-g37-supercharged": 480,
  "honda-civic-ek-turbo": 520, "honda-civic-ek-supercharged": 260, "lexus-is-f-supercharged": 560,
  "dodge-charger-scat-pack-supercharged": 780, "nissan-370z-turbo": 560, "toyota-gr-supra-big-turbo": 750,
};

export const carHp = (carId: string): number | null => CAR_HP[carId] ?? null;
