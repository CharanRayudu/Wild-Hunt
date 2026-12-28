import { useState } from "react";
import { approveKnowledge, getAllKnowledge, getAnalysis, getClusters, getKnowledge, getKnowledgeInterpretations, getKnowledgeVersions, getPlan, getReport, getStatus, reviewClaim, revokeKnowledge, runAutomation, runOfflineAnalysis, type Report } from "./horse";

// HORSE oversight WebUI (section 15/Table 19): engagement overview, scope ledger,
// evidence browser, review workbench, status & audit, reports.
export default function App() {
  const [engagementId, setEngagementId] = useState("");
  const [knowledgeId, setKnowledgeId] = useState("");
  const [claimId, setClaimId] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");

  async function load() {
    setError("");
    try {
      setReport(await getReport(engagementId));
      setStatus(JSON.stringify(await getStatus(engagementId)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main style={{ fontFamily: "system-ui", margin: "2rem auto", maxWidth: 880 }}>
      <h1 style={{ fontSize: 40, lineHeight: 1.1 }}>HORSE -- Security Assurance Console</h1>
      <p>Human-on-the-loop black-box assurance. Unreviewed claims are not findings;
         only an independent reviewer confirms (section 4.1/section 5).</p>
      <label>
        Engagement ID{" "}
        <input value={engagementId} onChange={(e) => setEngagementId(e.target.value)} size={40} />
      </label>{" "}
      <button onClick={load}>Load status &amp; report</button>{" "}
      <button onClick={async () => { try { setStatus(JSON.stringify(await getPlan(engagementId))); } catch (e) { setError(String(e)); } }}>
        Coverage plan
      </button>{" "}
      <button onClick={async () => { try { setStatus(JSON.stringify(await runAutomation(engagementId))); await load(); } catch (e) { setError(String(e)); } }}>
        Run approved suite
      </button>{" "}
      <button onClick={async () => { try { setStatus(JSON.stringify(await getClusters(engagementId))); } catch (e) { setError(String(e)); } }}>
        Evidence clusters
      </button>
      <section aria-label="Phase 5A offline analysis and knowledge governance">
        <h2>Offline analysis &amp; knowledge (Phase 5A)</h2>
        <p>Model interpretations are proposals only — approval and revocation are human decisions.</p>
        <button onClick={async () => { try { setStatus(JSON.stringify(await runOfflineAnalysis(engagementId))); } catch (e) { setError(String(e)); } }}>
          Run offline analysis
        </button>{" "}
        <button onClick={async () => { try { setStatus(JSON.stringify(await getAnalysis(engagementId))); } catch (e) { setError(String(e)); } }}>
          Analysis history &amp; interpretations
        </button>{" "}
        <button onClick={async () => { try { setStatus(JSON.stringify(await getKnowledge(engagementId))); } catch (e) { setError(String(e)); } }}>
          Approved knowledge (provenance)
        </button>{" "}
        <button onClick={async () => { try { setStatus(JSON.stringify(await getAllKnowledge(engagementId))); } catch (e) { setError(String(e)); } }}>
          All knowledge (supervision)
        </button>
        <div>
          <label>Knowledge ID{" "}
            <input value={knowledgeId} onChange={(e) => setKnowledgeId(e.target.value)} size={40} />
          </label>{" "}
          <button onClick={async () => { try { setStatus(JSON.stringify(await approveKnowledge(knowledgeId))); } catch (e) { setError(String(e)); } }}>
            Approve (reviewer)
          </button>{" "}
          <button onClick={async () => { try { setStatus(JSON.stringify(await revokeKnowledge(knowledgeId, "revoked from WebUI supervision"))); } catch (e) { setError(String(e)); } }}>
            Revoke
          </button>{" "}
          <button onClick={async () => { try { setStatus(JSON.stringify(await getKnowledgeVersions(knowledgeId))); } catch (e) { setError(String(e)); } }}>
            Version history
          </button>{" "}
          <button onClick={async () => { try { setStatus(JSON.stringify(await getKnowledgeInterpretations(knowledgeId))); } catch (e) { setError(String(e)); } }}>
            Linked interpretations
          </button>
        </div>
      </section>
      <section aria-label="Claim review workbench">
        <h2>Review workbench</h2>
        <p>Load status to see claims with revisions. Only an independent reviewer token can adjudicate.</p>
        <label>Claim ID{" "}
          <input value={claimId} onChange={(e) => setClaimId(e.target.value)} size={40} />
        </label>{" "}
        <button onClick={async () => { try { setStatus(JSON.stringify(await reviewClaim(claimId, "confirmed", "confirmed in WebUI review workbench"))); await load(); } catch (e) { setError(String(e)); } }}>
          Confirm finding
        </button>{" "}
        <button onClick={async () => { try { setStatus(JSON.stringify(await reviewClaim(claimId, "rejected", "rejected in WebUI review workbench"))); await load(); } catch (e) { setError(String(e)); } }}>
          Reject
        </button>{" "}
        <button onClick={async () => { try { setStatus(JSON.stringify(await reviewClaim(claimId, "inconclusive", "inconclusive in WebUI review workbench"))); await load(); } catch (e) { setError(String(e)); } }}>
          Inconclusive
        </button>
      </section>
      {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}
      {status && (<section><h2>Engagement status</h2><pre>{status}</pre></section>)}
      {report && (
        <section>
          <h2>Confirmed findings ({report.confirmed_findings.length})</h2>
          <ul>{report.confirmed_findings.map((f) => (
            <li key={f.claim_id}>{f.requirement_id} -- claim {f.claim_id}, reviewer {f.reviewer},
              evidence {f.evidence.join(", ")}, traceable: {String(f.traceable)}</li>))}
          </ul>
          <h2>Coverage ledger (unknown/excluded stay visible)</h2>
          <ul>{report.coverage.map((c) => (
            <li key={c.requirement_id}>{c.requirement_id}: {c.status}{c.reason ? ` -- ${c.reason}` : ""}</li>))}
          </ul>
          <p><em>{report.limitations}</em></p>
        </section>
      )}
    </main>
  );
}
