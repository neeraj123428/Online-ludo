# Online Ludo

A real-time 2–4 player Ludo starter built with Node.js, Express and Socket.IO.

## Requirements
- Node.js 18 or newer
- npm

## Run locally
1. Extract this project.
2. Open a terminal in the `online-ludo` folder.
3. Run `npm install`.
4. Run `npm start`.
5. Open http://localhost:3000 in your browser.
6. Create a room, then open another browser/device and join using the room code.

For local testing on one computer, use multiple browser tabs. For friends on different networks, deploy the app to a Node.js host that supports persistent WebSocket connections (for example Render, Railway, or a VPS). Share the deployed URL and room code.

## Rules implemented
- 2 to 4 players; seat colors are assigned in join order.
- Four tokens per player.
- A six is required to leave the yard.
- Tokens move around a 52-square shared track and then up a six-square home lane.
- Exact count is required to finish.
- Captures send a single opponent token back to its yard.
- Eight marked track squares are safe.
- Rolling a six, capturing, or reaching home grants another turn.
- Dice rolls and moves are validated by the server.

## Notes / limitations
This is a playable first version, not a commercial Ludo implementation. It uses a simplified board layout and simplified safe-square rules. Disconnect recovery/rejoining an existing seat, spectators, private accounts, matchmaking, persistent games, anti-cheat hardening, and production rate limits are not included. A room exists in server memory and disappears when the server restarts.
