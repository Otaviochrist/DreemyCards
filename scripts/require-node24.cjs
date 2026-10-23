const major = Number(process.versions.node.split(".")[0]);
if (major < 24) {
    console.error(`Este projeto exige Node 24 (.nvmrc). Agora: ${process.version}. Rode: nvm use`);
    process.exit(1);
}
