import { GAME_CATALOG, gameAvailability } from "../../shared/game-catalog.ts";
import { coverUrl } from "../screen/library.ts";
import { createShelf, gameName, type GameManifestLite } from "../screen/shelf.ts";

interface Host {
  roomId: string;
  token: string;
}

/** The first phone can browse the same catalog as the TV between games. */
export function createRemote(getGames: () => Promise<GameManifestLite[]>) {
  const open = document.querySelector<HTMLButtonElement>("#openLibrary")!;
  const library = document.querySelector<HTMLDialogElement>("#library")!;
  const preview = document.querySelector<HTMLDialogElement>("#preview")!;
  const note = document.getElementById("libraryNote")!;
  const retry = document.querySelector<HTMLButtonElement>("#retryLibrary")!;
  const shuffle = document.querySelector<HTMLButtonElement>("#shuffle")!;
  const fast = document.querySelector<HTMLInputElement>("#fastQuiz")!;
  const launch = document.querySelector<HTMLButtonElement>("#launchGame")!;
  const error = document.getElementById("startError")!;
  let host: Host | null = null;
  let count = 0;
  let selected: GameManifestLite | null = null;
  let shelf: ReturnType<typeof createShelf> | undefined;
  let loading = false;
  let pending = false;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  function notify(message: string) {
    note.textContent = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { note.textContent = ""; }, 4000);
  }

  function updatePreview() {
    if (!selected) return;
    const { id, minPlayers, maxPlayers } = selected;
    const minutes = GAME_CATALOG[id]?.minutes.standalone;
    document.getElementById("gameDetails")!.textContent =
      `${minPlayers}–${maxPlayers} players` + (minutes ? ` · About ${minutes} min` : "");
    const missing = minPlayers - count;
    launch.disabled = pending || !!gameAvailability(selected, count);
    launch.textContent = pending ? "Starting…" : missing > 0
      ? `Waiting for ${missing} more player${missing === 1 ? "" : "s"}`
      : count > maxPlayers ? `Up to ${maxPlayers} players` : `Start with ${count} player${count === 1 ? "" : "s"}`;
  }

  function select(game: GameManifestLite) {
    selected = game;
    error.textContent = "";
    document.querySelector<HTMLImageElement>("#remoteCover")!.src = coverUrl(game.id);
    document.getElementById("gameTitle")!.textContent = gameName(game);
    document.getElementById("gameCopy")!.textContent = game.description;
    document.getElementById("fastField")!.hidden = game.id !== "quiz";
    document.getElementById("defaultOptions")!.hidden = !["guessimposter", "poker"].includes(game.id);
    updatePreview();
    preview.showModal();
    preview.scrollTop = 0;
  }

  // Only a host who opens the library needs to render the thumbnails.
  async function load() {
    if (loading || shelf) return;
    loading = true;
    retry.hidden = true;
    note.textContent = "Loading games…";
    try {
      const games = await getGames();
      let storage = null;
      try { storage = localStorage; } catch { /* Favorites can stay in memory. */ }
      shelf = createShelf(storage, select, notify);
      shelf.updatePlayers(count);
      shelf.load(games);
      note.textContent = "";
      shuffle.disabled = false;
    } catch {
      note.textContent = "Couldn’t load the library. Check your connection.";
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  open.onclick = () => {
    if (!host) return;
    library.showModal();
    void load();
  };
  retry.onclick = () => void load();
  document.getElementById("closeLibrary")!.onclick = () => library.close();
  document.getElementById("backToLibrary")!.onclick = () => preview.close();
  launch.onclick = async () => {
    if (!host || !selected || pending || gameAvailability(selected, count)) return;
    const game = selected;
    pending = true;
    error.textContent = "";
    updatePreview();
    try {
      const res = await fetch(`/api/rooms/${host.roomId}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-host-token": host.token },
        body: JSON.stringify({
          standalone: true,
          gameId: game.id,
          options: game.id === "quiz" ? { mode: fast.checked ? "fast" : "standard" } : {},
        }),
      });
      // The first game frame closes both dialogs, including starts from the TV.
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { message?: string };
        if (selected === game) error.textContent = body.message ?? "Couldn’t start the game. Try again.";
      }
    } catch {
      if (selected === game) error.textContent = "Couldn’t reach the server. Check your connection.";
    } finally {
      pending = false;
      updatePreview();
    }
  };

  return (next: Host | null, players: number) => {
    host = next;
    open.hidden = !host;
    if (!host) {
      selected = null;
      preview.close();
      library.close();
      return;
    }
    if (count !== players) {
      count = players;
      document.getElementById("remoteCount")!.textContent = `${count} player${count === 1 ? "" : "s"}`;
      shelf?.updatePlayers(count);
      error.textContent = "";
      updatePreview();
    }
  };
}
