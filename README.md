# Zaeem Studio

A desktop portfolio for 2D animation, motion graphics and digital art, built with Electron.
It holds 58 artworks and 12 animated films from 2019 to 2022. You can browse them by year,
study them full size, search them, or play them as a full-screen showcase.

![Home](docs/screenshots/01-home.png)

| | |
|---|---|
| ![Artwork](docs/screenshots/02-artwork.png) | ![Viewer](docs/screenshots/03-viewer.png) |
| ![Motion](docs/screenshots/04-motion.png) | ![Timeline](docs/screenshots/05-timeline.png) |
| ![Search, light theme](docs/screenshots/06-search.png) | ![Artwork, light theme](docs/screenshots/07-artwork-light.png) |

## Features

- **Home.** On the right, three columns of artwork drift at different speeds and slow down under the pointer. On the left, the introduction, live counts and a motion reel.
- **Artwork.** A justified gallery that keeps every piece in its true proportions. Filtering by year or changing the tile size moves the tiles to their new places instead of redrawing the page.
- **Viewer.** The selected piece grows out of its thumbnail. Zoom with the scroll wheel around the cursor, double-click to zoom in, drag to pan. A filmstrip and a details panel show the original size, file and average colour. Arrow keys move between pieces.
- **Motion.** The films as cards. Hovering over a card plays a silent preview; selecting it opens the film with sound in the viewer.
- **Timeline.** Each year as a chapter, with a year rail that follows your scrolling.
- **Showcase.** A full-screen slideshow with a slow pan, crossfades and a progress line. Space pauses it.
- **Search (Ctrl K).** Find any piece, year, page or action from the keyboard.
- **Light and dark themes.** Follows the system setting by default; press T to switch.
- **Custom title bar** with its own window controls. The renderer runs sandboxed, and the only bridge to Electron is the window controls.

| Keys | |
|---|---|
| `Ctrl K` or `/` | Search |
| `1` to `5` | Home, Artwork, Motion, Timeline, About |
| `P` | Play the showcase |
| `T` | Switch theme |
| `←` `→` | Previous or next piece |
| Scroll, `+` `−` `0` | Zoom in the viewer |
| `I` | Details in the viewer |
| `Esc` | Close |

## How it stays light

- **No UI framework.** The only runtime dependency is `electron-squirrel-startup` for the Windows installer. The interface is plain HTML, CSS and JavaScript, about 2,400 lines. Bootstrap, jQuery and the CDN icon font are gone.
- **The app never loads the originals.** Some originals are 50 MB JPEGs, about 200 MB in total. `npm run media` turns them into 720 px thumbnails and 2560 px viewer images (18 MB together). It also records each piece's size and average colour, which fills the tile while the image loads.
- **One animation loop.** Every animation goes through a single `requestAnimationFrame` loop in [`motion.js`](src/renderer/motion.js) and changes only `transform` and `opacity`. The loop stops when nothing is moving. The drifting columns pause when they are off screen, when another page is open and when the window is hidden. Measured in the running app, the hero animation holds 60 fps: median frame 16.67 ms, no frames over 25 ms.
- **Reduced motion.** When the system asks for less motion, the drifting columns and slow pans stop, transitions finish instantly, and nothing else changes.
- **Lazy media.** Images load as they scroll into view. Preview videos are created on hover and released when the pointer leaves.

## Run it

```bash
npm install
npm start
```

## Change the content

Name, introduction, featured pieces, hidden pieces, titles and the list of films live in
[`content/profile.json`](content/profile.json). To add work, put new images in a year folder
(`2019/` ... `2022/`) and films in `src/<year>/`, add the films to `profile.json`, and run:

```bash
npm run media
```

This regenerates `media/` and `src/renderer/catalog.js`. Pieces are titled "Artwork 01",
"Artwork 02" and so on until you give them names in `"titles"`, for example
`"2021/Art6.jpg": "Neon Rain"`. To show contact buttons on the About page, add `"links"`,
for example `[{ "label": "Email", "url": "mailto:you@example.com" }]`.

## Screenshots

`npm run screenshots` launches the real app with Playwright, renders it at 1440 × 900 and 2x
scale, and writes the images above to `docs/screenshots/`. It fails if the page logs an
error or a warning. It needs `playwright-core` (`npm i -D playwright-core`); no browser
download is required, because it drives the app's own Electron.

## Build an installer

```bash
npm run make
```

The package contains the generated media, the films, the logo and the code. The full-size
originals stay out of it (see [`forge.config.js`](forge.config.js)).

## Project layout

```
content/profile.json      the words and the curation
scripts/build-media.js    thumbnails, viewer images, catalogue
scripts/screenshots.js    README screenshots from the running app
src/index.js              main process: window, controls, navigation lock
src/preload.js            the bridge: window controls only
src/renderer/
  index.html              shell, title bar, icon sprite
  styles.css              tokens for both themes, every component
  motion.js               the animation loop, tweens, scroll reveals
  app.js                  pages, gallery, viewer, showcase, search
  catalog.js              generated, do not edit
media/                    generated images
2019/ ... 2022/           original artwork
src/2019/, src/2020/      films and their posters
```

## License

The code is MIT licensed. The artwork, films and logo belong to Zaeem Studio, all rights
reserved; see [LICENSE](LICENSE).
