import "reflect-metadata";
import { initBot } from "./components/bot/bot";
import { StartState } from "./states/start-state";
import { initDB } from "./components/db";
import { ERROR } from "./components/logger";

(async () => {
    await initDB();
    try {
        await initBot({
            "/start": {
                stateClass: StartState,
                description: "About"
            },
        }, config);
    } catch (error) {
        ERROR("Bot polling failed", error);
        process.exit(1);
    }
})();
