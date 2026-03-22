const crypto = require("node:crypto");
const {
  chooseAutoAttribute,
  createMatchState,
  resolveRound,
  toPublicMatchState,
} = require("../game/engine");
const { WWE_ROSTER } = require("../content/wweRoster");

const TURN_TIMEOUT_MS = 20000;
const DISCONNECT_GRACE_MS = 30000;
const DEFAULT_DECK_SIZE = 8;

class GameService {
  constructor({ now = () => Date.now(), roster = WWE_ROSTER } = {}) {
    this.now = now;
    this.roster = roster;
    this.sessions = new Map();
    this.queueByRegion = new Map();
    this.matches = new Map();
    this.connections = new Map();
    this.turnTimers = new Map();
    this.disconnectTimers = new Map();
  }

  createSession({ name, region }) {
    const session = {
      id: crypto.randomUUID(),
      name: (name || "Player").trim().slice(0, 24) || "Player",
      region: region || "NA",
      status: "idle",
      matchId: null,
      connected: false,
      disconnectedAt: null,
    };

    this.sessions.set(session.id, session);
    return session;
  }

  attachConnection(sessionId, socket) {
    const session = this.sessions.get(sessionId);

    if (!session) {
      throw new Error("Unknown session.");
    }

    this.connections.set(sessionId, socket);
    session.connected = true;
    session.disconnectedAt = null;
    this.clearDisconnectTimer(sessionId);

    if (session.matchId) {
      this.broadcastMatchState(session.matchId, "match_state");
    } else {
      this.sendToSession(sessionId, {
        type: "session_ready",
        payload: { sessionId, region: session.region, name: session.name },
      });
    }
  }

  detachConnection(sessionId) {
    const session = this.sessions.get(sessionId);

    if (!session) {
      return;
    }

    this.connections.delete(sessionId);
    session.connected = false;
    session.disconnectedAt = this.now();

    if (!session.matchId) {
      return;
    }

    const timer = setTimeout(() => {
      this.forfeitDisconnectedPlayer(sessionId);
    }, DISCONNECT_GRACE_MS);

    this.disconnectTimers.set(sessionId, timer);
    this.broadcastMatchState(session.matchId, "match_state");
  }

  joinQueue(sessionId) {
    const session = this.requireSession(sessionId);

    if (session.matchId) {
      return;
    }

    const queue = this.queueByRegion.get(session.region) || [];

    if (!queue.includes(sessionId)) {
      queue.push(sessionId);
    }

    this.queueByRegion.set(session.region, queue);
    session.status = "queued";
    this.sendToSession(sessionId, {
      type: "queue_joined",
      payload: { region: session.region, queuedPlayers: queue.length },
    });

    if (queue.length >= 2) {
      const playerAId = queue.shift();
      const playerBId = queue.shift();
      this.queueByRegion.set(session.region, queue);
      this.createMatch([playerAId, playerBId], session.region);
    }
  }

  leaveQueue(sessionId) {
    const session = this.requireSession(sessionId);
    const queue = this.queueByRegion.get(session.region) || [];
    this.queueByRegion.set(
      session.region,
      queue.filter((queuedId) => queuedId !== sessionId),
    );
    session.status = "idle";
    this.sendToSession(sessionId, {
      type: "queue_left",
      payload: { region: session.region },
    });
  }

  createMatch(sessionIds, region) {
    const players = sessionIds.map((sessionId) => this.requireSession(sessionId));
    const cards = this.selectCardsForRegion(region);
    const matchId = crypto.randomUUID();
    const matchState = createMatchState({
      matchId,
      region,
      players,
      cards,
    });

    this.matches.set(matchId, matchState);
    players.forEach((player) => {
      player.status = "playing";
      player.matchId = matchId;
    });

    players.forEach((player) => {
      this.sendToSession(player.id, {
        type: "match_found",
        payload: {
          matchId,
          region,
          opponent: players.find((other) => other.id !== player.id).name,
        },
      });
    });

    this.scheduleTurnTimeout(matchId);
    this.broadcastMatchState(matchId, "match_state");
  }

  selectAttribute(sessionId, attributeKey) {
    const session = this.requireSession(sessionId);

    if (!session.matchId) {
      throw new Error("Player is not in a match.");
    }

    const matchState = this.requireMatch(session.matchId);

    if (matchState.turnPlayerId !== sessionId) {
      throw new Error("It is not your turn.");
    }

    const nextState = resolveRound(matchState, attributeKey);
    this.matches.set(matchState.id, nextState);
    this.broadcastMatchState(matchState.id, "round_resolved");

    if (nextState.status === "completed") {
      this.finishMatch(nextState.id);
      return;
    }

    this.scheduleTurnTimeout(matchState.id);
  }

  handleResume(sessionId) {
    const session = this.requireSession(sessionId);

    if (!session.matchId) {
      this.sendToSession(sessionId, {
        type: "session_ready",
        payload: { sessionId, region: session.region, name: session.name },
      });
      return;
    }

    this.broadcastMatchState(session.matchId, "match_state");
  }

  forfeitDisconnectedPlayer(sessionId) {
    this.clearDisconnectTimer(sessionId);
    const session = this.sessions.get(sessionId);

    if (!session || !session.matchId) {
      return;
    }

    const matchState = this.requireMatch(session.matchId);
    const winner = matchState.players.find((player) => player.id !== sessionId);

    if (!winner) {
      return;
    }

    const completedState = {
      ...matchState,
      status: "completed",
      winnerId: winner.id,
      lastRoundResult: {
        attributeKey: null,
        outcome: "forfeit",
        winnerId: winner.id,
        loserId: sessionId,
      },
    };

    this.matches.set(matchState.id, completedState);
    this.broadcastMatchState(matchState.id, "match_state");
    this.finishMatch(matchState.id);
  }

  finishMatch(matchId) {
    const matchState = this.requireMatch(matchId);
    this.clearTurnTimer(matchId);

    matchState.players.forEach((player) => {
      const session = this.sessions.get(player.id);

      if (session) {
        session.status = "idle";
        session.matchId = null;
      }
    });

    this.broadcastMatchState(matchId, "match_complete");
  }

  scheduleTurnTimeout(matchId) {
    this.clearTurnTimer(matchId);

    const timer = setTimeout(() => {
      const matchState = this.matches.get(matchId);

      if (!matchState || matchState.status !== "active") {
        return;
      }

      const currentPlayer = matchState.players.find(
        (player) => player.id === matchState.turnPlayerId,
      );
      const currentCard =
        matchState.cardLookup[matchState.ownership[currentPlayer.id][0]];
      const autoAttribute = chooseAutoAttribute(currentCard);

      try {
        this.selectAttribute(currentPlayer.id, autoAttribute);
      } catch (error) {
        console.error("Auto-select failed", error);
      }
    }, TURN_TIMEOUT_MS);

    this.turnTimers.set(matchId, timer);
  }

  selectCardsForRegion(region) {
    const regionCards = this.roster.filter((card) =>
      card.regionAffinity.includes(region),
    );
    const source = regionCards.length >= DEFAULT_DECK_SIZE ? regionCards : this.roster;

    return source.slice(0, DEFAULT_DECK_SIZE);
  }

  broadcastMatchState(matchId, type) {
    const matchState = this.requireMatch(matchId);

    matchState.players.forEach((player) => {
      this.sendToSession(player.id, {
        type,
        payload: {
          match: toPublicMatchState(matchState, player.id),
          serverTime: this.now(),
          reconnectGraceMs: DISCONNECT_GRACE_MS,
          turnTimeoutMs: TURN_TIMEOUT_MS,
        },
      });
    });
  }

  sendToSession(sessionId, message) {
    const socket = this.connections.get(sessionId);

    if (!socket || socket.readyState !== socket.OPEN) {
      return;
    }

    socket.send(JSON.stringify(message));
  }

  requireSession(sessionId) {
    const session = this.sessions.get(sessionId);

    if (!session) {
      throw new Error("Unknown session.");
    }

    return session;
  }

  requireMatch(matchId) {
    const match = this.matches.get(matchId);

    if (!match) {
      throw new Error("Unknown match.");
    }

    return match;
  }

  clearTurnTimer(matchId) {
    const timer = this.turnTimers.get(matchId);
    if (timer) {
      clearTimeout(timer);
      this.turnTimers.delete(matchId);
    }
  }

  clearDisconnectTimer(sessionId) {
    const timer = this.disconnectTimers.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      this.disconnectTimers.delete(sessionId);
    }
  }
}

module.exports = {
  DISCONNECT_GRACE_MS,
  GameService,
  TURN_TIMEOUT_MS,
};
