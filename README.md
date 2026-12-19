# Vuurwerksimulator

Klik op de hemel en de vuurpijl ontploft precies daar. Kies soort, kleur en grootte; elke soort heeft een eigen geluid,
volledig live gemaakt in de browser.

## Ontwikkelen

```bash
npm install
npm run dev       # lokale server met live reload
npm test          # unit-tests (Vitest)
npm run build     # statische site in dist/
```

`dist/` gebruikt relatieve paden en werkt dus vanuit elke map. Een push naar `main` bouwt en publiceert de site via
GitHub Actions (`.github/workflows/pages.yml`); daarvoor moet de Pages-bron van de repo op **GitHub Actions** staan
(Settings → Pages → Build and deployment).

## Opbouw

| Map | Inhoud |
|---|---|
| `src/engine/` | Simulatie: deeltjespool, fysica met vaste stap, effecten als data (`shells.ts`), vuurpijlen (`fireworks.ts`) |
| `src/engine/render/` | Achtergrond (`scene.ts`) en het tekenen van vuurwerk, flits en weerspiegeling (`sky.ts`) |
| `src/audio/` | Geluidsmix met galm (`mixer.ts`) en de synthesizer met een geluid per effect (`synth.ts`) |
| `src/ui/` | Speelbalk en instellingenpaneel |
| `src/i18n/nl.ts` | Alle teksten van de interface |

Alles in de engine rekent in *wereld-eenheden*: 1 = de hoogte van de hemel. Zo ziet vuurwerk er op elk scherm hetzelfde
uit, en de fysica loopt in vaste stappen van 1/120 s, dus even snel op een 60 Hz- als een 120 Hz-scherm.
