import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import Game from '../Game';
import PlayerToken from './PlayerToken';
import SideTile from './SideTile';
import CornerTile from './CornerTile';
import { boardConfig } from './BoardConfig';

// Every icon retains an accessible player identity and location.
const players = [1, 2, 3, 4].map(id => ({ id, color: '#777777', isInJail: false }));
beforeEach(() => {
  global.ResizeObserver = class { observe() {} disconnect() {} };
});
const expectTokens = (scope, location) => {
  expect(within(scope).getAllByRole('img')).toHaveLength(4);
  for (const player of players) {
    const token = within(scope).getByRole('img', { name: `Player ${player.id}: ${location}` });
    expect(token.querySelector('svg path')).toHaveAttribute('d', 'M4 21v-3a8 8 0 0 1 16 0v3z');
    expect(token.querySelector('text')).toBeNull();
  }
};

test.each(['top', 'bottom', 'left', 'right'])('all four player icons render on a property with a %s banner', bannerFmt => {
  const tile = { name: 'Shared property', style: 'property-space', type: 'property', banner: true, bannerColor: '#955436', bannerFmt };
  render(<SideTile tile={tile} playersOnTile={players} />);
  const space = screen.getByRole('button', { name: 'View Shared property details' });
  expectTokens(space, 'Shared property');
  expect(space).toHaveAttribute('aria-description', expect.stringContaining('Player 4 (token 4)'));
});

test.each(boardConfig.filter(tile => tile.type === 'corner' && !tile.showJailBox).map(tile => [tile.name, tile]))('all four player icons render together on %s', (name, tile) => {
  const { container } = render(<CornerTile tile={tile} playersOnTile={players} />);
  expectTokens(container, name);
});

test.each([true, false])('four player icons render in the selected Jail corner region (isInJail=%s)', isInJail => {
  render(<CornerTile tile={boardConfig.find(tile => tile.showJailBox)} playersOnTile={players.map(player => ({ ...player, isInJail }))} />);
  const area = isInJail ? 'Jail' : 'Just Visiting';
  expectTokens(screen.getByRole('button', { name: `View ${area} details` }), area);
});

test('a named player keeps their accessible identity and meaningful location label', () => {
  render(<PlayerToken player={{ id: 2, name: 'Morgan', color: '#2196f3' }} location="GO" />);
  const token = screen.getByRole('img', { name: 'Morgan: GO' });
  expect(token.querySelector('svg path')).toBeInTheDocument();
});

test('legend matches board identities and follows movement and jail preview placement', () => {
  render(<Game />);
  const legend = screen.getByRole('list', { name: 'Player legend' });
  for (const player of players) {
    const entry = within(legend).getByRole('img', { name: `Player ${player.id}: Token ${player.id}` }).closest('li');
    expect(within(entry).getByRole('heading', { name: `Player ${player.id}` })).toBeInTheDocument();
    expect(within(entry).getByText(`Token ${player.id}`)).toBeInTheDocument();
    expect(within(entry).getByText('GO')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: `Player ${player.id}: GO` })).toHaveStyle({ color: within(entry).getByRole('img').style.color });
  }
  const playerOne = within(legend).getByRole('img', { name: 'Player 1: Token 1' }).closest('li');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Player 1 spaces to move' }), { target: { value: '1' } });
  userEvent.click(screen.getByRole('button', { name: 'Move Player 1 forward' }));
  expect(within(playerOne).getByText('Mediterranean Avenue')).toBeInTheDocument();
  expect(within(screen.getByRole('button', { name: 'View Mediterranean Avenue details' })).getByRole('img', { name: 'Player 1: Mediterranean Avenue' })).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Place Player 1 in Jail' }));
  userEvent.click(screen.getByRole('button', { name: 'Place Player 2 in Just Visiting' }));
  expect(within(playerOne).getByText('Jail')).toBeInTheDocument();
  expect(within(screen.getByRole('button', { name: 'View Jail details' })).getByRole('img', { name: 'Player 1: Jail' })).toBeInTheDocument();
  expect(within(screen.getByRole('button', { name: 'View Just Visiting details' })).getByRole('img', { name: 'Player 2: Just Visiting' })).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Reset Player 1 to GO' }));
  expect(within(playerOne).getByText('GO')).toBeInTheDocument();
});
