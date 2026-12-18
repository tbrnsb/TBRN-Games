/** Only a QR link or a reconnect can bypass the visible room-code field. */
export function joinTarget(room: string, input: string, linked: boolean): string {
  if (linked) return room;
  const code = input.trim().toUpperCase();
  return /^[A-Z0-9]{5}$/.test(code) ? code : "";
}
