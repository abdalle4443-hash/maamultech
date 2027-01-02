import { Phone, Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { receiptAmount, receiptHeaderDate, receiptMonth, receiptStatus } from "@/lib/receipt";
import { getSchoolLogoDataUrl } from "@/lib/school-logo";
import { useT } from "@/lib/i18n";

export interface PaymentReceiptData {
  schoolName: string;
  schoolPhone: string;
  logoFileId?: string | null | undefined;
  /** Payment number, e.g. PAY-0101 (shown under the title). */
  receiptNumber: string;
  studentName: string;
  studentIdLabel: string;
  className: string;
  /** Invoice date (yyyy-mm-dd) — the Bisha row. */
  invoiceDate: string;
  /** Payment date (yyyy-mm-dd). */
  paymentDate: string;
  amount: number;
  /** Invoice balance left after this payment. */
  balanceAfter: number;
}

/**
 * Print button + hidden receipt sheet in the madrasa receipt style:
 * navy bordered sheet, circular logo, RASIIDKA LACAG BIXINTA, label/value
 * rows, green amount, Saxeexa Maamulka + Shaabadda Dugsiga footer.
 * Printing shows only this sheet (see .receipt-sheet in styles.css).
 */
export function PrintReceiptButton({ data }: { data: PaymentReceiptData }) {
  const t = useT();
  const sheetRef = useRef<HTMLDivElement>(null);
  const [logo, setLogo] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void getSchoolLogoDataUrl(data.logoFileId).then((url) => {
      if (live) setLogo(url);
    });
    return () => {
      live = false;
    };
  }, [data.logoFileId]);

  function print() {
    const sheet = sheetRef.current;
    if (!sheet) return;
    document.body.classList.add("printing-receipt");
    sheet.classList.add("receipt-active");
    const cleanup = () => {
      document.body.classList.remove("printing-receipt");
      sheet.classList.remove("receipt-active");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    // No timed cleanup: it can fire while the print preview is still open
    // and strip the classes mid-preview (blank page / toast only).
    // afterprint fires on print and on cancel in Chrome/Edge/Firefox.
  }

  const row = (label: string, value: React.ReactNode, bold = false) => (
    <div className="flex items-baseline justify-between gap-6 border-b border-slate-200 py-2.5">
      <span className="text-slate-700">{label}</span>
      <span className={bold ? "font-bold text-slate-900" : "text-slate-900"}>{value}</span>
    </div>
  );

  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t("Print receipt {number}", { number: data.receiptNumber })}
        title={t("Daabac rasiidhka")}
        onClick={print}
      >
        <Printer />
      </Button>
      {/* Portal to <body>: the sheet must NOT live inside <main>, or the
          print rule hiding <main> hides the receipt with it (blank page,
          only the toast — which lives outside <main> — printed). */}
      {typeof document !== "undefined" &&
        createPortal(
          <div ref={sheetRef} className="receipt-sheet" aria-hidden="true">
            <div className="rounded-2xl border-2 border-[#1e3a6e] bg-white p-8 text-slate-900">
              <div className="flex items-start justify-between gap-6">
                <div className="flex items-start gap-4">
                  {logo ? (
                    <img
                      src={logo}
                      alt=""
                      className="size-20 shrink-0 rounded-full border-2 border-[#1e3a6e] object-cover"
                    />
                  ) : (
                    <div className="flex size-20 shrink-0 items-center justify-center rounded-full border-2 border-[#1e3a6e] text-3xl font-extrabold text-[#1e3a6e]">
                      {(data.schoolName || "M").trim().charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="text-2xl font-extrabold leading-tight text-[#1e3a6e]">
                      {data.schoolName || "MaamulTech"}
                    </div>
                    {data.schoolPhone && (
                      <div className="mt-1 flex items-center gap-1.5 text-sm text-slate-800">
                        <Phone className="size-4 text-red-600" fill="currentColor" />
                        {data.schoolPhone}
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-end">
                  <div className="text-xl font-extrabold uppercase leading-tight text-[#1e3a6e]">
                    {t("Rasiidka Lacag Bixinta")}
                  </div>
                  <div className="mt-1 text-sm font-semibold">{data.receiptNumber}</div>
                  <div className="text-sm text-slate-700">
                    {receiptHeaderDate(data.paymentDate)}
                  </div>
                </div>
              </div>

              <div className="mt-5 border-t-2 border-[#1e3a6e]" />

              <div className="mt-2 text-[15px]">
                {row(t("Magaca Ardayga"), data.studentName || "—", true)}
                {row(t("Aqoonsiga (ID)"), data.studentIdLabel || "—", true)}
                {row(t("Fasalka"), data.className || "-")}
                {row(t("Bisha"), receiptMonth(data.invoiceDate || data.paymentDate))}
                {row(t("Taariikhda Bixinta"), data.paymentDate)}
                {row(
                  "Xaaladda",
                  <span className="font-semibold text-green-600">
                    {receiptStatus(data.balanceAfter)}
                  </span>,
                )}
                {data.balanceAfter > 0 &&
                  row(t("Hadhaaga"), receiptAmount(data.balanceAfter), true)}
                <div className="flex items-baseline justify-between gap-6 py-3">
                  <span className="text-lg font-extrabold text-[#1e3a6e]">
                    {t("Qaddarka la Bixiyey")}
                  </span>
                  <span className="text-2xl font-extrabold text-green-600">
                    {receiptAmount(data.amount)}
                  </span>
                </div>
              </div>

              <div className="mt-14 flex items-end justify-between gap-6 text-sm text-slate-700">
                <span>
                  {t("Saxeexa Maamulka")}:{" "}
                  <span className="inline-block w-44 border-b border-slate-400" />
                </span>
                <span>{t("Shaabadda Dugsiga")}</span>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
