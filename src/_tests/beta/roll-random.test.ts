import { financialTransaction } from "../../economy/wallet";
import { actionRandom, currentActionSample, withActionRoll } from "../../rp/rollRandom";
import { conflict, fixtureClient } from "./fixtures";

let env: ReturnType<typeof fixtureClient>;
beforeEach(() => {
    env = fixtureClient();
    jest.spyOn(Math, "random").mockReturnValue(0.1);
});
afterEach(async () => {
    await env.client.destroy();
    await env.prisma.$disconnect();
    jest.restoreAllMocks();
});

test.each([0, 2])("R10/A22: retry reproduz toda a sequência da ação com skip=%i", async (skip) => {
    let attempts = 0;
    const sequences: number[][] = [];
    jest.spyOn(env.prisma, "$transaction").mockImplementation(async (run) => {
        const result = await run(env.prisma);
        if (++attempts === 1) throw conflict();
        return result;
    });
    const result = await withActionRoll(0.9, skip, () =>
        financialTransaction(env.prisma, async () => {
            const values = Array.from({ length: skip + 3 }, () => actionRandom());
            sequences.push(values);
            return values;
        }),
    );
    expect(attempts).toBe(2);
    expect(sequences[0]?.[skip]).toBe(0.9);
    expect(sequences[1]).toEqual(sequences[0]);
    expect(result).toEqual(sequences[0]);
    expect(currentActionSample()).toBeUndefined();
});

test("A22: sorteios subsequentes continuam independentes da amostra inicial", async () => {
    const values = await withActionRoll(0.9, 0, async () => [actionRandom(), actionRandom()]);
    expect(values).toEqual([0.9, 0.1]);
    expect(actionRandom()).toBe(0.1);
});

test("A22: erro não repetível propaga sem vazar contexto de rolagem", async () => {
    const failure = new Error("falha definitiva simulada");
    const tx = jest.spyOn(env.prisma, "$transaction").mockImplementation(async (run) => {
        await run(env.prisma);
        throw failure;
    });
    await expect(withActionRoll(0.9, 0, () => financialTransaction(env.prisma, async () => actionRandom()))).rejects.toBe(failure);
    expect(tx).toHaveBeenCalledTimes(1);
    expect(currentActionSample()).toBeUndefined();
    expect(actionRandom()).toBe(0.1);
});
