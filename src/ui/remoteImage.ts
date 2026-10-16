import { lookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 2_000_000;
const blocked = new BlockList();
for (const [address, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.168.0.0", 16],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
] as const)
    blocked.addSubnet(address, prefix, "ipv4");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
export function publicImageAddress(address: string): boolean {
    const family = isIP(address);
    return family === 4
        ? !blocked.check(address, "ipv4")
        : family === 6 && publicV6.check(address, "ipv6") && !blocked.check(address, "ipv6");
}
/** DNS is checked at connection time, including redirects, without a second unvalidated lookup. */
export async function downloadImage(url: string, redirects = 0, deadline = Date.now() + 5000): Promise<Buffer> {
    const parsed = new URL(url);
    if (
        !["https:", "http:"].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        (parsed.port && !["80", "443"].includes(parsed.port))
    )
        throw new Error("URL de imagem inválida");
    const host = parsed.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !publicImageAddress(host)) throw new Error("Endereço de imagem não público");
    if (deadline <= Date.now()) throw new Error("Tempo de imagem excedido");
    return new Promise((resolve, reject) => {
        const request = parsed.protocol === "https:" ? httpsRequest : httpRequest;
        const req = request(
            parsed,
            {
                signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
                headers: { Accept: "image/png,image/jpeg,image/webp,image/gif" },
                lookup(hostname, options, callback) {
                    lookup(hostname, { all: true }, (error, addresses) => {
                        if (error) return callback(error, "", 4);
                        if (!addresses.length || addresses.some((a) => !publicImageAddress(a.address)))
                            return callback(new Error("Endereço de imagem não público"), "", 4);
                        if (options.all) callback(null, addresses);
                        else callback(null, addresses[0].address, addresses[0].family);
                    });
                },
            },
            (res) => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0) && res.headers.location) {
                    res.destroy();
                    if (redirects >= 3) return reject(new Error("Redirecionamentos demais"));
                    downloadImage(new URL(res.headers.location, parsed).href, redirects + 1, deadline).then(resolve, reject);
                    return;
                }
                if (
                    res.statusCode !== 200 ||
                    Number(res.headers["content-length"] ?? 0) > MAX_IMAGE_BYTES ||
                    (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity")
                ) {
                    res.destroy();
                    reject(new Error("Resposta de imagem inválida ou grande demais"));
                    return;
                }
                let bytes = 0;
                const chunks: Buffer[] = [];
                res.on("data", (chunk: Buffer) => {
                    bytes += chunk.length;
                    if (bytes > MAX_IMAGE_BYTES) {
                        res.destroy(new Error("Imagem grande demais"));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on("end", () => resolve(Buffer.concat(chunks, bytes)));
                res.on("error", reject);
                res.on("aborted", () => reject(new Error("Imagem interrompida")));
            },
        );
        req.on("error", reject);
        req.end();
    });
}
/** Read dimensions before native decoding; unsupported formats safely use the placeholder. */
export function safeRasterDimensions(data: Buffer): boolean {
    let w = 0,
        h = 0;
    if (data.length >= 24 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        w = data.readUInt32BE(16);
        h = data.readUInt32BE(20);
    } else if (data.length >= 10 && /^GIF8[79]a$/.test(data.toString("ascii", 0, 6))) {
        w = data.readUInt16LE(6);
        h = data.readUInt16LE(8);
    } else if (data.length >= 30 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") {
        const kind = data.toString("ascii", 12, 16);
        if (kind === "VP8X") {
            w = 1 + data.readUIntLE(24, 3);
            h = 1 + data.readUIntLE(27, 3);
        } else if (kind === "VP8 " && data.subarray(23, 26).equals(Buffer.from([157, 1, 42]))) {
            w = data.readUInt16LE(26) & 0x3fff;
            h = data.readUInt16LE(28) & 0x3fff;
        } else if (kind === "VP8L" && data[20] === 47) {
            const bits = data.readUInt32LE(21);
            w = (bits & 0x3fff) + 1;
            h = ((bits >>> 14) & 0x3fff) + 1;
        }
    } else if (data.length > 4 && data[0] === 255 && data[1] === 216) {
        let offset = 2;
        while (offset + 4 <= data.length) {
            if (data[offset++] !== 255) return false;
            while (data[offset] === 255) offset++;
            const marker = data[offset++];
            if (marker === 218 || marker === 217) break;
            if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
            if (offset + 2 > data.length) return false;
            const length = data.readUInt16BE(offset);
            if (length < 2 || offset + length > data.length) return false;
            if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
                if (length < 7) return false;
                h = data.readUInt16BE(offset + 3);
                w = data.readUInt16BE(offset + 5);
                break;
            }
            offset += length;
        }
    }
    return w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= MAX_IMAGE_PIXELS;
}
