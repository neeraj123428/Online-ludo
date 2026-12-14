const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const COLORS = ["red", "green", "yellow", "blue"];
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const TRACK_LENGTH = 52;
const HOME_LENGTH = 6;
const START = { red: 0, green: 13, yellow: 26, blue: 39 };

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

function makeRoomCode() {
  let code;
  do { code = crypto.randomBytes(3).toString("hex").toUpperCase(); }
  while (rooms.has(code));
  return code;
}

function publicState(room) {
  return {
    code: room.code,
    players: room.players.map(p => ({
      id: p.id, name: p.name, color: p.color, connected: p.connected
    })),
    tokens: room.tokens,
    currentTurn: room.currentTurn,
    dice: room.dice,
    phase: room.phase,
    winner: room.winner,
    message: room.message,
    hostId: room.hostId
  };
}

function emitRoom(room) {
  io.to(room.code).emit("state", publicState(room));
}

function sendError(socket, message) {
  socket.emit("gameError", message);
}

function getPlayer(room, socketId) {
  return room.players.find(p => p.id === socketId);
}

function currentPlayer(room) {
  return room.players[room.currentTurn];
}

function nextTurn(room) {
  room.currentTurn = (room.currentTurn + 1) % room.players.length;
  room.dice = null;
  room.phase = "roll";
}

function playerTokens(room, color) {
  return room.tokens[color];
}

function absoluteTrackIndex(color, progress) {
  return (START[color] + progress) % TRACK_LENGTH;
}

function canMove(token, roll) {
  if (token.progress === -1) return roll === 6;
  if (token.progress >= TRACK_LENGTH + HOME_LENGTH - 1) return false;
  return token.progress + roll <= TRACK_LENGTH + HOME_LENGTH - 1;
}

function allFinished(room, color) {
  return playerTokens(room, color).every(t => t.progress === TRACK_LENGTH + HOME_LENGTH - 1);
}

function legalTokenIds(room, color, roll) {
  return playerTokens(room, color)
    .map((token, index) => canMove(token, roll) ? index : -1)
    .filter(index => index !== -1);
}

function captureOpponents(room, movingColor, movingToken) {
  if (movingToken.progress < 0 || movingToken.progress >= TRACK_LENGTH) return [];
  const square = absoluteTrackIndex(movingColor, movingToken.progress);
  if (SAFE.has(square)) return [];

  const captured = [];
  for (const color of COLORS) {
    if (color === movingColor || !room.players.some(p => p.color === color)) continue;
    playerTokens(room, color).forEach((token, index) => {
      if (token.progress >= 0 && token.progress < TRACK_LENGTH &&
          absoluteTrackIndex(color, token.progress) === square) {
        token.progress = -1;
        captured.push(`${color} token ${index + 1}`);
      }
    });
  }
  return captured;
}

function moveToken(room, color, tokenIndex) {
  const token = playerTokens(room, color)[tokenIndex];
  if (token.progress === -1) token.progress = 0;
  else token.progress += room.dice;

  const captured = captureOpponents(room, color, token);
  const finished = token.progress === TRACK_LENGTH + HOME_LENGTH - 1;
  if (allFinished(room, color)) {
    room.phase = "finished";
    room.winner = color;
    room.message = `${color[0].toUpperCase() + color.slice(1)} wins the game!`;
    return;
  }

  const rolledSix = room.dice === 6;
  if (rolledSix || captured.length > 0 || finished) {
    room.dice = null;
    room.phase = "roll";
    room.message = captured.length
      ? `${color} captured an opponent! Roll again.`
      : finished ? `${color} reached home! Roll again.` : `${color} rolled a 6. Roll again.`;
  } else {
    nextTurn(room);
    room.message = `${currentPlayer(room).name}'s turn`;
  }
}

io.on("connection", socket => {
  socket.on("createRoom", ({ name }) => {
    name = String(name || "Player").trim().slice(0, 18) || "Player";
    const code = makeRoomCode();
    const room = {
      code,
      hostId: socket.id,
      players: [{ id: socket.id, name, color: "red", connected: true }],
      tokens: Object.fromEntries(COLORS.map(c => [c, Array.from({ length: 4 }, () => ({ progress: -1 }))])),
      currentTurn: 0,
      dice: null,
      phase: "waiting",
      winner: null,
      message: "Waiting for players to join. Share the room code."
    };
    rooms.set(code, room);
    socket.join(code);
    socket.emit("roomJoined", { code, color: "red" });
    emitRoom(room);
  });

  socket.on("joinRoom", ({ name, code }) => {
    name = String(name || "Player").trim().slice(0, 18) || "Player";
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return sendError(socket, "Room not found. Check the code.");
    if (room.phase !== "waiting") return sendError(socket, "This game has already started.");
    if (room.players.length >= 4) return sendError(socket, "This room is full.");
    if (room.players.some(p => p.id === socket.id)) return;
    const color = COLORS[room.players.length];
    room.players.push({ id: socket.id, name, color, connected: true });
    socket.join(code);
    socket.emit("roomJoined", { code, color });
    room.message = `${name} joined the room.`;
    emitRoom(room);
  });

  socket.on("startGame", () => {
    const room = [...rooms.values()].find(r => r.players.some(p => p.id === socket.id));
    if (!room) return sendError(socket, "Join a room first.");
    if (room.hostId !== socket.id) return sendError(socket, "Only the host can start the game.");
    if (room.phase !== "waiting") return;
    if (room.players.length < 2) return sendError(socket, "At least 2 players are needed.");
    room.phase = "roll";
    room.currentTurn = 0;
    room.message = `${room.players[0].name}'s turn. Roll the dice.`;
    emitRoom(room);
  });

  socket.on("rollDice", () => {
    const room = [...rooms.values()].find(r => r.players.some(p => p.id === socket.id));
    if (!room) return sendError(socket, "Join a room first.");
    const player = getPlayer(room, socket.id);
    if (!player || room.phase !== "roll" || currentPlayer(room).id !== socket.id)
      return sendError(socket, "It is not your turn or you cannot roll now.");

    room.dice = Math.floor(Math.random() * 6) + 1;
    const legal = legalTokenIds(room, player.color, room.dice);
    if (legal.length === 0) {
      const six = room.dice === 6;
      room.message = six
        ? "No token can move. You rolled a 6, roll again."
        : "No legal moves. Turn passed.";
      if (six) room.dice = null;
      else nextTurn(room);
      emitRoom(room);
      return;
    }
    room.phase = "move";
    room.message = legal.length === 1
      ? "Move your highlighted token."
      : "Choose one of your tokens to move.";
    emitRoom(room);
  });

  socket.on("moveToken", ({ tokenIndex }) => {
    const room = [...rooms.values()].find(r => r.players.some(p => p.id === socket.id));
    if (!room) return sendError(socket, "Join a room first.");
    const player = getPlayer(room, socket.id);
    if (!player || room.phase !== "move" || currentPlayer(room).id !== socket.id)
      return sendError(socket, "It is not your turn.");
    if (!Number.isInteger(tokenIndex) || tokenIndex < 0 || tokenIndex > 3)
      return sendError(socket, "Invalid token.");

    const legal = legalTokenIds(room, player.color, room.dice);
    if (!legal.includes(tokenIndex)) return sendError(socket, "That token cannot move.");
    moveToken(room, player.color, tokenIndex);
    emitRoom(room);
  });

  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      const player = getPlayer(room, socket.id);
      if (!player) continue;
      player.connected = false;
      room.message = `${player.name} disconnected. They can reconnect only by rejoining a new session.`;
      emitRoom(room);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Ludo server running at http://localhost:${PORT}`);
});
