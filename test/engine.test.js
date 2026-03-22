const test = require("node:test");
const assert = require("node:assert/strict");
const {
  chooseAutoAttribute,
  compareCards,
  createMatchState,
  resolveRound,
} = require("../src/game/engine");
const { WWE_ROSTER, validateRoster } = require("../src/content/wweRoster");

function createPlayers() {
  return [
    { id: "player-a", name: "A", region: "NA" },
    { id: "player-b", name: "B", region: "NA" },
  ];
}

test("roster validates required attributes", () => {
  assert.equal(validateRoster(), true);
});

test("lower-value attributes can win comparisons", () => {
  const result = compareCards(
    { attributes: { age: 29 } },
    { attributes: { age: 38 } },
    "age",
  );

  assert.equal(result.outcome, "first");
});

test("ties are stored in the pot and next win collects them", () => {
  const players = createPlayers();
  const tieCards = [
    {
      id: "one",
      displayName: "One",
      metadata: {},
      attributes: {
        age: 30,
        height: 180,
        weight: 90,
        experience: 10,
        winRate: 80,
        championshipCount: 1,
        rank: 80,
        power: 80,
        speed: 80,
        stamina: 80,
        charisma: 80,
        submissionSkill: 80,
        finisherRating: 80,
      },
    },
    {
      id: "two",
      displayName: "Two",
      metadata: {},
      attributes: {
        age: 30,
        height: 181,
        weight: 91,
        experience: 10,
        winRate: 80,
        championshipCount: 1,
        rank: 80,
        power: 80,
        speed: 80,
        stamina: 80,
        charisma: 80,
        submissionSkill: 80,
        finisherRating: 80,
      },
    },
    {
      id: "three",
      displayName: "Three",
      metadata: {},
      attributes: {
        age: 31,
        height: 182,
        weight: 92,
        experience: 10,
        winRate: 82,
        championshipCount: 2,
        rank: 85,
        power: 90,
        speed: 85,
        stamina: 85,
        charisma: 80,
        submissionSkill: 80,
        finisherRating: 80,
      },
    },
    {
      id: "four",
      displayName: "Four",
      metadata: {},
      attributes: {
        age: 35,
        height: 170,
        weight: 85,
        experience: 8,
        winRate: 70,
        championshipCount: 0,
        rank: 70,
        power: 70,
        speed: 70,
        stamina: 70,
        charisma: 70,
        submissionSkill: 70,
        finisherRating: 70,
      },
    },
    ...WWE_ROSTER.slice(0, 4),
  ];

  let match = createMatchState({
    matchId: "match",
    region: "NA",
    players,
    cards: tieCards,
    random: () => 0,
  });

  match.ownership[players[0].id] = ["one", "three", "roman-reigns", "cody-rhodes"];
  match.ownership[players[1].id] = ["two", "four", "seth-rollins", "bianca-belair"];
  match.turnPlayerId = players[0].id;

  const tied = resolveRound(match, "age");
  assert.equal(tied.tiePot.length, 2);

  const resolved = resolveRound(tied, "power");
  assert.equal(resolved.tiePot.length, 0);
  assert.equal(resolved.ownership[players[0].id].length, 6);
});

test("match ends when one player owns all remaining cards", () => {
  const players = createPlayers();
  let match = createMatchState({
    matchId: "finale",
    region: "NA",
    players,
    cards: WWE_ROSTER.slice(0, 8),
    random: () => 0,
  });

  match.ownership[players[0].id] = ["roman-reigns"];
  match.ownership[players[1].id] = ["cody-rhodes"];
  match.turnPlayerId = players[0].id;

  match = resolveRound(match, "age");
  assert.equal(match.status, "completed");
  assert.equal(match.winnerId, players[0].id);
});

test("auto-select prefers the best weighted card stat", () => {
  const attribute = chooseAutoAttribute(
    WWE_ROSTER.find((card) => card.id === "roman-reigns"),
  );
  assert.equal(attribute, "finisherRating");
});

test("opponent live card stays hidden in public match state", () => {
  const players = createPlayers();
  const match = createMatchState({
    matchId: "hidden-card",
    region: "NA",
    players,
    cards: WWE_ROSTER.slice(0, 8),
    random: () => 0,
  });
  const { toPublicMatchState } = require("../src/game/engine");
  const publicState = toPublicMatchState(match, players[0].id);
  const opponent = publicState.players.find((player) => !player.isYou);

  assert.equal(opponent.activeCard.hidden, true);
  assert.equal(opponent.activeCard.attributes, null);
});
