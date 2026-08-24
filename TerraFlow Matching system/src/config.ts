/* Runtime configuration. Environment overrides > defaults. No domain semantics here. */
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_EXCEL = "C:/Users/USER/Desktop/CRM_GPT_Immobilier_Employees_V8_10_2_2.xlsx";

const config = {
  port: Number(process.env.TF_PORT ?? 8791),
  host: process.env.TF_HOST ?? "127.0.0.1",
  dataDir: process.env.TF_DATA_DIR ?? path.resolve(__dirname, "../data"),
  publicDir: path.resolve(__dirname, "../public"),
  excelPath: process.env.TF_EXCEL ?? DEFAULT_EXCEL,
  apiKey: process.env.TF_API_KEY ?? null,
  cors: true,
  logLevel: process.env.TF_LOG ?? "info",
  maxBodyBytes: 2 * 1024 * 1024,
  autoSeed: (process.env.TF_AUTOSEED ?? "true") !== "false",

  alpha: { minEvents: 8, fullEvents: 16 },

  recommend: { defaultK: 20, maxK: 100, candidateLimit: 500 },

  modelsDir: path.resolve(__dirname, "../data/models"),
  eventsDir: path.resolve(__dirname, "../data/events"),
};

export default config;
