const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const srcDir = __dirname;
const destDir = path.join(__dirname, 'release', 'OmniDownloader-win32-x64', 'resources', 'app');

const filesToCopy = [
  'main.js',
  'engine.js',
  'torrent-engine.js',
  'net-pool.js',
  'preload.js',
  'renderer.js',
  'index.html',
  'styles.css',
  'package.json',
  'package-lock.json'
];

if (!fs.existsSync(destDir)) {
  fs.mkdirSync(destDir, { recursive: true });
}

filesToCopy.forEach(file => {
  const src = path.join(srcDir, file);
  const dest = path.join(destDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    console.log(`Copied ${file} to ${dest}`);
  }
});

// Copy browser-extension folder recursively
const extSrc = path.join(srcDir, 'browser-extension');
const extDest = path.join(destDir, 'browser-extension');

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (fs.existsSync(extSrc)) {
  copyDirRecursive(extSrc, extDest);
  console.log(`Copied browser-extension directory.`);
}

const ffSrc = path.join(srcDir, 'firefox-extension');
const ffDest = path.join(destDir, 'firefox-extension');
if (fs.existsSync(ffSrc)) {
  copyDirRecursive(ffSrc, ffDest);
  console.log(`Copied firefox-extension directory.`);
}

const assetsSrc = path.join(srcDir, 'assets');
const assetsDest = path.join(destDir, 'assets');
if (fs.existsSync(assetsSrc)) {
  copyDirRecursive(assetsSrc, assetsDest);
  console.log(`Copied assets directory.`);
}

if (!fs.existsSync(path.join(destDir, 'node_modules', 'webtorrent'))) {
  console.log('Installing production dependencies (webtorrent) into release app folder...');
  execSync('npm ci --omit=dev --omit=optional --no-audit --no-fund', {
    cwd: destDir,
    stdio: 'inherit'
  });
}

console.log('All files synchronized successfully to release executable app folder!');
