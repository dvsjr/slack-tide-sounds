import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const markdown = fs.readFileSync(path.join(root, 'archive.md'), 'utf8');
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const aliases = new Map([
  ['metallica - the four horsemen (remastered)', 'metallica - the four horsemen'],
  ['link wray & his wraymen - deuces wild', 'link wray & the wraymen - deuces wild'],
]);
const songs = [], shows = [], lookup = new Map();
for (const line of markdown.split(/\r?\n/)) {
  if (line.startsWith('## ')) {
    const [date, ...host] = line.slice(3).split(' - ');
    const timestamp = new Date(date + ' 12:00:00 UTC');
    assert(!Number.isNaN(+timestamp), `Invalid show date: ${date}`);
    const hostName = host.join(' - ') || 'Unlisted host';
    const displayHost = hostName === 'Ashley Stancil' ? 'Ashley' : hostName;
    shows.push({id: shows.length, date, iso: timestamp.toISOString().slice(0, 10), year: timestamp.getUTCFullYear(), host: displayHost, tracks: []});
  } else if (line.startsWith('- ')) {
    const match = line.slice(2).match(/^(.*?)(?: \(\[Download\]\((https:\/\/music\.apple\.com\/[^\s]+)\)\))?$/);
    assert(match, `Cannot parse song: ${line}`);
    const label = match[1].trim();
    const separator = label.indexOf(' - ');
    assert(separator > 0, `Missing artist: ${label}`);
    const originalKey = normalize(label);
    const key = aliases.get(originalKey) || originalKey;
    if (!lookup.has(key)) {
      lookup.set(key, songs.length);
      const title = key === 'metallica - the four horsemen' ? 'The Four Horsemen' : label.slice(separator + 3);
      const role = key === 'dead or alive - you spin me round (like a record)' ? 'advertisement'
        : ['orchestra of spheres - anklung song', 'tim legend - when the world ended', 'ellena - searching'].includes(key) ? 'possible-theme' : 'music';
      songs.push({id: songs.length, artist: label.slice(0, separator), title, role, apple: null, plays: []});
    }
    const song = songs[lookup.get(key)];
    if (match[2] && !song.apple) song.apple = match[2];
    const show = shows.at(-1);
    show.tracks.push(song.id);
    song.plays.push({show: show.id, position: show.tracks.length});
  }
}
// Archive order assigns stable IDs for saved songs. Sort play histories by air date.
const comparePlays = (a, b) => shows[b.show].iso.localeCompare(shows[a.show].iso)
  || a.show - b.show || a.position - b.position;
for (const song of songs) song.plays.sort(comparePlays);
const entries = shows.reduce((count, show) => count + show.tracks.length, 0);
assert(shows.length, 'The archive must contain at least one episode.');
const dates = shows.map(show => show.iso).sort();
const dateFormatter = new Intl.DateTimeFormat('en-US', {dateStyle: 'long', timeZone: 'UTC'});
const firstDate = dateFormatter.format(new Date(dates[0]));
const lastDate = dateFormatter.format(new Date(dates.at(-1)));
const indexPath = path.join(root, 'dist/index.html');
const index = fs.readFileSync(indexPath, 'utf8');
const headline = /(<span class="archive-title-dates" id="archive-title-dates">)[^<]*(<\/span>)/;
const coverage = /(<span id="archive-coverage">)[^<]*(<\/span>)/;
assert(headline.test(index) && coverage.test(index), 'Missing archive date fields in index.html.');
fs.writeFileSync(indexPath, index
  .replace(headline, `$1${firstDate} — ${lastDate}$2`)
  .replace(coverage, `$1${firstDate} through ${lastDate}$2`));
const data = {shows, songs, source: 'https://widgets.spinitron.com/WOMR/show/252042/Slack-Tide-Sounds'};
fs.mkdirSync(path.join(root, 'dist'), {recursive: true});
fs.writeFileSync(path.join(root, 'dist/data.js'), 'window.ARCHIVE=' + JSON.stringify(data).replace(/</g, '\\u003c') + ';\n');
console.log(JSON.stringify({shows: shows.length, entries, uniqueSongs: songs.length, artists: new Set(songs.map(s => normalize(s.artist))).size, appleLinkedSongs: songs.filter(s => s.apple).length}));
