import fs from 'fs';
import path from 'path';
import { ownableSpaces } from './ownership';
import { boardConfig } from './BoardConfig';

const catalog = JSON.parse(fs.readFileSync(path.resolve(__dirname,
  '../../../server/src/main/resources/board/first-playable-v1.json'), 'utf8'));
const types = { property: 'STREET', railroad: 'RAILROAD', utility: 'UTILITY', tax: 'TAX', chance: 'CHANCE', 'community-chest': 'COMMUNITY_CHEST' };
const corners = { 0: 'GO', 10: 'JAIL', 20: 'FREE_PARKING', 30: 'GO_TO_JAIL' };
const groups = { '#955436': 'BROWN', '#A9E1F7': 'LIGHT_BLUE', '#D93A97': 'PINK', '#F8982D': 'ORANGE',
  '#ED1C24': 'RED', '#FFED20': 'YELLOW', '#00A652': 'GREEN', '#0072BB': 'DARK_BLUE' };

test('all displayed board facts match the server-owned rules catalog', () => {
  expect(boardConfig).toHaveLength(40); expect(catalog.spaces).toHaveLength(boardConfig.length);
  boardConfig.forEach((tile, index) => {
    const rules = catalog.spaces[index];
    expect(rules.index).toBe(index); expect(rules.name).toBe(tile.name);
    expect(rules.type).toBe(tile.type === 'corner' ? corners[index] : types[tile.type]);
    if (['property', 'railroad', 'utility'].includes(tile.type)) expect(rules.purchasePrice).toBe(tile.price);
    if (tile.type === 'property') { expect(rules.baseRent).toBe(tile.rent[0]); expect(rules.colorGroup).toBe(groups[tile.bannerColor]); }
    if (tile.type === 'tax') expect(rules.taxAmount).toBe(tile.price);
  });
});

test('ownership labels preserve every canonical ownable space ID and board index', () => {
  const ownable = catalog.spaces.filter(space => space.purchasePrice != null);
  expect(Object.keys(ownableSpaces)).toHaveLength(ownable.length);
  for (const space of ownable) {
    expect(ownableSpaces[space.id]).toMatchObject({ name: space.name, index: space.index, price: space.purchasePrice });
  }
});
