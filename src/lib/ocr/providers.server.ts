/**
 * Server-only OCR / document-reading providers for "Exams → Import Results".
 * Nothing here depends on any hosted builder platform: pick one provider with OCR_PROVIDER.
 *
 *   openai     OpenAI Chat Completions (any OpenAI-compatible endpoint via OPENAI_BASE_URL)
 *   gemini     Google Gemini API (generativelanguage.googleapis.com)
 *   azure      Azure AI Document Intelligence (prebuilt-layout)
 *   tesseract  Tesseract OCR running inside this Node.js server (JPG/PNG only, no API key)
 *
 * API keys are read from the server environment only and never reach browser code.
 */
import {
  OCR_MAX_ROWS,
  OCR_SYSTEM_PROMPT,
  cleanText,
  parseModelRows,
  rowsFromTables,
  rowsFromText,
  type ExtractedResultRow,
} from "./parse";

export type OcrProviderName = "openai" | "gemini" | "azure" | "tesseract";

export interface OcrRequest {
  mime: string;
  /** Base64 file content (no data: prefix). */
  data: string;
  subject: string;
  className: string;
  maxMarks: number;
}

/** An error whose message is safe to show to the teacher. */
export class OcrError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrError";
  }
}

const TIMEOUT_MS = 90_000;

const env = (name: string): string | undefined => {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
};

/** The provider chosen by OCR_PROVIDER, or the first one whose credentials are set. */
export function configuredProvider(): OcrProviderName | null {
  const chosen = env("OCR_PROVIDER")?.toLowerCase();
  if (chosen) {
    if (chosen === "openai" || chosen === "gemini" || chosen === "azure" || chosen === "tesseract")
      return chosen;
    throw new OcrError(
      `OCR_PROVIDER "${chosen}" is not supported. Use openai, gemini, azure or tesseract.`,
    );
  }
  if (env("OPENAI_API_KEY")) return "openai";
  if (env("GEMINI_API_KEY")) return "gemini";
  if (env("AZURE_DI_ENDPOINT") && env("AZURE_DI_KEY")) return "azure";
  return null;
}

function requirement(name: string, provider: string): string {
  const v = env(name);
  if (!v)
    throw new OcrError(
      `Reading result sheets is not set up on this server (${name} is missing for OCR_PROVIDER=${provider}). You can still type marks by hand.`,
    );
  return v;
}

function promptText(req: OcrRequest): string {
  return [
    `Exam subject: ${cleanText(req.subject, 60)}.`,
    `Class: ${cleanText(req.className, 60)}.`,
    `Maximum marks: ${Number.isFinite(req.maxMarks) ? req.maxMarks : ""}.`,
    "Extract every student row from the attached result sheet.",
  ].join("\n");
}

function failure(status: number, mime: string): OcrError {
  console.error(`OCR service refused the request (${status}).`);
  if (status === 429) return new OcrError("The OCR service is busy. Wait a minute and try again.");
  if (status === 401 || status === 403)
    return new OcrError("The OCR service rejected the server's credentials. Check the API key.");
  return new OcrError(
    mime === "application/pdf"
      ? "The OCR service could not read this PDF. Try uploading it as a JPG or PNG photo."
      : "The OCR service could not read this file. Try a clearer photo.",
  );
}

/* --------------------------------- OpenAI --------------------------------- */

async function readWithOpenAi(req: OcrRequest): Promise<ExtractedResultRow[]> {
  const apiKey = requirement("OPENAI_API_KEY", "openai");
  const base = (env("OPENAI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const model = env("OPENAI_MODEL") ?? "gpt-4o-mini";
  const dataUri = `data:${req.mime};base64,${req.data}`;
  const filePart =
    req.mime === "application/pdf"
      ? { type: "file", file: { filename: "results.pdf", file_data: dataUri } }
      : { type: "image_url", image_url: { url: dataUri } };
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: OCR_SYSTEM_PROMPT },
        { role: "user", content: [{ type: "text", text: promptText(req) }, filePart] },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw failure(response.status, req.mime);
  const json = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = json.choices?.[0]?.message?.content;
  return parseModelRows(typeof content === "string" ? content : "");
}

/* --------------------------------- Gemini --------------------------------- */

async function readWithGemini(req: OcrRequest): Promise<ExtractedResultRow[]> {
  const apiKey = requirement("GEMINI_API_KEY", "gemini");
  const model = env("GEMINI_MODEL") ?? "gemini-2.5-flash";
  const base = (
    env("GEMINI_BASE_URL") ?? "https://generativelanguage.googleapis.com/v1beta"
  ).replace(/\/$/, "");
  const response = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: OCR_SYSTEM_PROMPT }] },
      contents: [
        {
          role: "user",
          parts: [
            { text: promptText(req) },
            { inline_data: { mime_type: req.mime, data: req.data } },
          ],
        },
      ],
      generationConfig: { temperature: 0, responseMimeType: "application/json" },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw failure(response.status, req.mime);
  const json = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: unknown }[] } }[];
  };
  const text = (json.candidates?.[0]?.content?.parts ?? [])
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("");
  return parseModelRows(text);
}

/* ------------------------- Azure Document Intelligence ------------------------- */

interface AzureCell {
  rowIndex: number;
  columnIndex: number;
  content?: string;
}
interface AzureAnalyze {
  status?: string;
  analyzeResult?: {
    content?: string;
    tables?: { rowCount: number; columnCount: number; cells?: AzureCell[] }[];
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readWithAzure(req: OcrRequest): Promise<ExtractedResultRow[]> {
  const endpoint = requirement("AZURE_DI_ENDPOINT", "azure").replace(/\/$/, "");
  const key = requirement("AZURE_DI_KEY", "azure");
  const apiVersion = env("AZURE_DI_API_VERSION") ?? "2024-11-30";
  const deadline = Date.now() + TIMEOUT_MS;

  const start = await fetch(
    `${endpoint}/documentintelligence/documentModels/prebuilt-layout:analyze?api-version=${encodeURIComponent(apiVersion)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "Ocp-Apim-Subscription-Key": key },
      body: JSON.stringify({ base64Source: req.data }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!start.ok) throw failure(start.status, req.mime);
  const operation = start.headers.get("operation-location");
  if (!operation) throw new OcrError("The OCR service did not accept the file. Try again.");

  for (;;) {
    if (Date.now() > deadline) throw new OcrError("Reading the sheet took too long.");
    await sleep(1500);
    const poll = await fetch(operation, {
      headers: { "Ocp-Apim-Subscription-Key": key },
      signal: AbortSignal.timeout(30_000),
    });
    if (!poll.ok) throw failure(poll.status, req.mime);
    const body = (await poll.json()) as AzureAnalyze;
    if (body.status === "failed") throw failure(422, req.mime);
    if (body.status !== "succeeded") continue;

    const result = body.analyzeResult ?? {};
    const grids = (result.tables ?? []).map((t) => {
      const grid: string[][] = Array.from({ length: t.rowCount }, () =>
        Array.from({ length: t.columnCount }, () => ""),
      );
      for (const c of t.cells ?? []) {
        const row = grid[c.rowIndex];
        if (row) row[c.columnIndex] = c.content ?? "";
      }
      return grid;
    });
    const fromTables = rowsFromTables(grids, req.subject);
    return fromTables.length ? fromTables : rowsFromText(result.content ?? "");
  }
}

/* -------------------------------- Tesseract -------------------------------- */

async function readWithTesseract(req: OcrRequest): Promise<ExtractedResultRow[]> {
  if (req.mime === "application/pdf")
    throw new OcrError(
      "Tesseract can read JPG or PNG photos only. Upload the page as an image, or use the openai, gemini or azure provider for PDFs.",
    );
  const { createWorker } = await import("tesseract.js");
  const langs = env("TESSERACT_LANGS") ?? "eng";
  const langPath = env("TESSERACT_LANG_PATH");
  // Language data is downloaded on first use unless TESSERACT_LANG_PATH points at a local folder
  // (a folder of <lang>.traineddata.gz files; set TESSERACT_LANG_GZIP=false for plain .traineddata).
  const gzip = env("TESSERACT_LANG_GZIP")?.toLowerCase() !== "false";
  const worker = await createWorker(langs, 1, langPath ? { langPath, gzip } : {});
  try {
    const { data } = await worker.recognize(Buffer.from(req.data, "base64"));
    return rowsFromText(data.text ?? "").slice(0, OCR_MAX_ROWS);
  } finally {
    await worker.terminate();
  }
}

/* --------------------------------- entry point --------------------------------- */

export function ocrConfigured(): boolean {
  try {
    return configuredProvider() !== null;
  } catch {
    return true; // misconfigured: surface the explicit message from readResultSheet
  }
}

/** Reads a result sheet with the configured provider. Throws OcrError with a teacher-safe message. */
export async function readResultSheet(req: OcrRequest): Promise<ExtractedResultRow[]> {
  const provider = configuredProvider();
  if (!provider)
    throw new OcrError(
      "Reading result sheets is not set up on this server (set OCR_PROVIDER and its API key). You can still type marks by hand.",
    );
  try {
    switch (provider) {
      case "openai":
        return await readWithOpenAi(req);
      case "gemini":
        return await readWithGemini(req);
      case "azure":
        return await readWithAzure(req);
      case "tesseract":
        return await readWithTesseract(req);
    }
  } catch (error) {
    if (error instanceof OcrError) throw error;
    if (error instanceof Error && error.name === "TimeoutError")
      throw new OcrError("Reading the sheet took too long. Try a smaller or clearer file.");
    if (error instanceof Error && error.message.startsWith("The OCR answer"))
      throw new OcrError(error.message);
    console.error(`OCR provider "${provider}" failed:`, error);
    throw new OcrError("The OCR service could not be reached or failed. Try again later.");
  }
}
