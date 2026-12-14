const socket = io();
const $ = id => document.getElementById(id);
const COLORS = ["red", "green", "yellow", "blue"];
const START = { red: 0, green: 13, yellow: 26, blue: 39 };
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const PATH = [
  [6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],[0,8],
  [1,8],[2,8],[3,8],[4,8],[5,8],[6,9],[6,10],[6,11],[6,12],[6,13],[6,14],[7,14],
  [8,14],[8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],[14,8],
  [14,7],[14,6],[13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0],
  [7,0],[6,0]
];
const HOME_LANES = {
  red: [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
  green: [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
  yellow: [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]],
  blue: [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]]
};
const YARDS = {
  red: {r:0,c:0}, green:{r:0,c:9}, yellow:{r:9,c:9}, blue:{r:9,c:0}
};
let myColor = null, myId = null, gameState = null;
const socketIdReady = new Promise(resolve => socket.on("connect", () => { myId = socket.id; resolve(); }));

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2600);
}
function showError(message) { $("lobbyError").textContent = message; toast(message); }

$("createBtn").onclick = () => {
  $("lobbyError").textContent = "";
  socket.emit("createRoom", { name: $("playerName").value });
};
$("joinBtn").onclick = () => {
  $("lobbyError").textContent = "";
  socket.emit("joinRoom", { name: $("playerName").value, code: $("roomCodeInput").value });
};
$("startBtn").onclick = () => socket.emit("startGame");
$("rollBtn").onclick = () => socket.emit("rollDice");
$("copyBtn").onclick = async () => {
  try { await navigator.clipboard.writeText(gameState.code); toast("Room code copied!"); }
  catch { toast("Room code: " + gameState.code); }
};

socket.on("connect", () => { myId = socket.id; });
socket.on("roomJoined", ({code, color}) => {
  myColor = color;
  $("lobby").classList.add("hidden");
  $("game").classList.remove("hidden");
  $("roomCode").textContent = code;
});
socket.on("gameError", showError);
socket.on("state", state => {
  gameState = state;
  render();
});

function cellAt(r,c) { return document.querySelector(`[data-r="${r}"][data-c="${c}"]`); }
function makeCell(r,c, classes="") {
  const el = document.createElement("div");
  el.className = "cell " + classes;
  el.dataset.r = r; el.dataset.c = c;
  return el;
}

function buildBoard() {
  const board = $("board");
  board.innerHTML = "";
  const map = new Map();
  PATH.forEach((pos, i) => map.set(pos.join(","), {type:"path", index:i}));
  Object.entries(HOME_LANES).forEach(([color, coords]) =>
    coords.forEach((pos, i) => map.set(pos.join(","), {type:"lane", color, index:i}))
  );
  for (let r=0;r<15;r++) for (let c=0;c<15;c++) {
    let cls = "";
    if ((r<6 && c<6) || (r<6 && c>8) || (r>8 && c>8) || (r>8 && c<6)) {
      const color = r<6 ? (c<6 ? "red":"green") : (c<6 ? "blue":"yellow");
      cls = `yard ${color}`;
    } else if (r>=6 && r<=8 && c>=6 && c<=8) {
      cls = "home-center";
    } else {
      const data = map.get(`${r},${c}`);
      if (data?.type === "path") {
        cls = "path";
        if (SAFE.has(data.index)) cls += " safe";
        Object.entries(START).forEach(([color, start]) => {
          if (start === data.index) cls += ` start ${color}`;
        });
      } else if (data?.type === "lane") cls = `lane ${data.color}`;
      else cls = "path";
    }
    const el = makeCell(r,c,cls);
    if (cls.includes("yard")) {
      const inner = document.createElement("div");
      inner.className = "yard-inner";
      inner.dataset.yard = cls.split(" ")[1];
      el.appendChild(inner);
    }
    board.appendChild(el);
  }
}

function coordForToken(color, progress, index) {
  if (progress === -1) {
    const base = YARDS[color];
    const offsets = [[1,1],[1,4],[4,1],[4,4]];
    return [base.r + offsets[index][0], base.c + offsets[index][1]];
  }
  if (progress < 52) {
    const trackIndex = (START[color] + progress) % 52;
    return PATH[trackIndex];
  }
  return HOME_LANES[color][Math.min(progress - 52, 5)];
}

function renderTokens() {
  document.querySelectorAll(".token").forEach(el => el.remove());
  if (!gameState) return;
  const active = gameState.players.find(p => p.id === myId);
  const canSelect = gameState.phase === "move" && active && active.id === gameState.players[gameState.currentTurn]?.id;
  const dice = gameState.dice;
  gameState.players.forEach(player => {
    gameState.tokens[player.color].forEach((token, index) => {
      const [r,c] = coordForToken(player.color, token.progress, index);
      let target;
      if (token.progress === -1) {
        const yard = document.querySelector(`.yard-inner[data-yard="${player.color}"]`);
        target = yard;
      } else target = cellAt(r,c);
      if (!target) return;
      const dot = document.createElement("button");
      dot.className = `token ${player.color}`;
      dot.title = `${player.name || player.color} token ${index+1}`;
      dot.setAttribute("aria-label", dot.title);
      if (canSelect && canMoveClient(token, dice)) {
        dot.classList.add("selectable");
        dot.onclick = () => socket.emit("moveToken", {tokenIndex:index});
      } else dot.disabled = true;
      target.appendChild(dot);
    });
  });
}
function canMoveClient(token, roll) {
  if (token.progress === -1) return roll === 6;
  return token.progress + roll <= 57;
}

function renderPlayers() {
  $("playersList").innerHTML = "";
  if (!gameState) return;
  gameState.players.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "player-row";
    const dot = document.createElement("span");
    dot.className = "player-dot";
    dot.style.background = `var(--${p.color})`;
    const name = document.createElement("strong");
    name.textContent = p.name + (p.id === myId ? " (you)" : "");
    const status = document.createElement("span");
    status.className = p.connected ? "you" : "disconnected";
    status.textContent = p.connected ? (i === gameState.currentTurn && gameState.phase !== "waiting" && gameState.phase !== "finished" ? "TURN" : "") : "OFFLINE";
    row.append(dot,name,status);
    $("playersList").appendChild(row);
  });
}

function render() {
  if (!gameState) return;
  renderPlayers();
  renderTokens();
  const current = gameState.players[gameState.currentTurn];
  $("dice").textContent = gameState.dice || "—";
  $("statusTitle").textContent = gameState.phase === "finished"
    ? `${gameState.winner.toUpperCase()} WINS!`
    : gameState.phase === "waiting" ? "Waiting for players"
    : current ? `${current.name}'s turn` : "Game";
  $("statusMessage").textContent = gameState.message || "";
  const isMyTurn = current && current.id === myId;
  $("rollBtn").disabled = !(isMyTurn && gameState.phase === "roll");
  $("rollBtn").textContent = isMyTurn ? "Roll dice" : "Waiting...";
  $("startBtn").classList.toggle("hidden", !(gameState.hostId === myId && gameState.phase === "waiting"));
  $("startBtn").disabled = gameState.players.length < 2;
}
buildBoard();
