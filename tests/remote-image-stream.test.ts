import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { request } from "node:https";
import { downloadImage, MAX_IMAGE_BYTES } from "../src/ui/remoteImage";
jest.mock("node:https", () => ({ request: jest.fn() }));

function response(chunks: Buffer[], headers: Record<string, string> = {}, statusCode = 200) {
    const res = Object.assign(Readable.from(chunks), { headers, statusCode });
    const req = Object.assign(new EventEmitter(), { end: jest.fn() });
    req.end.mockImplementation(() => {
        const callback = jest.mocked(request).mock.calls.at(-1)![2] as unknown as (r: unknown) => void;
        callback(res);
    });
    jest.mocked(request).mockReturnValueOnce(req as unknown as ReturnType<typeof request>);
    return res;
}
beforeEach(() => jest.clearAllMocks());
it("stops a response without content-length as soon as the streamed limit is exceeded", async () => {
    const res = response([Buffer.alloc(3 * 1024 * 1024), Buffer.alloc(3 * 1024 * 1024)]);
    await expect(downloadImage("https://example.com/image.png")).rejects.toThrow("grande demais");
    expect(res.destroyed).toBe(true);
});
it("rejects an oversized declared body without reading its bytes", async () => {
    const res = response([], { "content-length": String(MAX_IMAGE_BYTES + 1) });
    await expect(downloadImage("https://example.com/large.png")).rejects.toThrow("grande demais");
    expect(res.destroyed).toBe(true);
});
it("validates redirect destinations before opening another connection", async () => {
    response([], { location: "http://169.254.169.254/metadata" }, 302);
    await expect(downloadImage("https://example.com/redirect.png")).rejects.toThrow("não público");
    expect(request).toHaveBeenCalledTimes(1);
});
it("collects a small supported body intact", async () => {
    response([Buffer.from("small"), Buffer.from("-image")]);
    await expect(downloadImage("https://example.com/small.png")).resolves.toEqual(Buffer.from("small-image"));
});
