import { readFileSync } from "fs";
import { basename } from "path";
import {
    InputFile,
    type InputMediaDocument,
    type InputMediaPhoto,
    type InputMediaVideo,
    type SendMessageParams,
    type SendDocumentParams,
    type SendPhotoParams,
    type SendVideoParams
} from "node-telegram-bot-api";
import { getBot } from "./bot";
import { ERROR } from "../logger";
import { OutputMessage, MediaFile, ParseMode } from "../message";
import { FileType } from "../../entity/file.entity";

async function resolveFile(file: MediaFile): Promise<InputFile | string> {
    if (file.fileId) {
        return file.fileId;
    }
    return new InputFile(readFileSync(file.path!), { filename: basename(file.path!) });
}

function toInputMedia(file: MediaFile, resolved: InputFile | string, caption: string | undefined, markup: ParseMode)
    : InputMediaPhoto | InputMediaVideo | InputMediaDocument {
    const base = { media: resolved, caption, parse_mode: markup };
    switch (file.type) {
        case FileType.PHOTO:
            return { ...base, type: "photo" };
        case FileType.VIDEO:
            return { ...base, type: "video" };
        default:
            return { ...base, type: "document" };
    }
}

export async function sendToChat(chatId: string, message: OutputMessage): Promise<void> {
    const bot = getBot();
    const { text, media, buttons, markup } = message;
    const files = media ?? [];
    try {
        if (files.length === 0) {
            const params: SendMessageParams = {
                chat_id: chatId,
                text: text ?? "",
                parse_mode: markup ?? "HTML",
                link_preview_options: { is_disabled: true },
            };
            if (buttons) {
                params.reply_markup = { inline_keyboard: buttons };
            }
            await bot.api.sendMessage(params);
        } else if (files.length === 1) {
            const file = files[0];
            const resolved = await resolveFile(file);
            const shared: Pick<SendPhotoParams | SendVideoParams | SendDocumentParams, "caption" | "parse_mode" | "reply_markup"> = {
                caption: text,
                parse_mode: markup ?? "HTML",
                reply_markup: buttons ? { inline_keyboard: buttons } : undefined,
            };
            switch (file.type) {
                case FileType.VIDEO: {
                    const params: SendVideoParams = { chat_id: chatId, video: resolved, ...shared };
                    await bot.api.sendVideo(params);
                    break;
                }
                case FileType.DOCUMENT: {
                    const params: SendDocumentParams = { chat_id: chatId, document: resolved, ...shared };
                    await bot.api.sendDocument(params);
                    break;
                }
                default: {
                    const params: SendPhotoParams = { chat_id: chatId, photo: resolved, ...shared };
                    await bot.api.sendPhoto(params);
                    break;
                }
            }
        } else {
            const items = await Promise.all(files.map(async (file, i) =>
                toInputMedia(file, await resolveFile(file), i === 0 ? text : undefined, markup ?? "HTML")
            ));
            await bot.api.sendMediaGroup({ chat_id: chatId, media: items });
        }
    } catch (error) {
        ERROR("Message send error", {chatId, message, error});
    }
}
