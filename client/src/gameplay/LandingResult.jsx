import React from 'react';
import { boardConfig } from '../board/BoardConfig';

const money = value => `$${value.toLocaleString('en-US')}`;
const explanations = {
  SENT_TO_JAIL: 'Sent directly to Jail. No GO salary is awarded for this transfer. End your turn; the release fee is resolved on your next turn.',
  RENT_PAID: 'Rent was paid automatically to the property owner.',
  RENT_PENDING: 'There is not enough cash to pay this rent. The full payment remains pending; debt settlement arrives in the insolvency follow-up.',
  PURCHASE_PENDING: 'Choose Buy or Pass in the turn controls before ending this turn.',
  PURCHASED: 'Property purchased. Ownership and cash are confirmed by the server.',
  PASSED: 'Purchase passed. The property remains unowned; no auction is held.',
  PROPERTY_OWNED: 'The landing player owns this property. No rent or repurchase is due.',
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
  const rent = game.lastRent;
  const creditor = game.players.find(candidate => candidate.userId === rent?.creditorUserId);
  const debtCreditor = game.players.find(candidate => candidate.userId === game.pendingObligation?.creditorUserId);
  const owedTo = game.pendingObligation?.creditorType === 'PLAYER'
    ? `${debtCreditor?.displayName || 'Property owner'} · Seat ${debtCreditor?.number}` : 'bank';
  const rentRule = rent?.quote.rule === 'STREET_SET' ? `Complete color group: ${rent.quote.multiplier}× base rent`
    : rent?.quote.rule === 'STREET_BASE' ? 'Unimproved street base rent'
    : rent?.quote.rule === 'RAILROAD' ? `${rent.quote.ownedCount} railroad${rent.quote.ownedCount === 1 ? '' : 's'} owned`
    : rent?.quote.rule === 'UTILITY' ? `${rent.quote.ownedCount} utilit${rent.quote.ownedCount === 1 ? 'y' : 'ies'} owned: accepted dice ${rent.quote.diceTotal} × ${rent.quote.multiplier}` : '';
  return <section className="landing-result" aria-labelledby="landing-result-title">
    <h2 id="landing-result-title">Landing result</h2>
    {landing ? <div role="status" aria-label="Landing result">
      <p>{player?.displayName || 'Player'} · Seat {player?.number} · Turn {landing.turnNumber}</p>
      <p><strong>{boardConfig[landing.spaceIndex]?.name || landing.spaceId}</strong></p>
      <p>{explanations[landing.kind] || 'Waiting for server resolution.'}</p>
      {landing.salaryAwarded > 0 && <p>GO salary: +{money(landing.salaryAwarded)}</p>}
      {landing.taxPaid > 0 && <p>Tax paid: −{money(landing.taxPaid)}</p>}
      {rent && <div aria-label="Rent payment">
        <p>{player?.displayName || 'Player'} · Seat {player?.number} → {creditor?.displayName || 'Property owner'} · Seat {creditor?.number}</p>
        <p>{rentRule}</p><p>Rent {rent.paid > 0 ? 'paid' : 'due'}: {money(rent.quote.amount)}</p>
        <p>Owner cash after landing: {money(rent.creditorBalanceAfter)}</p>
      </div>}
      <p>Cash after landing: {money(landing.balanceAfter)}</p>
      {game.pendingObligation && game.pendingObligation.reason !== 'JAIL_RELEASE' && <p>Amount owed to {owedTo}: {money(game.pendingObligation.amount)}. End Turn is unavailable.</p>}
    </div> : <p>Roll to resolve your first landing.</p>}
    <details><summary>First playable rules</summary>
      <p>One roll per turn, including doubles. GO salary and fixed taxes apply automatically. Free Parking and Just Visiting have no effect.</p>
      <p>Card effects and insolvency settlement are upcoming tickets. Go To Jail sends you directly to Jail; a fixed release fee is applied on your next connected active turn. Unowned properties offer Buy or Pass. Owned opponent properties charge unimproved rent, with complete color groups, railroad counts and accepted utility dice applied automatically. No auctions, buildings, mortgages or trading are active.</p>
    </details>
  </section>;
}
