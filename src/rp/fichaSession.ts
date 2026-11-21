import { randomUUID } from "node:crypto";
import type {
    ChatInputCommandInteraction,
    Message,
    MessageComponentInteraction,
    ModalMessageModalSubmitInteraction,
} from "discord.js";
import type DreemyClient from "../client";
import type { Nationality } from "../config/nationalities";
import type { RpPosition } from "../config/rp";
import { nationalityMenuIds } from "./nationality";
import type { Profession } from "./profession";
import type { PlayerGender } from "./sheetIdentity";

/** IDs de componente criados pelo comando; a ordem em que entram nos coletores é verificada nos testes. */
export type FichaIds = {
    hubId: string;
    skillId: string;
    respecConfirm: string;
    respecCancel: string;
    positionPrevious: string;
    positionConfirm: string;
    positionNext: string;
};

export type ReplySource = ChatInputCommandInteraction | MessageComponentInteraction | ModalMessageModalSubmitInteraction;

export type CreationRoll = { stage: "promise" | "fintas"; skill: string; faces?: string[] };
export type Allocation = { kind: "create"; skill: string } | { kind: "respec"; sheetId: string; faces: string[] };

/** Estado do painel `/ficha` aberto por uma pessoa: vive enquanto os coletores estiverem ativos. */
export type FichaState = {
    pendingCountry: Nationality | null;
    needsNationality: boolean;
    pendingName: string | null;
    pendingGender: PlayerGender | undefined;
    pendingPosition: RpPosition | null;
    positionIndex: number;
    leftHub: boolean;
    pendingProfession: Profession | null;
    creationRoll: CreationRoll | undefined;
    allocation: Allocation | undefined;
};

export type FichaSession = {
    client: DreemyClient;
    interaction: ChatInputCommandInteraction;
    message: Message;
    ids: FichaIds;
    nationalityIds: string[];
    professionId: string;
    influencerCloseId: string;
    allocationId: string;
    promiseId: string;
    fintasId: string;
    finishId: string;
    state: FichaState;
    /** Mostra a ficha; o comando fornece a implementação (o teste a substitui na instância). */
    replySheet: (source: ReplySource, showNextStep?: boolean, showTrainingPrompt?: boolean) => Promise<unknown>;
};

export function createFichaSession(
    client: DreemyClient,
    interaction: ChatInputCommandInteraction,
    message: Message,
    ids: FichaIds,
    replySheet: FichaSession["replySheet"],
): FichaSession {
    return {
        client,
        interaction,
        message,
        ids,
        nationalityIds: nationalityMenuIds(),
        professionId: randomUUID(),
        influencerCloseId: randomUUID(),
        allocationId: randomUUID(),
        promiseId: randomUUID(),
        fintasId: randomUUID(),
        finishId: randomUUID(),
        replySheet,
        state: {
            pendingCountry: null,
            needsNationality: false,
            pendingName: null,
            pendingGender: undefined,
            pendingPosition: null,
            positionIndex: 0,
            leftHub: false,
            pendingProfession: null,
            creationRoll: undefined,
            allocation: undefined,
        },
    };
}
