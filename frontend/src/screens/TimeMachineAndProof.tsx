import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  History,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  JsonDisclosure,
  MetricTile,
  Panel,
  SectionHeader,
  StatusBadge,
  statusTone,
} from '../components/ui';
import { api, downloadReport } from '../lib/api';
import type { ActionJournal, Employee, ProofReceipt, RollbackProposal } from '../types/api';

interface TimeMachineAndProofProps {
  token: string;
  user: Employee;
}

export const TimeMachineAndProof: React.FC<TimeMachineAndProofProps> = ({ token, user }) => {
  const [journals, setJournals] = useState<ActionJournal[]>([]);
  const [receipts, setReceipts] = useState<ProofReceipt[]>([]);
  const [proposal, setProposal] = useState<RollbackProposal | null>(null);
  const [selectedJournal, setSelectedJournal] = useState<ActionJournal | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<ProofReceipt | null>(null);
  const [rollbackReason, setRollbackReason] = useState('Compensating recovery requested by operator');
  const [sessionIdInput, setSessionIdInput] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canExecuteRollback = user.role === 'it_admin' || user.role === 'hr_admin';

  const loadAll = async () => {
    setError(null);
    try {
      const [jRows, rRows] = await Promise.all([
        api.listTimeMachineJournals(token),
        api.listProofReceipts(token),
      ]);
      setJournals(jRows);
      setReceipts(rRows);
      if (!selectedJournal && jRows.length > 0) setSelectedJournal(jRows[0]);
      if (!selectedReceipt && rRows.length > 0) setSelectedReceipt(rRows[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch Time Machine or Proof-of-Work telemetry.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, [token]);

  const handleProposeRollback = async (sessionId?: string, planCode?: string) => {
    setBusyAction(true);
    setError(null);
    setFeedback(null);
    try {
      const prop = await api.proposeRollback(token, {
        ...(sessionId ? { session_id: sessionId } : {}),
        ...(planCode ? { plan_code: planCode } : {}),
      });
      setProposal(prop);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build rollback proposal.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExecuteRollback = async (journalCode: string) => {
    setBusyAction(true);
    setError(null);
    setFeedback(null);
    try {
      await api.executeRollback(token, {
        journal_code: journalCode,
        reason: rollbackReason.trim() || 'Authorized compensation rollback',
      });
      setFeedback(`Executed deterministic compensating rollback for ${journalCode}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback rejected by backend policy/concurrency guard.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleVerifySessionProof = async () => {
    if (!sessionIdInput.trim()) return;
    setBusyAction(true);
    setError(null);
    try {
      const receipt = await api.verifyProof(token, {
        trueforge_session_id: sessionIdInput.trim(),
      });
      setSelectedReceipt(receipt);
      setFeedback(`Generated verifiable Proof-of-Work receipt ${receipt.receipt_code}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Proof verification failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const downloadReceiptMarkdown = (r: ProofReceipt) => {
    const md = [
      `# AccessPilot Proof-of-Work Receipt: ${r.receipt_code}`,
      `- Verification Result: **${r.verification_result}**`,
      `- Session ID: \`${r.trueforge_session_id ?? 'N/A'}\``,
      `- Policy: \`${r.policy_code}\` (${r.policy_version})`,
      `- Receipt Hash (SHA-256): \`${r.receipt_hash}\``,
      `- Execution Time: ${r.execution_time_ms} ms`,
      `- Created: ${r.created_at}`,
      '',
      '## Operation IDs',
      ...r.operation_ids.map((op) => `- \`${op}\``),
      '',
      '## Errors / Unresolved Actions',
      ...(r.errors.length > 0 ? r.errors.map((e) => `- ${e}`) : ['- None']),
      '',
      '## Before State',
      '```json',
      JSON.stringify(r.before_state, null, 2),
      '```',
      '',
      '## After State',
      '```json',
      JSON.stringify(r.after_state, null, 2),
      '```',
    ].join('\n');
    downloadReport(`${r.receipt_code}.md`, md, 'text/markdown');
  };

  const compensableCount = journals.filter((j) => j.is_compensable && j.status === 'recorded').length;
  const compensatedCount = journals.filter((j) => j.status === 'compensated').length;
  const verifiedReceipts = receipts.filter((r) => r.verification_result === 'verified').length;
  const mismatchReceipts = receipts.filter((r) => r.verification_result === 'mismatch').length;

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Recovery & Cryptographic Verification"
        title="Time Machine & Proof of Work"
        description="Inspect action journals with before/after optimistic lock versions, run safe compensating rollbacks, and verify SHA-256 Proof-of-Work execution receipts."
        actions={
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary focus-ring"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}
      {feedback && (
        <div className="rounded border border-accent-teal/40 bg-accent-teal/10 px-4 py-2 text-xs text-accent-teal">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile
          label="Action Journals"
          value={journals.length}
          hint={`${compensableCount} compensable open`}
          icon={<History className="h-4 w-4" />}
        />
        <MetricTile
          label="Rolled Back"
          value={compensatedCount}
          tone="blue"
          icon={<RotateCcw className="h-4 w-4" />}
        />
        <MetricTile
          label="Verified PoW Receipts"
          value={verifiedReceipts}
          tone="teal"
          icon={<ShieldCheck className="h-4 w-4" />}
        />
        <MetricTile
          label="Silent No-Op / Mismatch"
          value={mismatchReceipts}
          tone={mismatchReceipts > 0 ? 'red' : 'teal'}
          icon={<ShieldAlert className="h-4 w-4" />}
        />
      </div>

      {/* Time Machine Panel */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          title="Time Machine Action Journals"
          subtitle="Tracks before/after records, version locks, compensability, and concurrent conflicts"
          className="xl:col-span-6"
          actions={
            <button
              type="button"
              disabled={busyAction || !selectedJournal?.trueforge_session_id}
              onClick={() =>
                void handleProposeRollback(
                  selectedJournal?.trueforge_session_id ?? undefined,
                  selectedJournal?.plan_code ?? undefined,
                )
              }
              className="rounded border border-border-default bg-surface-base px-2.5 py-1 text-[11px] font-medium text-text-primary hover:border-accent-teal disabled:opacity-50 focus-ring"
            >
              Inspect Rollback Plan
            </button>
          }
        >
          {journals.length === 0 ? (
            <EmptyState title="No Time Machine journals" description="Mutating workflow operations create reversible action journals automatically." />
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {journals.map((j) => {
                const selected = selectedJournal?.journal_code === j.journal_code;
                return (
                  <button
                    key={j.journal_code}
                    type="button"
                    onClick={() => setSelectedJournal(j)}
                    className={`w-full rounded border p-2.5 text-left transition focus-ring ${
                      selected
                        ? 'border-accent-teal bg-surface-elevated'
                        : 'border-border-subtle bg-surface-base/60 hover:border-border-default'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-text-primary">
                        {j.journal_code} • {j.action_name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge
                          label={j.is_compensable ? 'Compensable' : 'Irreversible'}
                          tone={j.is_compensable ? 'blue' : 'amber'}
                        />
                        <StatusBadge label={j.status} tone={statusTone(j.status)} />
                      </div>
                    </div>
                    <p className="mt-1 font-mono text-[10px] text-text-muted">
                      {j.target_table}:{j.target_id} • v{j.before_version ?? '?'} → v{j.after_version ?? '?'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel
          title="Journal Diff & Compensation Console"
          subtitle="Optimistic lock safety check & rollback execution"
          className="xl:col-span-6"
        >
          {selectedJournal ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-text-primary">
                  {selectedJournal.journal_code} — {selectedJournal.action_name}
                </span>
                <StatusBadge label={selectedJournal.status} tone={statusTone(selectedJournal.status)} />
              </div>

              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                <JsonDisclosure label="Before State" data={selectedJournal.before_state} />
                <JsonDisclosure label="After State" data={selectedJournal.after_state} />
              </div>

              {selectedJournal.is_compensable && selectedJournal.status === 'recorded' ? (
                <div className="space-y-2 rounded border border-border-default bg-surface-base p-3">
                  <p className="text-xs text-text-secondary">
                    Compensating operation:{' '}
                    <span className="font-mono text-accent-teal">{selectedJournal.compensating_action}</span>
                  </p>
                  <input
                    type="text"
                    value={rollbackReason}
                    onChange={(e) => setRollbackReason(e.target.value)}
                    aria-label="Rollback justification"
                    className="w-full rounded border border-border-default bg-surface-panel px-2.5 py-1.5 text-xs text-text-primary focus-ring"
                  />
                  {canExecuteRollback ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleExecuteRollback(selectedJournal.journal_code)}
                      className="inline-flex items-center gap-1.5 rounded border border-status-amber/50 bg-status-amber/15 px-3 py-1.5 text-xs font-semibold text-status-amber disabled:opacity-50 focus-ring"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Execute Compensating Rollback
                    </button>
                  ) : (
                    <p className="text-[11px] text-status-amber">
                      Rollback execution restricted to IT Admin or HR Admin.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-text-muted">
                  {selectedJournal.non_compensable_reason ||
                    `Action status is '${selectedJournal.status}' (no further compensation required).`}
                </p>
              )}

              {proposal && <JsonDisclosure label="Latest Rollback Conflict Analysis" data={proposal} />}
            </div>
          ) : (
            <EmptyState title="Select a journal entry" description="Click any Action Journal entry to inspect before/after state and rollback options." />
          )}
        </Panel>
      </div>

      {/* Proof of Work Panel */}
      <Panel
        title="Proof-of-Work Verification & Downloadable Receipts"
        subtitle="Independent post-action database verification with SHA-256 tamper-evident receipt hash"
        actions={
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={sessionIdInput}
              onChange={(e) => setSessionIdInput(e.target.value)}
              placeholder="Verify TrueForge session ID..."
              aria-label="TrueForge session ID for Proof-of-Work verification"
              className="rounded border border-border-default bg-surface-base px-2.5 py-1 text-xs text-text-primary placeholder:text-text-muted focus-ring"
            />
            <button
              type="button"
              disabled={busyAction || !sessionIdInput.trim()}
              onClick={() => void handleVerifySessionProof()}
              className="rounded bg-accent-teal px-2.5 py-1 text-xs font-semibold text-surface-base disabled:opacity-50 focus-ring"
            >
              Verify Proof
            </button>
          </div>
        }
      >
        {receipts.length === 0 ? (
          <EmptyState title="No Proof-of-Work receipts yet" description="Run a session or verify an active TrueForge session ID above." />
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1 xl:col-span-5">
              {receipts.map((r) => {
                const selected = selectedReceipt?.receipt_code === r.receipt_code;
                return (
                  <button
                    key={r.receipt_code}
                    type="button"
                    onClick={() => setSelectedReceipt(r)}
                    className={`w-full rounded border p-2.5 text-left transition focus-ring ${
                      selected
                        ? 'border-accent-teal bg-surface-elevated'
                        : 'border-border-subtle bg-surface-base/60 hover:border-border-default'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-text-primary">{r.receipt_code}</span>
                      <StatusBadge label={r.verification_result} tone={statusTone(r.verification_result)} />
                    </div>
                    <p className="mt-1 font-mono text-[10px] text-text-muted">
                      {r.policy_code} ({r.policy_version}) • {r.execution_time_ms} ms
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="xl:col-span-7">
              {selectedReceipt ? (
                <div className="space-y-3 rounded border border-border-subtle bg-surface-base/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-accent-teal" />
                      <span className="font-mono text-sm font-semibold text-text-primary">
                        {selectedReceipt.receipt_code}
                      </span>
                      <StatusBadge
                        label={selectedReceipt.verification_result}
                        tone={statusTone(selectedReceipt.verification_result)}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => downloadReport(`${selectedReceipt.receipt_code}.json`, selectedReceipt)}
                        className="inline-flex items-center gap-1 rounded border border-border-default bg-surface-panel px-2 py-1 text-[11px] font-medium text-text-primary hover:border-accent-teal focus-ring"
                      >
                        <Download className="h-3 w-3 text-accent-teal" />
                        JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadReceiptMarkdown(selectedReceipt)}
                        className="inline-flex items-center gap-1 rounded border border-border-default bg-surface-panel px-2 py-1 text-[11px] font-medium text-text-primary hover:border-accent-teal focus-ring"
                      >
                        <FileText className="h-3 w-3 text-accent-teal" />
                        Markdown
                      </button>
                    </div>
                  </div>

                  <p className="break-all font-mono text-[11px] text-text-muted">
                    SHA-256: <span className="text-text-primary">{selectedReceipt.receipt_hash}</span>
                  </p>
                  {selectedReceipt.errors.length > 0 && (
                    <div className="rounded border border-status-red/40 bg-status-red/10 p-2 text-xs text-status-red">
                      {selectedReceipt.errors.join('; ')}
                    </div>
                  )}
                  <JsonDisclosure label="Verified Before / After & Approval Evidence" data={selectedReceipt} />
                </div>
              ) : (
                <EmptyState title="Select a receipt" description="Choose any Proof-of-Work receipt to inspect its SHA-256 hash and downloads." />
              )}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};
