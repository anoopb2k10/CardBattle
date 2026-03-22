const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { createServer } = require("../src/server/createServer");

function waitForMessage(socket, expectedType) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${expectedType}`));
    }, 5000);

    function handleMessage(rawMessage) {
      const message = JSON.parse(rawMessage.toString());
      if (message.type === expectedType) {
        clearTimeout(timer);
        socket.off("message", handleMessage);
        resolve(message);
      }
    }

    socket.on("message", handleMessage);
  });
}

test("players in the same region are matched and receive state", async () => {
  const { server } = createServer();

  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  const playerOneResponse = await fetch(`http://127.0.0.1:${port}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Alpha", region: "NA" }),
  });
  const playerTwoResponse = await fetch(`http://127.0.0.1:${port}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Bravo", region: "NA" }),
  });

  const playerOne = await playerOneResponse.json();
  const playerTwo = await playerTwoResponse.json();

  const socketOne = new WebSocket(`ws://127.0.0.1:${port}?sessionId=${playerOne.sessionId}`);
  const socketTwo = new WebSocket(`ws://127.0.0.1:${port}?sessionId=${playerTwo.sessionId}`);

  await Promise.all([
    new Promise((resolve) => socketOne.on("open", resolve)),
    new Promise((resolve) => socketTwo.on("open", resolve)),
  ]);

  socketOne.send(JSON.stringify({ type: "join_queue" }));
  socketTwo.send(JSON.stringify({ type: "join_queue" }));

  const [matchFoundOne, matchFoundTwo] = await Promise.all([
    waitForMessage(socketOne, "match_found"),
    waitForMessage(socketTwo, "match_found"),
  ]);

  assert.equal(matchFoundOne.payload.region, "NA");
  assert.equal(matchFoundTwo.payload.region, "NA");

  const stateMessage = await waitForMessage(socketOne, "match_state");
  assert.equal(stateMessage.payload.match.players.length, 2);
  assert.equal(stateMessage.payload.match.region, "NA");

  socketOne.close();
  socketTwo.close();
  await new Promise((resolve) => server.close(resolve));
});
