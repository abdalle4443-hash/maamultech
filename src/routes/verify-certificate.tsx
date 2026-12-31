import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";

import { verifyCertificate, type CertificateVerification } from "@/lib/backend";

export const Route = createFileRoute("/verify-certificate")({
  component: VerifyCertificatePage,
});

/** Public page the printed QR code opens — no login needed. */
function VerifyCertificatePage() {
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [result, setResult] = useState<CertificateVerification | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  async function check(n: string, k: string) {
    setChecking(true);
    setError("");
    try {
      setResult(await verifyCertificate(n, k));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed. Try again.");
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const c = params.get("c") ?? "";
    const k = params.get("k") ?? "";
    if (c) setNumber(c);
    if (k) setCode(k);
    if (c && k) void check(c, k);
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    void check(number, code);
  }

  return (
    <main
      style={{
        maxWidth: 560,
        margin: "0 auto",
        padding: "48px 24px",
        fontFamily: "system-ui, sans-serif",
        lineHeight: 1.6,
      }}
    >
      <h1>Verify Certificate / Xaqiiji Shahaadada</h1>
      <p>
        Scan the QR code on the certificate, or enter its number and code below.
        <br />
        QR-ka shahaadada saar, ama lambarka iyo code-ka hoos geli.
      </p>
      <form onSubmit={submit} style={{ display: "grid", gap: 12, margin: "20px 0" }}>
        <label>
          Certificate number
          <input
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            placeholder="MT-CERT-2026-0001"
            required
            style={{ display: "block", width: "100%", padding: 10, marginTop: 4 }}
          />
        </label>
        <label>
          Code (from the QR link)
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            style={{ display: "block", width: "100%", padding: 10, marginTop: 4 }}
          />
        </label>
        <button type="submit" disabled={checking} style={{ padding: "10px 18px", fontWeight: 700 }}>
          {checking ? "Checking…" : "Verify / Xaqiiji"}
        </button>
      </form>

      {error && <p style={{ color: "#b91c1c" }}>{error}</p>}

      {result?.status === "valid" && (
        <div style={{ border: "2px solid #16a34a", borderRadius: 12, padding: 20 }}>
          <h2 style={{ color: "#16a34a", marginTop: 0 }}>✓ Valid / Run ah</h2>
          <p>
            <strong>{result.studentName}</strong>
            {result.className ? ` · ${result.className}` : ""}
          </p>
          <p>{result.title}</p>
          {result.achievement && <p>{result.achievement}</p>}
          <p>
            {result.schoolName} · {result.number} · {result.issuedOn}
          </p>
        </div>
      )}
      {result?.status === "revoked" && (
        <div style={{ border: "2px solid #b91c1c", borderRadius: 12, padding: 20 }}>
          <h2 style={{ color: "#b91c1c", marginTop: 0 }}>✗ Revoked / La joojiyay</h2>
          <p>
            Certificate {result.number} for {result.studentName} was revoked by {result.schoolName}.
          </p>
        </div>
      )}
      {result?.status === "not_found" && (
        <div style={{ border: "2px solid #b91c1c", borderRadius: 12, padding: 20 }}>
          <h2 style={{ color: "#b91c1c", marginTop: 0 }}>✗ Not found / Lama helin</h2>
          <p>No certificate matches this number and code. Check both and try again.</p>
        </div>
      )}
    </main>
  );
}
