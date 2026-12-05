import { Api, TelegramApiError, type Message, type Update } from "node-telegram-bot-api";

export type AlbumMessage = Message & { album: Message[] };
export type AlbumUpdate = Update & { message: AlbumMessage };

type GroupUpdate = Update & { message: Message & { media_group_id: string } };

export function isGroupUpdate(update: Update): update is GroupUpdate {
    const msg = (update as { message?: Message }).message;
    return !!msg?.media_group_id && !!(msg.photo || msg.video || msg.document);
}

export function isAlbumUpdate(update: Update): update is AlbumUpdate {
    const msg = (update as { message?: AlbumMessage }).message;
    return !!msg && Array.isArray(msg.album);
}

const GRACE_MS = 5000;
const BATCH_TIMEOUT_S = 30;
const BATCH_LIMIT = 100;

function makeAlbumUpdate(first: GroupUpdate, items: Message[]): AlbumUpdate {
    return { ...first, message: { ...first.message, album: items } };
}

function delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

type BatchResult = { updates?: Update[]; error?: unknown };

export async function* albumUpdates(api: Api, graceMs: number = GRACE_MS): AsyncGenerator<Update> {
    let offset: number | undefined;
    const stragglers = new Map<string, { updates: GroupUpdate[]; timer: NodeJS.Timeout }>();
    const late: AlbumUpdate[] = [];
    let notifyLate: (() => void) | null = null;
    let inflight: Promise<BatchResult> | null = null;

    const flushLate = (updates: GroupUpdate[]) => {
        late.push(makeAlbumUpdate(updates[0], updates.map(u => u.message)));
        notifyLate?.();
    };

    const armGrace = (id: string, updates: GroupUpdate[]) => {
        stragglers.set(id, {
            updates,
            timer: setTimeout(() => {
                stragglers.delete(id);
                flushLate(updates);
            }, graceMs)
        });
    };

    while (true) {
        if (late.length > 0) {
            for (const update of late.splice(0)) {
                yield update;
            }
            continue;
        }

        const batchPromise: Promise<BatchResult> = inflight ?? api
            .getUpdates({ offset, limit: BATCH_LIMIT, timeout: BATCH_TIMEOUT_S })
            .then(updates => ({ updates }))
            .catch(error => ({ error }));
        inflight = null;

        const latePromise = new Promise<{ late: true }>(resolve => {
            notifyLate = () => resolve({ late: true });
        });
        const result = await Promise.race([batchPromise, latePromise]);
        if ("late" in result) {
            inflight = batchPromise;
            continue;
        }

        if (result.error !== undefined) {
            const error = result.error;
            if (error instanceof TelegramApiError && error.errorCode === 429) {
                await delay((error.retryAfter ?? 3) * 1000);
                continue;
            }
            throw error;
        }

        const updates = result.updates ?? [];
        const pending = new Map<string, GroupUpdate[]>();
        const out: Update[] = [];

        for (const update of updates) {
            if (isGroupUpdate(update)) {
                const id = update.message.media_group_id;
                const straggler = stragglers.get(id);
                if (straggler) {
                    clearTimeout(straggler.timer);
                    stragglers.delete(id);
                    pending.set(id, [...straggler.updates, update]);
                    continue;
                }
                const list = pending.get(id) ?? [];
                list.push(update);
                pending.set(id, list);
            } else {
                for (const [id, list] of pending) {
                    out.push(makeAlbumUpdate(list[0], list.map(u => u.message)));
                    pending.delete(id);
                }
                out.push(update);
            }
        }

        const last = updates[updates.length - 1];
        const endedOnGroupItem = !!last && isGroupUpdate(last);
        for (const [id, list] of pending) {
            if (!endedOnGroupItem) {
                out.push(makeAlbumUpdate(list[0], list.map(u => u.message)));
            } else {
                armGrace(id, list);
            }
        }

        for (const update of out) {
            yield update;
        }
        if (updates.length > 0) {
            offset = updates[updates.length - 1].update_id + 1;
        }
    }
}
