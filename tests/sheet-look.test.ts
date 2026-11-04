import type { dreemyrp_sheets as Sheet } from "@prisma/client";
import type DreemyClient from "../src/client";
import { saveSheetLook } from "../src/rp/sheetLook";

it("updates only appearance fields using the current database stats", async () => {
    const sheet = { uuid: "sheet", stats: { nationalityRoleDeliveryState: "issuing" } } as unknown as Sheet;
    const updated = { ...sheet, stats: { nationalityRoleDeliveryState: "done", bannerUrl: "", embedColor: 0x123456 } };
    const queryRaw = jest.fn().mockResolvedValue([updated]);
    const client = { prisma: { $queryRaw: queryRaw } } as unknown as DreemyClient;

    await expect(saveSheetLook(client, sheet, null, 0x123456)).resolves.toEqual(updated);
    const [query, ...parameters] = queryRaw.mock.calls[0];
    expect(query.join("?")).toContain("|| jsonb_build_object('bannerUrl', ?::text, 'embedColor', ?::integer)");
    expect(parameters).toEqual(["", 0x123456, "sheet"]);
});
