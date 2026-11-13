import { Prisma, type PrismaClient } from "@prisma/client";
import { competitionError } from "../src/competitions/config";
import { isTechnicalError, userErrorText } from "../src/functions/userError";
import { rejectPendingOffer } from "../src/rp/clubService";
import { NationalityError } from "../src/rp/nationality";
import { lifecycleHarness } from "./helpers/rpLifecycleHarness";

const prismaKnown = new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields: (`discordId`)", {
    code: "P2002",
    clientVersion: "6.12.0",
});
// O deadlock do PostgreSQL (40P01) chega assim, sem código do Prisma.
const prismaUnknown = new Prisma.PrismaClientUnknownRequestError("Transaction failed due to a write conflict or a deadlock.", {
    clientVersion: "6.12.0",
});
const prismaValidation = new Prisma.PrismaClientValidationError("Invalid `prisma.dreemyrp_sheets.create()` invocation", {
    clientVersion: "6.12.0",
});
const discordApi = Object.assign(new Error("Missing Permissions"), { code: 50013, status: 403 });
const network = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED", errno: -4078 });

let logged: jest.SpyInstance;
beforeEach(() => (logged = jest.spyOn(console, "error").mockImplementation(() => undefined)));
afterEach(() => jest.restoreAllMocks());

describe("erro de regra × erro técnico (A-19)", () => {
    it("shows the text of a rule error and does not log it", () => {
        expect(userErrorText(new Error("Saldo insuficiente."), "teste")).toBe("Saldo insuficiente.");
        expect(userErrorText(new NationalityError("Você já tem ficha neste Discord."), "teste")).toBe("Você já tem ficha neste Discord.");
        expect(logged).not.toHaveBeenCalled();
    });

    it.each([
        ["Prisma com código", prismaKnown],
        ["Prisma sem código (deadlock)", prismaUnknown],
        ["Prisma de validação", prismaValidation],
        ["API do Discord", discordApi],
        ["rede", network],
        ["defeito de programação", new TypeError("Cannot read properties of undefined (reading 'get')")],
        ["limite de tempo", Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" })],
        ["valor que não é Error", "falhou"],
    ])("hides the internal message of a technical error: %s", (_name, error) => {
        expect(isTechnicalError(error)).toBe(true);
        const text = userErrorText(error, "teste");
        expect(text).toBe("Não foi possível concluir a ação agora. Tente novamente mais tarde.");
        expect(logged).toHaveBeenCalledWith("[teste] Falha técnica:", error);
    });

    it("uses the caller's fallback when one is given", () => {
        expect(userErrorText(prismaKnown, "rolagem", "Não foi possível rolar agora.")).toBe("Não foi possível rolar agora.");
    });

    it("keeps the competition helper on the same rule", () => {
        expect(competitionError(new Error("A edição já foi publicada."))).toBe("A edição já foi publicada.");
        expect(competitionError(prismaUnknown)).not.toContain("deadlock");
    });

    it("answers a club action with the generic text when the database fails", async () => {
        const h = lifecycleHarness();
        h.player("player");
        const db = h.client().prisma;
        // regra: a resposta traz o texto do serviço
        const rule = await rejectPendingOffer(db, "player", "missing-offer");
        expect(rule.ok).toBe(false);
        expect(logged).not.toHaveBeenCalled();
        // técnica: o Prisma falha no meio da operação
        const broken = { $transaction: jest.fn().mockRejectedValue(prismaValidation) } as unknown as PrismaClient;
        const technical = await rejectPendingOffer(broken, "player", "missing-offer");
        expect(technical).toEqual({ ok: false, cause: "Não foi possível concluir a ação agora. Tente novamente mais tarde." });
        expect(logged).toHaveBeenCalledWith("[clube] Falha técnica:", prismaValidation);
    });
});
