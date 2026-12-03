export type StatisticsErrorCode =
  | "disabled"
  | "storage-unavailable"
  | "schema-unavailable"
  | "query-unavailable"
  | "internal";

/** Stable, nonsecret error contract shared by the CLI and native host UI. */
export class StatisticsRuntimeError extends Error {
  constructor(
    readonly code: StatisticsErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StatisticsRuntimeError";
  }
}

export class StatisticsSchemaError extends StatisticsRuntimeError {
  constructor() {
    super(
      "schema-unavailable",
      "Statistics storage schema is incompatible. Upgrade or repair the Stats database.",
    );
    this.name = "StatisticsSchemaError";
  }
}
