import { GAME_CATALOG, gameAvailability } from "../../shared/game-catalog.ts";
import type { Player } from "../../shared/types.ts";
import type { SettingsStorage } from "./settings.ts";

export interface LibraryGame {
  id: string;
  minPlayers: number;
  maxPlayers: number;
}
export interface Filters {
  n: number;
  query: string;
  kind: string;
  mode: string;
  favorites: Set<string>;
}

export const favoritesKey = "tbrn_favorites";
export function readFavorites(storage: Pick<SettingsStorage, "getItem"> | null): Set<string> {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(favoritesKey) ?? "[]");
    if (Array.isArray(raw)) return new Set(raw.filter(id => typeof id === "string"));
  } catch { /* Storage is optional on the host. */ }
  return new Set();
}

export function filterGames<T extends LibraryGame>(games: T[], filters: Filters): T[] {
  const { query, kind, mode, favorites, n } = filters;
  const needle = query.trim().toLowerCase();
  return games.filter(game => {
    const entry = GAME_CATALOG[game.id];
    return (!kind || entry?.kind === kind)
      && (mode !== "ready" || !gameAvailability(game, n))
      && (mode !== "favorites" || favorites.has(game.id))
      && (entry?.displayName ?? game.id).toLowerCase().includes(needle);
  });
}

export function pickGame<T extends LibraryGame>(games: T[], n: number, random = Math.random): T | undefined {
  const available = games.filter(game => !gameAvailability(game, n));
  return available[Math.floor(random() * available.length)];
}

export function participantCount(players: Pick<Player, "connected" | "spectator" | "presence">[]): number {
  return players.filter(p => p.connected && !p.spectator && (p.presence ?? "active") === "active").length;
}

export function coverUrl(id: string): string {
  return "/assets/covers/" + encodeURIComponent(id) + ".webp";
}

/** Preserve the selected cover across row-count changes and clamp after filtering. */
export function shelfPage(total: number, size: number, anchor: number) {
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.max(0, Math.min(pages - 1, Math.floor(anchor / size)));
  const start = page * size;
  return { page, pages, start, end: Math.min(start + size, total) };
}
