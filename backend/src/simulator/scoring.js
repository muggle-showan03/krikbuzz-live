// Converts legal balls into cricket over notation (e.g., 17 -> "2.5")
export function formatOvers(legalBalls) {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

// Calculates Current Run Rate, avoiding division by zero before the first legal ball
export function calculateCRR(runs, legalBalls) {
  if (legalBalls === 0) return 0;
  const oversDecimal = legalBalls / 6;
  return Number((runs / oversDecimal).toFixed(2));
}

// Generates a realistic cricket delivery with weighted probabilities
export function generateRandomDelivery() {
  const roll = Math.random();

  if (roll < 0.30) return { runs: 0, wicket: false, legal: true, extraType: null };      // Dot ball (30%)
  if (roll < 0.62) return { runs: 1, wicket: false, legal: true, extraType: null };      // Single (32%)
  if (roll < 0.74) return { runs: 2, wicket: false, legal: true, extraType: null };      // Double (12%)
  if (roll < 0.85) return { runs: 4, wicket: false, legal: true, extraType: null };      // Four (11%)
  if (roll < 0.91) return { runs: 6, wicket: false, legal: true, extraType: null };      // Six (6%)
  if (roll < 0.95) return { runs: 0, wicket: true, legal: true, extraType: null };       // Wicket (4%)
  if (roll < 0.98) return { runs: 1, wicket: false, legal: false, extraType: 'wide' };   // Wide (3%)
  return { runs: 1, wicket: false, legal: false, extraType: 'no-ball' };                 // No-ball (2%)
}
