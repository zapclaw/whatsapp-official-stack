// Release checks of the stack, shared by the ci and release workflows.
//
//   --consistency                    every file pins the same relay image version; prints relay_version=
//   --tag vX.Y.Z --tags-file <file>  the tag is a version, CHANGELOG.md has a dated section for it and the
//                                    relay image is consistent; prints version, relay_version, prerelease
//                                    and latest (a stable version that no other stable tag outranks)
//   --notes X.Y.Z                    prints the CHANGELOG.md section of that version, for the release notes
//
// Output lines are key=value, ready for $GITHUB_OUTPUT. Any failure exits 1 with the reason.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const IMAGE = 'ghcr.io/zapclaw/typebot-relay';
const TAG_RE = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

const fail = (message) => {
  console.error(`check-release: ${message}`);
  process.exit(1);
};

const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
};

// Tracked files, plus untracked ones that are not ignored, so the check also runs before a commit.
const repoFiles = () =>
  execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((file) => !/\.(png|jpg|jpeg|gif|ico|webp)$/i.test(file));

const relayVersion = () => {
  const pinned = new Map();
  const escaped = IMAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${escaped}:([0-9A-Za-z._-]+)`, 'g');
  for (const file of repoFiles()) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const match of text.matchAll(re)) {
      const version = match[1].replace(/[.]+$/, '');
      if (!pinned.has(version)) pinned.set(version, new Set());
      pinned.get(version).add(file);
    }
  }
  if (pinned.size === 0) fail(`no file pins ${IMAGE}:<version>`);
  if (pinned.size > 1) {
    const list = [...pinned].map(([version, files]) => `${version} in ${[...files].join(', ')}`).join('; ');
    fail(`the files pin different relay versions: ${list}`);
  }
  const [version] = pinned.keys();
  if (version === 'latest' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    fail(`the relay must be pinned to a version, found ${IMAGE}:${version}`);
  }
  return version;
};

const parse = (tag) => {
  const m = TAG_RE.exec(tag);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] || '' };
};

// Stable versions only: a prerelease never takes latest and is not compared here.
const compare = (a, b) => a.major - b.major || a.minor - b.minor || a.patch - b.patch;

const changelogSection = (version) => {
  const text = readFileSync('CHANGELOG.md', 'utf8');
  const lines = text.split(/\r?\n/);
  const escaped = version.replace(/[.]/g, '\\.');
  const start = lines.findIndex((line) => new RegExp(`^## ${escaped}(\\s|$)`).test(line));
  if (start < 0) return null;
  let end = lines.findIndex((line, i) => i > start && /^## /.test(line));
  if (end < 0) end = lines.length;
  return { heading: lines[start], body: lines.slice(start + 1, end).join('\n').trim() };
};

if (process.argv.includes('--consistency')) {
  console.log(`relay_version=${relayVersion()}`);
  process.exit(0);
}

const notesVersion = arg('--notes');
if (notesVersion) {
  const section = changelogSection(notesVersion);
  if (!section || !section.body) fail(`CHANGELOG.md has no section for ${notesVersion}`);
  console.log(section.body);
  process.exit(0);
}

const tag = arg('--tag');
const tagsFile = arg('--tags-file');
if (!tag || !tagsFile) fail('usage: --consistency | --tag vX.Y.Z --tags-file <file> | --notes X.Y.Z');

const current = parse(tag);
if (!current) fail(`${tag} is not a version tag like v1.2.3 or v1.2.3-rc.1`);
const version = tag.slice(1);

const section = changelogSection(version);
if (!section) fail(`CHANGELOG.md has no "## ${version} (YYYY-MM-DD)" section`);
if (!/^## \S+ \(\d{4}-\d{2}-\d{2}\)$/.test(section.heading)) {
  fail(`the CHANGELOG.md section of ${version} must carry its release date: "## ${version} (YYYY-MM-DD)", found "${section.heading}"`);
}
if (!section.body) fail(`the CHANGELOG.md section of ${version} is empty`);

const relay = relayVersion();

const prerelease = current.pre !== '';
let latest = !prerelease;
if (latest) {
  const tags = readFileSync(tagsFile, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const other of tags) {
    const parsed = parse(other);
    if (parsed && !parsed.pre && compare(parsed, current) > 0) latest = false;
  }
}

console.log(`version=${version}`);
console.log(`relay_version=${relay}`);
console.log(`prerelease=${prerelease}`);
console.log(`latest=${latest}`);
