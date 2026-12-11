// Only what the app shows goes into the package: the generated media,
// the videos, the logo and the code. The full-size originals stay out.
module.exports = {
  packagerConfig: {
    name: 'Zaeem Studio',
    asar: true,
    ignore: [
      /^\/(2019|2020|2021|2022)(\/|$)/,
      /^\/assets\/(?!logo\.png$)/,
      /^\/src\/gif\./,
      /^\/(docs|scripts|content|out)(\/|$)/,
      /^\/GuyWearing\.jpg$/,
      /^\/README\.md$/,
    ],
  },
  rebuildConfig: {},
  makers: [
    { name: '@electron-forge/maker-squirrel', config: {} },
    { name: '@electron-forge/maker-zip', platforms: ['darwin'] },
    { name: '@electron-forge/maker-deb', config: {} },
    { name: '@electron-forge/maker-rpm', config: {} },
  ],
};
