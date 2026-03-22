const {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_RULES,
  getAttributeRule,
  scoreAttributeValue,
} = require("../domain/attributes");

function shuffle(items, random = Math.random) {
  const copy = [...items];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }

  return copy;
}

function createDeck(cardPool, playerIds, random = Math.random) {
  if (playerIds.length !== 2) {
    throw new Error("The MVP engine supports exactly 2 players.");
  }

  if (cardPool.length < 8 || cardPool.length % 2 !== 0) {
    throw new Error("Card pool must contain an even number of at least 8 cards.");
  }

  const shuffled = shuffle(cardPool, random);
  const half = shuffled.length / 2;

  return {
    [playerIds[0]]: shuffled.slice(0, half).map((card) => card.id),
    [playerIds[1]]: shuffled.slice(half).map((card) => card.id),
  };
}

function getCurrentCard(matchState, playerId) {
  const cardId = matchState.ownership[playerId][0];
  return matchState.cardLookup[cardId] || null;
}

function getPublicCardView(card, { hideAttributes = false } = {}) {
  if (!card) {
    return null;
  }

  return {
    id: card.id,
    displayName: card.displayName,
    metadata: card.metadata,
    hidden: hideAttributes,
    attributes: hideAttributes ? null : card.attributes,
  };
}

function chooseAutoAttribute(card) {
  let bestAttribute = ATTRIBUTE_KEYS[0];
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const attributeKey of ATTRIBUTE_KEYS) {
    const score = scoreAttributeValue(attributeKey, card.attributes[attributeKey]);

    if (score > bestScore) {
      bestScore = score;
      bestAttribute = attributeKey;
    }
  }

  return bestAttribute;
}

function compareCards(cardA, cardB, attributeKey) {
  const rule = getAttributeRule(attributeKey);

  if (!rule) {
    throw new Error(`Unknown attribute "${attributeKey}"`);
  }

  const valueA = cardA.attributes[attributeKey];
  const valueB = cardB.attributes[attributeKey];

  if (valueA === valueB) {
    return { outcome: "tie", valueA, valueB, rule };
  }

  const firstWins =
    rule.direction === "higher" ? valueA > valueB : valueA < valueB;

  return {
    outcome: firstWins ? "first" : "second",
    valueA,
    valueB,
    rule,
  };
}

function createMatchState({ matchId, region, players, cards, random = Math.random }) {
  const cardLookup = Object.fromEntries(cards.map((card) => [card.id, card]));
  const ownership = createDeck(cards, players.map((player) => player.id), random);
  const startingPlayer = players[Math.floor(random() * players.length)].id;

  return {
    id: matchId,
    region,
    players: players.map((player) => ({
      id: player.id,
      name: player.name,
      region: player.region,
    })),
    cardLookup,
    ownership,
    turnPlayerId: startingPlayer,
    selectedAttribute: null,
    round: 1,
    status: "active",
    winnerId: null,
    tiePot: [],
    roundHistory: [],
    lastRoundResult: null,
    createdAt: Date.now(),
  };
}

function resolveRound(matchState, attributeKey) {
  if (matchState.status !== "active") {
    throw new Error("Match is not active.");
  }

  if (!ATTRIBUTE_RULES[attributeKey]) {
    throw new Error("Invalid attribute selection.");
  }

  const [firstPlayer, secondPlayer] = matchState.players;
  const firstCard = getCurrentCard(matchState, firstPlayer.id);
  const secondCard = getCurrentCard(matchState, secondPlayer.id);

  if (!firstCard || !secondCard) {
    throw new Error("Both players need an active card to resolve a round.");
  }

  const comparison = compareCards(firstCard, secondCard, attributeKey);
  const nextState = {
    ...matchState,
    ownership: {
      [firstPlayer.id]: [...matchState.ownership[firstPlayer.id]],
      [secondPlayer.id]: [...matchState.ownership[secondPlayer.id]],
    },
    tiePot: [...matchState.tiePot],
    roundHistory: [...matchState.roundHistory],
  };

  nextState.selectedAttribute = attributeKey;
  nextState.ownership[firstPlayer.id].shift();
  nextState.ownership[secondPlayer.id].shift();

  const contestedCards = [firstCard.id, secondCard.id];

  if (comparison.outcome === "tie") {
    nextState.tiePot.push(...contestedCards);
    nextState.lastRoundResult = {
      attributeKey,
      outcome: "tie",
      comparedCardIds: contestedCards,
      tiePotSize: nextState.tiePot.length,
      values: {
        [firstPlayer.id]: comparison.valueA,
        [secondPlayer.id]: comparison.valueB,
      },
      revealedCards: {
        [firstPlayer.id]: getPublicCardView(firstCard),
        [secondPlayer.id]: getPublicCardView(secondCard),
      },
    };
  } else {
    const roundWinnerId =
      comparison.outcome === "first" ? firstPlayer.id : secondPlayer.id;
    const roundLoserId =
      roundWinnerId === firstPlayer.id ? secondPlayer.id : firstPlayer.id;
    const claimedCards = [...contestedCards, ...nextState.tiePot];

    nextState.ownership[roundWinnerId].push(...claimedCards);
    nextState.tiePot = [];
    nextState.turnPlayerId = roundWinnerId;
    nextState.lastRoundResult = {
      attributeKey,
      outcome: "win",
      winnerId: roundWinnerId,
      loserId: roundLoserId,
      comparedCardIds: contestedCards,
      claimedCardIds: claimedCards,
      values: {
        [firstPlayer.id]: comparison.valueA,
        [secondPlayer.id]: comparison.valueB,
      },
      revealedCards: {
        [firstPlayer.id]: getPublicCardView(firstCard),
        [secondPlayer.id]: getPublicCardView(secondCard),
      },
    };
  }

  nextState.roundHistory.push(nextState.lastRoundResult);
  nextState.round += 1;

  const playersWithCards = nextState.players.filter(
    (player) => nextState.ownership[player.id].length > 0,
  );

  if (playersWithCards.length === 1) {
    nextState.status = "completed";
    nextState.winnerId = playersWithCards[0].id;
  }

  return nextState;
}

function toPublicMatchState(matchState, perspectivePlayerId) {
  return {
    id: matchState.id,
    region: matchState.region,
    status: matchState.status,
    round: matchState.round,
    turnPlayerId: matchState.turnPlayerId,
    winnerId: matchState.winnerId,
    selectedAttribute: matchState.selectedAttribute,
    tiePotCount: matchState.tiePot.length,
    availableAttributes: ATTRIBUTE_KEYS.map((attributeKey) => ({
      key: attributeKey,
      ...ATTRIBUTE_RULES[attributeKey],
    })),
    players: matchState.players.map((player) => ({
      ...player,
      cardCount: matchState.ownership[player.id].length,
      activeCard: getPublicCardView(getCurrentCard(matchState, player.id), {
        hideAttributes:
          matchState.status === "active" && player.id !== perspectivePlayerId,
      }),
      isYou: player.id === perspectivePlayerId,
    })),
    lastRoundResult: matchState.lastRoundResult,
  };
}

module.exports = {
  ATTRIBUTE_KEYS,
  chooseAutoAttribute,
  compareCards,
  createMatchState,
  resolveRound,
  shuffle,
  toPublicMatchState,
};
