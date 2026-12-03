import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import BoardPreviewPanel from './BoardPreviewPanel';
import { GameProvider } from '../context/GameContext';

const setup = () => render(<GameProvider><BoardPreviewPanel /></GameProvider>);
const currentSpace = player => screen.getByRole('status', { name: `Player ${player} current space` });
const countInput = player => screen.getByRole('spinbutton', { name: `Player ${player} spaces to move` });
const moveButton = player => screen.getByRole('button', { name: `Move Player ${player} forward` });
const move = (player, spaces) => {
  fireEvent.change(countInput(player), { target: { value: String(spaces) } });
  userEvent.click(moveButton(player));
};

test('shows accessible exact movement controls for each sample player at GO', () => {
  setup();
  for (let id = 1; id <= 4; id++) {
    const group = screen.getByRole('region', { name: `Player ${id} preview controls` });
    expect(within(group).getAllByRole('button')).toHaveLength(4);
    expect(countInput(id)).toHaveValue(1);
    expect(currentSpace(id)).toHaveTextContent(/^GO$/);
  }
});

test('uses independent move amounts and resets only the selected player', () => {
  setup();
  move(1, 6);
  move(2, 1);
  expect(currentSpace(1)).toHaveTextContent('Oriental Avenue');
  expect(currentSpace(2)).toHaveTextContent('Mediterranean Avenue');
  expect(countInput(1)).toHaveValue(6);
  expect(countInput(2)).toHaveValue(1);
  userEvent.click(screen.getByRole('button', { name: 'Reset Player 1 to GO' }));
  expect(currentSpace(1)).toHaveTextContent(/^GO$/);
  expect(currentSpace(2)).toHaveTextContent('Mediterranean Avenue');
  expect(currentSpace(3)).toHaveTextContent(/^GO$/);
});

test('supports keyboard editing, movement, and reset', () => {
  setup();
  userEvent.tab();
  expect(screen.getByRole('button', { name: 'Reset Player 1 to GO' })).toHaveFocus();
  userEvent.tab();
  expect(countInput(1)).toHaveFocus();
  userEvent.clear(countInput(1));
  userEvent.keyboard('6');
  userEvent.tab();
  expect(moveButton(1)).toHaveFocus();
  userEvent.keyboard('{Enter}');
  expect(currentSpace(1)).toHaveTextContent('Oriental Avenue');
  userEvent.tab({ shift: true });
  userEvent.tab({ shift: true });
  userEvent.keyboard(' ');
  expect(currentSpace(1)).toHaveTextContent(/^GO$/);
});

test('can land exactly on Go to Jail for future tile behavior testing', () => {
  setup();
  move(1, 30);
  expect(currentSpace(1)).toHaveTextContent('Go to Jail');
  expect(currentSpace(2)).toHaveTextContent(/^GO$/);
});

test('wraps exact movement past GO, including complete laps', () => {
  setup();
  move(1, 42);
  expect(currentSpace(1)).toHaveTextContent('Community Chest');
  move(1, 40);
  expect(currentSpace(1)).toHaveTextContent('Community Chest');
  userEvent.click(screen.getByRole('button', { name: 'Reset Player 1 to GO' }));
  expect(currentSpace(1)).toHaveTextContent(/^GO$/);
});

test.each(['', '0', '-1', '1.5', '1e20'])('rejects invalid movement amount %p', value => {
  setup();
  fireEvent.change(countInput(1), { target: { value } });
  expect(moveButton(1)).toBeDisabled();
  fireEvent.submit(countInput(1).closest('form'));
  expect(currentSpace(1)).toHaveTextContent(/^GO$/);
});

test('a new player in a reused seat starts with fresh movement controls', () => {
  const profile = { userId: 'first', number: 1, displayName: 'Alice', color: '#f44336' };
  const view = render(<GameProvider profiles={[profile]}><BoardPreviewPanel /></GameProvider>);
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '30' } });
  view.rerender(<GameProvider profiles={[{ ...profile, userId: 'second', displayName: 'Bob' }]}><BoardPreviewPanel /></GameProvider>);
  expect(screen.getByRole('spinbutton')).toHaveValue(1);
  expect(screen.getByRole('status')).toHaveTextContent('GO');
});
