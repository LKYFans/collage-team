// Saving the blocks on a canvas as they change.
//
// Each block has one lane. An edit joins what is waiting there and goes out
// after its own wait: at once for a drop or a rename, a second for typing,
// which later keys don't push back, so someone who never stops typing is still
// saved every second. One write per block is out at a time, so an older one
// can't land last. A write that didn't get through is sent again, with anything
// typed since, until it does. One the database refused is dropped and said,
// because it would be refused again.

import type { Block, BlockPatch } from "./types";

interface Lane {
  waiting: BlockPatch | null;
  sending: BlockPatch | null;
  /** When `waiting` goes out, in ms since the epoch. */
  due: number;
  timer: ReturnType<typeof setTimeout> | null;
  /** The write that is out now. Never rejects. */
  out: Promise<void> | null;
  failures: number;
}

export interface SaverHooks {
  send: (id: string, patch: BlockPatch) => Promise<Block>;
  /** Whether a failed send was read and refused, rather than lost on the way. */
  isRefusal: (e: unknown) => boolean;
  saved: (row: Block) => void;
  refused: (id: string, e: unknown) => void;
  /** Something unsaved changed: patched() or trouble() may answer differently. */
  changed: () => void;
}

const RETRY_MS = 1_000;
const RETRY_MAX_MS = 15_000;

export class BlockSaver {
  private lanes = new Map<string, Lane>();

  constructor(private readonly hooks: SaverHooks) {}

  /** Change a block, on the database within `wait` ms. */
  edit(id: string, patch: BlockPatch, wait: number): void {
    const lane = this.lane(id);
    lane.waiting = { ...lane.waiting, ...patch };
    this.schedule(id, lane, wait);
    this.hooks.changed();
  }

  /** The block as the student has it: what the database has, under what it doesn't have yet. */
  patched(block: Block): Block {
    const lane = this.lanes.get(block.id);
    return lane?.waiting || lane?.sending ? { ...block, ...lane.sending, ...lane.waiting } : block;
  }

  /** Whether a write is failing to get through. */
  get trouble(): boolean {
    return [...this.lanes.values()].some((l) => l.failures > 0);
  }

  /** Everything the database may not have, for a page that is closing. */
  unsaved(): [id: string, patch: BlockPatch][] {
    return [...this.lanes].flatMap(([id, l]): [string, BlockPatch][] =>
      l.waiting || l.sending ? [[id, { ...l.sending, ...l.waiting }]] : [],
    );
  }

  /** Send everything waiting now, and resolve once each has been tried. */
  async flush(): Promise<void> {
    await Promise.all(
      [...this.lanes].map(async ([id, lane]) => {
        await lane.out;
        if (lane.waiting) await this.send(id, lane);
      }),
    );
  }

  /** Forget a block: it was removed. */
  drop(id: string): void {
    const lane = this.lanes.get(id);
    if (!lane) return;
    if (lane.timer) clearTimeout(lane.timer);
    this.lanes.delete(id);
    this.hooks.changed();
  }

  private lane(id: string): Lane {
    let lane = this.lanes.get(id);
    if (!lane) {
      lane = { waiting: null, sending: null, due: Infinity, timer: null, out: null, failures: 0 };
      this.lanes.set(id, lane);
    }
    return lane;
  }

  private schedule(id: string, lane: Lane, wait: number): void {
    const due = Date.now() + wait;
    if (lane.timer) {
      if (lane.due <= due) return;
      clearTimeout(lane.timer);
    }
    lane.due = due;
    lane.timer = setTimeout(() => {
      lane.timer = null;
      // Behind a write that is still out, this one goes when that lands.
      if (!lane.sending) void this.send(id, lane);
    }, wait);
  }

  private send(id: string, lane: Lane): Promise<void> {
    if (lane.timer) clearTimeout(lane.timer);
    lane.timer = null;
    const patch = lane.waiting;
    if (!patch) return Promise.resolve();
    lane.waiting = null;
    lane.sending = patch;
    lane.out = this.hooks.send(id, patch).then(
      (row) => {
        lane.failures = 0;
        this.landed(id, lane, () => this.hooks.saved(row));
      },
      (e: unknown) => {
        if (this.hooks.isRefusal(e)) {
          lane.failures = 0;
          this.landed(id, lane, () => this.hooks.refused(id, e));
          return;
        }
        lane.failures += 1;
        lane.waiting = { ...patch, ...lane.waiting };
        this.landed(id, lane, () => undefined, Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (lane.failures - 1)));
      },
    );
    return lane.out;
  }

  /** The write that was out is over, and `retryIn` when it has to go again. */
  private landed(id: string, lane: Lane, tell: () => void, retryIn?: number): void {
    lane.sending = null;
    lane.out = null;
    if (this.lanes.get(id) !== lane) return;
    tell();
    if (retryIn !== undefined && lane.timer) {
      clearTimeout(lane.timer);
      lane.timer = null;
    }
    if (lane.waiting && !lane.timer) this.schedule(id, lane, retryIn ?? 0);
    this.hooks.changed();
  }
}
