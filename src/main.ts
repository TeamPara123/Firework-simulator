import './style.css';
import { nl } from './i18n/nl';
import { Fireworks, type ShellOptions } from './engine/fireworks';
import { FixedStepper } from './engine/physics';
import { COLOR_IDS, EFFECT_IDS, SIZE_IDS } from './engine/shells';
import { Scene, loadScene, saveScene } from './engine/render/scene';
import { SkyRenderer } from './engine/render/sky';
import { clampTarget, makeViewport, worldWidth, type Viewport } from './engine/world';
import { Mixer, loadMix, saveMix } from './audio/mixer';
import { Synth, fireworkSounds } from './audio/synth';
import { Playbar } from './ui/playbar';
import { SettingsPanel } from './ui/settings';
import { h, toast } from './ui/dom';
import { rnd } from './util/random';

// ---- State ----
const sceneChoice = loadScene();
const mix = loadMix();
let mixer: Mixer | null = null;
let synth: Synth | null = null;
let paused = false;
let viewport: Viewport;

/** Audio may only start after a user gesture; the first click or key creates it. */
function startAudio(): void {
  if (!mixer) { mixer = new Mixer(mix); synth = new Synth(mixer); }
  else if (!paused) void mixer.resume();
}

const fireworks = new Fireworks(fireworkSounds(() => synth, () => mixer?.now ?? 0));
const scene = new Scene();
const canvas = h('canvas', { id: 'sky', 'aria-label': nl.skyLabel });
const renderer = new SkyRenderer(canvas);

// ---- Firing ----
function fire(x: number, y: number, opts?: ShellOptions): void {
  if (paused) return;
  startAudio();
  const t = clampTarget(viewport, x, y);
  fireworks.launch(t.x, t.y, opts ?? { ...playbar.choice }, worldWidth(viewport) / 2);
  tip.style.opacity = '0';
}
const randomSpot = (): [number, number] => {
  const w = worldWidth(viewport);
  return [rnd(w * 0.15, w * 0.85), rnd(0.12, 0.5)];
};
const randomOptions = (): ShellOptions => ({
  effect: EFFECT_IDS[Math.floor(Math.random() * EFFECT_IDS.length)],
  color: COLOR_IDS[Math.floor(Math.random() * COLOR_IDS.length)],
  size: SIZE_IDS[1 + Math.floor(Math.random() * 3)],
});
function salvo(): void {
  const w = worldWidth(viewport);
  for (let i = 0; i < 7; i++) setTimeout(() => fire(w * (0.2 + i * 0.1), 0.3 + Math.abs(i - 3) * 0.04), i * 140);
}
function finale(): void {
  for (let i = 0; i < 30; i++) setTimeout(() => fire(...randomSpot(), randomOptions()), i * 140 + Math.random() * 100);
}
let autoTimer = 0;
function setAutoShow(on: boolean): void {
  clearInterval(autoTimer);
  if (on) { startAudio(); autoTimer = window.setInterval(() => fire(...randomSpot(), randomOptions()), 700); }
}
function setPaused(on: boolean): void {
  if (on === paused) return;
  paused = on;
  playbar.showPaused(on);
  if (on) void mixer?.suspend(); else void mixer?.resume();
  if (on) toast(nl.paused);
}

// ---- UI ----
const playbar = new Playbar({
  salvo, finale, setAutoShow, setPaused,
  toggleSettings: () => settings.toggle(),
});
const settings = new SettingsPanel(sceneChoice, mix, {
  sceneChanged(c) { saveScene(c); scene.build(viewport, c); },
  mixChanged(m) { saveMix(m); mixer?.apply(m); },
});
const tip = h('div', { class: 'tip' }, nl.tip);
document.getElementById('app')!.append(
  canvas, h('img', { class: 'logo', src: `${import.meta.env.BASE_URL}logo.png`, alt: nl.logoAlt }), tip, playbar.el, settings.el,
);

canvas.addEventListener('pointerdown', e => {
  if (settings.isOpen) { settings.close(); return; }   // first click outside only closes the panel
  const u = viewport.horizon;
  fire(e.clientX / u, e.clientY / u);
});

addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.key === ' ') { e.preventDefault(); fire(...randomSpot()); }
  else if (k === 'x') salvo();
  else if (k === 'f') finale();
  else if (k === 'p') setPaused(!paused);
  else if (k === 's') settings.toggle();
  else if (k === 'h') playbar.toggleHidden();
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') playbar.cycleEffect(e.key === 'ArrowRight' ? 1 : -1);
});

// ---- Size ----
function resize(): void {
  viewport = makeViewport(innerWidth, innerHeight, devicePixelRatio);
  renderer.resize(viewport);
  scene.build(viewport, sceneChoice);
}
addEventListener('resize', resize);
resize();
playbar.drawIcons();

// ---- Main loop: fixed physics steps, one draw per screen frame ----
const stepper = new FixedStepper(dt => fireworks.step(dt));
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!paused) {
    stepper.advance(dt);
    renderer.draw(fireworks, scene, sceneChoice, dt);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
