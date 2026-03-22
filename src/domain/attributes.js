const ATTRIBUTE_RULES = {
  age: { label: "Age", direction: "lower", category: "profile" },
  height: { label: "Height", direction: "higher", category: "profile" },
  weight: { label: "Weight", direction: "higher", category: "profile" },
  experience: { label: "Experience", direction: "higher", category: "profile" },
  winRate: { label: "Win Rate", direction: "higher", category: "performance" },
  championshipCount: {
    label: "Championships",
    direction: "higher",
    category: "performance",
  },
  rank: { label: "Rank", direction: "lower", category: "performance" },
  power: { label: "Power", direction: "higher", category: "skill" },
  speed: { label: "Speed", direction: "higher", category: "skill" },
  stamina: { label: "Stamina", direction: "higher", category: "skill" },
  charisma: { label: "Charisma", direction: "higher", category: "skill" },
  submissionSkill: {
    label: "Submission",
    direction: "higher",
    category: "skill",
  },
  finisherRating: {
    label: "Finisher",
    direction: "higher",
    category: "skill",
  },
};

const ATTRIBUTE_KEYS = Object.keys(ATTRIBUTE_RULES);

function getAttributeRule(attributeKey) {
  return ATTRIBUTE_RULES[attributeKey];
}

function scoreAttributeValue(attributeKey, value) {
  const rule = getAttributeRule(attributeKey);

  if (!rule) {
    throw new Error(`Unknown attribute: ${attributeKey}`);
  }

  return rule.direction === "lower" ? -value : value;
}

module.exports = {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_RULES,
  getAttributeRule,
  scoreAttributeValue,
};
