/** Every user-facing string. Dutch for now; an English file can follow the same shape. */
export const nl = {
  title: 'Vuurwerksimulator',
  skyLabel: 'Hemel met vuurwerk: klik om af te vuren',
  logoAlt: 'Vuurwerksimulator logo',
  tip: 'Klik op de hemel: de vuurpijl ontploft precies daar',

  effects: {
    peony: 'Pioen', chrys: 'Chrysant', willow: 'Gouden wilg', ring: 'Ring',
    heart: 'Hart', star: 'Ster', crackle: 'Knetter', scream: 'Screamer',
  },
  colors: {
    auto: 'Automatisch', red: 'Rood', orange: 'Oranje', gold: 'Goud', green: 'Groen',
    cyan: 'Cyaan', blue: 'Blauw', purple: 'Paars', pink: 'Roze', white: 'Wit',
  },
  sizeLabel: (s: string) => `Grootte ${s}`,

  groups: { effect: 'Soort', color: 'Kleur', size: 'Grootte' },
  actions: {
    salvo: 'Salvo', finale: 'Finale', auto: 'Auto-show',
    pause: 'Pauze', resume: 'Verder', settings: 'Instellingen',
  },
  keys: {
    salvo: 'X', finale: 'F', pause: 'P', settings: 'S',
  },

  settings: {
    title: 'Instellingen',
    close: 'Klaar',
    scene: 'Omgeving',
    time: 'Tijd van de dag',
    place: 'Plaats',
    sound: 'Geluid',
    hint: 'Je keuzes blijven op dit apparaat bewaard.',
    shortcuts: 'Sneltoetsen: spatie = afvuren · X = salvo · F = finale · P = pauze · ←/→ = soort · H = balk verbergen',
  },
  times: { night: 'Nacht', dusk: 'Schemering', day: 'Dag' },
  places: { lake: 'Meer', forest: 'Bos', sea: 'Open zee', coast: 'Kust', city: 'Stad' },
  mix: {
    fireworks: ['Vuurwerk', 'Knallen, fluiten en gillen'],
    crowd: ['Publiek', 'Gejuich en applaus'],
    hear: (n: string) => `${n} horen`,
    volume: (n: string) => `Volume ${n}`,
  },
  paused: 'Staat op pauze',
} as const;
