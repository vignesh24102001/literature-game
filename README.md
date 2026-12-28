# Literature: online card game

For 4 players (2 v 2) or 6 players (3 v 3). One person creates a room and shares the 4-letter code or the link. Empty seats can be filled with computer players.

**Play it here: https://literature-game-zsm3.onrender.com**

## Where it is hosted

- Code: https://github.com/vignesh24102001/literature-game
- Website: Render, free plan, service name `literature-game`

To update the website after changing the code: upload the changed files to the GitHub repository, open the service on dashboard.render.com, and choose **Manual Deploy**, then **Deploy latest commit**.

To host another copy from scratch: on render.com choose **New**, then **Web Service**, then **Public Git Repository**. Paste the repository link, pick the **Free** plan, and use `node server.js` as the start command.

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
| `public/` | The page people see (`index.html`, `style.css`, `app.js`, fonts), plus the rules, strategy, about and privacy pages |
| `render.yaml` | Settings for hosting on Render |
| `test.js` | Checks the rules and plays 4,000 games. Run `node test.js` |
