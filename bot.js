require('dotenv').config();

const { AttachmentBuilder, Client, GatewayIntentBits } = require('discord.js');
const { createHash } = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const {
  DISCORD_TOKEN,
  CHANNEL_ID,
  FOGCAM_IMAGE_URL,
  CHECK_EVERY_MS = '20000',
  POST_ON_STARTUP = 'false',
} = process.env;

const DATA_DIR = path.join(__dirname, 'data');
const LAST_HASH_FILE = path.join(DATA_DIR, 'lastHash.txt');
const checkEveryMs = Number.parseInt(CHECK_EVERY_MS, 10);

let previousHash = null;
let isChecking = false;

function validateConfig() {
  const missing = [];

  if (!DISCORD_TOKEN) missing.push('DISCORD_TOKEN');
  if (!CHANNEL_ID) missing.push('CHANNEL_ID');
  if (!FOGCAM_IMAGE_URL) missing.push('FOGCAM_IMAGE_URL');
  if (!Number.isFinite(checkEveryMs) || checkEveryMs <= 0) {
    throw new Error('CHECK_EVERY_MS must be a positive integer.');
  }

  try {
    new URL(FOGCAM_IMAGE_URL);
  } catch {
    throw new Error('FOGCAM_IMAGE_URL must be a valid URL.');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

async function readPreviousHash() {
  try {
    const hash = await fs.readFile(LAST_HASH_FILE, 'utf8');
    return hash.trim() || null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function writePreviousHash(hash) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(LAST_HASH_FILE, `${hash}\n`, 'utf8');
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function downloadImage() {
  const response = await fetch(FOGCAM_IMAGE_URL, {
    headers: {
      'User-Agent': 'fogcam-discord-bot/1.0',
      Accept: 'image/*',
    },
  });

  if (!response.ok) {
    throw new Error(`FogCam responded with HTTP ${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('image/')) {
    throw new Error(`FogCam response was not an image. Content-Type: ${contentType || 'unknown'}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length === 0) {
    throw new Error('FogCam returned an empty image response.');
  }

  return buffer;
}

async function getTargetChannel(client) {
  const channel = await client.channels.fetch(CHANNEL_ID);

  if (!channel || !channel.isTextBased()) {
    throw new Error(`Channel ${CHANNEL_ID} was not found or is not text-based.`);
  }

  return channel;
}

async function postImage(client, imageBuffer, hash) {
  const channel = await getTargetChannel(client);
  const attachment = new AttachmentBuilder(imageBuffer, {
    name: `fogcam-${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`,
  });

  await channel.send({
    content: `FogCam updated at ${new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PT\nSHA-256: \`${hash}\``,
    files: [attachment],
  });
}

async function initializeCurrentImage(client) {
  const imageBuffer = await downloadImage();
  const currentHash = sha256(imageBuffer);
  const shouldPostOnStartup = POST_ON_STARTUP.toLowerCase() === 'true';

  if (shouldPostOnStartup && currentHash !== previousHash) {
    await postImage(client, imageBuffer, currentHash);
    console.log(`Posted startup image ${currentHash}.`);
  } else {
    console.log(`Initialized FogCam hash ${currentHash}; startup post ${shouldPostOnStartup ? 'not needed' : 'disabled'}.`);
  }

  previousHash = currentHash;
  await writePreviousHash(currentHash);
}

async function checkForUpdate(client) {
  if (isChecking) {
    console.warn('Previous check is still running; skipping this tick.');
    return;
  }

  isChecking = true;

  try {
    const imageBuffer = await downloadImage();
    const currentHash = sha256(imageBuffer);

    if (!previousHash) {
      previousHash = currentHash;
      await writePreviousHash(currentHash);
      console.log(`Initialized FogCam hash ${currentHash}.`);
      return;
    }

    if (currentHash === previousHash) {
      console.log('No FogCam change detected.');
      return;
    }

    await postImage(client, imageBuffer, currentHash);
    previousHash = currentHash;
    await writePreviousHash(currentHash);
    console.log(`Posted new FogCam image ${currentHash}.`);
  } catch (error) {
    console.error('FogCam check failed:', error);
  } finally {
    isChecking = false;
  }
}

async function main() {
  validateConfig();

  previousHash = await readPreviousHash();
  if (previousHash) {
    console.log(`Loaded previous FogCam hash ${previousHash}.`);
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  client.once('clientReady', async () => {
    console.log(`Logged in as ${client.user.tag}. Checking FogCam every ${checkEveryMs}ms.`);

    try {
      await initializeCurrentImage(client);
    } catch (error) {
      console.error('Initial FogCam check failed; continuing with scheduled checks:', error);
    }

    setInterval(() => checkForUpdate(client), checkEveryMs);
  });

  client.on('error', (error) => {
    console.error('Discord client error:', error);
  });

  process.on('SIGINT', () => {
    console.log('Received SIGINT; shutting down.');
    client.destroy();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('Received SIGTERM; shutting down.');
    client.destroy();
    process.exit(0);
  });

  await client.login(DISCORD_TOKEN);
}

main().catch((error) => {
  console.error('Bot failed to start:', error);
  process.exitCode = 1;
});
