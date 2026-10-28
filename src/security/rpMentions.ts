/** Discord users must be snowflakes. NPC IDs are internal characters, never mention targets. */
export function safeRpMentions(...ids: (string | null | undefined)[]): { parse: []; users: string[] } {
    const users = ids.filter((id): id is string => typeof id === "string" && /^\d{10,20}$/.test(id));
    return { parse: [], users: [...new Set(users)] };
}
