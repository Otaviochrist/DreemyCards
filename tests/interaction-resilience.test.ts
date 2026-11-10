import { EventEmitter } from "node:events";
import { ComponentType } from "discord.js";
import { collectButtons } from "../src/controllers/collectorController";
import { resolveZoneDestination } from "../src/competitions/editionService";
import InteractionCreateEvent from "../src/events/interactionCreate";
import { isUserBlacklisted } from "../src/security/authorization";

jest.mock("../src/security/authorization", () => ({ isUserBlacklisted: jest.fn(async () => false) }));

function fakeMessage() {
    const emitter = new EventEmitter() as EventEmitter & { stop: jest.Mock };
    emitter.stop = jest.fn((reason?: string) => emitter.emit("end", new Map(), reason ?? "user"));
    return {
        id: "m1",
        channelId: "c1",
        createMessageComponentCollector: jest.fn(() => emitter),
        emitter,
    };
}

function fakeInteraction(userId = "u1") {
    return {
        customId: "x",
        user: { id: userId },
        deferred: false,
        replied: false,
        deferUpdate: jest.fn(async function (this: { deferred: boolean }) {
            this.deferred = true;
        }),
        reply: jest.fn(async (_payload: unknown) => undefined),
        followUp: jest.fn(async (_payload: unknown) => undefined),
    };
}

describe("collectorController — erros após deferUpdate", () => {
    const silence = () => jest.spyOn(console, "error").mockImplementation(() => undefined);

    it("avisa o usuário por followUp efêmero e registra o erro real", async () => {
        const spy = silence();
        const message = fakeMessage();
        const boom = new Error("serviço falhou");
        collectButtons({
            client: {} as never,
            message: message as never,
            allowedUserIds: ["u1"],
            onCollect: async () => {
                throw boom;
            },
        });
        const interaction = fakeInteraction();
        message.emitter.emit("collect", interaction);
        await new Promise((r) => setImmediate(r));

        expect(interaction.deferUpdate).toHaveBeenCalled();
        expect(interaction.followUp).toHaveBeenCalledTimes(1);
        expect(interaction.followUp.mock.calls[0]![0]).toMatchObject({ content: expect.stringContaining("Não foi possível concluir") });
        expect(interaction.reply).not.toHaveBeenCalled();
        expect(spy).toHaveBeenCalledWith(expect.stringContaining("[collector]"), expect.objectContaining({ customId: "x" }), boom);
        expect(message.createMessageComponentCollector).toHaveBeenCalledWith(
            expect.objectContaining({ componentType: ComponentType.Button }),
        );
        spy.mockRestore();
    });

    it("não quebra se o aviso de 'não é seu botão' falhar", async () => {
        const spy = silence();
        const message = fakeMessage();
        collectButtons({ client: {} as never, message: message as never, allowedUserIds: ["dono"], onCollect: async () => undefined });
        const interaction = fakeInteraction("intruso");
        interaction.reply.mockRejectedValueOnce(new Error("expirada"));
        message.emitter.emit("collect", interaction);
        await new Promise((r) => setImmediate(r));
        expect(interaction.reply).toHaveBeenCalledTimes(1);
        expect(spy).toHaveBeenCalledWith(expect.stringContaining("não autorizado"), expect.anything(), expect.any(Error));
        spy.mockRestore();
    });
});

describe("resolveZoneDestination", () => {
    const old = { kind: "competition" as const, name: "Libertadores", editionId: "e1", phase: "0" };

    it("mantém o destino anterior quando nada é informado", () => {
        expect(resolveZoneDestination(undefined, old)).toEqual(old);
    });
    it("combina campos novos com o anterior", () => {
        expect(resolveZoneDestination({ name: "Sul-Americana", phase: "1" }, old)).toEqual({ ...old, name: "Sul-Americana", phase: "1" });
    });
    it("exige tipo para destino novo sem anterior", () => {
        expect(() => resolveZoneDestination({ name: "Copa" }, undefined)).toThrow("Escolha o tipo do destino.");
    });
    it("remove o destino com sem-destino", () => {
        expect(resolveZoneDestination({ name: "Copa", kind: "division" }, old, true)).toBeUndefined();
    });
    it("devolve undefined sem destino novo nem anterior", () => {
        expect(resolveZoneDestination(undefined, undefined)).toBeUndefined();
    });
});

describe("router — blacklist em componentes e modais", () => {
    beforeEach(() => jest.mocked(isUserBlacklisted).mockResolvedValue(false));
    afterEach(() => jest.mocked(isUserBlacklisted).mockResolvedValue(false));

    function appearanceInteraction(customId: string) {
        const modal = customId.endsWith(":modal");
        return {
            customId,
            user: { id: "blocked-player" },
            guildId: "guild",
            channelId: "channel",
            isAutocomplete: () => false,
            isChatInputCommand: () => false,
            isMessageComponent: () => !modal,
            isModalSubmit: () => modal,
            isButton: () => !modal,
            isStringSelectMenu: () => false,
            isUserSelectMenu: () => false,
            isRepliable: () => true,
            fields: { getTextInputValue: (key: string) => (key === "banner" ? "padrao" : "009c3b") },
            reply: jest.fn(),
        };
    }

    it.each(["ficha:look", "ficha:look:modal", "money:look", "money:look:modal"])(
        "bloqueia %s mesmo quando o componente foi aberto antes da blacklist",
        async (customId) => {
            jest.mocked(isUserBlacklisted).mockResolvedValue(true);
            const interaction = appearanceInteraction(customId);
            const event = new InteractionCreateEvent({} as never);
            await event.execute(interaction as never);
            expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("impedido") }));
        },
    );

    it("permite salvar o visual da ficha quando o jogador continua autorizado", async () => {
        const interaction = appearanceInteraction("ficha:look:modal");
        const write = jest.fn().mockResolvedValue([{ uuid: "sheet" }]);
        const event = new InteractionCreateEvent({
            prisma: { dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue({ uuid: "sheet" }) }, $queryRaw: write },
        } as never);
        await event.execute(interaction as never);
        expect(write).toHaveBeenCalledTimes(1);
        expect(interaction.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("atualizado") }));
    });

    it("deixa os IDs de collectors locais para sua própria guarda, sem responder em duplicidade", async () => {
        jest.mocked(isUserBlacklisted).mockResolvedValue(true);
        const interaction = appearanceInteraction("local-collector-id");
        await new InteractionCreateEvent({} as never).execute(interaction as never);
        expect(interaction.reply).not.toHaveBeenCalled();
    });
});
