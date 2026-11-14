module.exports = {
    rootDir: "../..",
    testEnvironment: "node",
    roots: ["<rootDir>/scripts/audit-completa"],
    transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.test.json" }] },
};
