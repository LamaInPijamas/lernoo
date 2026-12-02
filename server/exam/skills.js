import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.join(here, '..', 'skills');

/**
 * Minimalny loader "skilli" egzaminatora.
 * Skill = plik markdown z frontmatterem + treścią promptu.
 * Trzymamy to poza kodem, żeby dało się podmienić personę bez ruszania harnessu.
 */
function parseFrontmatter(raw) {
  // \r?\n: na Windowsie git (autocrlf) zamienia końce linii na CRLF i frontmatter przestawał się parsować.
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw.trim() };

  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    meta[key] = value.includes(',')
      ? value.split(',').map((v) => v.trim()).filter(Boolean)
      : value;
  }
  return { meta, body: match[2].trim() };
}

let cache = null;

export function loadSkill(name = 'egzaminator') {
  if (cache?.name === name) return cache;

  const file = path.join(SKILLS_DIR, `${name}.md`);
  const { meta, body } = parseFrontmatter(readFileSync(file, 'utf8'));

  cache = {
    name: meta.name || name,
    version: Number(meta.version) || 1,
    description: meta.description || '',
    moods: meta.moods || ['neutral', 'warm', 'thinking', 'encouraging', 'strict', 'pleased'],
    gestures: meta.gestures || ['none', 'handup', 'index', 'ok', 'thumbup', 'thumbdown', 'side', 'shrug'],
    prompt: body,
  };
  return cache;
}
