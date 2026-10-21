import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import SideTile from '../board/SideTile';

const tile = {
  name: 'Boardwalk', type: 'property', style: 'property-space',
  price: 400, rent: [50, 200, 600, 1400, 1700, 2000], houseCost: 200,
  banner: true, bannerColor: '#0072BB', bannerFmt: 'left',
};

beforeEach(() => {
  global.ResizeObserver = class { observe() {} disconnect() {} };
});

test('keyboard focus exposes a portal card with the configured property details', () => {
  const { container } = render(<SideTile tile={tile} />);
  const trigger = screen.getByRole('button');
  fireEvent.focus(trigger);
  const card = screen.getByRole('tooltip');
  expect(container.contains(card)).toBe(false);
  expect(trigger).toHaveAttribute('aria-describedby', card.id);
  expect(card).toHaveTextContent('Boardwalk');
  expect(card).toHaveTextContent('$400');
  expect(card).toHaveTextContent('$2,000');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

test('tap opens and an outside press dismisses the card', () => {
  render(<SideTile tile={tile} />);
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('tooltip')).toBeInTheDocument();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

test('moving onto the card cancels dismissal, then leaving closes it', () => {
  jest.useFakeTimers();
  render(<SideTile tile={tile} />);
  const trigger = screen.getByRole('button');
  fireEvent.pointerEnter(trigger);
  fireEvent.pointerLeave(trigger);
  fireEvent.pointerEnter(screen.getByRole('tooltip'));
  act(() => jest.advanceTimersByTime(200));
  expect(screen.getByRole('tooltip')).toBeInTheDocument();
  fireEvent.pointerLeave(screen.getByRole('tooltip'));
  act(() => jest.advanceTimersByTime(200));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  jest.useRealTimers();
});

test('opening another tile replaces the first card', () => {
  render(<><SideTile tile={tile} /><SideTile tile={{ name: 'Chance', type: 'chance' }} /></>);
  fireEvent.focus(screen.getAllByRole('button')[0]);
  fireEvent.pointerEnter(screen.getAllByRole('button')[1]);
  expect(screen.getAllByRole('tooltip')).toHaveLength(1);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Draw a card from the Chance deck.');
});

test('clamps edge cards within the viewport and dismisses on resize', () => {
  render(<SideTile tile={tile} />);
  const trigger = screen.getByRole('button');
  const measured = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return this.getAttribute('role') === 'tooltip'
      ? { left: 0, top: 0, width: 280, height: 400 }
      : { left: 1000, top: 760, width: 50, height: 70 };
  });
  fireEvent.click(trigger);
  const card = screen.getByRole('tooltip');
  expect(parseFloat(card.style.left)).toBeLessThanOrEqual(window.innerWidth - 280 - 12);
  expect(parseFloat(card.style.top)).toBeLessThanOrEqual(window.innerHeight - 400 - 12);
  expect(parseFloat(card.style.left)).toBeGreaterThanOrEqual(12);
  measured.mockRestore();
  fireEvent.resize(window);
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});
