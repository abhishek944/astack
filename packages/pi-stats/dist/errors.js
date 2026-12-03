/** Stable, nonsecret error contract shared by the CLI and native host UI. */
export class StatisticsRuntimeError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = "StatisticsRuntimeError";
    }
}
export class StatisticsSchemaError extends StatisticsRuntimeError {
    constructor() {
        super("schema-unavailable", "Statistics storage schema is incompatible. Upgrade or repair the Stats database.");
        this.name = "StatisticsSchemaError";
    }
}
