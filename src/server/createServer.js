const http = require("node:http");
const path = require("node:path");
const express = require("express");
const { WebSocketServer } = require("ws");
const { validateRoster, WWE_MODULE, WWE_ROSTER } = require("../content/wweRoster");
const { ATTRIBUTE_RULES } = require("../domain/attributes");
const { GameService } = require("./GameService");

function createServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });
  const gameService = new GameService();

  app.use(express.json());
  app.use(express.static(path.join(process.cwd(), "public")));

  app.get("/api/health", (_request, response) => {
    response.json({
      ok: true,
      rosterValid: validateRoster(),
      module: WWE_MODULE,
    });
  });

  app.get("/api/bootstrap", (_request, response) => {
    response.json({
      module: WWE_MODULE,
      attributes: ATTRIBUTE_RULES,
      rosterPreview: WWE_ROSTER.map((card) => ({
        id: card.id,
        displayName: card.displayName,
        metadata: card.metadata,
      })),
      supportedRegions: ["NA", "EU", "APAC", "LATAM"],
    });
  });

  app.post("/api/session", (request, response) => {
    try {
      const session = gameService.createSession(request.body || {});
      response.status(201).json({
        sessionId: session.id,
        name: session.name,
        region: session.region,
      });
    } catch (error) {
      response.status(400).json({ error: error.message });
    }
  });

  wss.on("connection", (socket, request) => {
    const url = new URL(request.url, "http://localhost");
    const sessionId = url.searchParams.get("sessionId");

    if (!sessionId) {
      socket.close(1008, "sessionId is required");
      return;
    }

    try {
      gameService.attachConnection(sessionId, socket);
      gameService.handleResume(sessionId);
    } catch (error) {
      socket.close(1008, error.message);
      return;
    }

    socket.on("message", (rawMessage) => {
      try {
        const message = JSON.parse(rawMessage.toString());
        handleSocketMessage(gameService, sessionId, message);
      } catch (error) {
        socket.send(
          JSON.stringify({
            type: "error",
            payload: { message: error.message },
          }),
        );
      }
    });

    socket.on("close", () => {
      gameService.detachConnection(sessionId);
    });
  });

  return { app, server, wss, gameService };
}

function handleSocketMessage(gameService, sessionId, message) {
  switch (message.type) {
    case "join_queue":
      gameService.joinQueue(sessionId);
      break;
    case "leave_queue":
      gameService.leaveQueue(sessionId);
      break;
    case "select_attribute":
      gameService.selectAttribute(sessionId, message.payload?.attributeKey);
      break;
    case "resume_match":
      gameService.handleResume(sessionId);
      break;
    default:
      throw new Error(`Unknown message type "${message.type}"`);
  }
}

module.exports = {
  createServer,
};
