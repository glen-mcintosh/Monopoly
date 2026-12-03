import React from 'react';
import { Routes, Route } from 'react-router-dom';
import './css/App.css';
import Lobby from './lobby/Lobby';
import Game from './Game';

function App() {
  return (
    <div className="App">
      <Routes>
        <Route path="/" element={<Lobby />} />
        <Route path="/game" element={<Lobby />} />
        <Route path="/board" element={<Game/>} />
      </Routes>
    </div>
  );
}

export default App;
