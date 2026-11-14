import { Prisma, PrismaClient } from "@prisma/client";
import { ApplicationCommandOptionType, ButtonInteraction, ChatInputCommandInteraction, ComponentType, InteractionType } from "discord.js";
import DreemyClient from "../../client";

export const userId = "111111111111111111";
const user = { id: userId, username: "auditoria", discriminator: "0", avatar: null };
const base = {
    id: "222222222222222222",
    application_id: "333333333333333333",
    token: "fixture-sem-acesso-externo",
    version: 1,
    user,
    channel: { id: "555555555555555555", type: 0 },
    locale: "pt-BR",
    entitlements: [],
    authorizing_integration_owners: {},
};
const message = {
    id: "444444444444444444",
    channel_id: "555555555555555555",
    author: user,
    content: "",
    timestamp: "2026-11-13T12:00:00.000Z",
    edited_timestamp: null,
    tts: false,
    mention_everyone: false,
    mentions: [],
    mention_roles: [],
    attachments: [],
    embeds: [],
    pinned: false,
    type: 0,
    flags: 0,
    components: [],
};

export function fixtureClient() {
    const prisma = new PrismaClient({ datasourceUrl: "postgresql://audit:audit@127.0.0.1:1/audit" });
    const client = new DreemyClient({ intents: [] }, prisma);
    jest.spyOn(client.rest, "post").mockResolvedValue({});
    jest.spyOn(client.rest, "patch").mockResolvedValue(message);
    return { client, prisma };
}

export function button(client: DreemyClient, actorId = userId): ButtonInteraction {
    // Construtor privado na tipagem da biblioteca; validamos a instância real, sem cast de mock parcial.
    const value: unknown = Reflect.construct(ButtonInteraction, [
        client,
        {
            ...base,
            user: { ...user, id: actorId },
            type: InteractionType.MessageComponent,
            data: { custom_id: "beta:confirmar", component_type: ComponentType.Button },
            message,
        },
    ]);
    if (!(value instanceof ButtonInteraction)) throw new Error("Fixture de botão inválida.");
    return value;
}

export function positionInteraction(client: DreemyClient, mode: "auto" | "set" | "reset", playerId = "goleiro") {
    const value: unknown = Reflect.construct(ChatInputCommandInteraction, [
        client,
        {
            ...base,
            type: InteractionType.ApplicationCommand,
            data: {
                id: "666666666666666666",
                name: "position",
                type: 1,
                options: [
                    {
                        name: mode,
                        type: ApplicationCommandOptionType.Subcommand,
                        options:
                            mode === "auto"
                                ? []
                                : [
                                      { name: "posicao", type: ApplicationCommandOptionType.String, value: "goleiro" },
                                      ...(mode === "set"
                                          ? [{ name: "nome_jogador", type: ApplicationCommandOptionType.String, value: playerId }]
                                          : []),
                                  ],
                    },
                ],
            },
        },
    ]);
    if (!(value instanceof ChatInputCommandInteraction)) throw new Error("Fixture de comando inválida.");
    return value;
}

export function conflict() {
    return new Prisma.PrismaClientKnownRequestError("conflito simulado", { code: "P2034", clientVersion: "6" });
}

export function gate() {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => {
        release = resolve;
    });
    return { promise, release };
}

export const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
