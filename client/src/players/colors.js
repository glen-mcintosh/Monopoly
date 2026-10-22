export const playerColors = ['#f44336', '#2196f3', '#4caf50', '#ffeb3b'];
export const playerColor = player => playerColors.includes(player.color) ? player.color : playerColors[((player.number || player.id || 1) - 1) % playerColors.length];
