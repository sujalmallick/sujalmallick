const fs = require('fs');

function extractKeyframesBody(svg, name) {
  const startToken = `@keyframes ${name}{`;
  const startIdx = svg.indexOf(startToken);
  if (startIdx === -1) return null;
  let i = startIdx + startToken.length;
  let depth = 1;
  while (i < svg.length && depth > 0) {
    if (svg[i] === '{') depth++;
    else if (svg[i] === '}') depth--;
    i++;
  }
  return svg.slice(startIdx + startToken.length, i - 1);
}

/**
 * Post-processes Platane/snk SVG files so the snake grows by +1 segment
 * every time it eats 2 colored contributions (up to maxExtraSegments).
 */
function growSnakeInSvg(filePath, maxExtraSegments = 12) {
  if (!fs.existsSync(filePath)) return;
  let svg = fs.readFileSync(filePath, 'utf8');

  if (svg.includes('/* grow-snake-applied */')) return;

  // 1. Find all eaten contribution timestamps from @keyframes c...
  const eatTimes = [];
  const eatRegex = /@keyframes c[0-9a-zA-Z]+\{([\d.]+)%/g;
  let m;
  while ((m = eatRegex.exec(svg)) !== null) {
    eatTimes.push(parseFloat(m[1]));
  }
  eatTimes.sort((a, b) => a - b);

  // Every 2nd contribution unlocks 1 new tail segment
  const unlockTimes = [];
  for (let i = 1; i < eatTimes.length && unlockTimes.length < maxExtraSegments; i += 2) {
    unlockTimes.push(eatTimes[i]);
  }
  if (unlockTimes.length === 0) return;

  const s2Body = extractKeyframesBody(svg, 's2');
  const s3Body = extractKeyframesBody(svg, 's3');
  if (!s2Body || !s3Body) return;

  const parseFrames = (body) => {
    const frames = [];
    const re = /([\d.,%\s]+)\{transform:translate\(([^)]+)\)\}/g;
    let fm;
    while ((fm = re.exec(body)) !== null) {
      const pctStr = fm[1].trim();
      const pcts = pctStr.split(',').map(p => parseFloat(p)).filter(n => !Number.isNaN(n));
      if (pcts.length > 0) {
        frames.push({ pcts, firstPct: pcts[0], pos: fm[2] });
      }
    }
    return frames;
  };

  const s2Frames = parseFrames(s2Body);
  const s3Frames = parseFrames(s3Body);
  if (s3Frames.length < 3) return;

  const stepPct = s3Frames.length > 2 && s2Frames.length > 2
    ? Math.max(0.25, Math.abs(s3Frames[1].firstPct - s2Frames[1].firstPct) || 0.35)
    : 0.35;

  let extraCss = '/* grow-snake-applied */';
  let extraRects = '';

  for (let k = 0; k < unlockTimes.length; k++) {
    const segIdx = 4 + k;
    const shift = (k + 1) * stepPct;
    const unlockPct = unlockTimes[k];

    const shiftedStops = [];
    for (const f of s3Frames) {
      for (const p of f.pcts) {
        const np = Math.min(99.8, Math.max(0, +(p + shift).toFixed(2)));
        const vis = np >= unlockPct && np < 99.4 ? 1 : 0;
        shiftedStops.push(`${np}%{transform:translate(${f.pos});opacity:${vis}}`);
      }
    }
    const kfBody = `0%,${Math.max(0, +(unlockPct - 0.05).toFixed(2))}%{opacity:0}` +
      shiftedStops.join('') +
      `99.5%,100%{opacity:0}`;

    extraCss += `@keyframes s${segIdx}{${kfBody}}.s.s${segIdx}{opacity:0;animation-name:s${segIdx}}`;

    const size = Math.max(7.2, +(9.6 - k * 0.15).toFixed(1));
    const offset = +((16 - size) / 2).toFixed(1);
    const rx = +(size * 0.32).toFixed(1);
    extraRects += `<rect class="s s${segIdx}" x="${offset}" y="${offset}" width="${size}" height="${size}" rx="${rx}" ry="${rx}"/>`;
  }

  svg = svg.replace('</style>', `${extraCss}</style>`);
  svg = svg.replace('</svg>', `${extraRects}</svg>`);
  fs.writeFileSync(filePath, svg, 'utf8');
  console.log(`[grow_snake] Updated ${filePath}: added ${unlockTimes.length} growing tail segments (unlock every 2 contributions).`);
}

for (const p of process.argv.slice(2)) {
  growSnakeInSvg(p);
}
