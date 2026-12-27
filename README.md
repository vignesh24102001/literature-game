# Literature: online card game

For 4 players (2 v 2) or 6 players (3 v 3). One person creates a room and shares the 4-letter code or the link. Empty seats can be filled with computer players.

## Put it online (free, one time)

You need a GitHub account and a Render account. Both are free.

1. On github.com, make a new repository, for example `literature-game`.
2. Choose **uploading an existing file**, drag in everything in this folder (including the `public` folder), and commit.
3. On render.com, sign in with GitHub. Choose **New**, then **Blueprint**, and pick the repository. It reads `render.yaml` and fills in the settings.
4. When the deploy finishes, Render shows an address ending in `.onrender.com`. That is your game. Share it with friends.

Good to know about the free plan:

- After 15 minutes with nobody on the page the server goes to sleep. The next visitor waits about a minute.
- Rooms live in the server's memory, so a sleep, restart or new deploy closes any open rooms.

## Play on your own computer or Wi-Fi

1. Install Node.js 18 or newer from nodejs.org.
2. Double-click **Start game.bat**. The game opens in your browser.
3. Friends on the same Wi-Fi can open the "Same Wi-Fi" address shown in the black window. Windows may ask you to allow Node through the firewall.

## Files

| File | What it does |
|---|---|
| `Rules.md` | Rules of the game |
| `engine.js` | The rules in code: dealing, asking, claiming, endings |
| `bot.js` | Computer players. They use only what a person in that seat could know |
| `server.js` | Rooms, codes and turns. Each player is sent only their own cards |
| `public/` | The page people see (`index.html`, `style.css`, `app.js`, fonts) |
| `render.yaml` | Settings for hosting on Render |
| `test.js` | Checks the rules and plays 4,000 games. Run `node test.js` |
