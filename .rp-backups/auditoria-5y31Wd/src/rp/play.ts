import { recordInjury } from "./matchOverview";
import { selectedActor } from "./actorContext";
import { canControl } from "./narration";
import { botById } from "./streetRoster";
import { streetMatchById, streetStateOf, streetLiveId } from "./streetMatch";
import { isSentOff } from "./discipline";
import { currentActionSample } from "./rollRandom";
import { actionFromInteraction, formatRpAction, rpActionMessage, sampledActionTotal } from "./actionUi";
import { getRpTest, isRpTestId, saveRpTest, stopRpTest } from "./testSession";
import type { ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../client";
import { XP_PER_MATCH } from "../config/rp";
import type { RpSkillId } from "../config/rp";
import { applyFitness, rollInjury } from "./engine";
import { liveForUser } from "./live";
import { getSheet, parseDice, parseTrained, saveMatch } from "./store";
import { isStreetLiveId } from "./streetMatch";
import type { MatchState, SheetView } from "./types";
import type { InputJsonValue } from "@prisma/client/runtime/library";

export async function loadSheetView(client: DreemyClient, discordId: string): Promise<SheetView | null> {
    const row = await getSheet(client, discordId);
    if (!row) return null;
    return {
        id: row.uuid,
        discordId: row.discordId,
        position: row.position as SheetView["position"],
        dice: parseDice(row.dice),
        fintas: row.fintas,
        skillId: (row.skillId as RpSkillId | null) ?? null,
        trained: parseTrained(row.trained),
    };
}

export async function persistAndReply(
    client: DreemyClient,
    interaction: ChatInputCommandInteraction,
    liveId: string,
    state: MatchState,
    text: string,
): Promise<unknown> {
    const test = getRpTest(interaction.guildId, interaction.user.id);
    const before = isRpTestId(liveId) ? test?.state : (await liveForUser(client, interaction.user.id))?.state;
    const sheet = isRpTestId(liveId) ? test?.sheet : await loadSheetView(client, interaction.user.id);
    const action = actionFromInteraction(interaction);
    const content =
        action && sheet && before
            ? formatRpAction(action, sheet, before, state, text, {
                  test: isRpTestId(liveId),
                  rolled:
                      currentActionSample() === undefined
                          ? undefined
                          : (sampledActionTotal(action, sheet, before, currentActionSample()!) ?? undefined),
              })
            : text;
    if (isRpTestId(liveId)) saveRpTest(interaction.guildId, interaction.user.id, liveId, state);
    else {
        await saveMatch(client, liveId, state);
        if (state.phase === "ended") await finishMatch(client, liveId, state);
    }
    if (interaction.deferred || interaction.replied)
        return interaction.editReply({
            content: "",
            attachments: [],
            ...rpActionMessage(content),
            components: [],
            allowedMentions: { parse: [] },
        });
    return interaction.reply({ ...rpActionMessage(content), allowedMentions: { parse: [] } });
}

export async function finishMatch(client: DreemyClient, liveId: string, state: MatchState): Promise<void> {
    if (isStreetLiveId(liveId) || isRpTestId(liveId)) return;
    const live = await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: liveId } });
    if (!live) return;
    if (state.endedReason === "cancelled") {
        await client.prisma.dreemyrp_fixtures.update({
            where: { uuid: live.fixtureId },
            data: { status: "cancelled", liveId: live.uuid },
        });
        return;
    }
    await client.prisma.dreemyrp_fixtures.update({
        where: { uuid: live.fixtureId },
        data: { status: state.endedReason === "wo" ? "wo" : "done", liveId: live.uuid },
    });
    const roster = await client.prisma.dreemyrp_members.findMany({ where: { clubId: live.clubId, leftAt: null } });
    const day = new Date().toISOString().slice(0, 10);
    for (const member of roster) {
        const sheet = await client.prisma.dreemyrp_sheets.findUnique({ where: { uuid: member.sheetId } });
        if (!sheet) continue;
        const xpToday = sheet.xpDay === day ? sheet.xpToday : 0;
        const xpReward = {
            xp: sheet.xp + XP_PER_MATCH,
            xpDay: day,
            xpToday: xpToday + XP_PER_MATCH,
        };
        if (sheet.injuryGames > 0) {
            await client.prisma.dreemyrp_sheets.update({
                where: { uuid: sheet.uuid },
                data: {
                    ...xpReward,
                    injuryGames: sheet.injuryGames - 1,
                    officialStreak: sheet.officialStreak + 1,
                },
            });
            continue;
        }
        const extraInjury = rollInjury(Math.random, (sheet.skillId as RpSkillId | null) ?? null);
        recordInjury(state, sheet.discordId, extraInjury, "home");
        await client.prisma.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: {
                ...xpReward,
                lastOfficialAt: new Date(),
                officialStreak: 0,
                injuryGames: extraInjury,
            },
        });
    }
    if (state.overview) {
        state.overview.ready = true;
        await saveMatch(client, liveId, state);
    }
}

export async function requireLive(
    client: DreemyClient,
    _interaction: Pick<ChatInputCommandInteraction, "user" | "guildId">,
): Promise<{ error: string } | { sheet: SheetView; liveId: string; state: MatchState; clubId: string }> {
    const selected = selectedActor();
    if (selected) {
        const row = await streetMatchById(client, selected.matchId);
        const state = row ? streetStateOf(row) : null;
        if (
            !row ||
            row.status !== "live" ||
            !state ||
            selected.userId !== _interaction.user.id ||
            state.narration?.revision !== selected.revision ||
            !canControl(state, _interaction.user.id, selected.characterId)
        )
            return { error: "A atribuição mudou ou este personagem não pode atuar." };
        if (state.competition && state.competition.guildId !== _interaction.guildId) return { error: "Partida de outro servidor." };
        const sheet =
            botById(state, selected.characterId) ??
            state.competition?.sheets[selected.characterId] ??
            (await loadSheetView(client, selected.characterId));
        if (!sheet) return { error: "Ficha do personagem não encontrada." };
        return { sheet, state, liveId: streetLiveId(row.uuid), clubId: "" };
    }
    const sheet = await loadSheetView(client, _interaction.user.id);
    if (!sheet) return { error: "Crie sua ficha no menu de `/ficha`." };
    const current = await liveForUser(client, _interaction.user.id);
    const live = current?.state.phase === "ended" && getRpTest(_interaction.guildId, _interaction.user.id) ? null : current;
    if (!live) {
        const test = getRpTest(_interaction.guildId, _interaction.user.id);
        if (test) return { sheet: test.sheet, liveId: test.liveId, state: test.state, clubId: "" };
    } else stopRpTest(_interaction.guildId, _interaction.user.id);
    if (!live) return { error: "Seu clube não tem partida ao vivo. Use `/partida iniciar`." };
    if (live.state.competition && live.state.competition.guildId !== _interaction.guildId)
        return { error: "Esta partida pertence a outro servidor." };
    if (isSentOff(live.state, _interaction.user.id)) return { error: "Você foi expulso e não pode atuar nesta partida." };
    const row = await getSheet(client, _interaction.user.id);
    if (!live.street && row && row.injuryGames > 0) return { error: `Você está lesionado por mais ${row.injuryGames} jogo(s).` };
    return { sheet, ...live };
}

export async function applyFitnessOnJoin(client: DreemyClient, discordId: string): Promise<void> {
    const sheet = await getSheet(client, discordId);
    if (!sheet) return;
    const dice = applyFitness(parseDice(sheet.dice), sheet.officialStreak);
    await client.prisma.dreemyrp_sheets.update({
        where: { uuid: sheet.uuid },
        data: { dice: dice as unknown as InputJsonValue },
    });
}
