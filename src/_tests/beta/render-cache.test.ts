import { flush, gate } from "./fixtures";

type Parts = readonly (string | number | boolean | null)[];
type Render = () => Promise<Buffer>;
type Cache = { get(parts: Parts, render: Render): Promise<Buffer>; clear(): void };
type Options = { ttlMs: number; maxEntries: number; maxBytes: number };
type Factory = (options: Options) => Cache;

const MODULE_PATH = "../../ui/renderCache";
const roomy: Options = { ttlMs: 1000, maxEntries: 10, maxBytes: 1024 };
const bytes = (size: number, fill = 1) => Buffer.alloc(size, fill);

function isFactory(value: unknown): value is Factory {
    return typeof value === "function";
}
/** Carrega o módulo com estado de processo novo; sem o módulo, falha com mensagem clara (Red por asserção). */
async function load(): Promise<Factory> {
    let factory: unknown;
    let failure = "";
    await jest.isolateModulesAsync(async () => {
        try {
            const loaded: unknown = await import(MODULE_PATH);
            factory = typeof loaded === "object" && loaded !== null ? Reflect.get(loaded, "createRenderCache") : undefined;
        } catch (error) {
            failure = error instanceof Error ? error.message.split("\n")[0] : String(error);
        }
    });
    if (!isFactory(factory)) throw new Error(`src/ui/renderCache.ts deve exportar createRenderCache (${failure || "export ausente"})`);
    return factory;
}

beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick"] });
});
afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
});

test("mesmo parts devolve o mesmo Buffer e renderiza uma vez", async () => {
    const create = await load();
    const cache = create(roomy);
    const render = jest.fn(async () => bytes(8));
    const first = await cache.get(["a", 1], render);
    const second = await cache.get(["a", 1], render);
    expect(second).toBe(first);
    expect(render).toHaveBeenCalledTimes(1);
    cache.clear();
});

test("pedidos iguais simultâneos compartilham uma renderização", async () => {
    const create = await load();
    const cache = create(roomy);
    const held = gate();
    const render = jest.fn(async () => {
        await held.promise;
        return bytes(8);
    });
    const all = [cache.get(["x"], render), cache.get(["x"], render), cache.get(["x"], render)];
    await flush();
    held.release();
    const results = await Promise.all(all);
    expect(render).toHaveBeenCalledTimes(1);
    expect(results[1]).toBe(results[0]);
    expect(results[2]).toBe(results[0]);
    cache.clear();
});

test("renderizações diferentes nunca rodam ao mesmo tempo, nem entre instâncias", async () => {
    const create = await load();
    const one = create(roomy),
        two = create(roomy);
    let active = 0,
        peak = 0;
    const gates = [gate(), gate(), gate()];
    const make =
        (index: number): Render =>
        async () => {
            active++;
            peak = Math.max(peak, active);
            await gates[index].promise;
            active--;
            return bytes(4, index);
        };
    const all = [one.get(["a"], make(0)), two.get(["b"], make(1)), one.get(["c"], make(2))];
    for (const held of gates) {
        await flush();
        expect(active).toBe(1);
        held.release();
    }
    await Promise.all(all);
    expect(peak).toBe(1);
    one.clear();
    two.clear();
});

test("expira após ttlMs", async () => {
    const create = await load();
    const cache = create({ ...roomy, ttlMs: 1000 });
    const render = jest.fn(async () => bytes(8));
    await cache.get(["t"], render);
    jest.advanceTimersByTime(999);
    await cache.get(["t"], render);
    expect(render).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(2);
    await cache.get(["t"], render);
    expect(render).toHaveBeenCalledTimes(2);
    cache.clear();
});

test("despeja a entrada mais antiga ao passar de maxEntries", async () => {
    const create = await load();
    const cache = create({ ...roomy, maxEntries: 2 });
    const renders = { a: jest.fn(async () => bytes(4)), b: jest.fn(async () => bytes(4)), c: jest.fn(async () => bytes(4)) };
    await cache.get(["a"], renders.a);
    await cache.get(["b"], renders.b);
    await cache.get(["c"], renders.c);
    await cache.get(["b"], renders.b);
    await cache.get(["c"], renders.c);
    expect(renders.b).toHaveBeenCalledTimes(1);
    expect(renders.c).toHaveBeenCalledTimes(1);
    await cache.get(["a"], renders.a);
    expect(renders.a).toHaveBeenCalledTimes(2);
    cache.clear();
});

test("despeja a entrada mais antiga ao passar de maxBytes", async () => {
    const create = await load();
    const cache = create({ ...roomy, maxBytes: 10 });
    const a = jest.fn(async () => bytes(6)),
        b = jest.fn(async () => bytes(6));
    await cache.get(["a"], a);
    await cache.get(["b"], b);
    await cache.get(["b"], b);
    expect(b).toHaveBeenCalledTimes(1);
    await cache.get(["a"], a);
    expect(a).toHaveBeenCalledTimes(2);
    cache.clear();
});

test("render que rejeita não fica no cache nem trava a fila", async () => {
    const create = await load();
    const cache = create(roomy);
    const render = jest.fn<Promise<Buffer>, []>().mockRejectedValueOnce(new Error("falha ao codificar")).mockResolvedValue(bytes(8));
    await expect(cache.get(["f"], render)).rejects.toThrow("falha ao codificar");
    const next = jest.fn(async () => bytes(2));
    await expect(cache.get(["g"], next)).resolves.toEqual(bytes(2));
    await expect(cache.get(["f"], render)).resolves.toEqual(bytes(8));
    expect(render).toHaveBeenCalledTimes(2);
    cache.clear();
});

test("clear() esvazia o cache", async () => {
    const create = await load();
    const cache = create(roomy);
    const render = jest.fn(async () => bytes(8));
    await cache.get(["c"], render);
    cache.clear();
    await cache.get(["c"], render);
    expect(render).toHaveBeenCalledTimes(2);
    cache.clear();
});
