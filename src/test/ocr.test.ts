import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseModelRows, rowsFromTables, rowsFromText } from "@/lib/ocr/parse";
import { OcrError, configuredProvider, readResultSheet } from "@/lib/ocr/providers.server";

const REQ = {
  mime: "image/png",
  data: "QUJD",
  subject: "Mathematics",
  className: "Grade 5",
  maxMarks: 100,
};
const ENV_KEYS = [
  "OCR_PROVIDER",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "OPENAI_BASE_URL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "AZURE_DI_ENDPOINT",
  "AZURE_DI_KEY",
];

describe("parseModelRows", () => {
  it("reads fenced JSON objects and bare arrays", () => {
    const fenced =
      '```json\n{"rows":[{"name":" Ali  Hassan ","studentId":"S1","subject":"Math","marks":"85"}]}\n```';
    expect(parseModelRows(fenced)).toEqual([
      { name: "Ali Hassan", studentId: "S1", subject: "Math", marks: "85" },
    ]);
    expect(parseModelRows('[{"name":"A","marks":7}]')[0]).toMatchObject({ name: "A", marks: "7" });
  });
  it("throws a friendly error on garbage and returns [] when there are no rows", () => {
    expect(() => parseModelRows("sorry, I cannot")).toThrow(/could not be understood/);
    expect(parseModelRows('{"rows":"none"}')).toEqual([]);
  });
});

describe("rowsFromTables", () => {
  const table = [
    ["No", "Student ID", "Student Name", "English", "Mathematics", "Total"],
    ["1", "S-001", "Ahmed Ali", "70", "85", "155"],
    ["2", "S-002", "Hodan Warsame", "60", "AB", "60"],
    ["", "", "", "", "", ""],
  ];
  it("picks the requested subject column and ignores serial/total columns", () => {
    expect(rowsFromTables([table], "Mathematics")).toEqual([
      { name: "Ahmed Ali", studentId: "S-001", subject: "Mathematics", marks: "85" },
      { name: "Hodan Warsame", studentId: "S-002", subject: "Mathematics", marks: "AB" },
    ]);
  });
  it("falls back to the first subject column and reports its name when the subject is unknown", () => {
    const rows = rowsFromTables([table], "Physics");
    expect(rows[0]).toMatchObject({ subject: "English", marks: "70" });
  });
  it("uses a single mark column without a subject label", () => {
    const t = [
      ["Name", "Marks"],
      ["Ali", "90"],
    ];
    expect(rowsFromTables([t], "Mathematics")).toEqual([
      { name: "Ali", studentId: "", subject: "", marks: "90" },
    ]);
  });
  it("continues a header-less table from the next page and skips repeated headers", () => {
    const page2 = [
      ["No", "Student ID", "Student Name", "English", "Mathematics", "Total"],
      ["3", "S-003", "Faadumo Nuur", "80", "91", "171"],
    ];
    const page3 = [["4", "S-004", "Cabdi Yusuf", "50", "40", "90"]];
    const rows = rowsFromTables([table, page2, page3], "Mathematics");
    expect(rows.map((r) => r.studentId)).toEqual(["S-001", "S-002", "S-003", "S-004"]);
    expect(rows[3]?.marks).toBe("40");
  });
  it("ignores tables that are not result sheets", () => {
    expect(
      rowsFromTables(
        [
          [
            ["Item", "Price"],
            ["Pen", "2"],
          ],
        ],
        "Math",
      ),
    ).toEqual([]);
  });
});

describe("rowsFromText", () => {
  it("parses common line shapes", () => {
    const text = [
      "MaamulTech PRIMARY SCHOOL RESULTS",
      "No  ID  Name  Marks",
      "1  STU-014  Ahmed Ali Hassan  85",
      "2. Hodan Warsame 72,5",
      "Cabdi Yusuf  AB",
      "Page 1 of 2",
    ].join("\n");
    expect(rowsFromText(text)).toEqual([
      { name: "Ahmed Ali Hassan", studentId: "STU-014", subject: "", marks: "85" },
      { name: "Hodan Warsame", studentId: "", subject: "", marks: "72.5" },
      { name: "Cabdi Yusuf", studentId: "", subject: "", marks: "AB" },
    ]);
  });
});

describe("providers", () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of ENV_KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    vi.unstubAllGlobals();
  });

  it("auto-detects the provider from credentials and honours OCR_PROVIDER", () => {
    expect(configuredProvider()).toBeNull();
    process.env["GEMINI_API_KEY"] = "g";
    expect(configuredProvider()).toBe("gemini");
    process.env["OPENAI_API_KEY"] = "o";
    expect(configuredProvider()).toBe("openai");
    process.env["OCR_PROVIDER"] = "tesseract";
    expect(configuredProvider()).toBe("tesseract");
    process.env["OCR_PROVIDER"] = "unknown-provider";
    expect(() => configuredProvider()).toThrow(OcrError);
  });

  it("reports a missing key for the chosen provider", async () => {
    process.env["OCR_PROVIDER"] = "openai";
    await expect(readResultSheet(REQ)).rejects.toThrow(/OPENAI_API_KEY is missing/);
  });

  it("calls OpenAI chat completions with the image and parses the JSON answer", async () => {
    process.env["OPENAI_API_KEY"] = "sk-test";
    const fetchMock = vi.fn(async () =>
      Response.json({
        choices: [
          {
            message: {
              content: '{"rows":[{"name":"Ali","studentId":"1","subject":"","marks":"9"}]}',
            },
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const rows = await readResultSheet(REQ);
    expect(rows).toEqual([{ name: "Ali", studentId: "1", subject: "", marks: "9" }]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>)["authorization"]).toBe("Bearer sk-test");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("gpt-4o-mini");
    expect(body.messages[1].content[1].image_url.url).toBe("data:image/png;base64,QUJD");
  });

  it("sends PDFs to OpenAI as file parts", async () => {
    process.env["OPENAI_API_KEY"] = "sk-test";
    const fetchMock = vi.fn(async () =>
      Response.json({ choices: [{ message: { content: "{}" } }] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await readResultSheet({ ...REQ, mime: "application/pdf" });
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body.messages[1].content[1].file.file_data).toBe("data:application/pdf;base64,QUJD");
  });

  it("calls Gemini generateContent with inline data", async () => {
    process.env["OCR_PROVIDER"] = "gemini";
    process.env["GEMINI_API_KEY"] = "gk";
    const fetchMock = vi.fn(async () =>
      Response.json({
        candidates: [{ content: { parts: [{ text: '[{"name":"Hodan","marks":"50"}]' }] } }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const rows = await readResultSheet(REQ);
    expect(rows[0]).toMatchObject({ name: "Hodan", marks: "50" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    );
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("gk");
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts[1].inline_data).toEqual({ mime_type: "image/png", data: "QUJD" });
    expect(body.generationConfig.responseMimeType).toBe("application/json");
  });

  it("runs Azure Document Intelligence: submit, poll, and map the table", async () => {
    process.env["AZURE_DI_ENDPOINT"] = "https://example.cognitiveservices.azure.com/";
    process.env["AZURE_DI_KEY"] = "az";
    vi.useFakeTimers();
    const cells = [
      ["Student Name", "Marks"],
      ["Ali Hassan", "88"],
    ].flatMap((r, rowIndex) =>
      r.map((content, columnIndex) => ({ rowIndex, columnIndex, content })),
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 202,
          headers: { "operation-location": "https://example/op/1" },
        }),
      )
      .mockResolvedValueOnce(Response.json({ status: "running" }))
      .mockResolvedValueOnce(
        Response.json({
          status: "succeeded",
          analyzeResult: { tables: [{ rowCount: 2, columnCount: 2, cells }] },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const pending = readResultSheet(REQ);
    await vi.advanceTimersByTimeAsync(5000);
    const rows = await pending;
    vi.useRealTimers();
    expect(rows).toEqual([{ name: "Ali Hassan", studentId: "", subject: "", marks: "88" }]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(
      "/documentintelligence/documentModels/prebuilt-layout:analyze?api-version=2024-11-30",
    );
    expect((init.headers as Record<string, string>)["Ocp-Apim-Subscription-Key"]).toBe("az");
    expect(JSON.parse(String(init.body))).toEqual({ base64Source: "QUJD" });
  });

  it("maps provider failures to teacher-safe messages", async () => {
    process.env["OPENAI_API_KEY"] = "sk-test";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 429 })),
    );
    await expect(readResultSheet(REQ)).rejects.toThrow(/busy/);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("socket hang up with secret");
      }),
    );
    await expect(readResultSheet(REQ)).rejects.toThrow(/could not be reached or failed/);
  });

  it("rejects PDFs for Tesseract with a clear message", async () => {
    process.env["OCR_PROVIDER"] = "tesseract";
    await expect(readResultSheet({ ...REQ, mime: "application/pdf" })).rejects.toThrow(
      /JPG or PNG/,
    );
  });
});
