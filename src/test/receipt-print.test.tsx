import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PrintReceiptButton } from "@/components/school/PaymentReceipt";

const data = {
  schoolName: "Dugsiga Tijaabada",
  schoolPhone: "+252634203553",
  logoFileId: null,
  receiptNumber: "PAY-0001",
  studentName: "Axmed Cali",
  studentIdLabel: "MS-2026-017",
  className: "Fasalka 1aad",
  invoiceDate: "2026-12-01",
  paymentDate: "2026-12-01",
  amount: 10,
  balanceAfter: 0,
};

describe("receipt print (blank page / toast-only regression)", () => {
  it("portals the sheet to <body>, outside <main>", () => {
    const { container } = render(
      <main>
        <PrintReceiptButton data={data} />
      </main>,
    );
    const sheet = document.querySelector(".receipt-sheet");
    expect(sheet).not.toBeNull();
    // Direct child of body — hiding the app in print cannot hide it.
    expect(sheet?.parentElement).toBe(document.body);
    expect(container.querySelector(".receipt-sheet")).toBeNull();
    expect(sheet?.textContent).toContain("Rasiidka Lacag");
    expect(sheet?.textContent).toContain("Axmed Cali");
    expect(sheet?.textContent).toContain("PAY-0001");
    expect(sheet?.textContent).toContain("$10");
  });

  it("marks body + sheet active on print and cleans up on afterprint", () => {
    const print = vi.fn();
    window.print = print;
    const { getByLabelText } = render(
      <main>
        <PrintReceiptButton data={data} />
      </main>,
    );
    fireEvent.click(getByLabelText("Daabac rasiidhka PAY-0001"));
    expect(print).toHaveBeenCalledOnce();
    expect(document.body.classList.contains("printing-receipt")).toBe(true);
    expect(document.querySelector(".receipt-sheet")?.classList.contains("receipt-active")).toBe(
      true,
    );
    window.dispatchEvent(new Event("afterprint"));
    expect(document.body.classList.contains("printing-receipt")).toBe(false);
  });

  it("print CSS hides everything except the active sheet, incl. toasts", () => {
    const css = readFileSync(join(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain("body.printing-receipt > *:not(.receipt-sheet.receipt-active)");
    expect(css).toContain("[data-sonner-toaster]");
    // The old rule hid <main> — and the receipt inside it.
    expect(css).not.toContain("body.printing-receipt main");
  });
});
