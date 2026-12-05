import { InputMessage, Callback } from "./message";
import { State } from "./state";
import { StartState } from "../states/start-state";
import { INFO } from "./logger";

export class Chat {
    private dialogs: {[key: string]: State}; // userId: state
    private chatId: string;

    constructor(chatId: string) {
        this.dialogs = {};
        this.chatId = chatId;
    }

    public async inputText(userId: string, message: InputMessage): Promise<void> {
        INFO("User sent message", {chatId: this.chatId, userId, text: message.text, media: message.media?.length});
        const dialog = this.getDialog(userId);
        this.dialogs[userId] = await dialog.text(message);
    }

    public async enter(userId: string, state: typeof State, args?: string[]) {
        const dialog = this.getDialog(userId, state);
        this.dialogs[userId] = await dialog.enter(args);
    }

    public async inputButton(userId: string, callback: Callback): Promise<void> {
        INFO("User pushed button", {chatId: this.chatId, text: callback.data});
        const dialog = this.getDialog(userId);
        this.dialogs[userId] = await dialog.button(callback);
    }

    private getDialog(userId: string, state?: typeof State) {
        let dialog = this.dialogs[userId];
        if (!dialog || state) {
            const dialogId = {
                userId: userId,
                chatId: this.chatId
            }
            dialog = state? new state(dialogId) : new StartState(dialogId);
            this.dialogs[userId] = dialog;
        }
        return dialog;
    }
}
