import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import PlayerAvatar from './PlayerAvatar';
import PlayerToken from '../board/PlayerToken';
import { playerColors } from './colors';
import { GameProvider, useGame } from '../context/GameContext';

const Preview = () => {
  const { playerPositions, movePlayer } = useGame();
  const player = playerPositions[0];
  return <><PlayerAvatar player={player} /><PlayerToken player={player} location={String(player.position)} />
    <button onClick={() => movePlayer(player.id, 1)}>Move</button></>;
};

test.each(playerColors)('the lobby silhouette and board marker share color %s', color => {
  render(<><PlayerAvatar player={{ id: 1, displayName: 'Alice', color }} /><PlayerToken player={{ id: 1, displayName: 'Alice', color }} location="GO" /></>);
  expect(screen.getByRole('img', { name: 'Alice: player icon' })).toHaveStyle({ color });
  expect(screen.getByRole('img', { name: 'Alice: GO' })).toHaveStyle({ color: color });
});

test('profile updates preserve board positions and keep the same server-assigned color', () => {
  const profile = { userId: 'generated-id', displayName: 'Alice', color: '#ffeb3b', number: 1 };
  const view = render(<GameProvider profiles={[profile]}><Preview /></GameProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Move' }));
  view.rerender(<GameProvider profiles={[{ ...profile, displayName: 'Renamed' }]}><Preview /></GameProvider>);
  expect(screen.getByRole('img', { name: 'Renamed: 1' })).toHaveStyle({ color: '#ffeb3b' });
  expect(screen.getByRole('img', { name: 'Renamed: player icon' })).toHaveStyle({ color: '#ffeb3b' });
});
