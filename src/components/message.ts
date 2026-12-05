import { FileType } from "../entity/file.entity";

export type MediaFile = {
    type: FileType,
    fileId?: string,
    path?: string,
    mediaGroupId?: string
}

export type InputMessage = {
    messageId: number,
    text?: string,
    media?: MediaFile[]
}

export type OutputMessage = {
    text?: string,
    media?: MediaFile[],
    buttons?: ButtonRows,
    markup?: ParseMode
}

export type Callback = {
    data?: string
}

export interface Button {
    text: string,
    callback_data: string
}

export interface URLButton {
    text: string,
    url: string
}

export type ButtonRow = Button[] | URLButton[];
export type ButtonRows = ButtonRow[];

export type ParseMode = "HTML" | "Markdown" | "MarkdownV2"
