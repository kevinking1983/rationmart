import type { ExportKind } from "@ration/api";

import { controls } from "./api";
import { downloadCsv } from "./csv";

/**
 * console build (R26): a file of customers' details is recorded before it is made (who, when, how many
 * rows, the names of the filters that were set; console_record_export, 0165). When the record cannot be written the file is not
 * made, and the error is thrown to the page.
 */
export const recordedCsv = async (what: ExportKind, filename: string, rows: (string | number | null | undefined)[][], filters?: object) => {
  const set = Object.entries(filters ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== false);
  await controls.recordExport(what, Math.max(0, rows.length - 1), Object.fromEntries(set));
  downloadCsv(filename, rows);
};
