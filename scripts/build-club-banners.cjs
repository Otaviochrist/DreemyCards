#!/usr/bin/env node
/**
 * Gera os banners 1024x341 dos clubes a partir de assets/club-banners/source.
 * Recorte: janela 3:1 com maior energia de contraste (bandeiras, texto, torcida),
 * com foco manual opcional por clube. Cor: tom saturado dominante; banners sem cor usam cinza claro.
 * Uso: node scripts/build-club-banners.cjs
 */
const fs = require("node:fs");
const path = require("node:path");
const { createCanvas, loadImage } = require("@napi-rs/canvas");

const ROOT = path.join(__dirname, "..", "assets", "club-banners");
const SOURCE = path.join(ROOT, "source");
const WIDTH = 1024;
const HEIGHT = 341;
const NEUTRAL = 0xc9ced6;

/**
 * slug → clube. `focus` (0–1) centraliza o recorte vertical quando a energia sozinha erra o assunto;
 * `color` fixa a cor revisada quando a amostragem pega pele, madeira ou fumaça em vez das cores do clube.
 */
const CLUBS = {
    flamengo: { club: "Flamengo", color: 0xd7262b },
    palmeiras: { club: "Palmeiras", color: 0x3e8e5e },
    "sao-paulo": { club: "São Paulo", color: 0xc8102e },
    corinthians: { club: "Corinthians" },
    santos: { club: "Santos" },
    vasco: { club: "Vasco" },
    botafogo: { club: "Botafogo" },
    fluminense: { club: "Fluminense", color: 0x9b1b3a },
    gremio: { club: "Grêmio", color: 0x2e9bd6 },
    internacional: { club: "Internacional", color: 0xd6262e },
    "atletico-mineiro": { club: "Atlético Mineiro" },
    cruzeiro: { club: "Cruzeiro", color: 0x2f6fd6 },
    bahia: { club: "Bahia", color: 0x1e5bc6 },
    "athletico-paranaense": { club: "Athletico Paranaense", color: 0xd3242c },
    "red-bull-bragantino": { club: "Red Bull Bragantino", color: 0xd6263a },
    vitoria: { club: "Vitória", color: 0xd0242c },
    chapecoense: { club: "Chapecoense", color: 0x2fbf5f },
    mirassol: { club: "Mirassol", focus: 0.47, color: 0xf2c21b },
    coritiba: { club: "Coritiba", color: 0x1f8a55 },
    remo: { club: "Remo", focus: 0.48, color: 0x2e4a7a },
};

function rowEnergy(data, w, h) {
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    const rows = new Float64Array(h);
    for (let y = 1; y < h - 1; y++) {
        let sum = 0;
        for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            sum += Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + w] - gray[i - w]);
        }
        rows[y] = sum;
    }
    return rows;
}

function bestTop(rows, cropH, focus) {
    const h = rows.length;
    const max = h - cropH;
    if (max <= 0) return 0;
    if (focus !== undefined) return Math.round(Math.min(max, Math.max(0, focus * h - cropH / 2)));
    let window = 0;
    for (let y = 0; y < cropH; y++) window += rows[y];
    let best = window;
    let top = 0;
    for (let y = 1; y <= max; y++) {
        window += rows[y + cropH - 1] - rows[y - 1];
        // Leve preferência pelo centro: evita colar no topo/rodapé quando a energia empata.
        const score = window * (1 - 0.15 * Math.abs(y / max - 0.5));
        if (score > best) {
            best = score;
            top = y;
        }
    }
    return top;
}

function dominantColor(data) {
    const buckets = new Map();
    let saturated = 0;
    const total = data.length / 4;
    for (let i = 0; i < data.length; i += 16) {
        const r = data[i] / 255;
        const g = data[i + 1] / 255;
        const b = data[i + 2] / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const s = max === 0 ? 0 : (max - min) / max;
        if (s < 0.35 || max < 0.25) continue;
        saturated += 4;
        let hue = 0;
        if (max === r) hue = ((g - b) / (max - min) + 6) % 6;
        else if (max === g) hue = (b - r) / (max - min) + 2;
        else hue = (r - g) / (max - min) + 4;
        const key = Math.floor((hue / 6) * 24);
        const entry = buckets.get(key) ?? { weight: 0, r: 0, g: 0, b: 0 };
        entry.weight += s;
        entry.r += r * s;
        entry.g += g * s;
        entry.b += b * s;
        buckets.set(key, entry);
    }
    if (saturated / total < 0.08 || !buckets.size) return NEUTRAL;
    const top = [...buckets.values()].sort((a, b) => b.weight - a.weight)[0];
    let [r, g, b] = [top.r / top.weight, top.g / top.weight, top.b / top.weight];
    const peak = Math.max(r, g, b);
    if (peak < 0.7) [r, g, b] = [r, g, b].map((c) => c * (0.7 / peak));
    return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
}

async function build(slug, config, file) {
    const image = await loadImage(path.join(SOURCE, file));
    const probe = createCanvas(image.width, image.height).getContext("2d");
    probe.drawImage(image, 0, 0);
    const pixels = probe.getImageData(0, 0, image.width, image.height).data;
    const ratio = WIDTH / HEIGHT;
    let sx = 0;
    let sy = 0;
    let sw = image.width;
    let sh = image.height;
    if (image.width / image.height < ratio - 0.01) {
        sh = Math.round(image.width / ratio);
        sy = bestTop(rowEnergy(pixels, image.width, image.height), sh, config.focus);
    } else if (image.width / image.height > ratio + 0.01) {
        sw = Math.round(image.height * ratio);
        sx = Math.round((image.width - sw) / 2);
    }
    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, WIDTH, HEIGHT);
    const out = `${slug}.jpg`;
    fs.writeFileSync(path.join(ROOT, out), canvas.toBuffer("image/jpeg", 90));
    const color = config.color ?? dominantColor(ctx.getImageData(0, 0, WIDTH, HEIGHT).data);
    return { club: config.club, file: out, color: `#${color.toString(16).padStart(6, "0")}`, crop: { sx, sy, sw, sh } };
}

(async () => {
    const files = fs.readdirSync(SOURCE);
    const index = [];
    for (const [slug, config] of Object.entries(CLUBS)) {
        const file = files.find((name) => path.parse(name).name === slug);
        if (!file) {
            console.warn(`sem imagem de origem: ${slug}`);
            continue;
        }
        const entry = await build(slug, config, file);
        index.push(entry);
        console.log(`${entry.club.padEnd(22)} ${entry.color} crop=${JSON.stringify(entry.crop)}`);
    }
    fs.writeFileSync(path.join(ROOT, "index.json"), `${JSON.stringify(index, null, 4)}\n`);
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
