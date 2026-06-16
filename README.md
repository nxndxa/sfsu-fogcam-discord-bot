# FogCam Discord Bot

A small Node.js Discord bot that watches the San Francisco FogCam image and posts to a Discord channel when the image bytes change.

## Setup

```bash
npm install
cp .env.example .env
```

Fill in `.env`:

```env
DISCORD_TOKEN=your_discord_bot_token
CHANNEL_ID=your_discord_channel_id
FOGCAM_IMAGE_URL=https://www.fogcam.org/fogcam2.jpg
CHECK_EVERY_MS=20000
POST_ON_STARTUP=false
```

Then run:

```bash
npm start
```

## Notes

- `.env` is intentionally ignored so secrets do not get committed.
- The bot stores the last image hash in `data/lastHash.txt`.
- The default startup behavior initializes the current image hash without posting.
