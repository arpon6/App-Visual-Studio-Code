export interface ActaPlayerName {
  nombre: string;
}

export const normalizeActaName = (name: string) => name
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export const findActaPlayerLine = <T extends ActaPlayerName>(
  lines: readonly T[] | undefined,
  player: ActaPlayerName,
): T | undefined => {
  const playerName = normalizeActaName(player.nombre);
  return lines?.find((line) => normalizeActaName(line.nombre) === playerName);
};
