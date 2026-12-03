import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import CornerTile from './CornerTile';
import GameBoard from './GameBoard';
import { boardConfig } from './BoardConfig';
import { GameProvider } from '../context/GameContext';
import BoardPreviewPanel from '../preview/BoardPreviewPanel';

const corner = boardConfig.find(tile => tile.showJailBox);
const jail = () => screen.getByRole('button', { name: 'View Jail details' });
const visiting = () => screen.getByRole('button', { name: 'View Just Visiting details' });
const players = Array.from({ length: 4 }, (_, index) => ({ id: index + 1, color: '#123456', isInJail: index < 2 }));
const setupPreview = () => render(<GameProvider><BoardPreviewPanel /><GameBoard /></GameProvider>);
const place = (id, area) => userEvent.click(screen.getByRole('button', { name: `Place Player ${id} in ${area}` }));
const move = (id, spaces) => {
  fireEvent.change(screen.getByRole('spinbutton', { name: `Player ${id} spaces to move` }), { target: { value: String(spaces) } });
  userEvent.click(screen.getByRole('button', { name: `Move Player ${id} forward` }));
};

beforeEach(() => {
  global.ResizeObserver = class { observe() {} disconnect() {} };
});

test('splits mixed occupancy between distinct Jail and Just Visiting regions', () => {
  render(<CornerTile tile={corner} playersOnTile={players} />);
  expect(within(jail()).getAllByRole('img')).toHaveLength(2);
  expect(within(visiting()).getAllByRole('img')).toHaveLength(2);
  expect(within(jail()).getByRole('img', { name: 'Player 1: Jail' })).toBeInTheDocument();
  expect(within(visiting()).getByRole('img', { name: 'Player 4: Just Visiting' })).toBeInTheDocument();
});

test.each([true, false])('supports all four players in one corner region (isInJail=%s)', isInJail => {
  render(<CornerTile tile={corner} playersOnTile={players.map(player => ({ ...player, isInJail }))} />);
  expect(within(isInJail ? jail() : visiting()).getAllByRole('img')).toHaveLength(4);
  expect(within(isInJail ? visiting() : jail()).queryByRole('img')).not.toBeInTheDocument();
});

test('inspects Jail and Just Visiting independently with pointer and keyboard', () => {
  render(<CornerTile tile={corner} />);
  fireEvent.pointerEnter(jail());
  expect(within(screen.getByRole('tooltip')).getByRole('heading', { name: 'Jail' })).toBeInTheDocument();
  fireEvent.focus(visiting());
  expect(screen.getAllByRole('tooltip')).toHaveLength(1);
  expect(within(screen.getByRole('tooltip')).getByRole('heading', { name: 'Just Visiting' })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  userEvent.click(jail());
  expect(within(screen.getByRole('tooltip')).getByRole('heading', { name: 'Jail' })).toBeInTheDocument();
});

test('preview placement switches region independently for each player', () => {
  setupPreview();
  place(1, 'Jail');
  place(2, 'Just Visiting');
  expect(within(jail()).getByRole('img', { name: 'Player 1: Jail' })).toBeInTheDocument();
  expect(within(visiting()).getByRole('img', { name: 'Player 2: Just Visiting' })).toBeInTheDocument();
  expect(screen.getByRole('status', { name: 'Player 3 current space' })).toHaveTextContent(/^GO$/);
  place(1, 'Just Visiting');
  expect(within(jail()).queryByRole('img')).not.toBeInTheDocument();
  expect(within(visiting()).getAllByRole('img')).toHaveLength(2);
  expect(screen.getByRole('status', { name: 'Player 1 current space' })).toHaveTextContent('Just Visiting');
});

test('normal movement and reset clear jail preview state; ordinary corner landings are visitors', () => {
  setupPreview();
  move(1, 10);
  expect(within(visiting()).getByRole('img', { name: 'Player 1: Just Visiting' })).toBeInTheDocument();
  place(1, 'Jail');
  move(1, 40);
  expect(within(jail()).queryByRole('img')).not.toBeInTheDocument();
  expect(within(visiting()).getByRole('img', { name: 'Player 1: Just Visiting' })).toBeInTheDocument();
  place(1, 'Jail');
  userEvent.click(screen.getByRole('button', { name: 'Reset Player 1 to GO' }));
  expect(screen.getByRole('status', { name: 'Player 1 current space' })).toHaveTextContent(/^GO$/);
  move(1, 10);
  expect(within(visiting()).getByRole('img', { name: 'Player 1: Just Visiting' })).toBeInTheDocument();
  move(1, 1);
  expect(screen.getByRole('status', { name: 'Player 1 current space' })).toHaveTextContent('St. Charles Place');
});
