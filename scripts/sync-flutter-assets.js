#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FLUTTER_DIR = path.join(ROOT, 'flutter_app');
const ASSETS_GAME_DIR = path.join(FLUTTER_DIR, 'assets', 'game');
const PUBSPEC_PATH = path.join(FLUTTER_DIR, 'pubspec.yaml');

const COPY_PAIRS = [
  {
    src: path.join(ROOT, 'public', 'h5games', 'game', 'haunted-dorm'),
    dst: path.join(ASSETS_GAME_DIR, 'h5games', 'game', 'haunted-dorm'),
  },
  {
    src: path.join(ROOT, 'public', 'sdk'),
    dst: path.join(ASSETS_GAME_DIR, 'sdk'),
  },
];

function rmSync(target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function copyRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  let count = 0;
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      count += copyRecursive(s, d);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
      count++;
    }
  }
  return count;
}

function collectNonEmptyAssetDirs(baseDir, relPrefix, outList) {
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  let hasFile = false;
  for (const entry of entries) {
    if (entry.isFile()) {
      hasFile = true;
    } else if (entry.isDirectory()) {
      collectNonEmptyAssetDirs(
        path.join(baseDir, entry.name),
        `${relPrefix}/${entry.name}`,
        outList
      );
    }
  }
  if (hasFile) outList.push(`${relPrefix}/`);
}

function updatePubspecAssets(assetDirs) {
  const pubspec = fs.readFileSync(PUBSPEC_PATH, 'utf8');
  const marker = '  assets:\n';
  const idx = pubspec.indexOf(marker);
  if (idx === -1) throw new Error('Could not find flutter assets section in pubspec.yaml');
  const head = pubspec.slice(0, idx + marker.length);
  const lines = assetDirs.sort().map((d) => `    - ${d}`).join('\n') + '\n';
  fs.writeFileSync(PUBSPEC_PATH, head + lines, 'utf8');
}

function main() {
  rmSync(ASSETS_GAME_DIR);
  let totalFiles = 0;
  for (const pair of COPY_PAIRS) {
    if (!fs.existsSync(pair.src)) {
      throw new Error(`Missing source directory: ${pair.src}`);
    }
    totalFiles += copyRecursive(pair.src, pair.dst);
  }
  const assetDirs = [];
  collectNonEmptyAssetDirs(ASSETS_GAME_DIR, 'assets/game', assetDirs);
  updatePubspecAssets(assetDirs);
  console.log(`Synced ${totalFiles} files across ${assetDirs.length} asset directories into flutter_app/assets/game/`);
}

main();
