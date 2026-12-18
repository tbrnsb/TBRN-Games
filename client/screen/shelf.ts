import { GAME_CATALOG, gameAvailability } from "../../shared/game-catalog.ts";
import { coverUrl, favoritesKey, filterGames, pickGame, readFavorites, type LibraryGame } from "./library.ts";
import type { SettingsStorage } from "./settings.ts";

export interface GameManifestLite extends LibraryGame {
  name: string;
  displayName?: string;
  description: string;
}

export function gameName(game: GameManifestLite): string {
  return GAME_CATALOG[game.id]?.displayName ?? game.displayName ?? game.name;
}

/** Both host devices list shorter games first, even as players arrive. */
export async function fetchGames(): Promise<GameManifestLite[]> {
  const res = await fetch("/api/games");
  if (!res.ok) throw new Error("Game library unavailable");
  const { games } = await res.json() as { games: GameManifestLite[] };
  return games.sort((a, b) =>
    (GAME_CATALOG[a.id]?.minutes.standalone ?? Infinity) - (GAME_CATALOG[b.id]?.minutes.standalone ?? Infinity)
    || a.minPlayers - b.minPlayers);
}

function icon(name: string) {
  return `<svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#${name}"/></svg>`;
}

export function createShelf(storage: SettingsStorage | null, select: (g: GameManifestLite) => void, notify: (s: string) => void) {
  const picker = document.getElementById("gamePicker")!;
  const preview = document.querySelector<HTMLDialogElement>("#preview")!;
  const search = document.querySelector<HTMLInputElement>("#search")!;
  const kind = document.querySelector<HTMLSelectElement>("#kind")!;
  const tabs = document.querySelectorAll<HTMLButtonElement>("[data-mode]");
  const favorites = readFavorites(storage);
  let mode = "all";
  let games: GameManifestLite[] = [];
  let n = 0;
  let loaded = false;
  const visible = () => filterGames(games, { query: search.value, mode, kind: kind.value, favorites, n });

  function render(reset = false) {
    if (!loaded) return;
    const focused = document.activeElement;
    const list = visible();
    document.getElementById("gameCount")!.textContent = String(games.length);
    for (const tab of tabs) tab.setAttribute("aria-pressed", String(mode === tab.dataset.mode));
    const phone = picker.closest("#library") !== null;
    const eagerCount = phone ? 6 : matchMedia("(max-width: 480px)").matches ? 2 : 6;
    const tiles = list.map((game, index) => {
      const { id, minPlayers, maxPlayers } = game;
      const entry = GAME_CATALOG[id];
      const name = gameName(game);
      const wrapper = document.createElement("div");
      wrapper.className = "game";
      const tile = document.createElement("button");
      tile.className = "game-tile";
      tile.dataset.game = id;
      tile.setAttribute("aria-haspopup", "dialog");
      tile.innerHTML = `
        <span class="art"><img width="960" height="464" decoding="async" alt=""></span>
        <span class="name"></span>
        <span class="meta">
          <span>${icon("players")}${minPlayers}–${maxPlayers} players</span>
          ${entry ? `<span>${icon("clock")}${entry.minutes.standalone} min</span>` : ""}
          ${gameAvailability(game, n) ? "" : '<span class="ready">Ready</span>'}
        </span>`;
      tile.querySelector(".name")!.textContent = name;
      const cover = tile.querySelector("img")!;
      if (index >= eagerCount) cover.loading = "lazy";
      cover.sizes = phone ? "100px" : "(max-width: 480px) 94vw, (max-width: 760px) 46vw, (max-width: 1120px) 32vw, 23vw";
      cover.srcset = `/assets/covers/small/${encodeURIComponent(id)}.webp 600w, ${coverUrl(id)} 960w`;
      cover.src = coverUrl(id);
      tile.addEventListener("click", () => {
        select(game);
        // When a roster update replaces the opener, the browser cannot
        // restore its focus. Shuffle launches keep their own native target.
        preview.addEventListener("close", () => {
          if (tile.isConnected || preview.open) return;
          if (document.activeElement !== document.body && !preview.contains(document.activeElement)) return;
          const replacement = Array.from(picker.querySelectorAll("button")).find(b => b.dataset.game === id);
          (replacement ?? document.querySelector<HTMLButtonElement>('[data-mode][aria-pressed="true"]'))?.focus();
        }, { once: true });
      });
      const star = document.createElement("button");
      star.className = "favorite";
      star.innerHTML = icon("heart");
      star.dataset.favorite = id;
      star.setAttribute("aria-label", "Favorite " + name);
      star.setAttribute("aria-pressed", String(favorites.has(id)));
      star.addEventListener("click", () => {
        if (!favorites.delete(id)) favorites.add(id);
        star.setAttribute("aria-pressed", String(favorites.has(id)));
        try { storage?.setItem(favoritesKey, JSON.stringify([...favorites])); }
        catch { notify("Favorites will last until you close this tab."); }
        if (mode === "favorites") render();
      });
      wrapper.append(tile, star);
      return wrapper;
    });
    picker.replaceChildren(...tiles);
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.setAttribute("role", "status");
      const message = mode === "ready" && !n ? "Join with a phone to see playable games."
        : mode === "favorites" && !favorites.size ? "Tap the heart on a game to save it here."
        : "No games match these filters.";
      empty.innerHTML = `<p>${message}</p><button>Show all games</button>`;
      empty.querySelector("button")!.onclick = () => {
        search.value = kind.value = "";
        mode = "all";
        render(true);
        tabs[0].focus();
      };
      picker.append(empty);
    }
    if (reset) picker.scrollTop = 0;
    if (focused instanceof HTMLButtonElement && (focused.dataset.favorite || focused.dataset.game)) {
      const key = focused.dataset.game ? "game" : "favorite";
      const next = Array.from(picker.querySelectorAll("button")).find(btn => btn.dataset[key] === focused.dataset[key]);
      (next ?? picker.querySelector("button"))?.focus({ preventScroll: true });
    }
  }

  // Use physical tile positions so the keyboard follows the responsive grid.
  picker.addEventListener("keydown", event => {
    if (!(event.target instanceof HTMLButtonElement) || !event.target.dataset.game) return;
    const tiles = Array.from(picker.querySelectorAll<HTMLButtonElement>("[data-game]"));
    const i = tiles.indexOf(event.target);
    const nextRow = tiles.findIndex(tile => tile.getBoundingClientRect().top > tiles[0].getBoundingClientRect().top + 2);
    const columns = nextRow === -1 ? tiles.length : nextRow;
    const jumps: Record<string, number> = {
      ArrowUp: i - columns, ArrowDown: i + columns, ArrowLeft: i - 1,
      ArrowRight: i + 1, Home: 0, End: tiles.length - 1,
    };
    if (!Object.hasOwn(jumps, event.key)) return;
    event.preventDefault();
    tiles[jumps[event.key]]?.focus();
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]")) return;
    if (!search.getClientRects().length || preview.open || document.querySelector("dialog[open]:not(#library)")) return;
    event.preventDefault();
    search.focus();
    search.select();
  });
  for (const tab of tabs) tab.onclick = () => { mode = tab.dataset.mode!; render(true); };
  search.oninput = kind.onchange = () => render(true);
  document.getElementById("shuffle")!.onclick = () => {
    const game = pickGame(visible(), n);
    if (game) select(game);
    else notify(n ? "No playable games here. Try another filter." : "Join with a phone first so we can pick a game for your group.");
  };
  return {
    load(roster: GameManifestLite[]) {
      games = roster;
      loaded = true;
      const categories = new Set(games.map(g => GAME_CATALOG[g.id]?.kind).filter(Boolean));
      for (const k of [...categories].sort()) kind.add(new Option(k[0].toUpperCase() + k.slice(1), k));
      render();
    },
    updatePlayers(count: number) {
      if (n === count) return;
      n = count;
      render();
    },
  };
}
