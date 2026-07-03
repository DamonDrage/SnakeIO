# 🐍 NEON SNAKE .io

A slither.io-style **multiplayer** browser game in **full 3D** — third-person chase camera, Three.js rendering with neon bloom, server-authoritative Node.js + WebSockets, with skins, colour customization, bots, boost, kills, live leaderboard and a minimap.

## Features
- **3D third-person view** — chase camera follows your snake and pulls back as you grow (Three.js + bloom glow).
- **Score = size** — your score is exactly how much you've grown: it rises as you eat and drops as you burn mass boosting.
- **Real multiplayer** over WebSockets (server-authoritative — no cheating on positions).
- **Skins & colours:** Solid, Gradient, Rainbow, Stripes, Neon Glow — each with two custom colour pickers, a glow toggle, 10 preset palettes, and a live animated preview.
- **Boost** (space / click / touch) that burns mass and drops a food trail.
- **Bots** fill the arena so it's always lively even solo (14+ AI snakes that hunt food, flee bigger snakes and dodge the wall).
- **Combat:** run another snake into your body to kill it and harvest the food it drops.
- **Live leaderboard**, kill counter, **minimap** with blips, growth-based zoom, glow/particle effects, death screen with stats + instant respawn.
- **Viewport culling** — the server only sends each player the entities near them, so it scales to many players.
- Works on desktop (mouse) and mobile (touch).

## Run it (easy way)
- **Windows:** double-click **`START-HERE.bat`**. On the first run it installs everything and opens the game automatically.
- **Mac/Linux:** run `./start.sh` (you may need `chmod +x start.sh` once).

Or the manual way:
```bash
cd snake-io
npm install
npm start
```
Then open **http://localhost:3000**.

## Move it to another computer to host

The whole game is just this one `snake-io` folder — copy it and run it. Two ways:

**A) Target computer has internet (recommended, smallest copy)**
1. Delete the `node_modules` folder if it's there (it's big and machine-specific).
2. Copy the `snake-io` folder to the other computer (USB stick, network share, cloud drive — anything).
3. On that computer, install **Node.js LTS** once from https://nodejs.org.
4. Double-click **`START-HERE.bat`** (Windows) or run `./start.sh` (Mac/Linux). It auto-installs dependencies and launches.

**B) Target computer has NO internet (fully self-contained copy)**
1. Keep the `node_modules` folder in place (don't delete it) so all dependencies travel with the copy.
2. Copy the whole `snake-io` folder over.
3. Install **Node.js LTS** on the target (the Node runtime itself still has to be installed once).
4. Double-click **`START-HERE.bat`** / run `./start.sh`. It skips install and starts immediately.

> The only requirement on the host machine is **Node.js**. Everything else is in the folder.
> When the server starts it **prints the exact address** to share with other players.

## Play with other people

### Same Wi-Fi / LAN (easiest)
1. Start the server (`npm start`).
2. Find your machine's LAN IP:
   - Windows PowerShell: `ipconfig` → look for the **IPv4 Address** (e.g. `192.168.1.42`).
3. Friends on the same network open **http://YOUR-IP:3000** in their browser.
   - If they can't connect, allow Node.js through Windows Firewall (you'll usually get a prompt the first time; choose *Private networks*).

### Over the internet (anyone, anywhere)
Pick one:

- **Quick tunnel (no signup)** — with [cloudflared](https://developers.cloudflare.com/cloudflare-tunnel/):
  ```bash
  cloudflared tunnel --url http://localhost:3000
  ```
  Share the printed `https://...trycloudflare.com` URL. (Or `ngrok http 3000`.)

- **Deploy the server** to a host that supports WebSockets — Render, Railway, Fly.io, or a VPS. Push this folder, set the start command to `node server.js`; the app reads `PORT` from the environment automatically.

## Controls
- **Steer:** mouse — your snake turns toward where your cursor points on the ground. Cursor at screen centre = straight ahead; off to a side = keep turning (like steering a car). Drag on touch.
- **Boost:** hold **Space** or **left-click** / touch.

## Tuning
Open `server.js` — top of the file has constants for world size, tick rate, food count, bot count, speeds, and boost cost. Tweak to taste.
