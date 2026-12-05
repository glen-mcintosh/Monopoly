import React from 'react';
import { boardConfig } from '../board/BoardConfig';

const money = value => `$${value.toLocaleString('en-US')}`;
const explanations = {
  PURCHASE_PENDING: 'Choose Buy or Pass in the turn controls before ending this turn.',
  PURCHASED: 'Property purchased. Ownership and cash are confirmed by the server.',
  PASSED: 'Purchase passed. The property remains unowned; no auction is held.',
  PROPERTY_OWNED: 'This property already has an owner. No repurchase is offered. Rent is not implemented yet.',
  NEUTRAL: 'No payment or decision is required on this space.',
  TAX_PAID: 'The fixed tax was paid to the bank.',
  PAYMENT_PENDING: 'There is not enough cash to pay this mandatory tax. The turn is paused; debt settlement arrives in the insolvency follow-up.',
  CARDS_DEFERRED: 'Chance and Community Chest card effects are not implemented yet. No card is drawn; this turn can continue.',
  PURCHASES_DEFERRED: 'Property purchases and rent are not implemented yet. This landing has no property effect; this turn can continue.',
  JAIL_DEFERRED: 'Go To Jail transfers and Jail release are not implemented yet. This landing currently has no effect; this turn can continue.',
};
export default function LandingResult({ game }) {
  if (game.rulesetId !== 'FIRST_PLAYABLE_V1') return null;
  const landing = game.lastLanding;
  const player = game.players.find(candidate => candidate.userId === landing?.userId);
  return <section className="landing-result" aria-labelledby="landing-result-title">
    <h2 id="landing-result-title">Landing result</h2>
    {landing ? <div role="status" aria-label="Landing result">
      <p>{player?.displayName || 'Player'} · Seat {player?.number} · Turn {landing.turnNumber}</p>
      <p><strong>{boardConfig[landing.spaceIndex]?.name || landing.spaceId}</strong></p>
      <p>{explanations[landing.kind] || 'Waiting for server resolution.'}</p>
      {landing.salaryAwarded > 0 && <p>GO salary: +{money(landing.salaryAwarded)}</p>}
      {landing.taxPaid > 0 && <p>Tax paid: −{money(landing.taxPaid)}</p>}
      <p>Cash after landing: {money(landing.balanceAfter)}</p>
      {game.pendingObligation && <p>Amount owed to bank: {money(game.pendingObligation.amount)}. End Turn is unavailable.</p>}
    </div> : <p>Roll to resolve your first landing.</p>}
    <details><summary>First playable rules</summary>
      <p>One roll per turn, including doubles. GO salary and fixed taxes apply automatically. Free Parking and Just Visiting have no effect.</p>
      <p>Rent, card effects, Jail transfers/release and insolvency settlement are upcoming tickets. Unowned properties offer Buy or Pass. No auctions, buildings, mortgages or trading are active.</p>
    </details>
  </section>;
}
