import { State } from "../components/state";
import { t } from "../components/text";
import { INFO } from "../components/logger";
import { InputMessage, Callback } from "../components/message";

export class StartState extends State {

    public async enter() {
        INFO("User entered StartState", this.dialog.userId);
        await this.message({
            text: t("example")
        })
        return this;
    }

    public async text(message: InputMessage): Promise<State> {
        return await this.enter();
    }

    public async button(message: Callback): Promise<State> {
        return await this.enter();
    }
}
