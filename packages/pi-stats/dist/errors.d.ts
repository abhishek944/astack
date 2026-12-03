export type StatisticsErrorCode = "disabled" | "storage-unavailable" | "schema-unavailable" | "query-unavailable" | "internal";
/** Stable, nonsecret error contract shared by the CLI and native host UI. */
export declare class StatisticsRuntimeError extends Error {
    readonly code: StatisticsErrorCode;
    constructor(code: StatisticsErrorCode, message: string);
}
export declare class StatisticsSchemaError extends StatisticsRuntimeError {
    constructor();
}
