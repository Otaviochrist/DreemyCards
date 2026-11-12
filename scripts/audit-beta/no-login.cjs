// Auditoria beta — impede qualquer contato com o Discord: o login é substituído antes do boot.
const { Client } = require("discord.js");
Client.prototype.login = async function () {
    const m = process.memoryUsage();
    console.log(`[auditoria] login bloqueado · comandos carregados=${this.slash_commands?.size ?? "?"} · rssMb=${Math.round(m.rss / 1048576)} heapMb=${Math.round(m.heapUsed / 1048576)} externalMb=${Math.round(m.external / 1048576)}`);
    throw new Error("login bloqueado pela auditoria");
};
