// Revisor 2 — achado 7: bloqueia o login (sem contato com o Discord) e separa RSS anônimo de RSS de arquivo.
const { Client } = require("discord.js");
const fs = require("node:fs");
Client.prototype.login = async function () {
    const s = fs.readFileSync("/proc/self/status", "utf8");
    const pick = (k) => Math.round(Number(s.match(new RegExp(k + ":\\s+(\\d+)"))[1]) / 1024);
    console.log(`[revisor2] VmRSS=${pick("VmRSS")}MB RssAnon=${pick("RssAnon")}MB RssFile=${pick("RssFile")}MB RssShmem=${pick("RssShmem")}MB VmHWM=${pick("VmHWM")}MB comandos=${this.slash_commands?.size}`);
    throw new Error("login bloqueado pelo revisor 2");
};
