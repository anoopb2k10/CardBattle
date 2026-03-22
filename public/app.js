const state = {
  session: null,
  socket: null,
  bootstrap: null,
  match: null,
};

const sessionForm = document.querySelector("#session-form");
const joinQueueButton = document.querySelector("#join-queue");
const leaveQueueButton = document.querySelector("#leave-queue");
const sessionStatus = document.querySelector("#session-status");
const connectionStatus = document.querySelector("#connection-status");
const rosterPreview = document.querySelector("#roster-preview");
const playersGrid = document.querySelector("#players-grid");
const attributeActions = document.querySelector("#attribute-actions");
const matchTitle = document.querySelector("#match-title");
const turnLabel = document.querySelector("#turn-label");
const resultLabel = document.querySelector("#result-label");
const roundPill = document.querySelector("#round-pill");
const potPill = document.querySelector("#pot-pill");

async function init() {
  const response = await fetch("/api/bootstrap");
  state.bootstrap = await response.json();
  renderRosterPreview();
}

sessionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(sessionForm);
  const payload = {
    name: formData.get("name"),
    region: formData.get("region"),
  };
  const response = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  state.session = await response.json();
  sessionStatus.textContent = `Session created for ${state.session.name} in ${state.session.region}.`;
  joinQueueButton.disabled = false;
  connectSocket();
});

joinQueueButton.addEventListener("click", () => {
  sendMessage({ type: "join_queue" });
  joinQueueButton.disabled = true;
  leaveQueueButton.disabled = false;
});

leaveQueueButton.addEventListener("click", () => {
  sendMessage({ type: "leave_queue" });
  joinQueueButton.disabled = false;
  leaveQueueButton.disabled = true;
});

function connectSocket() {
  if (!state.session?.sessionId) {
    return;
  }

  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  state.socket = new WebSocket(
    `${protocol}://${window.location.host}?sessionId=${state.session.sessionId}`,
  );

  state.socket.addEventListener("open", () => {
    connectionStatus.textContent = "Socket connected.";
    sendMessage({ type: "resume_match" });
  });

  state.socket.addEventListener("close", () => {
    connectionStatus.textContent = "Socket disconnected. Refresh or reconnect.";
  });

  state.socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    handleMessage(message);
  });
}

function sendMessage(message) {
  if (state.socket?.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify(message));
  }
}

function handleMessage(message) {
  switch (message.type) {
    case "session_ready":
      sessionStatus.textContent = `Ready as ${message.payload.name}.`;
      break;
    case "queue_joined":
      sessionStatus.textContent = `Queued in ${message.payload.region}. Waiting players: ${message.payload.queuedPlayers}.`;
      break;
    case "queue_left":
      sessionStatus.textContent = `Left queue for ${message.payload.region}.`;
      break;
    case "match_found":
      matchTitle.textContent = `Matched in ${message.payload.region} vs ${message.payload.opponent}`;
      sessionStatus.textContent = "Match found. Reviewing cards.";
      break;
    case "match_state":
    case "round_resolved":
    case "match_complete":
      state.match = message.payload.match;
      renderMatch();
      if (message.type === "match_complete") {
        joinQueueButton.disabled = false;
        leaveQueueButton.disabled = true;
      }
      break;
    case "error":
      resultLabel.textContent = message.payload.message;
      break;
    default:
      break;
  }
}

function renderRosterPreview() {
  rosterPreview.innerHTML = state.bootstrap.rosterPreview
    .slice(0, 6)
    .map(
      (card) => `
        <article class="roster-entry">
          <p class="eyebrow">${card.metadata.brand}</p>
          <h3>${card.displayName}</h3>
          <p class="muted">Hometown: ${card.metadata.hometown}</p>
        </article>
      `,
    )
    .join("");
}

function renderMatch() {
  if (!state.match) {
    return;
  }

  matchTitle.textContent = `${state.match.region} regional match`;
  roundPill.textContent = `Round ${state.match.round}`;
  potPill.textContent = `Tie Pot ${state.match.tiePotCount}`;

  const you = state.match.players.find((player) => player.isYou);
  const opponent = state.match.players.find((player) => !player.isYou);

  turnLabel.textContent =
    state.match.status === "completed"
      ? state.match.winnerId === you.id
        ? "You won the match"
        : "You lost the match"
      : state.match.turnPlayerId === you.id
        ? "Your turn to choose an attribute"
        : `${opponent.name} is choosing`;

  resultLabel.textContent = formatLastResult(state.match, you, opponent);
  playersGrid.innerHTML = state.match.players
    .map((player) => renderPlayerCard(player))
    .join("");

  attributeActions.innerHTML = state.match.availableAttributes
    .map((attribute) => {
      const value = you.activeCard?.attributes?.[attribute.key] ?? "-";
      const isYourTurn =
        state.match.status === "active" && state.match.turnPlayerId === you.id;
      return `
        <button
          class="attribute-button"
          data-attribute="${attribute.key}"
          ${isYourTurn ? "" : "disabled"}
        >
          <strong>${attribute.label}</strong>
          <span>${value}</span>
          <small>${attribute.direction === "higher" ? "Higher wins" : "Lower wins"}</small>
        </button>
      `;
    })
    .join("");

  for (const button of attributeActions.querySelectorAll("button")) {
    button.addEventListener("click", () => {
      sendMessage({
        type: "select_attribute",
        payload: { attributeKey: button.dataset.attribute },
      });
    });
  }
}

function renderPlayerCard(player) {
  const card = player.activeCard;
  const isTurn = state.match.turnPlayerId === player.id && state.match.status === "active";
  const topStats = ["rank", "power", "speed", "stamina"];

  return `
    <article class="player-card ${isTurn ? "is-turn" : ""}">
      <div class="player-topline">
        <div>
          <h3>${player.name}</h3>
          <p class="muted">${player.isYou ? "You" : "Opponent"} · ${player.cardCount} cards left</p>
        </div>
        ${player.isYou ? '<span class="player-badge">You</span>' : ""}
      </div>
      ${
        card
          ? `
            <h3>${card.displayName}</h3>
            <p class="muted">${card.metadata.brand} · ${card.metadata.hometown}</p>
            ${
              card.hidden
                ? '<p class="muted">Stats stay hidden until the round resolves.</p>'
                : `
                  <div class="stats-list">
                    ${topStats
                      .map(
                        (stat) => `
                          <div class="stat-row">
                            <span>${state.bootstrap.attributes[stat].label}</span>
                            <strong>${card.attributes[stat]}</strong>
                          </div>
                        `,
                      )
                      .join("")}
                  </div>
                `
            }
          `
          : '<p class="muted">No cards left.</p>'
      }
    </article>
  `;
}

function formatLastResult(match, you, opponent) {
  if (!match.lastRoundResult) {
    return "Round results will appear here.";
  }

  if (match.lastRoundResult.outcome === "tie") {
    return `Tie on ${state.bootstrap.attributes[match.lastRoundResult.attributeKey].label}. ${formatReveal(match.lastRoundResult, you, opponent)} Pot now holds ${match.lastRoundResult.tiePotSize} cards.`;
  }

  if (match.lastRoundResult.outcome === "forfeit") {
    return match.lastRoundResult.winnerId === you.id
      ? `${opponent.name} disconnected too long, so you win by forfeit.`
      : `You were forfeited after disconnecting for too long.`;
  }

  const winnerName =
    match.lastRoundResult.winnerId === you.id ? "You" : opponent.name;
  const attrLabel =
    state.bootstrap.attributes[match.lastRoundResult.attributeKey].label;
  return `${winnerName} won ${attrLabel}. ${formatReveal(match.lastRoundResult, you, opponent)} ${winnerName} claimed ${match.lastRoundResult.claimedCardIds.length} cards.`;
}

function formatReveal(lastRoundResult, you, opponent) {
  if (!lastRoundResult.revealedCards) {
    return "";
  }

  const yourCard = lastRoundResult.revealedCards[you.id];
  const opponentCard = lastRoundResult.revealedCards[opponent.id];
  const yourValue = lastRoundResult.values[you.id];
  const opponentValue = lastRoundResult.values[opponent.id];

  return `${yourCard.displayName} showed ${yourValue}, while ${opponentCard.displayName} showed ${opponentValue}.`;
}

init();
