import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import InteractionCreateEvent from "../../events/interactionCreate";
import PositionCommand from "../../commands/utils/positionCommand";
import { isUserBlacklisted } from "../../security/authorization";
import { handleOverview } from "../../rp/overviewUi";
import { handleRegisterButton } from "../../components/registerComponents";
import { button, fixtureClient, flush, gate, positionInteraction } from "./fixtures";

jest.mock("../../security/authorization", () => ({ isUserBlacklisted: jest.fn() }));
jest.mock("../../rp/overviewUi", () => ({ OVERVIEW_PREFIX: "rp:overview:", handleOverview: jest.fn() }));
jest.mock("../../rp/actorSelection", () => ({ chooseActor: jest.fn(async () => false), handleActorSelection: jest.fn(async () => false) }));
jest.mock("../../rp/rollFlow", () => ({ announceRpRoll: jest.fn(async () => false), handleRpRoll: jest.fn(), RP_ROLL_PREFIX: "rp:roll:" }));
jest.mock("../../components/registerComponents", () => ({ handleRegisterButton: jest.fn(), handleRegisterModal: jest.fn() }));

let env: ReturnType<typeof fixtureClient>;
beforeEach(() => {
    env = fixtureClient();
    jest.mocked(isUserBlacklisted).mockReset().mockResolvedValue(false);
    jest.mocked(handleOverview)
        .mockReset()
        .mockImplementation(async (_client, i) => {
            if (!i.deferred && !i.replied) await i.deferUpdate();
        });
    jest.mocked(handleRegisterButton)
        .mockReset()
        .mockImplementation(async (_client, i) => {
            await i.showModal(
                new ModalBuilder()
                    .setCustomId("register:modal")
                    .setTitle("Registrar")
                    .addComponents(
                        new ActionRowBuilder<TextInputBuilder>().addComponents(
                            new TextInputBuilder().setCustomId("nome").setLabel("Nome").setStyle(TextInputStyle.Short),
                        ),
                    ),
            );
        });
});
afterEach(async () => {
    await env.client.destroy();
    await env.prisma.$disconnect();
    jest.restoreAllMocks();
});

function routedButton(customId = "rp:overview:street:m:summary:0") {
    const i = button(env.client);
    Object.defineProperty(i, "customId", { value: customId });
    return i;
}
function slash() {
    const command = new PositionCommand();
    const execute = jest.spyOn(command, "handleExecution").mockResolvedValue(undefined);
    env.client.slash_commands.set("position", command);
    return { i: positionInteraction(env.client, "auto"), execute };
}

test("R03/A05: componente confirma antes de iniciar a consulta lenta à blacklist", async () => {
    const i = routedButton(),
        held = gate();
    const ack = jest.spyOn(i, "deferUpdate");
    let ackAtLookup = false;
    jest.mocked(isUserBlacklisted).mockImplementation(async () => {
        ackAtLookup = i.deferred;
        await held.promise;
        return false;
    });
    const pending = new InteractionCreateEvent(env.client).execute(i);
    await flush();
    const ackWhileWaiting = i.deferred;
    const ranWhileWaiting = jest.mocked(handleOverview).mock.calls.length;
    held.release();
    await pending;
    expect({ ackAtLookup, ackWhileWaiting, ranWhileWaiting }).toEqual({ ackAtLookup: true, ackWhileWaiting: true, ranWhileWaiting: 0 });
    expect(ack).toHaveBeenCalledTimes(1);
    expect(handleOverview).toHaveBeenCalledTimes(1);
});

test("A05: slash adiável confirma antes da blacklist e executa apenas depois dela", async () => {
    const { i, execute } = slash(),
        held = gate();
    let ackAtLookup = false;
    jest.mocked(isUserBlacklisted).mockImplementation(async () => {
        ackAtLookup = i.deferred;
        await held.promise;
        return false;
    });
    const pending = new InteractionCreateEvent(env.client).execute(i);
    await flush();
    const ranWhileWaiting = execute.mock.calls.length;
    held.release();
    await pending;
    expect(ackAtLookup).toBe(true);
    expect(ranWhileWaiting).toBe(0);
    expect(execute).toHaveBeenCalledTimes(1);
});

test("A05: componente bloqueado recebe aviso privado sem executar nem editar o painel", async () => {
    const i = routedButton();
    const followUp = jest.spyOn(i, "followUp"),
        edit = jest.spyOn(i, "editReply");
    jest.mocked(isUserBlacklisted).mockResolvedValue(true);
    await new InteractionCreateEvent(env.client).execute(i);
    expect(i.deferred).toBe(true);
    expect(handleOverview).not.toHaveBeenCalled();
    expect(followUp).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("impedido"), flags: 64 }));
    expect(edit).not.toHaveBeenCalled();
});

test("A05: slash bloqueado não executa e mantém o aviso de blacklist", async () => {
    const { i, execute } = slash();
    const edit = jest.spyOn(i, "editReply");
    jest.mocked(isUserBlacklisted).mockResolvedValue(true);
    await new InteractionCreateEvent(env.client).execute(i);
    expect(i.deferred).toBe(true);
    expect(execute).not.toHaveBeenCalled();
    expect(edit).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("impedido") }));
});

test("A05: abertura de modal preserva showModal como confirmação inicial", async () => {
    const i = routedButton("register:open");
    const show = jest.spyOn(i, "showModal"),
        defer = jest.spyOn(i, "deferUpdate");
    await new InteractionCreateEvent(env.client).execute(i);
    expect(show).toHaveBeenCalledTimes(1);
    expect(defer).not.toHaveBeenCalled();
    expect(isUserBlacklisted).toHaveBeenCalled();
});

test("A05: blacklist também impede a abertura do modal", async () => {
    const i = routedButton("register:open");
    const reply = jest.spyOn(i, "reply");
    jest.mocked(isUserBlacklisted).mockResolvedValue(true);
    await new InteractionCreateEvent(env.client).execute(i);
    expect(handleRegisterButton).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("impedido"), flags: 64 }));
});

test("A05: IDs locais continuam sob responsabilidade do collector", async () => {
    const i = routedButton("collector-local");
    const defer = jest.spyOn(i, "deferUpdate");
    await new InteractionCreateEvent(env.client).execute(i);
    expect(defer).not.toHaveBeenCalled();
    expect(isUserBlacklisted).not.toHaveBeenCalled();
});

test("A05: falha de blacklist após confirmação gera aviso seguro e não executa", async () => {
    const i = routedButton();
    const followUp = jest.spyOn(i, "followUp");
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const error = new Error("Prisma: detalhe técnico interno");
    jest.mocked(isUserBlacklisted).mockRejectedValue(error);
    await new InteractionCreateEvent(env.client).execute(i);
    expect(handleOverview).not.toHaveBeenCalled();
    expect(i.deferred).toBe(true);
    expect(followUp).toHaveBeenCalledWith(expect.objectContaining({ content: expect.not.stringContaining("Prisma"), flags: 64 }));
    expect(log).toHaveBeenCalledWith(expect.any(String), expect.any(Object), error);
});
