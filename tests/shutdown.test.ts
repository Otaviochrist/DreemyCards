import { installShutdown } from "../src/shutdown";

describe("encerramento limpo (A-14)", () => {
    beforeEach(() => {
        jest.spyOn(console, "log").mockImplementation(() => undefined);
        jest.spyOn(console, "error").mockImplementation(() => undefined);
    });
    afterEach(() => {
        jest.restoreAllMocks();
        process.removeAllListeners("SIGTERM");
        process.removeAllListeners("SIGINT");
    });

    it("runs the steps in order, then exits with 0, once", async () => {
        const order: string[] = [];
        const exit = jest.fn();
        const shutdown = installShutdown(
            [
                { name: "a", run: () => order.push("a") },
                { name: "b", run: async () => order.push("b") },
            ],
            exit,
        );
        await Promise.all([shutdown("SIGTERM"), shutdown("SIGINT")]);
        expect(order).toEqual(["a", "b"]);
        expect(exit).toHaveBeenCalledTimes(1);
        expect(exit).toHaveBeenCalledWith(0);
    });

    it("moves on when a step fails or hangs, and still exits in time", async () => {
        const order: string[] = [];
        const exit = jest.fn();
        const shutdown = installShutdown(
            [
                { name: "quebra", run: () => Promise.reject(new Error("falhou")) },
                { name: "trava", run: () => new Promise(() => undefined) },
                { name: "banco", run: () => order.push("banco") },
            ],
            exit,
            30,
            500,
        );
        await shutdown("SIGTERM");
        expect(order).toEqual(["banco"]);
        expect(exit).toHaveBeenCalledWith(0);
    });

    it("forces the exit when the steps never finish within the hard limit", async () => {
        const exit = jest.fn();
        installShutdown([{ name: "trava", run: () => new Promise(() => undefined) }], exit, 100, 40)("SIGTERM");
        await new Promise((r) => setTimeout(r, 250));
        expect(exit.mock.calls[0]).toEqual([1]);
    });
});
