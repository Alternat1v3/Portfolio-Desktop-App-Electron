/*
 * Builds the light media the app actually shows, and the catalogue it reads.
 *
 *   npm run media
 *
 * Runs inside Electron (so it can use nativeImage and Chromium's video decoder
 * without any extra dependency). For every artwork in 2019/ ... 2022/ it writes
 *   media/thumb/<year>/<name>.jpg   720 px wide, for grids
 *   media/large/<year>/<name>.jpg   at most 2560 px on the long edge, for the viewer
 * and for every video poster a 960 px JPEG in media/poster/. The originals are
 * never modified. Files that are already up to date are skipped.
 *
 * It then writes src/renderer/catalog.js: the profile from content/profile.json
 * plus each work's size, average colour (used as a placeholder while it loads)
 * and, for videos, duration and frame size.
 */
const { app, nativeImage, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const YEARS = ['2019', '2020', '2021', '2022'];
const IMAGE_EXT = /\.(jpe?g|png)$/i;

const profile = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'profile.json'), 'utf8'));
const hidden = new Set(profile.hidden || []);
const titles = profile.titles || {};

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const isFresh = (out, src) => fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs;

function averageColour(img) {
  const tiny = img.resize({ width: 4, height: 4, quality: 'good' });
  const buf = tiny.toBitmap(); // BGRA on Windows/Linux little-endian, RGBA elsewhere
  const bgra = process.platform !== 'darwin';
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < buf.length; i += 4) {
    r += buf[bgra ? i + 2 : i]; g += buf[i + 1]; b += buf[bgra ? i : i + 2]; n++;
  }
  const hex = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function writeResized(img, out, { width, maxEdge, quality }) {
  const { width: w, height: h } = img.getSize();
  let tw = w;
  if (width) tw = Math.min(w, width);
  if (maxEdge) tw = Math.round(w * Math.min(1, maxEdge / Math.max(w, h)));
  const resized = tw === w ? img : img.resize({ width: tw, quality: 'best' });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, resized.toJPEG(quality));
}

function naturalSort(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function buildArtworks() {
  const works = [];
  for (const year of YEARS) {
    const dir = path.join(ROOT, year);
    const files = fs.readdirSync(dir).filter((f) => IMAGE_EXT.test(f)).sort(naturalSort);
    let index = 0;
    for (const file of files) {
      const key = `${year}/${file}`;
      if (hidden.has(key)) continue;
      index++;
      const src = path.join(dir, file);
      const base = file.replace(IMAGE_EXT, '').toLowerCase();
      const thumb = path.join(ROOT, 'media', 'thumb', year, `${base}.jpg`);
      const large = path.join(ROOT, 'media', 'large', year, `${base}.jpg`);

      const img = nativeImage.createFromPath(src);
      if (img.isEmpty()) { console.warn(`  skipped ${key}: could not decode`); continue; }
      const { width, height } = img.getSize();
      if (!isFresh(thumb, src)) writeResized(img, thumb, { width: 720, quality: 82 });
      if (!isFresh(large, src)) writeResized(img, large, { maxEdge: 2560, quality: 88 });

      works.push({
        id: `art-${year}-${base}`,
        kind: 'art',
        year: Number(year),
        title: titles[key] || `Artwork ${String(index).padStart(2, '0')}`,
        source: key,
        thumb: rel(thumb),
        large: rel(large),
        w: width,
        h: height,
        color: averageColour(img),
        featured: (profile.featured || []).indexOf(key),
      });
      console.log(`  ${key}  ${width}x${height}`);
    }
  }
  return works;
}

async function probeVideos(list) {
  // A file:// page may read file:// media; about:blank may not.
  const page = path.join(os.tmpdir(), 'portfolio-probe.html');
  fs.writeFileSync(page, '<!doctype html><title>probe</title>');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadFile(page);
  const out = [];
  for (const v of list) {
    const url = 'file:///' + path.join(ROOT, v.file).split(path.sep).join('/');
    const meta = await win.webContents.executeJavaScript(`new Promise((done) => {
      const el = document.createElement('video');
      el.preload = 'metadata';
      el.onloadedmetadata = () => done({ duration: el.duration, w: el.videoWidth, h: el.videoHeight });
      el.onerror = () => done(null);
      el.src = ${JSON.stringify(encodeURI(url))};
    })`);
    out.push(meta);
  }
  win.destroy();
  fs.rmSync(page, { force: true });
  return out;
}

async function buildVideos() {
  const list = profile.videos || [];
  const metas = await probeVideos(list);
  const counters = {};
  return list.map((v, i) => {
    const posterSrc = path.join(ROOT, v.poster);
    const base = path.basename(v.file).replace(/\.\w+$/, '').toLowerCase().replace(/\s+/g, '-');
    const poster = path.join(ROOT, 'media', 'poster', String(v.year), `${base}.jpg`);
    const img = nativeImage.createFromPath(posterSrc);
    if (!isFresh(poster, posterSrc)) writeResized(img, poster, { width: 960, quality: 84 });
    counters[v.year] = (counters[v.year] || 0) + 1;
    const meta = metas[i] || {};
    const { width, height } = img.getSize();
    console.log(`  ${v.file}  ${meta.w}x${meta.h}  ${Math.round(meta.duration || 0)}s`);
    return {
      id: `vid-${v.year}-${base}`,
      kind: 'video',
      year: v.year,
      title: v.title || `Animation ${String(counters[v.year]).padStart(2, '0')}`,
      src: v.file,
      poster: rel(poster),
      w: meta.w || width,
      h: meta.h || height,
      duration: meta.duration ? Math.round(meta.duration) : null,
      color: averageColour(img),
    };
  });
}

// The logo without its small tagline and "STUDIO" line, for the title bar.
function buildWordmark() {
  const src = path.join(ROOT, 'assets', 'logo.png');
  const out = path.join(ROOT, 'media', 'brand', 'wordmark.png');
  if (isFresh(out, src)) return;
  const img = nativeImage.createFromPath(src).crop({ x: 0, y: 90, width: 1460, height: 300 });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, img.toPNG());
}

app.whenReady().then(async () => {
  try {
    buildWordmark();
    console.log('Artworks');
    const works = buildArtworks();
    console.log('Videos');
    const videos = await buildVideos();
    const { featured, hidden: _h, titles: _t, videos: _v, ...publicProfile } = profile;
    const catalog = { generated: new Date().toISOString().slice(0, 10), profile: publicProfile, works, videos };
    const out = path.join(ROOT, 'src', 'renderer', 'catalog.js');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `// Generated by scripts/build-media.js. Edit content/profile.json, then run: npm run media\nwindow.CATALOG = ${JSON.stringify(catalog, null, 1)};\n`);
    console.log(`Wrote ${rel(out)}: ${works.length} artworks, ${videos.length} videos`);
    app.exit(0);
  } catch (err) {
    console.error(err);
    app.exit(1);
  }
});
