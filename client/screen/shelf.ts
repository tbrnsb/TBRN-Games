import { GAME_CATALOG, gameAvailability } from "../../shared/game-catalog.ts";
import { coverUrl, shelfPage, favoritesKey, filterGames, pickGame, readFavorites, type LibraryGame } from "./library.ts";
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

  // The TV uses whole rows. The remote keeps its continuous vertical list.
  const pager = document.getElementById("pages");
  const prev = document.querySelector<HTMLButtonElement>("#previousPage");
  const next = document.querySelector<HTMLButtonElement>("#nextPage");
  let anchor = 0;
  let size = 22;
  let columns = 1;
  let previewOpener: HTMLButtonElement | null = null;
  preview.addEventListener("close", () => {
    if (preview.open) return;
    const opener = previewOpener;
    previewOpener = null;
    if (!opener || opener.isConnected) return;
    if (document.activeElement !== document.body && !preview.contains(document.activeElement)) return;
    const replacement = Array.from(picker.querySelectorAll("button")).find(b => b.dataset.game === opener.dataset.game);
    (replacement ?? document.querySelector<HTMLButtonElement>('[data-mode][aria-pressed="true"]'))?.focus();
  });
  function measure() {
    if (!pager || !picker.getClientRects().length) return;
    const style = getComputedStyle(picker);
    columns = Number(style.getPropertyValue("--columns")) || 1;
    const capacity = columns * (Number(style.getPropertyValue("--rows")) || 1);
    if (capacity === size) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && picker.contains(focused)) {
      const id = focused.dataset.game ?? focused.dataset.favorite;
      anchor = Math.max(0, visible().findIndex(game => game.id === id));
    }
    size = capacity;
    render();
  }
  if (pager && prev && next) {
    prev.onclick = () => { anchor -= size; render(); };
    next.onclick = () => { anchor += size; render(); };
    new ResizeObserver(measure).observe(picker);
    window.addEventListener("resize", measure);
    measure();
  }

  function render(reset = false) {
    if (!loaded) return;
    const focused = document.activeElement;
    const list = visible();

    for (const tab of tabs) tab.setAttribute("aria-pressed", String(mode === tab.dataset.mode));
    const phone = !pager;
    // Keep the opener on the page while the preview holds keyboard focus.
    const openerIndex = pager && previewOpener ? list.findIndex(game => game.id === previewOpener?.dataset.game) : -1;
    const pageAnchor = openerIndex >= 0 ? openerIndex : anchor;
    const { page, pages, start, end } = shelfPage(list.length, phone ? Math.max(1, list.length) : size, reset ? 0 : pageAnchor);
    anchor = start;
    if (pager && prev && next) {
      pager.hidden = pages <= 1;
      prev.disabled = page === 0;
      next.disabled = page === pages - 1;
      document.getElementById("pageStatus")!.textContent = `Page ${page + 1} of ${pages}`;
      if (focused === next && next.disabled && pages > 1) prev.focus({ preventScroll: true });
      if (focused === prev && prev.disabled && pages > 1) next.focus({ preventScroll: true });
    }
    const tiles = list.slice(start, end).map((game, index) => {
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
      if (phone && index >= 6) cover.loading = "lazy";
      cover.sizes = phone ? "100px" : "(max-width: 700px) 46vw, (max-width: 1099px) 31vw, 23vw";
      cover.srcset = `/assets/covers/small/${encodeURIComponent(id)}.webp 600w, ${coverUrl(id)} 960w`;
      cover.src = coverUrl(id);
      tile.addEventListener("click", () => {
        select(game);
        previewOpener = tile;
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
    const i = anchor + tiles.indexOf(event.target);
    const total = visible().length;
    const jumps: Record<string, number> = {
      ArrowUp: i - columns, ArrowDown: i + columns, ArrowLeft: i - 1,
      ArrowRight: i + 1, Home: 0, End: total - 1,
    };
    if (pager) {
      jumps.PageDown = Math.min(total - 1, i + size);
      jumps.PageUp = Math.max(0, i - size);
    }
    if (!Object.hasOwn(jumps, event.key)) return;
    event.preventDefault();
    const target = jumps[event.key];
    if (target < 0 || target >= total) return;
    if (pager && (target < anchor || target >= anchor + size)) {
      anchor = target;
      render();
    }
    picker.querySelectorAll<HTMLButtonElement>("[data-game]")[target - anchor]?.focus();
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
    if (game) {
      previewOpener = null;
      select(game);
    } else notify(n ? "No playable games here. Try another filter." : "Join with a phone first so we can pick a game for your group.");
  };
  return {
    load(roster: GameManifestLite[]) {
      games = roster;
      const count = document.getElementById("gameCount")!;
      count.textContent = String(games.length);
      if (count.dataset.moment) {
        // Mount after the actual catalog total arrives. The loader leaves
        // the real count in place on phones and under reduced motion.
        void import("../assets/moments/moments.js").then(async ({ ready }) => {
          await ready;
          const reduced = matchMedia("(prefers-reduced-motion: reduce)");
          // Release the temporary rolling strips after their last turn so the
          // settled text is selectable, searchable and readable on its own.
          const stop = () => {
            reduced.removeEventListener("change", stop);
            count.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
            count.textContent = String(games.length);
            count.removeAttribute("aria-label");
          };
          if (reduced.matches) stop();
          else {
            reduced.addEventListener("change", stop, { once: true });
            window.setTimeout(stop, 850);
          }
        }).catch(() => { count.textContent = String(games.length); });
      }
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
