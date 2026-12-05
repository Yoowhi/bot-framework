import { Bot } from "node-telegram-bot-api";
import { State } from "../state";
import { DEBUG, ERROR, INFO, WARN } from "../logger";
import { Chat } from "../chat";
import { UserEntity } from "../../entity/user.entity";
import { ChatEntity } from "../../entity/chat.entity";
import { FileEntity, FileType } from "../../entity/file.entity";
import { MediaFile } from "../message";
import { albumUpdates, isAlbumUpdate } from "./album-source";

type Command = {stateClass: typeof State, description: string};
type Commands = { "/start": Command, [key: string]: Command };

export interface BotConfig {
    token: string;
    mediaGroupHandlerTimeout?: number;
}

export type DialogID= {
    userId: string,
    chatId: string
}

let bot: Bot;
let commandMap: Map<keyof Commands, typeof State>
let chats: Map<string, Chat>;
let before: (chatId: string, userId: string) => Promise<typeof State | undefined> = async (chatId: string, userId: string) => undefined;

const RATE_LIMIT_PER_SEC = 30;

export function getBot() {
    return bot;
}

export async function initBot<T extends {bot: BotConfig}>(commands: Commands, config: T) {
    bot = new Bot(config.bot.token, {
        rateLimit: { global: RATE_LIMIT_PER_SEC }
    });
    commandMap = new Map<keyof Commands, typeof State>();
    chats = new Map<string, Chat>();
    const commsList: { command: string, description: string }[] = [];
    for (const command in commands) {
        if (Object.prototype.hasOwnProperty.call(commands, command)) {
            const commandInfo = commands[command];
            commsList.push({command, description: commandInfo.description});
            commandMap.set(command, commandInfo.stateClass);
        }
    }
    await bot.api.setMyCommands({ commands: commsList });
    listen();
    await bot.startPolling(albumUpdates(bot.api, config.bot.mediaGroupHandlerTimeout));
}

function listen() {
    INFO("Telegram callback initializing...");
    bot.on("message", async ctx => {
        const msg = ctx.message;
        if (!msg) {
            return;
        }
        DEBUG("New message from " + ctx.from?.id)
        const chatId = msg.chat.id.toString();
        const userId = ctx.from?.id.toString();
        if (!userId) {
            WARN("userId is not available", {chatId: msg.chat.id, text: msg.text});
            return;
        }
        UserEntity.updateOnMessage(userId, ctx.from?.username);
        ChatEntity.updateOnMessage(chatId);
        const chat = getChat(chatId);
        const fallbackState = await before(chatId, userId);
        if (fallbackState) {
            await chat.enter(userId, fallbackState);
            return;
        }
        if (msg.photo || msg.video || msg.document) {
            const items = isAlbumUpdate(ctx.update) ? ctx.update.message.album : [msg];
            const media: MediaFile[] = [];
            for (const item of items) {
                const file = new FileEntity();
                if (item.photo) {
                    file.fileId = item.photo[0].file_id;
                    file.type = FileType.PHOTO;
                } else if (item.video) {
                    file.fileId = item.video.file_id;
                    file.type = FileType.VIDEO;
                } else if (item.document) {
                    file.fileId = item.document.file_id;
                    file.type = FileType.DOCUMENT;
                }
                file.mediaGroupId = item.media_group_id;
                await file.save();
                media.push({ type: file.type, fileId: file.fileId!, mediaGroupId: item.media_group_id });
            }
            await chat.inputText(userId, { messageId: msg.message_id, text: msg.text ?? msg.caption, media });
            return;
        }
        if (msg.text && msg.text[0] === "/") {
            const [command, ...args] = msg.text.split(" ");
            const state = commandMap.get(command);
            if (state) {
                await chat.enter(userId, state, args.length > 0 ? args : undefined);
                return;
            }
        }
        await chat.inputText(userId, { messageId: msg.message_id, text: msg.text });
    });
    bot.on("callback_query", async ctx => {
        const query = ctx.callbackQuery;
        if (!query) {
            return;
        }
        const chatId = ctx.chat?.id.toString();
        const userId = ctx.from?.id.toString();
        if (!chatId || !userId) {
            WARN("BUTTON: userId or chatId is not available", {chatId, userId, button: query.data});
            return;
        }
        UserEntity.updateOnMessage(userId, ctx.from!.username);
        ChatEntity.updateOnMessage(chatId);
        const chat = getChat(chatId);
        const fallbackState = await before(chatId, userId);
        if (fallbackState) {
            await chat.enter(userId, fallbackState);
            return;
        }
        await chat.inputButton(userId, { data: query.data });
    });
    bot.catch((error, ctx) => {
        ERROR("Update handler error", {error, updateId: ctx?.update?.update_id});
    });
    INFO("Telegram callback initialized");
    INFO("Service ready");
}

function getChat(chatId: string) {
    let chat = chats.get(chatId);
    if (!chat) {
        chat = new Chat(chatId);
        chats.set(chatId, chat);
    }
    return chat;
}
