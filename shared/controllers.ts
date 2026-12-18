/**
 * Shared controller rendering utilities.
 * Used by both screen (for debugging) and controller clients.
 *
 * Each layout exposes:
 *   render(container, state, onInput)  - build the DOM for a state
 *   update(container, state)           - cheap update of dynamic values
 *   signature(state)                   - structural fingerprint; when it
 *                                        changes the client re-renders
 *                                        instead of updating
 *
 * A game's controller state may include a `labels` object to customize
 * button captions (e.g. dpad: { up: "+ Power", down: "Shoot" }).
 * All text coming from game state is HTML-escaped before rendering.
 */

import { optionLetter } from "./vote-options.ts";

export type ControllerType =
  | "one-button"
  | "left-right"
  | "dpad"
  | "text"
  | "choice"
  | "private-grid"
  | "card-hand"
  | "slider"
  | "dual-slider"
  | "pad"
  | "aim"
  | "tap-race"
  | "board"
  | "numpad"
  | "canvas"
  | "chat"
  | "rank"
  | "role";

export interface ControllerLayout {
  type: ControllerType;
  render: (container: HTMLElement, state: unknown, onInput: (input: unknown) => void) => void;
  update: (container: HTMLElement, state: unknown) => void;
  signature: (state: unknown) => string;
}

// Escape text that originates from game state (players can type answer
// text that ends up in other players' choice lists).
export function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function labelsOf(state: unknown): Record<string, string> {
  if (state && typeof state === "object" && "labels" in state) {
    const labels = (state as { labels?: unknown }).labels;
    if (labels && typeof labels === "object") {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(labels as Record<string, unknown>)) {
        if (typeof v === "string") out[k] = v;
      }
      return out;
    }
  }
  return {};
}

/** Time-critical keys fire on contact. Keyboard and assistive clicks use the
 * native button activation path, without also firing the synthetic touch click. */
function pressKey(button: HTMLButtonElement | null, activate: () => void): void {
  if (!button) return;
  button.addEventListener("pointerdown", e => {
    if (e.button !== 0 || button.disabled) return;
    activate();
  });
  button.addEventListener("click", e => {
    if (e.detail === 0 && !button.disabled) activate();
  });
  button.addEventListener("keydown", e => {
    if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
  });
}

function arrow(direction: string): string {
  return `<svg class="direction ${direction}" viewBox="0 0 32 32" aria-hidden="true">
    <path d="M5 18 16 7l11 11M16 7v19" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

/** Only display fields present in this player's controller payload. */
function promptText(state: unknown): string {
  const s = recordOf(state);
  const text = recordOf(s.question).text ?? s.prompt;
  if (typeof text === "string" && text && text !== s.info) return text;
  if (s.controllerType === "text" && typeof s.info === "string" && !s.hasSubmitted) return s.info;
  return "";
}

function promptBlock(state: unknown): string {
  const text = promptText(state);
  return text ? `<h2 class="pad-prompt">${escapeHtml(text)}</h2>` : "";
}

// --- One Button ---
export function createOneButtonLayout(): ControllerLayout {
  return {
    type: "one-button",
    render(container, state, onInput) {
      const label = escapeHtml(labelsOf(state).button ?? "TAP");
      container.innerHTML = `
        <button class="btn-one" data-action="tap">
          <span class="btn-label">${label}</span>
          <span class="btn-count" id="tapCount"></span>
        </button>
      `;
      pressKey(container.querySelector<HTMLButtonElement>(".btn-one"), () => onInput({ tap: true }));
      this.update(container, state);
    },
    update(container, state) {
      const countEl = container.querySelector("#tapCount");
      if (!countEl || !state || typeof state !== "object") return;
      if (typeof (state as { throttle?: unknown }).throttle === "boolean") {
        countEl.textContent = (state as { throttle: boolean }).throttle ? "ON" : "OFF";
      } else if ("yourTaps" in state) {
        countEl.textContent = String((state as { yourTaps: number }).yourTaps);
      }
    },
    signature(state) {
      return JSON.stringify(labelsOf(state).button ?? "TAP");
    },
  };
}

// --- Left-Right ---
export function createLeftRightLayout(): ControllerLayout {
  return {
    type: "left-right",
    render(container, state, onInput) {
      const labels = labelsOf(state);
      const left = escapeHtml(labels.left ?? "Left");
      const right = escapeHtml(labels.right ?? "Right");
      container.innerHTML = `
        <div class="lr-row">
          <button class="btn-lr left" data-input="left">${arrow("left")}${left}</button>
          <button class="btn-lr right" data-input="right">${arrow("right")}${right}</button>
        </div>
      `;
      container.querySelectorAll<HTMLButtonElement>(".btn-lr").forEach(btn => {
        pressKey(btn, () => onInput({ move: btn.dataset.input }));
      });
    },
    update(container, state) {
      // Visual feedback for position
      if (state && typeof state === "object" && "position" in state) {
        const pos = (state as { position: number }).position;
        container.style.setProperty("--position", String(pos));
      }
    },
    signature(state) {
      const labels = labelsOf(state);
      return JSON.stringify([labels.left ?? "Left", labels.right ?? "Right"]);
    },
  };
}

// --- D-Pad ---
export function createDpadLayout(): ControllerLayout {
  return {
    type: "dpad",
    render(container, state, onInput) {
      const labels = labelsOf(state);
      const dirs = ["up", "left", "right", "down"] as const;
      container.innerHTML = `
        <div class="dpad">
          ${dirs.map((dir) => {
            const caption = labels[dir];
            return `<button class="dpad-btn ${dir}" data-input="${dir}" aria-label="${escapeHtml(caption || dir)}">${arrow(dir)}${caption ? `<span class="cap">${escapeHtml(caption)}</span>` : ""}</button>`;
          }).join("")}
        </div>
      `;
      container.querySelectorAll<HTMLButtonElement>(".dpad-btn").forEach(btn => {
        pressKey(btn, () => onInput({ move: btn.dataset.input }));
      });
    },
    update(_container, _state) {},
    signature(state) {
      const labels = labelsOf(state);
      return JSON.stringify([labels.up ?? "", labels.down ?? "", labels.left ?? "", labels.right ?? ""]);
    },
  };
}

// --- Text Input ---
export function createTextLayout(): ControllerLayout {
  return {
    type: "text",
    render(container, state, onInput) {
      const s = recordOf(state);
      const hint = typeof s.placeholder === "string" && s.placeholder !== s.info ? s.placeholder : "Your answer";
      const maxLength = Math.min(280, Math.max(1, Math.floor(Number(s.maxLength) || 200)));
      const editable = s.phase === "writing" && (typeof s.yourResponse === "string" || typeof s.yourAnswer === "string");
      const saved = editable ? String(s.yourResponse ?? s.yourAnswer) : "";
      if (s.hasSubmitted === true && !editable) {
        container.innerHTML = `<div class="pad-receipt" role="status">${checkMark()}<strong>Answer sent</strong></div>`;
        return;
      }
      container.innerHTML = `
        <div class="text-input">
          ${promptBlock(state)}
          <textarea id="textArea" rows="3" aria-label="${escapeHtml(hint)}" placeholder="${escapeHtml(hint)}" maxlength="${maxLength}" enterkeyhint="send"></textarea>
          <div class="char-count"><span id="charCount">0</span> / ${maxLength}</div>
          <button id="textSubmit" class="primary" disabled>${editable ? "Update answer" : "Send answer"}</button>
        </div>`;
      const textarea = container.querySelector<HTMLTextAreaElement>("#textArea")!;
      const submit = container.querySelector<HTMLButtonElement>("#textSubmit")!;
      const charCount = container.querySelector("#charCount")!;
      const updateDraft = () => {
        charCount.textContent = String(textarea.value.length);
        submit.disabled = !textarea.value.trim() || textarea.value.trim() === saved;
      };
      textarea.value = saved;
      updateDraft();
      textarea.addEventListener("input", updateDraft);
      submit.addEventListener("click", () => {
        if (submit.disabled) return;
        onInput({ text: textarea.value.trim() });
        textarea.value = "";
        updateDraft();
      });
      textarea.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          submit.click();
        }
      });
    },
    update(_container, _state) {},
    signature(state) {
      const s = recordOf(state);
      return JSON.stringify(["text", s.round, s.placeholder, s.maxLength, promptText(state), s.hasSubmitted, s.yourResponse, s.yourAnswer]);
    },
  };
}

function checkMark(): string {
  return '<svg viewBox="0 0 24 24" class="key-check" aria-hidden="true"><path d="m4 13 5 5L20 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

// --- Choice/Vote ---

/**
 * Whether the choice buttons must be locked.
 *
 * A turn flag is optional. Games that expose one (`yourTurn` / `isYourTurn`)
 * lock the buttons when it is somebody else's turn. Games that only report
 * "already answered" (`hasSubmitted` / `hasVoted`) stay tappable until the
 * player has answered — assuming it is not their turn would lock the whole
 * game away.
 */
export function choiceDisabled(state: unknown): boolean {
  if (!state || typeof state !== "object") return false;
  const s = state as Record<string, unknown>;
  // Voting games may keep the ballot open after the first pick so a player can
  // change their mind until everyone has voted. Honour the server's flag
  // rather than inventing a rule on the phone.
  if (s.finished || s.phase === "reveal" || s.phase === "tally" || s.phase === "waiting") return true;
  if (s.canChangeVote === true) return false;
  const turn =
    typeof s.yourTurn === "boolean" ? s.yourTurn
      : typeof s.isYourTurn === "boolean" ? s.isYourTurn
        : null;
  const answered = s.hasSubmitted === true || s.hasVoted === true;
  return turn === false || answered;
}

interface Choice { id: string; label: string; selected?: boolean }

function choicesOf(state: unknown): Choice[] {
  const options = recordOf(state).options;
  return Array.isArray(options) ? options as Choice[] : [];
}

function updateClock(container: HTMLElement, state: unknown): void {
  const s = recordOf(state);
  const clock = container.querySelector<HTMLTimeElement>(".pad-clock");
  if (!clock || typeof s.timeLeft !== "number") return;
  const seconds = Math.max(0, Math.ceil(s.timeLeft / 1000));
  const text = seconds + "s";
  if (clock.textContent === text) return;
  clock.textContent = text;
  clock.classList.toggle("urgent", seconds <= 5);
  clock.dateTime = "PT" + seconds + "S";
}

export function createChoiceLayout(): ControllerLayout {
  // Some ballots report only hasVoted. Retain the local highlight across
  // the subsequent server lock without carrying a vote into another round.
  const lastPick = new WeakMap<HTMLElement, { ballot: string; id: string }>();
  return {
    type: "choice",
    render(container, state, onInput) {
      const s = recordOf(state);
      const options = choicesOf(state);
      const disabled = choiceDisabled(state);
      const compact = options.length > 8 && options.every(o => o.label.length <= 2);
      const quiz = typeof recordOf(s.question).text === "string";
      const twoColumn = !compact && (options.length >= 7 || (quiz && options.length === 4 && options.every(o => o.label.length <= 35)));
      const ballot = JSON.stringify([s.round, s.currentPrompt, promptText(state), options.map(o => o.id + "|" + o.label)]);
      const previous = lastPick.get(container);
      if (!s.hasVoted || previous?.ballot !== ballot) lastPick.delete(container);
      const picked = options.find(o => o.selected)?.id ?? lastPick.get(container)?.id;
      const correct = typeof s.correctAnswer === "string" ? s.correctAnswer : null;
      const feedback = correct !== null ? (picked === correct ? "Correct!" : picked ? "Not quite" : "Time’s up") : "";
      if (!options.length) {
        const answer = typeof s.realAnswer === "string" ? s.realAnswer : "";
        container.innerHTML = `<div class="pad-standby">
          ${answer ? `<strong>${escapeHtml(answer)}</strong>` : `<svg viewBox="0 0 96 78" aria-hidden="true">
            <rect x="8" y="8" width="80" height="50" rx="9" fill="none" stroke="currentColor" stroke-width="5"/>
            <path d="M34 70h28M48 58v12" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>
            <path d="M39 21v24l21-12Z" fill="currentColor"/>
          </svg>`}
          <p>${answer ? "The real answer" : "Watch the TV"}</p>
        </div>`;
        return;
      }
      const classes = ["choices", compact ? "choices-grid" : "", twoColumn ? "two-column" : "", quiz ? "quiz-keys" : ""];
      container.innerHTML = `
        ${quiz ? `<div class="quiz-score"><span>${typeof s.yourScore === "number" ? s.yourScore : 0} pts</span>${s.phase === "question" ? '<time class="pad-clock"></time>' : ""}</div>` : ""}
        ${promptBlock(state)}
        <div class="${classes.filter(Boolean).join(" ")}">
          ${options.map((opt, index) => {
            const selected = opt.id === picked;
            const right = correct === opt.id;
            // Other ballots may omit a player's own entry, shifting the TV order.
            const badge = quiz && !compact && options.length > 1
              ? `<span class="choice-letter" aria-hidden="true">${right ? checkMark() : optionLetter(index)}</span>` : "";
            return `<button class="choice-btn${selected ? " selected" : ""}${right ? " correct" : ""}${selected && correct && !right ? " missed" : ""}"
              data-id="${escapeHtml(opt.id)}" aria-pressed="${selected}" ${disabled ? "disabled" : ""}>
              ${badge}<span>${escapeHtml(opt.label)}</span>
            </button>`;
          }).join("")}
        </div>
        ${feedback ? `<p class="choice-feedback" role="status">${feedback} ${picked !== correct ? " · " + escapeHtml(options.find(o => o.id === correct)?.label ?? "") : ""}</p>` : ""}`;
      if (quiz) updateClock(container, state);
      const buttons = container.querySelectorAll<HTMLButtonElement>(".choice-btn");
      buttons.forEach(btn => {
        btn.addEventListener("click", () => {
          if (btn.disabled) return;
          const id = btn.dataset.id!;
          lastPick.set(container, { ballot, id });
          onInput({ choice: id });
          buttons.forEach(b => {
            b.classList.toggle("selected", b === btn);
            b.setAttribute("aria-pressed", String(b === btn));
          });
        });
      });
    },
    update(container, state) {
      if (recordOf(state).question) updateClock(container, state);
      const picked = choicesOf(state).find(o => o.selected);
      if (!picked) return;
      container.querySelectorAll<HTMLButtonElement>(".choice-btn").forEach(btn => {
        const selected = btn.dataset.id === picked.id;
        if (btn.classList.contains("selected") === selected) return;
        btn.classList.toggle("selected", selected);
        btn.setAttribute("aria-pressed", String(selected));
      });
    },
    signature(state) {
      const s = recordOf(state);
      return JSON.stringify([s.round, s.currentPrompt, s.phase, promptText(state), s.correctAnswer, s.realAnswer,
        choicesOf(state).map(o => [o.id, o.label]), choiceDisabled(state)]);
    },
  };
}

// --- Private Grid ---
export function gridValueClass(raw: string): string {
  if (!raw) return "";
  if (raw.startsWith("[")) return "v-selected";
  if (raw === "X") return "v-X";
  if (raw === "o") return "v-o";
  if (raw === "S") return "v-S";
  return "v-fill";
}

export function createPrivateGridLayout(): ControllerLayout {
  return {
    type: "private-grid",
    render(container, state, onInput) {
      const raw = state && typeof state === "object"
        ? state as { rows?: number; cols?: number; cells?: unknown[][]; phase?: string }
        : {};
      const rows = raw.rows ?? 5;
      const cols = raw.cols ?? 5;
      const cells = raw.cells ?? [];
      const phase = raw.phase ?? "";
      const isBattle = rows === 20;

      const items: string[] = [];
      for (let i = 0; i < rows * cols; i++) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        if (isBattle && r === 10 && c === 0) {
          items.push(`<div class="grid-divider">Enemy waters</div>`);
        }
        const value = String(cells[r]?.[c] ?? "");
        items.push(
          `<button class="grid-cell ${gridValueClass(value)}" data-row="${r}" data-col="${c}">${escapeHtml(value.replace(/[[\]]/g, ""))}</button>`,
        );
      }

      container.style.setProperty("--grid-cols", String(cols));
      container.innerHTML = `
        <div class="grid-frame">
          <div class="grid-label"><span>Your fleet</span><span>${isBattle ? "tap below to fire" : "tap a cell"}</span></div>
          <div class="grid-wrap">
            <div class="grid" style="grid-template-columns: repeat(${cols}, 1fr);">
              ${items.join("")}
            </div>
          </div>
          ${isBattle ? `
            <div class="grid-actions">
              <span class="pick" id="gridPick">Tap a target cell</span>
              <button class="primary" id="gridConfirm" disabled>${phase === "placing" ? "Place" : "Fire"}</button>
            </div>
          ` : ""}
        </div>
      `;

      const pick = container.querySelector<HTMLElement>("#gridPick");
      const confirm = container.querySelector<HTMLButtonElement>("#gridConfirm");

      const clearPick = () => {
        container.querySelectorAll(".grid-cell.v-picked").forEach((cell) => cell.classList.remove("v-picked"));
        container.dataset.row = "";
        container.dataset.col = "";
        if (pick) {
          pick.textContent = "Tap a target cell";
          pick.classList.remove("ready");
        }
        if (confirm) confirm.disabled = true;
      };

      const send = (row: number, col: number) => {
        onInput({ grid: { row, col } });
        clearPick();
      };

      container.querySelectorAll<HTMLButtonElement>(".grid-cell").forEach(cell => {
        cell.addEventListener("click", () => {
          const r = Number(cell.dataset.row);
          const c = Number(cell.dataset.col);
          if (!isBattle) {
            send(r, c);
            return;
          }
          // Only the half the server is asking for can be tapped.
          if (phase === "playing" && r < 10) return;
          if (phase === "placing" && r >= 10) return;

          container.querySelectorAll(".grid-cell.v-picked").forEach((el) => el.classList.remove("v-picked"));
          cell.classList.add("v-picked");
          container.dataset.row = String(r);
          container.dataset.col = String(c);

          const boardRow = phase === "placing" ? r + 1 : r - 9;
          const coord = `${String.fromCharCode(65 + c)}${boardRow}`;
          if (pick) {
            pick.textContent = `${phase === "placing" ? "Place at" : "Fire at"} ${coord}`;
            pick.classList.add("ready");
          }
          if (confirm) {
            confirm.disabled = false;
            confirm.textContent = phase === "placing" ? "Place" : "Fire";
          }
        });
      });

      confirm?.addEventListener("click", () => {
        const r = Number(container.dataset.row);
        const c = Number(container.dataset.col);
        if (Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0) send(r, c);
      });
    },
    update(container, state) {
      if (!state || typeof state !== "object" || !("cells" in state)) return;
      const { cells = [] } = state as { cells: unknown[][] };
      container.querySelectorAll<HTMLButtonElement>(".grid-cell").forEach(cell => {
        const r = Number(cell.dataset.row);
        const c = Number(cell.dataset.col);
        const value = String(cells[r]?.[c] ?? "");
        cell.textContent = value.replace(/[[\]]/g, "");
        const picked = cell.classList.contains("v-picked");
        cell.className = `grid-cell ${gridValueClass(value)}${picked ? " v-picked" : ""}`;
      });
    },
    signature(state) {
      const s = state && typeof state === "object"
        ? state as { rows?: number; cols?: number; phase?: string }
        : {};
      return `grid:${s.rows ?? 5}x${s.cols ?? 5}:${s.phase ?? ""}`;
    },
  };
}

// --- Card Hand ---
const SUIT_SYMBOLS: Record<string, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠"
};

export interface PokerActions {
  show: boolean;
  yourTurn: boolean;
  locked: boolean;
  canCheck: boolean;
  canCall: boolean;
  canRaise: boolean;
  callAmount: number;
  minRaiseTo: number;
  maxRaiseTo: number;
  raiseStep: number;
}

/**
 * Pure description of the action bar a card-hand controller should show.
 * Exported so the controller logic can be tested without a DOM.
 */
export function pokerActions(state: unknown): PokerActions {
  const s = state && typeof state === "object" ? state as Record<string, unknown> : {};
  const show =
    typeof s.yourTurn === "boolean" ||
    typeof s.canCheck === "boolean" ||
    typeof s.canCall === "boolean" ||
    typeof s.canRaise === "boolean";
  const yourTurn = s.yourTurn === true;
  return {
    show,
    yourTurn,
    locked: !yourTurn,
    canCheck: s.canCheck === true,
    canCall: s.canCall === true,
    canRaise: s.canRaise === true,
    callAmount: typeof s.callAmount === "number" ? s.callAmount : 0,
    minRaiseTo: typeof s.minRaiseTo === "number" ? s.minRaiseTo : 0,
    maxRaiseTo: typeof s.maxRaiseTo === "number" ? s.maxRaiseTo : 0,
    raiseStep: typeof s.raiseStep === "number" && s.raiseStep > 0 ? s.raiseStep : 1,
  };
}

export function createCardHandLayout(): ControllerLayout {
  return {
    type: "card-hand",
    render(container, state, onInput) {
      const s = state && typeof state === "object" ? state as Record<string, unknown> : {};
      const cards = Array.isArray(s.cards)
        ? (s.cards as Array<{ suit: string; rank: string; faceDown?: boolean }>)
        : [];
      const { show: hasActions, yourTurn, locked, canCheck, canCall, canRaise, callAmount, minRaiseTo, maxRaiseTo, raiseStep } =
        pokerActions(state);
      // Raise sizing lives on the phone: start at the minimum and step up.
      let raiseTo = minRaiseTo;
      const chips = typeof s.chips === "number" ? s.chips : null;
      const pot = typeof s.pot === "number" ? s.pot : null;
      const bet = typeof s.bet === "number" ? s.bet : null;
      const timeLeft = typeof s.timeLeft === "number" ? Math.max(0, Math.ceil(s.timeLeft / 1000)) : null;

      const info: string[] = [];
      if (chips !== null) info.push(`Stack ${chips}`);
      if (pot !== null) info.push(`Pot ${pot}`);
      if (bet !== null && bet > 0) info.push(`Your bet ${bet}`);
      const timer = timeLeft !== null && yourTurn ? `<span class="turn-clock">${timeLeft}s</span>` : "";
      const community = Array.isArray(s.community) ? s.community as Array<{ suit: string; rank: string }> : [];

      container.innerHTML = `
        ${community.length ? `<div class="community" aria-label="Community cards">${community.map(c =>
          `<span class="${c.suit === "hearts" || c.suit === "diamonds" ? "red" : ""}">${escapeHtml(c.rank)}${SUIT_SYMBOLS[c.suit] ?? "?"}</span>`
        ).join("")}</div>` : ""}
        <div class="hand">
          ${cards.map((card, i) => `
            <div class="card ${card.suit === "hearts" || card.suit === "diamonds" ? "red" : ""} ${card.faceDown ? "face-down" : ""}" data-index="${i}">
              ${card.faceDown ? "?" : `<span class="rank">${escapeHtml(card.rank)}</span><span class="suit">${SUIT_SYMBOLS[card.suit] ?? "?"}</span>`}
            </div>
          `).join("")}
        </div>
        ${hasActions ? `
          ${info.length ? `<div class="table-info">${info.map((t) => `<span>${escapeHtml(t)}</span>`).join("")}${timer}</div>` : ""}
          <div class="actions">
            <button class="action-btn fold" data-act="fold" ${locked ? "disabled" : ""}>Fold</button>
            ${canCheck ? `<button class="action-btn" data-act="check" ${locked ? "disabled" : ""}>Check</button>` : ""}
            ${canCall ? `<button class="action-btn call" data-act="call" ${locked ? "disabled" : ""}>Call ${callAmount}</button>` : ""}
            ${canRaise ? `
              <div class="raise-row">
                <button class="raise-step" data-step="-1" aria-label="Decrease raise" disabled>−</button>
                <span class="raise-amount" id="raiseAmount">${minRaiseTo}</span>
                <button class="raise-step" data-step="1" aria-label="Increase raise" ${locked || minRaiseTo >= maxRaiseTo ? "disabled" : ""}>+</button>
                <button class="action-btn raise" data-act="raise" ${locked ? "disabled" : ""}>Raise</button>
              </div>` : ""}
          </div>
          ${s.folded || s.allIn ? `<p class="action-hint">${s.folded ? "Folded" : "All in"}</p>` : ""}
        ` : ""}
      `;

      // Hole cards are informational in poker; only attach a play handler when
      // the game actually exposes a card-play action.
      if (!hasActions) {
        container.querySelectorAll<HTMLDivElement>(".card:not(.face-down)").forEach(card => {
          card.addEventListener("click", () => {
            onInput({ playCard: Number(card.dataset.index) });
          });
        });
      }

      container.querySelectorAll<HTMLButtonElement>(".raise-step").forEach(btn => {
        btn.addEventListener("click", () => {
          const dir = Number(btn.dataset.step);
          const next = raiseTo + dir * raiseStep;
          raiseTo = Math.min(maxRaiseTo, Math.max(minRaiseTo, next));
          const label = container.querySelector("#raiseAmount");
          if (label) label.textContent = String(raiseTo);
          container.querySelectorAll<HTMLButtonElement>(".raise-step").forEach(step => {
            step.disabled = locked || (step.dataset.step === "-1" ? raiseTo <= minRaiseTo : raiseTo >= maxRaiseTo);
          });
        });
      });

      container.querySelectorAll<HTMLButtonElement>(".action-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          if (btn.disabled) return;
          const action = btn.dataset.act;
          if (action === "raise") {
            onInput({ action: "raise", amount: raiseTo });
          } else {
            onInput({ action });
          }
        });
      });
    },
    update(container, state) {
      const timer = container.querySelector(".turn-clock");
      const time = recordOf(state).timeLeft;
      if (timer && typeof time === "number") {
        const seconds = `${Math.max(0, Math.ceil(time / 1000))}s`;
        if (timer.textContent !== seconds) timer.textContent = seconds;
      }
    },
    signature(state) {
      const s = state && typeof state === "object" ? state as Record<string, unknown> : {};
      const cards = Array.isArray(s.cards)
        ? (s.cards as Array<{ suit: string; rank: string; faceDown?: boolean }>)
        : [];
      return JSON.stringify({
        cards: cards.map(c => `${c.suit}${c.rank}${c.faceDown ? "d" : "u"}`),
        turn: s.yourTurn ?? null,
        check: s.canCheck ?? null,
        call: s.canCall ?? null,
        raise: s.canRaise ?? null,
        amount: s.minRaiseTo ?? null,
        maxRaiseTo: s.maxRaiseTo ?? null,
        callAmount: s.callAmount ?? null,
        community: s.community,
        bet: s.bet,
        folded: s.folded,
        allIn: s.allIn,
        raiseStep: s.raiseStep,
        chips: s.chips ?? null,
        pot: s.pot ?? null,
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Motion / value layouts.
//
// Sliders, joysticks, mash buttons, shared boards, numpads, drawing and private
// chat all talk to the server through a small, fixed set of input shapes:
//
//   { slider: { axis, value } }     axis "x" | "y", value 0..1
//   { pad:    { x, y } }            both -1..1, y positive is up
//   { action: string }              discrete button press
//   { tap: true }                   one mash
//   { board:  { id, action } }      "flip" | "pick"
//   { amount: number }              numpad submit
//   { stroke: { points, color } }   canvas stroke, points are 0..1
//   { chat:   { to, text } }        private message
// ---------------------------------------------------------------------------

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp11 = (v: number): number => (v < -1 ? -1 : v > 1 ? 1 : v);

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** Shared pointer-drag plumbing: capture the pointer, throttle the stream. */
function dragValue(
  el: HTMLElement,
  compute: (e: PointerEvent) => { x: number; y: number },
  emit: (x: number, y: number, force: boolean) => void,
  paint: (x: number, y: number) => void,
  disabled: boolean,
): void {
  if (disabled) return;
  let last = 0;
  const fire = (x: number, y: number, force: boolean): void => {
    const now = Date.now();
    if (!force && now - last < 40) return;
    last = now;
    emit(x, y, force);
  };
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || isDragging(el)) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.dataset.dragging = "1";
    const p = compute(e);
    paint(p.x, p.y);
    fire(p.x, p.y, true);
  });
  el.addEventListener("pointermove", (e) => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    const p = compute(e);
    paint(p.x, p.y);
    fire(p.x, p.y, false);
  });
  const end = (e: PointerEvent): void => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    el.releasePointerCapture(e.pointerId);
    delete el.dataset.dragging;
    const p = compute(e);
    paint(p.x, p.y);
    fire(p.x, p.y, true);
  };
  el.addEventListener("pointerup", end);
  // Canceled events may report (0, 0). Never convert them into a move.
  const release = () => { delete el.dataset.dragging; };
  el.addEventListener("pointercancel", release);
  el.addEventListener("lostpointercapture", release);
}

/** True while a pointer drag is in flight, so server echoes do not fight it. */
function isDragging(el: Element | null): boolean {
  return !!el && (el as HTMLElement).dataset.dragging === "1";
}

// --- Slider (one axis) ---

interface SliderView { axis: "x" | "y"; value: number; label: string; readout: string; disabled: boolean }

function sliderView(state: unknown): SliderView {
  const s = recordOf(recordOf(state).slider);
  const min = typeof s.min === "number" ? s.min : 0;
  const max = typeof s.max === "number" ? s.max : 100;
  const value = typeof s.value === "number" ? clamp01(s.value) : 0.5;
  return {
    axis: s.axis === "y" ? "y" : "x",
    value,
    label: typeof s.label === "string" ? s.label : "",
    readout: typeof s.readout === "string" ? s.readout : String(Math.round(min + (max - min) * value)),
    disabled: s.disabled === true,
  };
}

function paintSlider(track: HTMLElement, value: number): void {
  track.style.setProperty("--v", String(value));
  const knob = track.querySelector<HTMLElement>(".slider-knob");
  if (knob) knob.style.setProperty("--v", String(value));
  if (track.hasAttribute("role")) track.setAttribute("aria-valuenow", String(Math.round(value * 100)));
  const power = track.parentElement?.querySelector(".power-value");
  if (power) power.textContent = `${Math.round(value * 100)}%`;
}

function attachSlider(track: HTMLElement, axis: "x" | "y", onInput: (input: unknown) => void, disabled: boolean): void {
  if (disabled) return;
  track.tabIndex = 0;
  track.setAttribute("role", "slider");
  track.setAttribute("aria-label", track.parentElement?.querySelector(".slider-label")?.textContent || "Value");
  track.setAttribute("aria-orientation", axis === "x" ? "horizontal" : "vertical");
  const current = () => Number(track.style.getPropertyValue("--v"));
  track.setAttribute("aria-valuenow", String(Math.round(current() * 100)));
  track.addEventListener("keydown", e => {
    const delta = e.shiftKey ? 0.1 : 0.01;
    const values: Record<string, number> = {
      Home: 0, End: 1, ArrowLeft: current() - delta, ArrowDown: current() - delta,
      ArrowUp: current() + delta, ArrowRight: current() + delta,
    };
    if (!Object.hasOwn(values, e.key)) return;
    e.preventDefault();
    const value = clamp01(values[e.key]);
    paintSlider(track, value);
    onInput({ slider: { axis, value }, force: true });
  });
  dragValue(
    track,
    (e) => {
      const r = track.getBoundingClientRect();
      return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01(1 - (e.clientY - r.top) / r.height) };
    },
    (x, y, force) => onInput({ slider: { axis, value: Number((axis === "x" ? x : y).toFixed(4)) }, force }),
    (x, y) => paintSlider(track, axis === "x" ? x : y),
    disabled,
  );
}

interface SliderBlockOptions {
  disabled: boolean;
  /** Server-owned marker: draw it, never attach a drag handler. */
  readOnly?: boolean;
  /** The axis has been locked in and reads as fixed. */
  locked?: boolean;
}

function renderSliderBlock(cls: string, axis: "x" | "y", value: number, label: string, readout: string, options: SliderBlockOptions): string {
  const classes = [
    "slider-wrap",
    axis,
    cls,
    options.locked ? "locked" : "",
  ].filter(Boolean).join(" ");
  const trackClasses = [
    "slider-track",
    options.disabled ? "is-disabled" : "",
    options.readOnly ? "is-readonly" : "",
  ].filter(Boolean).join(" ");
  return `
    <div class="${classes}">
      ${label ? `<div class="slider-label">${escapeHtml(label)}</div>` : ""}
      <div class="${trackClasses}" style="--v:${value}">
        <div class="slider-fill"></div>
        <div class="slider-knob" style="--v:${value}"></div>
      </div>
      <div class="slider-readout">${escapeHtml(readout)}</div>
    </div>`;
}

export function createSliderLayout(): ControllerLayout {
  return {
    type: "slider",
    render(container, state, onInput) {
      const v = sliderView(state);
      const confirm = recordOf(state).mode === "slider";
      container.innerHTML = promptBlock(state) + renderSliderBlock("", v.axis, v.value, v.label, v.readout, { disabled: v.disabled })
        + (confirm ? `<button class="action-btn primary" ${v.disabled ? "disabled" : ""}>Lock estimate</button>` : "");
      const track = container.querySelector<HTMLElement>(".slider-track");
      if (track) attachSlider(track, v.axis, onInput, v.disabled);
      container.querySelector(".action-btn")?.addEventListener("click", () => {
        if (!track || v.disabled) return;
        // The default 50% has not yet been sent if the player never dragged.
        onInput({ slider: { axis: v.axis, value: Number(track.style.getPropertyValue("--v")) }, force: true });
        onInput({ action: "action" });
      });
    },
    update(container, state) {
      const v = sliderView(state);
      const track = container.querySelector<HTMLElement>(".slider-track");
      if (track && !isDragging(track)) paintSlider(track, v.value);
      const readout = container.querySelector(".slider-readout");
      if (readout) readout.textContent = v.readout;
    },
    signature(state) {
      const v = sliderView(state);
      return JSON.stringify(["slider", v.axis, v.label, v.disabled, recordOf(state).mode, promptText(state)]);
    },
  };
}

// --- Dual slider (horizontal + vertical, darts) ---

interface DualSliderView {
  x: SliderView;
  y: SliderView;
  xLocked: boolean;
  yLocked: boolean;
  actionLabel: string;
  disabled: boolean;
  readOnly: boolean;
  hint: string;
}

function dualView(state: unknown): DualSliderView {
  const s = recordOf(recordOf(state).sliders);
  const read = (axis: "x" | "y"): SliderView => sliderView({ slider: { axis, ...recordOf(s[axis]) } });
  return {
    x: read("x"),
    y: read("y"),
    xLocked: recordOf(s.x).locked === true,
    yLocked: recordOf(s.y).locked === true,
    actionLabel: typeof s.actionLabel === "string" ? s.actionLabel : "THROW",
    disabled: s.disabled === true,
    readOnly: s.readOnly === true,
    hint: typeof s.hint === "string" ? s.hint : "",
  };
}

/** Mirror the shared board. Server coordinates run from top-left to bottom-right. */
function timingBoard(v: DualSliderView): string {
  const sectors = Array.from({ length: 10 }, (_, i) =>
    `<path transform="rotate(${i * 36})" d="M0 0 167.9 -26.59 A170 170 0 0 1 167.9 26.59Z"/>`).join("");
  return `<div class="timing-target" aria-hidden="true">
    <svg viewBox="-170 -170 340 340">
      <circle r="170" fill="#333535"/><g fill="#d5d3c4">${sectors}</g>
      <g stroke="#ff805d" stroke-width="8" fill="none"><circle r="103"/><circle r="166"/></g>
      <circle r="15.9" fill="#151619"/><circle r="6.35" fill="#d4fa56"/>
    </svg>
    <i class="sight-x" style="left:${v.x.value * 100}%"></i>
    <i class="sight-y" style="top:${v.y.value * 100}%"></i>
  </div>`;
}

export function createDualSliderLayout(): ControllerLayout {
  return {
    type: "dual-slider",
    render(container, state, onInput) {
      const v = dualView(state);
      container.innerHTML = `
        <div class="dual-slider">
          ${v.hint ? `<div class="dual-hint">${escapeHtml(v.hint)}</div>` : ""}
          ${v.readOnly ? timingBoard(v) : ""}
          ${renderSliderBlock("axis-x", "x", v.x.value, v.x.label, v.x.readout, { disabled: v.disabled, readOnly: v.readOnly, locked: v.xLocked })}
          ${renderSliderBlock("axis-y", "y", v.y.value, v.y.label, v.y.readout, { disabled: v.disabled, readOnly: v.readOnly, locked: v.yLocked })}
          <button class="action-btn primary dual-action" ${v.disabled ? "disabled" : ""}>${escapeHtml(v.actionLabel)}</button>
        </div>`;
      // A read-only pair is server-driven (darts timing lock): the phone must
      // never drag it, so the tracks are painted only by `update`.
      if (!v.readOnly) {
        const tracks = container.querySelectorAll<HTMLElement>(".slider-track");
        tracks.forEach((track) => {
          const axis = track.parentElement?.classList.contains("axis-y") ? "y" : "x";
          attachSlider(track, axis, onInput, v.disabled);
        });
      }
      pressKey(container.querySelector<HTMLButtonElement>(".dual-action"), () => {
        if (!v.disabled) onInput({ action: "action" });
      });
    },
    update(container, state) {
      const v = dualView(state);
      const x = container.querySelector<HTMLElement>(".sight-x");
      const y = container.querySelector<HTMLElement>(".sight-y");
      if (x) x.style.left = `${v.x.value * 100}%`;
      if (y) y.style.top = `${v.y.value * 100}%`;
      const tracks = Array.from(container.querySelectorAll<HTMLElement>(".slider-track"));
      for (const track of tracks) {
        const axis = track.parentElement?.classList.contains("axis-y") ? "y" : "x";
        // Read-only markers animate from the server state every frame.
        if (v.readOnly || !isDragging(track)) paintSlider(track, axis === "y" ? v.y.value : v.x.value);
      }
      container.querySelectorAll<HTMLElement>(".slider-wrap.axis-x").forEach((el) => el.classList.toggle("locked", v.xLocked));
      container.querySelectorAll<HTMLElement>(".slider-wrap.axis-y").forEach((el) => el.classList.toggle("locked", v.yLocked));
      const readouts = container.querySelectorAll(".slider-readout");
      readouts.forEach((el, i) => { el.textContent = i === 1 ? v.y.readout : v.x.readout; });
    },
    signature(state) {
      const v = dualView(state);
      return JSON.stringify(["dual", v.x.label, v.y.label, v.actionLabel, v.disabled, v.readOnly, v.hint]);
    },
  };
}

// --- Joystick pad ---

interface PadView { x: number; y: number; label: string; disabled: boolean }

function padView(state: unknown): PadView {
  const p = recordOf(recordOf(state).pad);
  return {
    x: typeof p.x === "number" ? clamp11(p.x) : 0,
    y: typeof p.y === "number" ? clamp11(p.y) : 0,
    label: typeof p.label === "string" ? p.label : "",
    disabled: p.disabled === true,
  };
}

function attachPad(zone: HTMLElement, onInput: (input: unknown) => void, disabled: boolean): void {
  const knob = (): HTMLElement | null => zone.querySelector<HTMLElement>(".pad-knob");
  const paint = (x: number, y: number): void => {
    zone.style.setProperty("--kx", String(x));
    zone.style.setProperty("--ky", String(-y));
    const k = knob();
    if (k) { k.style.setProperty("--kx", String(x)); k.style.setProperty("--ky", String(-y)); }
  };
  dragValue(
    zone,
    (e) => {
      const r = zone.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const radius = Math.max(1, Math.min(r.width, r.height) / 2);
      let x = (e.clientX - cx) / radius;
      let y = -(e.clientY - cy) / radius;
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      return { x: clamp11(x), y: clamp11(y) };
    },
    (x, y, force) => onInput({ pad: { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) }, force }),
    paint,
    disabled,
  );
}

export function createPadLayout(): ControllerLayout {
  return {
    type: "pad",
    render(container, state, onInput) {
      const v = padView(state);
      container.innerHTML = `
        <div class="pad-wrap">
          ${v.label ? `<div class="pad-label">${escapeHtml(v.label)}</div>` : ""}
          <div class="pad ${v.disabled ? "is-disabled" : ""}" style="--kx:${v.x};--ky:${-v.y}">
            <div class="pad-cross"></div>
            <div class="pad-knob" style="--kx:${v.x};--ky:${-v.y}"></div>
          </div>
        </div>`;
      const zone = container.querySelector<HTMLElement>(".pad");
      if (zone) attachPad(zone, onInput, v.disabled);
    },
    update(container, state) {
      const v = padView(state);
      const zone = container.querySelector<HTMLElement>(".pad");
      if (!zone || isDragging(zone)) return;
      zone.style.setProperty("--kx", String(v.x));
      zone.style.setProperty("--ky", String(-v.y));
      const knob = zone.querySelector<HTMLElement>(".pad-knob");
      if (knob) { knob.style.setProperty("--kx", String(v.x)); knob.style.setProperty("--ky", String(-v.y)); }
    },
    signature(state) {
      const v = padView(state);
      return `pad:${v.label}:${v.disabled}`;
    },
  };
}

// --- Aim: joystick + power slider + action button (golf) ---

function aimView(state: unknown): { x: number; y: number; power: number; actionLabel: string; hint: string; disabled: boolean } {
  const a = recordOf(recordOf(state).aim);
  return {
    x: typeof a.x === "number" ? clamp11(a.x) : 0,
    y: typeof a.y === "number" ? clamp11(a.y) : 1,
    power: typeof a.power === "number" ? clamp01(a.power) : 0,
    actionLabel: typeof a.actionLabel === "string" ? a.actionLabel : "SHOOT",
    hint: typeof a.hint === "string" ? a.hint : "",
    disabled: a.disabled === true,
  };
}

export function createAimLayout(): ControllerLayout {
  return {
    type: "aim",
    render(container, state, onInput) {
      const v = aimView(state);
      const powerTrack = `
        <div class="slider-wrap y aim-power">
          <div class="slider-label">Power</div>
          <div class="power-value">${Math.round(v.power * 100)}%</div>
          <div class="slider-track ${v.disabled ? "is-disabled" : ""}" style="--v:${v.power}">
            <div class="slider-fill"></div>
            <div class="slider-knob" style="--v:${v.power}"></div>
          </div>
        </div>`;
      container.innerHTML = `
        <div class="aim">
          ${v.hint ? `<div class="aim-hint">${escapeHtml(v.hint)}</div>` : ""}
          <div class="aim-row">
            <div class="pad aim-pad" style="--kx:${v.x};--ky:${-v.y}">
              <div class="pad-cross"></div>
              <svg viewBox="0 0 100 100" class="aim-compass" aria-hidden="true">
                <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-dasharray="1 5.02" stroke-width="4"/>
                <path d="M45 12 50 6 55 12M45 88 50 94 55 88M12 45 6 50 12 55M88 45 94 50 88 55" fill="none" stroke="currentColor" stroke-width="2"/>
              </svg>
              <div class="pad-knob" style="--kx:${v.x};--ky:${-v.y}"></div>
            </div>
            ${powerTrack}
          </div>
          <button class="action-btn primary aim-action" ${v.disabled ? "disabled" : ""}>${escapeHtml(v.actionLabel)}</button>
        </div>`;
      const zone = container.querySelector<HTMLElement>(".aim-pad");
      if (zone) attachPad(zone, onInput, v.disabled);
      const track = container.querySelector<HTMLElement>(".aim-power .slider-track");
      if (track) attachSlider(track, "y", onInput, v.disabled);
      container.querySelector(".aim-action")?.addEventListener("click", () => {
        if (!v.disabled) onInput({ action: "action" });
      });
    },
    update(container, state) {
      const v = aimView(state);
      const zone = container.querySelector<HTMLElement>(".aim-pad");
      if (zone && !isDragging(zone)) {
        zone.style.setProperty("--kx", String(v.x));
        zone.style.setProperty("--ky", String(-v.y));
        const knob = zone.querySelector<HTMLElement>(".pad-knob");
        if (knob) { knob.style.setProperty("--kx", String(v.x)); knob.style.setProperty("--ky", String(-v.y)); }
      }
      const track = container.querySelector<HTMLElement>(".aim-power .slider-track");
      if (track && !isDragging(track)) paintSlider(track, v.power);
    },
    signature(state) {
      const v = aimView(state);
      return `aim:${v.actionLabel}:${v.hint}:${v.disabled}`;
    },
  };
}

// --- Tap race (mash) ---

function raceView(state: unknown): {
  taps: number; progress: number; label: string; opponent: string; opponentTaps: number;
  finished: boolean; disabled: boolean; countdown: number;
} {
  const r = recordOf(recordOf(state).race);
  return {
    countdown: typeof r.countdown === "number" ? Math.ceil(r.countdown) : 0,
    taps: typeof r.taps === "number" ? r.taps : 0,
    progress: typeof r.progress === "number" ? clamp01(r.progress) : 0,
    label: typeof r.label === "string" ? r.label : "TAP!",
    opponent: typeof r.opponentName === "string" ? r.opponentName : "",
    opponentTaps: typeof r.opponentTaps === "number" ? r.opponentTaps : 0,
    finished: r.finished === true,
    disabled: r.disabled === true || r.finished === true,
  };
}

export function createTapRaceLayout(): ControllerLayout {
  return {
    type: "tap-race",
    render(container, state, onInput) {
      const v = raceView(state);
      container.innerHTML = `
        <div class="race">
          <div class="race-stats">
            <span><strong class="race-count">${v.taps}</strong> taps</span>
            <span class="race-rival">${v.opponent ? `${escapeHtml(v.opponent)} · ${v.opponentTaps}` : ""}</span>
          </div>
          <div class="race-meter"><div class="race-fill" style="width:${Math.round(v.progress * 100)}%"></div></div>
          <button class="race-btn" ${v.disabled ? "disabled" : ""}>
            <svg class="race-flag" viewBox="0 0 36 32" aria-hidden="true">
              <path d="M4 30V3h28v18H4" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
              <path fill="currentColor" d="M4 3h7v6H4zm14 0h7v6h-7zm-7 6h7v6h-7zm14 0h7v6h-7zM4 15h7v6H4zm14 0h7v6h-7z"/>
            </svg>
            <span class="race-caption">${v.countdown || escapeHtml(v.label)}</span>
          </button>
        </div>`;
      pressKey(container.querySelector<HTMLButtonElement>(".race-btn"), () => onInput({ tap: true }));
    },
    update(container, state) {
      const v = raceView(state);
      const fill = container.querySelector<HTMLElement>(".race-fill");
      if (fill) fill.style.width = `${Math.round(v.progress * 100)}%`;
      const count = container.querySelector(".race-count");
      if (count) count.textContent = String(v.taps);
      const rival = container.querySelector(".race-rival");
      if (rival) rival.textContent = v.opponent ? `${v.opponent} · ${v.opponentTaps}` : "";
      const caption = container.querySelector(".race-caption");
      if (caption) caption.textContent = String(v.countdown || v.label);
      const btn = container.querySelector<HTMLButtonElement>(".race-btn");
      if (btn) btn.disabled = v.disabled;
    },
    signature(state) {
      const v = raceView(state);
      return `race:${v.label}`;
    },
  };
}

// --- Board (shared tile grid: guess who, card tables, any pick-and-mark game) ---

interface BoardTile { id: string; label: string; image?: string; marked?: boolean; selected?: boolean }

function boardView(state: unknown): {
  title: string; subtitle: string; hint: string; tiles: BoardTile[];
  choices: Array<{ id: string; label: string }>; mode: "flip" | "pick"; disabled: boolean;
} {
  const b = recordOf(recordOf(state).board);
  const tiles = Array.isArray(b.tiles)
    ? (b.tiles as Array<Record<string, unknown>>).map((t) => ({
        id: String(t.id ?? ""),
        label: String(t.label ?? t.id ?? ""),
        image: typeof t.image === "string" ? t.image : undefined,
        marked: t.marked === true,
        selected: t.selected === true,
      }))
    : [];
  const choices = Array.isArray(b.choices)
    ? (b.choices as Array<Record<string, unknown>>).map((c) => ({ id: String(c.id ?? ""), label: String(c.label ?? "") }))
    : [];
  return {
    title: typeof b.title === "string" ? b.title : "",
    subtitle: typeof b.subtitle === "string" ? b.subtitle : "",
    hint: typeof b.hint === "string" ? b.hint : "",
    tiles,
    choices,
    mode: b.mode === "pick" ? "pick" : "flip",
    disabled: b.disabled === true,
  };
}

export function createBoardLayout(): ControllerLayout {
  return {
    type: "board",
    render(container, state, onInput) {
      const v = boardView(state);
      container.innerHTML = `
        <div class="board">
          ${v.title ? `<div class="board-title">${escapeHtml(v.title)}</div>` : ""}
          ${v.subtitle ? `<div class="board-subtitle">${escapeHtml(v.subtitle)}</div>` : ""}
          ${v.hint ? `<div class="board-hint">${escapeHtml(v.hint)}</div>` : ""}
          <div class="board-grid">
            ${v.tiles.map((t) => `
              <button class="board-tile ${t.marked ? "marked" : ""} ${t.selected ? "selected" : ""}"
                data-id="${escapeHtml(t.id)}" ${v.disabled ? "disabled" : ""}>
                ${t.image
                  ? `<img class="board-img" src="${escapeHtml(t.image)}" alt="${escapeHtml(t.label)}" />`
                  : `<span class="board-initial">${escapeHtml(t.label.slice(0, 2))}</span>`}
                <span class="board-name">${escapeHtml(t.label)}</span>
              </button>`).join("")}
          </div>
          ${v.choices.length ? `
            <div class="board-choices">
              ${v.choices.map((c) => `<button class="choice-btn" data-choice="${escapeHtml(c.id)}" ${v.disabled ? "disabled" : ""}>${escapeHtml(c.label)}</button>`).join("")}
            </div>` : ""}
        </div>`;
      container.querySelectorAll<HTMLButtonElement>(".board-tile").forEach((tile) => {
        tile.addEventListener("click", () => {
          if (v.disabled) return;
          onInput({ board: { id: tile.dataset.id, action: v.mode } });
        });
      });
      container.querySelectorAll<HTMLButtonElement>(".board-choices .choice-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (v.disabled) return;
          onInput({ choice: btn.dataset.choice });
        });
      });
    },
    update(container, state) {
      const v = boardView(state);
      const tiles = container.querySelectorAll<HTMLButtonElement>(".board-tile");
      tiles.forEach((tile) => {
        const t = v.tiles.find((x) => x.id === tile.dataset.id);
        if (!t) return;
        tile.classList.toggle("marked", !!t.marked);
        tile.classList.toggle("selected", !!t.selected);
        tile.disabled = v.disabled;
      });
    },
    signature(state) {
      const v = boardView(state);
      return JSON.stringify({
        // A turn can add or remove the optional instructions entirely.
        title: v.title, subtitle: v.subtitle, hint: v.hint,
        t: v.tiles.map((t) => `${t.id}|${t.label}|${t.image ?? ""}`),
        c: v.choices.map((c) => `${c.id}|${c.label}`),
        mode: v.mode,
        disabled: v.disabled,
      });
    },
  };
}

// --- Numpad (poker bets and any stack/amount entry) ---

function numpadView(state: unknown): {
  label: string; min: number; max: number; value: number; presets: number[]; disabled: boolean;
} {
  const n = recordOf(recordOf(state).numpad);
  const min = typeof n.min === "number" ? Math.max(0, Math.floor(n.min)) : 0;
  const max = typeof n.max === "number" ? Math.max(min, Math.floor(n.max)) : 999;
  const value = typeof n.value === "number" ? Math.min(max, Math.max(min, Math.floor(n.value))) : min;
  return {
    label: typeof n.label === "string" ? n.label : "Amount",
    min,
    max,
    value,
    presets: Array.isArray(n.presets) ? (n.presets as unknown[]).filter((x): x is number => typeof x === "number") : [],
    disabled: n.disabled === true,
  };
}

export function createNumpadLayout(): ControllerLayout {
  return {
    type: "numpad",
    render(container, state, onInput) {
      const v = numpadView(state);
      container.innerHTML = `
        <div class="numpad" data-value="${v.value}">
          <div class="numpad-label">${escapeHtml(v.label)}</div>
          <div class="numpad-display"><span class="numpad-value">${v.value}</span><span class="numpad-range">${v.min}–${v.max}</span></div>
          ${v.presets.length ? `<div class="numpad-presets">${v.presets.map((p) => `<button class="numpad-preset" data-preset="${p}" ${v.disabled ? "disabled" : ""}>${p}</button>`).join("")}</div>` : ""}
          <div class="numpad-keys">
            ${["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "<"].map((k) => `<button class="numpad-key" data-key="${k}" ${v.disabled ? "disabled" : ""}>${k}</button>`).join("")}
          </div>
          <button class="action-btn primary numpad-submit" ${v.disabled ? "disabled" : ""}>Confirm</button>
        </div>`;

      const root = container.querySelector<HTMLElement>(".numpad")!;
      const display = container.querySelector<HTMLElement>(".numpad-value")!;
      const submit = container.querySelector<HTMLButtonElement>(".numpad-submit")!;
      // Allow partial amounts below the minimum while typing. The initial
      // amount and presets are ready to submit or replace with a fresh number.
      let replace = true;
      const setValue = (next: number): void => {
        const clamped = Math.min(v.max, Math.max(0, Math.floor(next)));
        root.dataset.value = String(clamped);
        display.textContent = String(clamped);
        submit.disabled = v.disabled || clamped < v.min;
      };
      const current = (): number => Number(root.dataset.value ?? v.value);

      container.querySelectorAll<HTMLButtonElement>(".numpad-key").forEach((key) => {
        key.addEventListener("click", () => {
          if (v.disabled) return;
          const k = key.dataset.key ?? "";
          if (k === "C") setValue(0);
          else if (k === "<") setValue(Math.floor(current() / 10));
          else setValue((replace ? 0 : current() * 10) + Number(k));
          replace = false;
        });
      });
      container.querySelectorAll<HTMLButtonElement>(".numpad-preset").forEach((preset) => {
        preset.addEventListener("click", () => {
          if (v.disabled) return;
          setValue(Number(preset.dataset.preset ?? v.min));
          replace = true;
        });
      });
      submit.addEventListener("click", () => {
        if (!submit.disabled) onInput({ amount: current() });
      });
    },
    update(_container, _state) {},
    signature(state) {
      const v = numpadView(state);
      return `numpad:${v.label}:${v.min}:${v.max}:${v.presets.join(",")}:${v.disabled}`;
    },
  };
}

// --- Canvas (vector strokes, never raster) ---

interface InkStroke { points: [number, number][]; color: string; width?: number }
const palette = [
  ["#111111", "Black"], ["#e23b3b", "Red"], ["#f0a500", "Orange"],
  ["#2f9e44", "Green"], ["#2f6fed", "Blue"], ["#c42779", "Pink"],
];

function canvasView(state: unknown) {
  const c = recordOf(recordOf(state).canvas);
  return {
    prompt: typeof c.prompt === "string" ? c.prompt : "",
    color: typeof c.color === "string" ? c.color : "#111111",
    disabled: c.disabled === true,
    strokes: Array.isArray(c.strokes) ? c.strokes as InkStroke[] : null,
  };
}

/** The phone receives a private vector snapshot on join and edits. Other
 * frames omit the ink, leaving the current draft and brush untouched. */
export function createCanvasLayout(): ControllerLayout {
  const editors = new WeakMap<HTMLElement, (strokes: InkStroke[]) => void>();
  return {
    type: "canvas",
    render(container, state, onInput) {
      const v = canvasView(state);
      container.innerHTML = `
        <div class="canvas-wrap">
          ${v.prompt ? `<h2 class="canvas-prompt">${escapeHtml(v.prompt)}</h2>` : ""}
          <canvas class="draw-surface" aria-label="Drawing area"></canvas>
          <div class="canvas-tools">
            <div class="canvas-colors" role="group" aria-label="Ink colour">
              ${palette.map(([c, name]) => `
                <button class="canvas-swatch ${c === v.color ? "active" : ""}" data-color="${c}" style="--swatch:${c}" aria-label="${name}" aria-pressed="${c === v.color}" ${v.disabled ? "disabled" : ""}></button>`).join("")}
            </div>
            <div class="canvas-sizes" role="group" aria-label="Brush size">
              ${[3, 6, 12].map(w => `<button class="canvas-size ${w === 6 ? "active" : ""}" data-width="${w}" aria-label="${w} pixel brush" aria-pressed="${w === 6}" ${v.disabled ? "disabled" : ""}><span style="--dot:${w}px"></span></button>`).join("")}
            </div>
            <button class="action-btn" data-edit="undo">Undo</button>
            <button class="action-btn clear-drawing" data-edit="clear">Clear</button>
          </div>
          <button class="primary" data-edit="action">Send drawing</button>
        </div>`;

      const canvas = container.querySelector<HTMLCanvasElement>(".draw-surface")!;
      // A fixed logical coordinate system keeps stroke sizes and positions
      // consistent through orientation changes, including high-DPI phones.
      canvas.width = canvas.height = Math.max(600, Math.min(1200, Math.ceil(460 * window.devicePixelRatio)));
      const ctx = canvas.getContext("2d")!;
      ctx.scale(canvas.width / 600, canvas.height / 600);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      let colour = v.color;
      let width = 6;
      let history = v.strokes ?? [];
      let pointer: number | null = null;
      let live: InkStroke | null = null;
      const commands = container.querySelectorAll<HTMLButtonElement>("[data-edit]");
      const tools = container.querySelectorAll<HTMLButtonElement>(".canvas-swatch, .canvas-size");
      const refreshTools = () => {
        commands.forEach(btn => { btn.disabled = v.disabled || !history.length || !!live; });
        tools.forEach(tool => { tool.disabled = v.disabled || !!live; });
      };
      tools.forEach(tool => {
        tool.addEventListener("click", () => {
          colour = tool.dataset.color ?? colour;
          width = Number(tool.dataset.width ?? width);
          tools.forEach(btn => {
            const active = btn.dataset.color === colour || Number(btn.dataset.width) === width;
            btn.classList.toggle("active", active);
            btn.setAttribute("aria-pressed", String(active));
          });
        });
      });

      const ink = (stroke: InkStroke, from = 0) => {
        if (!stroke.points.length) return;
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.width ?? 6;
        ctx.beginPath();
        const start = stroke.points[from];
        ctx.moveTo(start[0] * 600, start[1] * 600);
        for (let i = from; i < stroke.points.length; i++) {
          const [x, y] = stroke.points[i];
          ctx.lineTo(x * 600, y * 600);
        }
        ctx.stroke();
      };
      const repaint = (strokes: InkStroke[]) => {
        history = strokes;
        ctx.clearRect(0, 0, 600, 600);
        for (const stroke of history) ink(stroke);
        if (live) ink(live);
        refreshTools();
      };
      editors.set(container, repaint);
      repaint(history);

      const append = (e: PointerEvent) => {
        if (!live || pointer !== e.pointerId) return;
        const r = canvas.getBoundingClientRect();
        const start = Math.max(0, live.points.length - 1);
        const samples = e.getCoalescedEvents?.();
        for (const sample of samples?.length ? samples : [e]) {
          live.points.push([clamp01((sample.clientX - r.left) / r.width), clamp01((sample.clientY - r.top) / r.height)]);
        }
        // Draw only the new segment. Never clear previous strokes on a move.
        ink(live, start);
      };
      canvas.addEventListener("pointerdown", e => {
        if (v.disabled || live || e.button !== 0) return;
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        pointer = e.pointerId;
        live = { points: [], color: colour, width };
        refreshTools();
        append(e);
      });
      canvas.addEventListener("pointermove", append);
      const finish = (e: PointerEvent) => {
        if (!live || pointer !== e.pointerId) return;
        if (e.type === "pointerup") append(e);
        const stroke = live;
        live = null;
        pointer = null;
        const points = stroke.points;
        // Match the server budget, preserving the endpoint on long curves.
        const n = Math.max(2, Math.min(300, points.length));
        stroke.points = Array.from({ length: n }, (_, i) => {
          const [x, y] = points[Math.round(i * (points.length - 1) / (n - 1))];
          return [Number(x.toFixed(3)), Number(y.toFixed(3))];
        });
        repaint([...history.slice(-199), stroke]);
        onInput({ stroke });
      };
      canvas.addEventListener("pointerup", finish);
      canvas.addEventListener("pointercancel", finish);
      canvas.addEventListener("lostpointercapture", finish);
      commands.forEach(btn => {
        btn.onclick = () => {
          if (btn.disabled) return;
          const action = btn.dataset.edit;
          if (action === "clear") {
            if (!confirm("Clear the whole drawing?")) return;
            repaint([]);
          }
          if (action === "undo") repaint(history.slice(0, -1));
          onInput({ action });
        };
      });
    },
    update(container, state) {
      const { strokes } = canvasView(state);
      if (strokes) editors.get(container)?.(strokes);
    },
    signature(state) {
      const v = canvasView(state);
      return JSON.stringify(["canvas", recordOf(state).round, v.prompt, v.color, v.disabled]);
    },
  };
}

// --- Chat (private per-player messages) ---

function chatView(state: unknown): {
  contacts: Array<{ id: string; name: string }>;
  thread: Array<{ from: string; text: string }>;
  remaining: number;
  lolMessageId?: string | null;
  disabled: boolean;
  placeholder: string;
} {
  const c = recordOf(recordOf(state).chat);
  const contacts = Array.isArray(c.contacts)
    ? (c.contacts as Array<Record<string, unknown>>).map((x) => ({ id: String(x.id ?? ""), name: String(x.name ?? "") }))
    : [];
  const thread = Array.isArray(c.thread)
    ? (c.thread as Array<Record<string, unknown>>).map((m) => ({ from: String(m.from ?? ""), text: String(m.text ?? "") }))
    : [];
  return {
    contacts,
    thread,
    remaining: typeof c.remaining === "number" ? c.remaining : -1,
    lolMessageId: c.lolMessageId === null || typeof c.lolMessageId === "string" ? c.lolMessageId : undefined,
    disabled: c.disabled === true,
    placeholder: typeof c.placeholder === "string" ? c.placeholder : "Message…",
  };
}

export function createChatLayout(): ControllerLayout {
  return {
    type: "chat",
    render(container, state, onInput) {
      const v = chatView(state);
      const first = v.contacts[0];
      const locked = v.disabled || !first || v.remaining === 0;
      container.innerHTML = `
        <div class="chat" data-to="${escapeHtml(first?.id ?? "")}">
          <div class="chat-contacts">
            ${v.contacts.map((c, i) => `<button class="chat-contact ${i === 0 ? "active" : ""}" data-id="${escapeHtml(c.id)}" ${v.disabled ? "disabled" : ""}>${escapeHtml(c.name)}</button>`).join("")}
          </div>
          <div class="chat-thread"></div>
          <button class="action-btn chat-lol" hidden disabled>LOL · Last message</button>
          <div class="chat-compose">
            <input class="chat-input" type="text" maxlength="180" aria-label="Message" placeholder="${escapeHtml(v.placeholder)}" ${locked ? "disabled" : ""} />
            <button class="action-btn primary chat-send" ${locked ? "disabled" : ""}>Send</button>
          </div>
          ${v.remaining >= 0 ? `<div class="chat-remaining">${v.remaining} messages left</div>` : ""}
        </div>`;

      const root = container.querySelector<HTMLElement>(".chat")!;
      const input = container.querySelector<HTMLInputElement>(".chat-input")!;
      this.update(container, state);
      const lol = container.querySelector<HTMLButtonElement>(".chat-lol")!;
      lol.addEventListener("click", () => {
        const { messageId } = lol.dataset;
        if (!messageId || lol.disabled || lol.hidden) return;
        lol.disabled = true;
        onInput({ action: "lol", messageId });
      });

      container.querySelectorAll<HTMLButtonElement>(".chat-contact").forEach((btn) => {
        btn.addEventListener("click", () => {
          container.querySelectorAll(".chat-contact").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          root.dataset.to = btn.dataset.id ?? "";
        });
      });
      const sendMessage = (): void => {
        const text = input.value.trim();
        const to = root.dataset.to ?? "";
        if (!text || !to || input.disabled) return;
        onInput({ chat: { to, text } });
        input.value = "";
      };
      container.querySelector(".chat-send")?.addEventListener("click", sendMessage);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); sendMessage(); }
      });
    },
    update(container, state) {
      const v = chatView(state);
      const threadEl = container.querySelector<HTMLElement>(".chat-thread");
      if (threadEl) {
        threadEl.innerHTML = v.thread.map((m) => `<div class="chat-msg"><b>${escapeHtml(m.from)}</b> ${escapeHtml(m.text)}</div>`).join("");
        threadEl.scrollTop = threadEl.scrollHeight;
      }
      const lol = container.querySelector<HTMLButtonElement>(".chat-lol")!;
      lol.dataset.messageId = v.lolMessageId ?? "";
      lol.hidden = v.lolMessageId === undefined;
      lol.disabled = v.disabled || !v.lolMessageId;
      container.querySelectorAll<HTMLButtonElement>(".chat-contact").forEach(contact => {
        contact.disabled = v.disabled;
      });
      const remaining = container.querySelector(".chat-remaining");
      if (remaining && v.remaining >= 0) remaining.textContent = `${v.remaining} messages left`;
      container.querySelectorAll<HTMLInputElement | HTMLButtonElement>(".chat-input, .chat-send").forEach(el => {
        el.disabled = v.disabled || !v.contacts.length || v.remaining === 0;
      });
    },
    signature(state) {
      const v = chatView(state);
      // Preserve the chosen recipient and draft when a message spends quota.
      return JSON.stringify([v.contacts, v.placeholder, v.remaining >= 0]);
    },
  };
}


// --- Rank (build an ordering by tapping items in sequence) ---

interface RankView {
  items: Array<{ id: string; label: string; link: boolean }>;
  order: string[];
  submitLabel: string;
  disabled: boolean;
  hasSubmitted: boolean;
  min: number;
  max: number;
  minChips: number;
  maxChips: number;
  maxLinks: number;
}

function rankView(state: unknown): RankView {
  const r = recordOf(recordOf(state).rank);
  const items = Array.isArray(r.items)
    ? (r.items as Array<Record<string, unknown>>).map((x) => ({ id: String(x.id ?? ""), label: String(x.label ?? x.id ?? ""), link: x.link === true }))
    : [];
  const order = Array.isArray(r.order) ? (r.order as unknown[]).map(String) : [];
  return {
    items,
    order: order.filter((id) => items.some((i) => i.id === id)),
    submitLabel: typeof r.submitLabel === "string" ? r.submitLabel : "Submit",
    disabled: r.disabled === true || r.hasSubmitted === true,
    hasSubmitted: r.hasSubmitted === true,
    minChips: typeof r.minChips === "number" ? r.minChips : 0,
    maxChips: typeof r.maxChips === "number" ? r.maxChips : items.length,
    maxLinks: typeof r.maxLinks === "number" ? r.maxLinks : items.length,
    min: typeof r.min === "number" ? Math.max(1, Math.floor(r.min)) : items.length,
    max: typeof r.max === "number" ? Math.max(1, Math.floor(r.max)) : items.length,
  };
}

export function createRankLayout(): ControllerLayout {
  return {
    type: "rank",
    render(container, state, onInput) {
      const v = rankView(state);
      let order = [...v.order];

      const linkIds = new Set(v.items.filter(item => item.link).map(item => item.id));
      const label = (id: string, text: string) =>
        (linkIds.has(id) ? '<span class="rank-link">Link · </span>' : "") + escapeHtml(text);
      const paint = (): void => {
        const links = order.filter(id => linkIds.has(id)).length;
        const chips = order.length - links;
        const valid = !v.disabled && order.length >= v.min && order.length <= v.max
          && chips >= v.minChips && chips <= v.maxChips && links <= v.maxLinks;
        const counts = linkIds.size ? `${chips} chip${chips === 1 ? "" : "s"} · ${links} link${links === 1 ? "" : "s"}` : "";
        const placed = order
          .map((id, i) => {
            const item = v.items.find((x) => x.id === id);
            return `<button class="rank-slot" data-id="${escapeHtml(id)}" ${v.disabled ? "disabled" : ""}><span class="rank-pos">${i + 1}</span><span class="rank-name">${label(id, item?.label ?? id)}</span></button>`;
          })
          .join("");
        const pool = v.items
          .filter((item) => !order.includes(item.id))
          .map((item) => {
            const full = order.length >= v.max || (item.link ? links >= v.maxLinks : chips >= v.maxChips);
            return `<button class="rank-item" data-id="${escapeHtml(item.id)}" ${full || v.disabled ? "disabled" : ""}>${label(item.id, item.label)}</button>`;
          })
          .join("");
        container.innerHTML = `
          <div class="rank">
            ${counts || v.hasSubmitted ? `<p class="rank-count" role="status">${v.hasSubmitted ? "Answer sent" : counts}</p>` : ""}
            <div class="rank-slots">${placed || `<div class="rank-empty">${v.disabled ? "…" : "Tap items below in order"}</div>`}</div>
            ${pool && !v.hasSubmitted ? `<div class="rank-pool">${pool}</div>` : ""}
            ${v.hasSubmitted ? "" : `<div class="rank-actions">
              <button class="action-btn rank-reset" ${v.disabled ? "disabled" : ""}>Reset</button>
              <button class="action-btn primary rank-submit" ${!valid ? "disabled" : ""}>${escapeHtml(v.submitLabel)}</button>
            </div>`}
          </div>`;

        container.querySelectorAll<HTMLButtonElement>(".rank-item").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (v.disabled) return;
            const id = btn.dataset.id ?? "";
            if (id && !order.includes(id)) { order.push(id); paint(); }
          });
        });
        container.querySelectorAll<HTMLButtonElement>(".rank-slot").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (v.disabled) return;
            const id = btn.dataset.id ?? "";
            order = order.filter((x) => x !== id);
            paint();
          });
        });
        container.querySelector(".rank-reset")?.addEventListener("click", () => {
          if (v.disabled) return;
          order = [];
          paint();
        });
        container.querySelector(".rank-submit")?.addEventListener("click", () => {
          if (!valid) return;
          onInput({ rank: { order } });
        });
      };

      paint();
    },
    update(_container, _state) {},
    signature(state) {
      const v = rankView(state);
      return JSON.stringify(v);
    },
  };
}


// --- Role (a private card revealed only while the button is held) ---

interface RoleView { title: string; body: string; holdLabel: string; secret: boolean }

function roleView(state: unknown): RoleView {
  const r = recordOf(recordOf(state).role);
  return {
    title: typeof r.title === "string" ? r.title : "Your card",
    body: typeof r.body === "string" ? r.body : "",
    holdLabel: typeof r.holdLabel === "string" ? r.holdLabel : "HOLD TO VIEW",
    secret: r.secret === true,
  };
}

export function createRoleLayout(): ControllerLayout {
  return {
    type: "role",
    render(container, state) {
      const v = roleView(state);
      container.innerHTML = `
        <div class="role ${v.secret ? "secret" : ""}">
          <div class="role-card">
            <div class="role-title">${escapeHtml(v.title)}</div>
            <div class="role-body">${escapeHtml(v.body)}</div>
          </div>
          <button class="role-hold">${escapeHtml(v.holdLabel)}</button>
          <div class="role-hint">Only you can see this. Keep it covered.</div>
        </div>`;
      const hold = container.querySelector<HTMLElement>(".role-hold");
      const card = container.querySelector<HTMLElement>(".role-card");
      const show = (): void => { card?.classList.add("visible"); };
      const hide = (): void => { card?.classList.remove("visible"); };
      hold?.addEventListener("pointerdown", (e) => { e.preventDefault(); show(); });
      hold?.addEventListener("pointerup", hide);
      hold?.addEventListener("pointerleave", hide);
      hold?.addEventListener("pointercancel", hide);
      hold?.addEventListener("lostpointercapture", hide);
      hold?.addEventListener("blur", hide);
      hold?.addEventListener("keydown", event => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          show();
        }
      });
      hold?.addEventListener("keyup", event => {
        if (event.key === " " || event.key === "Enter") hide();
      });
    },
    update(_container, _state) {},
    signature(state) {
      const v = roleView(state);
      return `role:${v.title}:${v.body}:${v.secret}`;
    },
  };
}

// --- Registry ---
export const controllerLayouts = new Map<ControllerType, ControllerLayout>([
  ["one-button", createOneButtonLayout()],
  ["left-right", createLeftRightLayout()],
  ["dpad", createDpadLayout()],
  ["text", createTextLayout()],
  ["choice", createChoiceLayout()],
  ["private-grid", createPrivateGridLayout()],
  ["card-hand", createCardHandLayout()],
  ["slider", createSliderLayout()],
  ["dual-slider", createDualSliderLayout()],
  ["pad", createPadLayout()],
  ["aim", createAimLayout()],
  ["tap-race", createTapRaceLayout()],
  ["board", createBoardLayout()],
  ["numpad", createNumpadLayout()],
  ["canvas", createCanvasLayout()],
  ["chat", createChatLayout()],
  ["rank", createRankLayout()],
  ["role", createRoleLayout()],
]);

export function getLayout(type: ControllerType): ControllerLayout {
  return controllerLayouts.get(type) ?? createOneButtonLayout();
}
