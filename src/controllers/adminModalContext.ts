import type { ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../client";

/** Contexto que o despachante `adminFlow.ts` entrega a cada ação de modal do painel /admin (já adiada com deferReply). */
export type AdminModalContext = {
    client: DreemyClient;
    interaction: ModalSubmitInteraction;
    actorId: string;
    field: (id: string) => string;
    /** Responde com sucesso (editReply). */
    done: (message: string) => Promise<void>;
    /** Responde com recusa (editReply). */
    fail: (message: string) => Promise<void>;
};

export type AdminModalHandler = (context: AdminModalContext) => Promise<void>;
