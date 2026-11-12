/**
 * Auditoria beta — A-04: rate limit com Redis fora do ar, voltando e travado.
 * Usa um servidor RESP falso em loopback; não precisa de Redis instalado.
 * Aceite: nenhuma chamada a checkRateLimit passa de 1 s (limite do Discord: 3 s) e o Redis volta a ser usado sozinho.
 */
import net from "node:net";
import { performance } from "node:perf_hooks";

const PORT = Number(process.env.AUDIT_REDIS_PORT ?? 46379);
process.env.REDIS_URL = `redis://127.0.0.1:${PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let evals = 0;
let hang = false;
const sockets = new Set<net.Socket>();
const seen = new Set<string>();

/** Lê comandos RESP (arrays de bulk strings) do buffer; devolve os comandos completos e o resto. */
function parse(buffer: Buffer): { commands: string[][]; rest: Buffer } {
    const commands: string[][] = [];
    let offset = 0;
    for (;;) {
        let at = offset;
        const line = () => {
            const end = buffer.indexOf("\r\n", at);
            if (end < 0) return null;
            const text = buffer.toString("utf8", at, end);
            at = end + 2;
            return text;
        };
        const head = line();
        if (!head || head[0] !== "*") break;
        const args: string[] = [];
        let complete = true;
        for (let n = 0; n < Number(head.slice(1)); n++) {
            const size = line();
            if (!size) {
                complete = false;
                break;
            }
            const length = Number(size.slice(1));
            if (buffer.length < at + length + 2) {
                complete = false;
                break;
            }
            args.push(buffer.toString("utf8", at, at + length));
            at += length + 2;
        }
        if (!complete) break;
        commands.push(args);
        offset = at;
    }
    return { commands, rest: buffer.subarray(offset) };
}

function reply(args: string[]): string {
    const name = args[0].toUpperCase();
    if (name === "INFO") {
        const body = "redis_version:7.0.0\r\nloading:0\r\n";
        return `$${Buffer.byteLength(body)}\r\n${body}\r\n`;
    }
    if (name === "EVAL") {
        evals++;
        const key = args[3];
        if (seen.has(key)) return "*3\r\n:0\r\n:0\r\n:999\r\n";
        seen.add(key);
        return "*3\r\n:1\r\n:0\r\n:0\r\n";
    }
    if (name === "DEL") return ":1\r\n";
    return "+OK\r\n";
}

function startServer(): Promise<net.Server> {
    const server = net.createServer((socket) => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
        socket.on("error", () => undefined);
        let pending: Buffer = Buffer.alloc(0);
        socket.on("data", (chunk) => {
            const parsed = parse(Buffer.concat([pending, chunk]));
            pending = parsed.rest;
            if (hang) return; // conexão aberta, sem resposta
            for (const command of parsed.commands) socket.write(reply(command));
        });
    });
    return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}
function stopServer(server: net.Server): Promise<void> {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(() => resolve()));
}

let failures = 0;
function record(id: string, name: string, ok: boolean, detail: string) {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${id} · ${name} · ${detail}`);
}

async function main() {
    const { checkRateLimit, resetRateLimit } = await import("../../src/security/rateLimit.redis");
    let user = 0;
    const timed = async (count: number) => {
        const times: number[] = [];
        for (let n = 0; n < count; n++) {
            const start = performance.now();
            await checkRateLimit({ action: "audit", userId: `u${++user}`, limit: 1, windowMs: 10_000 });
            times.push(Math.round(performance.now() - start));
        }
        return times;
    };

    // 1. porta fechada desde o início do processo
    let times = await timed(6);
    record("R1.1", "Redis fora do ar: seis chamadas seguidas", Math.max(...times) < 500, `latências_ms=${times.join(",")}`);
    const burst = await Promise.all(
        Array.from({ length: 20 }, () => checkRateLimit({ action: "audit-burst", userId: "b", limit: 1, windowMs: 10_000 })),
    );
    const allowed = burst.filter((r) => r.allowed).length;
    record("R1.2", "limite em memória continua valendo na queda", allowed === 1, `rajada permitidas=${allowed}/20`);
    const start = performance.now();
    await resetRateLimit("audit-burst", "b");
    const resetMs = Math.round(performance.now() - start);
    const again = await checkRateLimit({ action: "audit-burst", userId: "b", limit: 1, windowMs: 10_000 });
    record("R1.3", "liberar o cooldown não espera o Redis", resetMs < 500 && again.allowed, `reset=${resetMs}ms liberado=${again.allowed}`);

    /** A segunda chamada da mesma chave negada com resetIn=999 só pode ter vindo do servidor falso. */
    let probe = 0;
    const fromRedis = async () => {
        const config = { action: "audit-probe", userId: `p${++probe}`, limit: 1, windowMs: 10_000 };
        const first = await checkRateLimit(config);
        const second = await checkRateLimit(config);
        return first.allowed && !second.allowed && second.resetIn === 999;
    };
    const recovered = async () => {
        const started = Date.now();
        while (Date.now() - started < 20_000) {
            if (await fromRedis()) return Date.now() - started;
            await sleep(250);
        }
        return -1;
    };

    // 2. Redis volta: a reconexão em segundo plano precisa retomar o uso sem reinício
    let server = await startServer();
    let took = await recovered();
    record("R2.1", "Redis volta e passa a responder sem reiniciar o processo", took >= 0, `recuperado em ${took} ms · EVAL recebidos=${evals}`);

    // 3. Redis travado: aceita a conexão e não responde
    hang = true;
    times = await timed(6);
    record("R3.1", "Redis travado: a primeira chamada estoura o limite de tempo e as seguintes não esperam", times[0] < 1_000 && Math.max(...times.slice(1)) < 100, `latências_ms=${times.join(",")}`);
    hang = false;

    // 4. Redis cai de novo no meio do uso
    await stopServer(server);
    times = await timed(6);
    record("R4.1", "Redis cai durante o uso", Math.max(...times) < 500, `latências_ms=${times.join(",")}`);

    // 5. e volta outra vez
    server = await startServer();
    took = await recovered();
    record("R5.1", "segunda recuperação, depois do disjuntor", took >= 0, `recuperado em ${took} ms`);
    await stopServer(server);

    console.log(`\nratelimit-outage: ${failures} falha(s).`);
    process.exit(failures ? 1 : 0);
}
void main();
