# Vuurwerksimulator

Klik op de hemel en de vuurpijl ontploft precies daar. Kies soort, kleur en grootte; elke soort heeft een eigen geluid,
volledig live gemaakt in de browser.

Via **Shows → Nieuwe show** (of `E`) programmeer je een eigen show op een tijdlijn, zoals in een video-editor: één spoor per
lanceerplek, blokjes slepen, rekken tot een cake, kopiëren met Alt, uitlijnen op de tel van je eigen muziek, en opnemen
door in de lucht te klikken terwijl het liedje speelt. Shows blijven op het apparaat bewaard en kun je exporteren als
`.json`.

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
| `src/engine/clock.ts`, `scheduler.ts` | Afspelen op de klok van de geluidskaart: vuurwerk en muziek lopen nooit uit elkaar |
| `src/show/` | Showmodel en bestandsformaat, opslag (IndexedDB), undo, tempo (BPM), de speler |
| `src/editor/` | De tijdlijn-editor: tijdlijn, effectenpaneel, eigenschappen, sneltoetsen, opnemen |
| `src/ui/` | Speelbalk, instellingen, "Mijn shows" en de afspeelbalk |
| `src/i18n/nl.ts` | Alle teksten van de interface |

Alles in de engine rekent in *wereld-eenheden*: 1 = de hoogte van de hemel. Zo ziet vuurwerk er op elk scherm hetzelfde
uit, en de fysica loopt in vaste stappen van 1/120 s, dus even snel op een 60 Hz- als een 120 Hz-scherm.

Een blokje (cue) staat op het moment van de **knal**; de lancering volgt daaruit (de vliegtijd hangt van de hoogte af).
Zo valt een knal op de maat, en toont de tijdlijn de vlucht als een dunne staart vóór het blokje.
