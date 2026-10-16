import { createCanvas } from "@napi-rs/canvas";
import { downloadImage, publicImageAddress, safeRasterDimensions } from "../src/ui/remoteImage";

it.each([
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "0.0.0.0",
    "100.64.0.1",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
])("blocks private image endpoint %s", (address) => expect(publicImageAddress(address)).toBe(false));
it("accepts public IPv4 and IPv6 addresses", () => {
    expect(publicImageAddress("8.8.8.8")).toBe(true);
    expect(publicImageAddress("2606:4700:4700::1111")).toBe(true);
});
it.each([
    "file:///etc/passwd",
    "http://127.0.0.1/a.png",
    "https://[::1]/a.png",
    "http://169.254.169.254/a",
    "https://user:password@example.com/a",
    "https://example.com:1234/a",
])("rejects %s before any network request", async (url) => await expect(downloadImage(url)).rejects.toThrow());
it("accepts a real small PNG and rejects oversized dimensions before native decoding", async () => {
    const png = await createCanvas(32, 32).encode("png");
    expect(safeRasterDimensions(png)).toBe(true);
    const oversized = Buffer.from(png);
    oversized.writeUInt32BE(100_000, 16);
    expect(safeRasterDimensions(oversized)).toBe(false);
    expect(safeRasterDimensions(Buffer.from('<svg width="999999" height="999999"></svg>'))).toBe(false);
    expect(safeRasterDimensions(Buffer.from([255, 216, 255, 192, 0, 1]))).toBe(false);
});
