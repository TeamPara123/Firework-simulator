import './style.css';
import { nl } from './i18n/nl';
import { Fireworks, type ShellOptions } from './engine/fireworks';
import { FixedStepper } from './engine/physics';
import { AIR_EFFECTS, COLOR_IDS, SIZE_IDS, kindOf, shapeOf } from './engine/shells';
import { Scene, loadScene, saveScene } from './engine/render/scene';
import { SkyRenderer } from './engine/render/sky';
import { calm, loadCalm, saveCalm } from './engine/render/calm';
import { onFullscreenChange, toggleFullscreen } from './ui/fullscreen';
import { clampTarget, makeViewport, worldWidth, type Viewport } from './engine/world';
import { Mixer, loadMix, saveMix } from './audio/mixer';
import { HoldToFire, loadHoldInterval, saveHoldInterval } from './ui/hold';
import { Synth, fireworkSounds } from './audio/synth';
import { SongLibrary } from './audio/library';
import type { Song } from './audio/music';
import { cueShots, type Shot } from './engine/scheduler';
import { Editor } from './editor/editor';
import { newShow, type Cue, type Show } from './show/model';
import { ShowPlayer } from './show/player';
import { launchShot } from './show/shot';
import { listShows } from './show/store';
import { Playbar } from './ui/playbar';
import { PlaybackBar } from './ui/playback';
import { SettingsPanel } from './ui/settings';
import { ShowsDialog } from './ui/shows';
import { VideoDialog } from './ui/export-dialog';
import { exportVideo } from './export/video';
import { h, toast } from './ui/dom';
import { rnd } from './util/random';

// ---- State ----
const sceneChoice = loadScene();
const mix = loadMix();
let mixer: Mixer | null = null;
let synth: Synth | null = null;
let paused = false;
let viewport: Viewport;
/** play: free play; show: a saved show playing full screen; edit: the editor below the sky. */
let mode: 'play' | 'show' | 'edit' = 'play';
let editor: Editor | null = null;

/** Audio may only start after a user gesture; the first click or key creates it. */
function startAudio(): void {
  if (!mixer) { mixer = new Mixer(mix, sceneChoice.place); synth = new Synth(mixer); }
  else if (!paused) void mixer.resume();
}

function ensureAudio(): Mixer { startAudio(); return mixer!; }

const fireworks = new Fireworks(fireworkSounds(() => synth, () => mixer?.now ?? 0, () => worldWidth(viewport)));
const scene = new Scene();
const canvas = h('canvas', { id: 'sky', 'aria-label': nl.skyLabel });
const renderer = new SkyRenderer(canvas);

// ---- Firing ----
function fire(x: number, y: number, opts?: ShellOptions): void {
  if (paused) return;
  startAudio();
  const t = clampTarget(viewport, x, y), o = opts ?? { ...playbar.choice }, centre = worldWidth(viewport) / 2;
  tip.style.opacity = '0';
  const kind = kindOf(o.effect), sh = shapeOf(o.effect);
  if (kind === 'shell') { fireworks.launch(t.x, t.y, o, centre); return; }
  // Ground effects go off right below the click, up to its height; a fountain sprays its whole length at once.
  if (kind === 'fountain' || sh.count <= 1) {
    fireworks.launch(t.x, t.y, o, centre, { from: t.x, duration: (sh.count * sh.intervalMs) / 1000 });
    return;
  }
  for (let k = 0; k < sh.count; k++) {
    const a = ((k / (sh.count - 1) - 0.5) * sh.fan * Math.PI) / 180;
    setTimeout(() => { if (!paused) fireworks.launch(t.x + Math.tan(a) * (1 - t.y), t.y, o, centre, { from: t.x }); }, k * sh.intervalMs);
  }
}
const randomSpot = (): [number, number] => {
  const w = worldWidth(viewport);
  return [rnd(w * 0.15, w * 0.85), rnd(0.12, 0.5)];
};
const randomOptions = (): ShellOptions => ({
  effect: AIR_EFFECTS[Math.floor(Math.random() * AIR_EFFECTS.length)],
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

// ---- Shows ----
/** Launches one programmed shot; positions in a show are fractions of the screen, so it looks the same anywhere. */
function fireShot(shot: Shot, lateSec: number): void { launchShot(fireworks, viewport, shot, lateSec); }

/** Plays one block in the sky now, from its own launch spot ("try it"). */
function previewCue(cue: Cue): void {
  ensureAudio();
  const show = editor?.state.show, from = show?.positions.find(p => p.id === cue.positionId)?.x ?? 0.5;
  for (const shot of cueShots(cue, from)) setTimeout(() => fireShot(shot, 0), shot.k * cue.intervalMs);
}

const library = new SongLibrary(() => ensureAudio().ctx);
const player = new ShowPlayer({
  clock: { now: () => ensureAudio().ctx.currentTime },
  playMusic: (buffer, when, offset) => ensureAudio().playBuffer(buffer, when, offset),
  fire: fireShot,
  jumped: () => clearSky(),
  ended: () => playback.sync(),
});

/** The show's song, or null (with a message when it can't be played). */
async function loadSong(show: Show): Promise<Song | null> {
  if (!show.music) return null;
  try {
    const song = await library.load(show.music.songId);
    if (!song) toast(nl.shows.missingSong(show.music.songName));
    return song;
  } catch { toast(nl.editor.songFailed); return null; }
}

function leavePlay(): void {
  playbar.setAutoShow(false);
  playbar.setPicker(false);
  setPaused(false);
  settings.close();
  ensureAudio();
}

async function playShow(show: Show): Promise<void> {
  leavePlay();
  mode = 'show';
  document.body.classList.add('show-playing');
  playback.show(show.name);
  const song = await loadSong(show);
  if (mode !== 'show') return;   // stopped while the song was loading
  player.load(show, song);
  player.seek(0);
  player.play();
}
function stopShow(): void {
  player.unload();
  playback.hide();
  document.body.classList.remove('show-playing');
  mode = 'play';
}

async function editShow(show: Show): Promise<void> {
  leavePlay();
  mode = 'edit';
  editor = new Editor(show, {
    player,
    preview: previewCue,
    songs: () => library.list(),
    chooseSong: async (_, id) => {
      const ed = editor!;
      if (!id) { ed.state.change(s => { s.music = undefined; }); player.load(ed.state.show, null); return; }
      toast(nl.editor.loadingSong);
      try {
        const song = await library.load(id);
        if (!song) return;
        ed.state.change(s => { s.music = { songId: song.id, songName: song.name, offsetMs: 0 }; if (!s.bpm && song.bpm) s.bpm = song.bpm; });
        player.load(ed.state.show, song);
      } catch { toast(nl.editor.songFailed); }
    },
    addSongs: async files => {
      const { ok, failed } = await library.check(await library.add(files));
      if (failed.length) toast(nl.music.failed(failed.map(s => s.name)));
      return ok;
    },
    removeSong: id => library.remove(id),
    songUses: async showId => {
      const uses = new Map<string, number>();
      for (const s of await listShows()) if (s.id !== showId && s.music) uses.set(s.music.songId, (uses.get(s.music.songId) ?? 0) + 1);
      return uses;
    },
    close: () => void closeEditor(),
    video: makeVideo,
  });
  const ed = editor;
  document.body.classList.add('editing');
  document.getElementById('app')!.append(ed.el);
  resize();
  clearSky();
  player.load(show, null);
  ed.state.subscribe(() => { if (editor === ed && player.show !== ed.state.show) player.load(ed.state.show, player.song); });
  ed.opened();
  const song = await loadSong(show);
  if (editor === ed && song) player.load(ed.state.show, song);   // the editor may have been closed meanwhile
}
async function createShow(): Promise<void> {
  let n = 1;
  try { n = (await listShows()).length + 1; } catch { /* first show */ }
  await editShow(newShow(nl.shows.defaultName(n), nl.positions));   // saved once something is added
}
async function closeEditor(): Promise<void> {
  if (!editor) return;
  const ed = editor;
  editor = null;
  await ed.closed();
  player.unload();
  ed.el.remove();
  document.body.classList.remove('editing');
  mode = 'play';
  resize();
  clearSky();   // the sky changed size: what is in the air would jump (the engine measures in sky heights)
}

function clearSky(): void { fireworks.clear(); renderer.clear(); }

// ---- UI ----
const playbar = new Playbar({
  salvo, finale, setAutoShow, setPaused,
  toggleSettings: () => settings.toggle(),
  openShows: () => void showsDialog.open(),
  hiddenChanged: hidden => { if (hidden) settings.close(); },
});
// ---- Video ----
const videoDialog = new VideoDialog({
  song: show => { ensureAudio(); return loadSong(show); },   // the song is decoded on the audio context
  make: (show, song, range, progress, signal) =>
    exportVideo({ show, song, range, scene: structuredClone(sceneChoice), mix: structuredClone(mix) }, progress, signal),
});
function makeVideo(show: Show): void {
  if (player.isPlaying) player.pause();   // the export is made on its own; the screen needn't compete for time
  // A copy: the show may not change between the sound and the picture, which are made one after the other.
  void videoDialog.open(structuredClone(show));
}

const showsDialog = new ShowsDialog({ play: s => void playShow(s), edit: s => void editShow(s), create: () => void createShow(), video: makeVideo });
const playback = new PlaybackBar(player, stopShow);
let holdMs = loadHoldInterval();
calm.on = loadCalm();
const settings = new SettingsPanel(sceneChoice, mix, holdMs, calm.on, {
  sceneChanged(c) { saveScene(c); scene.build(viewport, c); mixer?.setPlace(c.place); },
  mixChanged(m) { saveMix(m); mixer?.apply(m); },
  holdIntervalChanged(ms) { holdMs = ms; saveHoldInterval(ms); },
  calmChanged(on) { calm.on = on; saveCalm(on); },
});
const tip = h('div', { class: 'tip' }, nl.tip);
document.getElementById('app')!.append(
  canvas, h('img', { class: 'logo', src: `${import.meta.env.BASE_URL}logo.png`, alt: nl.logoAlt }), tip, playbar.el, playbar.handle, settings.el, showsDialog.el, videoDialog.el, playback.el,
);

canvas.addEventListener('pointerdown', e => {
  if (settings.isOpen) { settings.close(); return; }   // first click outside only closes the panel
  if (showsDialog.isOpen) { showsDialog.close(); return; }
  const r = canvas.getBoundingClientRect(), u = viewport.horizon, x = (e.clientX - r.left) / u, y = (e.clientY - r.top) / u;
  if (editor) {
    ensureAudio();
    const t = clampTarget(viewport, x, y);
    editor.skyClick(t.x / worldWidth(viewport), t.y, worldWidth(viewport));
    return;
  }
  fire(x, y);
  holding.start(e);   // keeps firing while the mouse stays down
});
const holding = new HoldToFire(canvas, () => holdMs, (cx, cy) => {
  if (mode !== 'play' || editor) { holding.stop(); return; }
  const r = canvas.getBoundingClientRect(), u = viewport.horizon;
  fire((cx - r.left) / u, (cy - r.top) / u);
});

addEventListener('keydown', e => {
  if (mode === 'edit' || showsDialog.isOpen || videoDialog.busy) return;   // the editor has its own keys
  if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
  // In the open effect picker, Space and Enter choose the focused effect instead of firing.
  if (playbar.pickerOpen && (e.key === ' ' || e.key === 'Enter') && e.target instanceof HTMLButtonElement) return;
  const k = e.key.toLowerCase();
  if (k === 'v') { toggleFullscreen(); return; }
  if (mode === 'show') {
    if (e.key === ' ') { e.preventDefault(); player.toggle(); playback.sync(); }
    else if (e.key === 'Escape') stopShow();
    return;
  }
  if (k === 'e') { void createShow(); return; }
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
  const r = canvas.getBoundingClientRect(), before = viewport;
  viewport = makeViewport(r.width || innerWidth, r.height || innerHeight, devicePixelRatio);
  if (before) fireworks.scaleX(worldWidth(viewport) / worldWidth(before));   // stay put on screen
  renderer.resize(viewport);
  scene.build(viewport, sceneChoice);
}
addEventListener('resize', resize);

// Full screen folds the bar away for a clear sky, and brings it back on the way out if it folded it.
let foldedForFullscreen = false;
onFullscreenChange(on => {
  if (on && !playbar.isHidden) { playbar.setHidden(true, true, false); foldedForFullscreen = true; }
  else if (!on && foldedForFullscreen) { foldedForFullscreen = false; if (playbar.isHidden) playbar.setHidden(false, true, false); }
});
resize();
playbar.drawIcons();

// ---- Main loop: fixed physics steps, one draw per screen frame ----
let simTime = 0;   // seconds simulated, for dev checks
const stepper = new FixedStepper(dt => { fireworks.step(dt); simTime += dt; });
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const frozen = mode === 'show' && !player.isPlaying;   // a paused show holds the sky still
  if (!paused && !frozen) {
    stepper.advance(dt);
    player.tick();   // after the step: a shot launched late already carries this frame in its `late`
    editor?.tick();
    const t0 = performance.now();
    renderer.draw(fireworks, scene, sceneChoice, dt);
    if (import.meta.env.DEV) devPerf(performance.now() - t0);
  }
  requestAnimationFrame(frame);

/** Dev only: draw times of the last 600 frames, the peak and current particle count and shells in flight, as `window.perf`. */
function devPerf(ms: number): void {
  const w = window as unknown as { perf?: { draw: number[]; particles: number; now: number; shells: number; sim: number } };
  const p = (w.perf ??= { draw: [], particles: 0, now: 0, shells: 0, sim: 0 });
  p.draw.push(ms); if (p.draw.length > 600) p.draw.shift();
  p.particles = Math.max(p.particles, fireworks.particles.count);
  p.now = fireworks.particles.count; p.shells = fireworks.shells.length; p.sim = simTime;
}
}
requestAnimationFrame(frame);
