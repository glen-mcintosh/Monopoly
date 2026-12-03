import React, { useId, useState } from 'react';
import { useGame } from '../context/GameContext';
import { boardConfig } from '../board/BoardConfig';
import PlayerToken, { playerName } from '../board/PlayerToken';
import '../css/BoardPreviewPanel.css';
import ServerDiceTest from './ServerDiceTest';

const PlayerControls = ({ player, movePlayer, resetPlayer, setPlayerJailPreview }) => {
  const name = playerName(player);
  const controlName = player.userId ? `${name} (Player ${player.id})` : name;
  const inputId = useId();
  const [spaces, setSpaces] = useState('1');
  const steps = Number(spaces);
  const isValid = spaces.trim() !== '' && Number.isSafeInteger(steps) && steps > 0
    && Number.isSafeInteger(steps + player.position);

  const handleMove = event => {
    event.preventDefault();
    if (isValid) movePlayer(player.id, steps);
  };

  return (
    <section className="preview-player" aria-label={`${controlName} preview controls`}>
      <div className="preview-player-heading">
        <h3><PlayerToken player={player} decorative />{name}</h3>
        <button type="button" className="preview-reset" onClick={() => resetPlayer(player.id)}
          aria-label={`Reset ${controlName} to GO`}>Reset to GO</button>
      </div>
      <p className="preview-position" role="status" aria-label={`${controlName} current space`}>
        {player.isInJail ? 'Jail' : boardConfig[player.position].name}
      </p>
      <form className="preview-move-form" onSubmit={handleMove}>
        <label htmlFor={inputId}>Spaces to move</label>
        <div className="preview-player-actions">
          <input id={inputId} type="number" min="1" step="1" required inputMode="numeric"
            value={spaces} onChange={event => setSpaces(event.target.value)}
            aria-label={`${controlName} spaces to move`} aria-describedby={`${inputId}-hint`} />
          <button type="submit" disabled={!isValid} aria-label={`Move ${controlName} forward`}>Move</button>
        </div>
        <p id={`${inputId}-hint`} className="preview-move-hint">Forward by a positive whole number.</p>
      </form>
      <div className="preview-jail-actions" role="group" aria-label={`${controlName} jail preview placement`}>
        <span>Corner preview</span>
        <div className="preview-player-actions">
          <button type="button" onClick={() => setPlayerJailPreview(player.id, true)}
            aria-label={`Place ${controlName} in Jail`}>In Jail</button>
          <button type="button" onClick={() => setPlayerJailPreview(player.id, false)}
            aria-label={`Place ${controlName} in Just Visiting`}>Just Visiting</button>
        </div>
      </div>
    </section>
  );
};

const BoardPreviewPanel = () => {
  const { playerPositions, movePlayer, resetPlayer, setPlayerJailPreview } = useGame();

  return (
    <aside className="board-preview-panel" aria-labelledby="board-preview-title">
      <header className="board-preview-header">
        <h2 id="board-preview-title">Board Preview</h2>
        <p>Move tokens freely to inspect the board.</p>
      </header>
      <div className="preview-player-list">
        {playerPositions.map(player => (
          <PlayerControls key={player.userId || player.id} player={player} movePlayer={movePlayer} resetPlayer={resetPlayer} setPlayerJailPreview={setPlayerJailPreview} />
        ))}
      </div>
      <ServerDiceTest />
    </aside>
  );
};

export default BoardPreviewPanel;
