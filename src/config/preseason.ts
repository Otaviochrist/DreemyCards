import type { CompetitionFormat } from "../competitions/config";
import { SERIE_A_CLUBS, type SerieAClub } from "./serieA";

export type PreseasonSetup = {
    removed: readonly string[];
    turns?: 1 | 2;
    legs?: 1 | 2;
    groups?: number;
    advancePerGroup?: number;
};

export function preseasonClubs(removed: readonly string[]): SerieAClub[] {
    if (removed.some((name) => !SERIE_A_CLUBS.some((club) => club === name))) throw new Error("Seleção de clubes inválida.");
    return SERIE_A_CLUBS.filter((name) => !removed.includes(name));
}

export function preseasonGroupOptions(count: number) {
    const options: { groups: number; advancePerGroup: number }[] = [];
    for (let groups = 2; groups <= Math.floor(count / 2); groups++) {
        if (count % groups !== 0) continue;
        for (let advancePerGroup = 1; advancePerGroup < count / groups; advancePerGroup++) options.push({ groups, advancePerGroup });
    }
    // Prefer two groups and about half of each group advancing.
    return options.sort(
        (a, b) =>
            a.groups - b.groups || Math.abs(a.advancePerGroup - count / a.groups / 2) - Math.abs(b.advancePerGroup - count / b.groups / 2),
    );
}

export function validatePreseason(format: CompetitionFormat, setup: PreseasonSetup) {
    const clubs = preseasonClubs(setup.removed);
    if (clubs.length < 2) throw new Error("Mantenha pelo menos dois clubes na pré-temporada.");
    if (format !== "knockout" && setup.turns !== 1 && setup.turns !== 2) throw new Error("Escolha turno único ou turno e returno.");
    if (format !== "league" && setup.legs !== 1 && setup.legs !== 2) throw new Error("Escolha jogo único ou ida e volta.");
    if (
        format === "groups" &&
        !preseasonGroupOptions(clubs.length).some(
            (choice) => choice.groups === setup.groups && choice.advancePerGroup === setup.advancePerGroup,
        )
    )
        throw new Error("Escolha uma divisão válida de grupos e classificados.");
    return clubs;
}
