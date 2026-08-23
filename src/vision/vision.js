// ─── Vision (Phase 6) ─────────────────────────────────────────────────────────
// First-person scene capture with graceful degradation:
//   Strategy A: headless three.js render via prismarine-viewer (needs the
//               optional native stack: canvas + gl + node-canvas-webgl).
//   Strategy B: rich textual scene description (always available) that is fed
//               to the LLM instead of pixels.
// The vision-model call itself lives in bot.js (shares LLM plumbing/usage).

const fs = require('fs');
const path = require('path');

let availability = null;

/**
 * Probe whether the headless render stack can load on this machine.
 * Result is cached; native deps are optional and may be absent.
 */
function isHeadlessRenderAvailable() {
  if (availability !== null) return availability;
  try {
    require('canvas');
    require('gl');
    require('node-canvas-webgl/lib/index.js');
    // viewer libs are ESM; just check the package resolves
    require.resolve('prismarine-viewer/package.json');
    availability = true;
  } catch {
    availability = false;
  }
  return availability;
}

/**
 * Headless first-person screenshot (Mindcraft Camera port).
 * @returns {Promise<{ base64: string }>} JPEG screenshot
 */
async function captureScreenshot(bot) {
  const [
    { Viewer },
    { WorldView },
    { getBufferFromStream },
    THREE,
    { createCanvas },
    workerThreads,
  ] = await Promise.all([
    import('prismarine-viewer/viewer/lib/viewer.js'),
    import('prismarine-viewer/viewer/lib/worldView.js'),
    import('prismarine-viewer/viewer/lib/simpleUtils.js'),
    Promise.resolve(require('three')),
    Promise.resolve(require('node-canvas-webgl/lib/index.js')),
    Promise.resolve(require('worker_threads')),
  ]);

  // WorldView spawns workers for chunk meshing
  if (!global.Worker) global.Worker = workerThreads.Worker;

  const viewDistance = parseInt(process.env.VISION_VIEW_DISTANCE, 10) || 10;
  const width = parseInt(process.env.VISION_WIDTH, 10) || 640;
  const height = parseInt(process.env.VISION_HEIGHT, 10) || 400;

  const canvas = createCanvas(width, height);
  const renderer = new THREE.WebGLRenderer({ canvas });
  const viewer = new Viewer(renderer);

  const botPos = bot.entity.position;
  const center = new (require('vec3').Vec3)(botPos.x, botPos.y + bot.entity.height, botPos.z);
  viewer.setVersion(bot.version);
  const worldView = new WorldView(bot.world, viewDistance, center);
  viewer.listen(worldView);
  if (worldView.listenToBot) worldView.listenToBot(bot);
  await worldView.init(center);

  viewer.camera.position.set(center.x, center.y, center.z);
  await worldView.updatePosition(center);
  viewer.setFirstPersonCamera(bot.entity.position, bot.entity.yaw, bot.entity.pitch || 0);
  viewer.update();
  renderer.render(viewer.scene, viewer.camera);

  const stream = canvas.createJPEGStream({ bufsize: 4096, quality: 85, progressive: false });
  const buf = await getBufferFromStream(stream);

  // Keep a copy on disk for debugging / dashboard display
  try {
    const dir = path.join(__dirname, '../../logs/screenshots');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `look_${Date.now()}.jpg`), buf);
  } catch {}

  return { base64: buf.toString('base64') };
}

function describeEntityList(bot, maxEntities = 12) {
  const byDist = Object.values(bot.entities)
    .filter(e => e && e.position && e !== bot.entity && e.position.distanceTo(bot.entity.position) < 32)
    .map(e => ({
      name: e.username || e.displayName || e.name || 'unknown',
      kind: e.type || 'unknown',
      dist: Math.round(e.position.distanceTo(bot.entity.position)),
      health: typeof e.health === 'number' ? e.health : undefined,
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, maxEntities);

  if (!byDist.length) return 'No entities within 32 blocks.';
  return byDist.map(e =>
    `- ${e.name} (${e.kind}) at ~${e.dist}m${e.health !== undefined ? `, hp ${e.health}` : ''}`
  ).join('\n');
}

/**
 * Textual description of what is in front of / around the bot.
 * Used when pixel rendering is unavailable or no VISION_MODEL is configured.
 */
function describeScene(bot, lookTargetName = null) {
  if (!bot || !bot.entity) return 'Not in game.';

  const pos = bot.entity.position;
  const timeOfDay = bot.time ? (bot.time.isDay ? 'day' : (bot.time.isSunset ? 'sunset' : (bot.time.isNight ? 'night' : 'dawn'))) : 'unknown';
  let biome = 'unknown';
  try {
    biome = bot.blockAt(pos)?.biome?.name?.replace(/_/g, ' ') || 'unknown';
  } catch {}

  // Blocks directly ahead and below
  const eye = pos.offset(0, bot.entity.height, 0);
  const yaw = bot.entity.yaw;
  const facing = ['south', 'west', 'north', 'east'][Math.round(yaw / (Math.PI / 2)) & 3] || 'unknown';
  const aheadBlocks = [];
  for (const dist of [1, 2, 4]) {
    try {
      const target = eye.offset(-Math.sin(yaw) * dist, 0, -Math.cos(yaw) * dist);
      const block = bot.blockAt(target);
      if (block && block.name !== 'air') aheadBlocks.push(`${block.name} (~${dist}m ahead)`);
    } catch {}
  }

  // Ground under feet
  let ground = 'unknown';
  try {
    ground = bot.blockAt(pos.offset(0, -1, 0))?.name || 'air';
  } catch {}

  const lightLevel = (() => {
    try {
      const b = bot.blockAt(pos);
      return b ? b.light : 'unknown';
    } catch { return 'unknown'; }
  })();

  let lookLine = '';
  if (lookTargetName) {
    const match = Object.values(bot.entities).find(e =>
      e !== bot.entity &&
      String(e.username || e.displayName || e.name || '').toLowerCase().includes(lookTargetName.toLowerCase()));
    if (match) {
      const d = Math.round(match.position.distanceTo(pos));
      lookLine = `\nYou are looking toward ${match.username || match.displayName || match.name} at ~${d}m.`;
    } else {
      lookLine = `\nNo entity named "${lookTargetName}" is visible nearby.`;
    }
  }

  return [
    `POSITION: x=${Math.round(pos.x)}, y=${Math.round(pos.y)}, z=${Math.round(pos.z)} (facing ${facing})`,
    `ENVIRONMENT: ${timeOfDay}, biome ${biome}, light level ${lightLevel}, standing on ${ground}`,
    `AHEAD: ${aheadBlocks.length ? aheadBlocks.join('; ') : 'open air'}`,
    `AROUND:${lookLine}`,
    describeEntityList(bot),
  ].join('\n');
}

module.exports = {
  isHeadlessRenderAvailable,
  captureScreenshot,
  describeScene,
};
