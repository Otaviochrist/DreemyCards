import type { InputJsonValue } from "@prisma/client/runtime/library";
import type DreemyClient from "../client";

function redactIdentifier(value?: string | null): string {
    if (!value) return "[REDACTED]";
    return "[REDACTED]";
}

function redactAuditEntry(entry: { actorId: string; action: string; targetId?: string | null; details?: Record<string, unknown> }) {
    return {
        action: entry.action,
        actorId: redactIdentifier(entry.actorId),
        targetId: entry.targetId ? redactIdentifier(entry.targetId) : null,
    };
}

/** Registra uma ação administrativa. Falhas de gravação não interrompem a ação. */
export async function audit(
    client: DreemyClient,
    entry: { actorId: string; action: string; targetId?: string | null; details?: Record<string, unknown> },
): Promise<void> {
    const details = JSON.parse(
        JSON.stringify(entry.details ?? {}, (_key, value) => (typeof value === "bigint" ? value.toString() : value)),
    ) as InputJsonValue;
    const safeEntry = redactAuditEntry(entry);
    try {
        await client.prisma.dreemycards_audit.create({
            data: {
                actorId: entry.actorId,
                action: entry.action,
                targetId: entry.targetId ?? null,
                details,
            },
        });
    } catch (error) {
        console.error("[audit] não foi possível registrar a ação:", safeEntry, error);
    }
    const sanitizedLog = `${entry.action}${entry.targetId ? ` -> ${safeEntry.targetId}` : ""}`;
    console.log(`[audit] ${sanitizedLog}`);
}
