import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  GitBranch,
  History,
  Layers,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import {
  AccessPilotMark,
  EmptyState,
  ErrorBanner,
  JsonDisclosure,
  SectionHeader,
  SkeletonList,
  StatusBadge,
  statusTone,
} from '../components/ui';
import { api, downloadReport, gatewayApi, streamGatewayTurn, subscribeGatewayTurn } from '../lib/api';
import type {
  Employee,
  EnvironmentInfo,
  FirewallBridge,
  GatewaySession,
  GatewayStreamEvent,
} from '../types/api';

interface MissionControlProps {
  token: string;
  user: Employee;
  envInfo: EnvironmentInfo | null;
  initialPrompt?: string;
  onConsumeInitialPrompt?: () => void;
  onOpenGraph: (sessionId?: string) => void;
  onOpenApprovals: () => void;
  onOpenTimeMachine?: () => void;
}

type StreamState = 'idle' | 'streaming' | 'paused_hitl' | 'disconnected' | 'completed' | 'error';

const ALLOWED_FAILURE_ROLES = new Set(['it_admin', 'hr_admin']);

function normalizeHistoricalEvent(raw: Record<string, unknown>, idx: number): GatewayStreamEvent {
  const inner = (raw.event && typeof raw.event === 'object' ? raw.event : raw) as Record<string, unknown>;
  const eventType = String(inner.type ?? inner.event ?? raw.type ?? 'session.event');
  return {
    eventType,
    id: typeof inner.id === 'string' ? inner.id : typeof raw.id === 'string' ? raw.id : `hist-${idx}`,
    data: inner,
    receivedAt:
      typeof inner.createdAt === 'string'
        ? inner.createdAt
        : typeof raw.createdAt === 'string'
          ? raw.createdAt
          : new Date().toISOString(),
  };
}

function extractTextField(d: Record<string, unknown>): string {
  if (typeof d.text === 'string' && d.text) return d.text;
  if (typeof d.textDelta === 'string' && d.textDelta) return d.textDelta;
  if (typeof d.contentDelta === 'string' && d.contentDelta) return d.contentDelta;
  if (typeof d.delta === 'string' && d.delta) return d.delta;
  if (typeof d.content === 'string' && d.content) return d.content;
  if (typeof d.message === 'string' && d.message) return d.message;
  if (Array.isArray(d.content)) {
    return d.content
      .map((item) =>
        item && typeof item === 'object' && 'text' in item
          ? String((item as { text?: unknown }).text ?? '')
          : typeof item === 'string'
            ? item
            : '',
      )
      .filter(Boolean)
      .join('\n');
  }
  if (Array.isArray(d.input)) {
    return d.input
      .map((item) =>
        item && typeof item === 'object' && 'content' in item
          ? String((item as { content?: unknown }).content ?? '')
          : '',
      )
      .filter(Boolean)
      .join('\n');
  }
  if (Array.isArray(d.parts)) {
    const partTexts = d.parts
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const rec = item as Record<string, unknown>;
        if (typeof rec.text === 'string') return rec.text;
        if (typeof rec.content === 'string') return rec.content;
        if (typeof rec.name === 'string') return `[tool: ${rec.name}]`;
        return '';
      })
      .filter(Boolean);
    if (partTexts.length > 0) return partTexts.join(' ');
  }
  return '';
}

function summarizeEvent(ev: GatewayStreamEvent): {
  title: string;
  detail: string;
  tone: 'teal' | 'amber' | 'red' | 'neutral' | 'blue';
  kind: 'user' | 'assistant' | 'step' | 'tool' | 'shield' | 'warn';
} {
  const d = ev.data;
  const type = ev.eventType;

  if (type === 'firewall.approval_pending') {
    const tool = String(d.tool_name ?? d.toolName ?? 'sensitive_tool');
    const policy = String(d.policy_code ?? 'POL');
    const role = String(d.required_role ?? 'approver');
    return {
      title: `HITL Pause Required: ${tool}`,
      detail: `Policy ${policy} requires explicit human approval by ${role}. Execution halted before backend mutation.`,
      tone: 'amber',
      kind: 'shield',
    };
  }
  if (type === 'firewall.bridge_denied' || type === 'gateway.error') {
    return {
      title: type === 'firewall.bridge_denied' ? 'Policy Firewall Denied Action' : 'Gateway Runtime Error',
      detail: String(d.reason ?? d.message ?? d.error ?? 'Operation blocked or failed.'),
      tone: 'red',
      kind: 'warn',
    };
  }
  if (type === 'user.message') {
    return {
      title: 'Operator Instruction',
      detail: extractTextField(d) || 'User message dispatched.',
      tone: 'neutral',
      kind: 'user',
    };
  }
  if (
    type === 'thread.created' ||
    Boolean(d.subagent) ||
    (typeof d.agentName === 'string' && d.agentName !== 'accesspilot-helpdesk')
  ) {
    const agent = String(d.agentName ?? d.subagent ?? d.role ?? d.threadId ?? 'specialist-thread');
    return {
      title: `Sub-Agent Delegation: ${agent}`,
      detail: String(d.goal ?? d.task ?? d.message ?? 'TrueForge child specialist spawned.'),
      tone: 'blue',
      kind: 'step',
    };
  }
  if (type.includes('compaction')) {
    return {
      title: type.includes('finished') ? 'Context Compaction Complete' : 'Context Compaction Started',
      detail: String(d.summary ?? d.reason ?? 'Native TrueForge context hygiene active.'),
      tone: 'blue',
      kind: 'step',
    };
  }
  if (type === 'tool.response' || type === 'tool.result' || d.toolName || d.tool_name) {
    const toolName = String(d.toolName ?? d.tool_name ?? 'mcp_tool');
    const ok = !(d.isError === true || d.error);
    const preview =
      typeof d.output === 'string'
        ? d.output
        : typeof d.result === 'string'
          ? d.result
          : typeof d.content === 'string'
            ? d.content
            : 'Structured bounded MCP result received.';
    return {
      title: `Tool Response: ${toolName}`,
      detail: preview.slice(0, 320),
      tone: ok ? 'teal' : 'red',
      kind: 'tool',
    };
  }
  if (type === 'model.message' || d.message || d.content || d.text || d.toolCalls || d.tool_calls) {
    const toolCalls = Array.isArray(d.toolCalls)
      ? d.toolCalls
      : Array.isArray(d.tool_calls)
        ? d.tool_calls
        : [];
    const text = extractTextField(d);
    if (toolCalls.length > 0) {
      const names = toolCalls
        .map((c) =>
          typeof c === 'object' && c
            ? String((c as Record<string, unknown>).name ?? (c as Record<string, unknown>).toolName ?? 'tool')
            : 'tool',
        )
        .join(', ');
      return {
        title: `MCP Tool Invocation (${toolCalls.length}): ${names}`,
        detail: text ? text : `Dispatching ${names} via TrueForge MCP runtime.`,
        tone: 'blue',
        kind: 'tool',
      };
    }
    if (text) {
      return {
        title: 'Orchestrator Response',
        detail: text,
        tone: 'teal',
        kind: 'assistant',
      };
    }
  }
  if (type === 'turn.done' || type === 'turn.completed') {
    const stateObj = (d.state && typeof d.state === 'object' ? d.state : null) as Record<string, unknown> | null;
    if (stateObj?.status === 'error' || d.error) {
      return {
        title: 'TrueForge Turn Error',
        detail: String(stateObj?.message ?? d.message ?? d.error ?? 'Runtime turn ended with an error.'),
        tone: 'red',
        kind: 'warn',
      };
    }
    return {
      title: 'TrueForge Turn Completed',
      detail: String(stateObj?.message ?? d.status ?? 'Turn stream finished cleanly.'),
      tone: 'teal',
      kind: 'assistant',
    };
  }

  return {
    title: type,
    detail: String(d.status ?? d.turnId ?? d.sessionId ?? 'Sanitized runtime telemetry event.'),
    tone: 'neutral',
    kind: 'step',
  };
}

export const MissionControl: React.FC<MissionControlProps> = ({
  token,
  user,
  envInfo,
  initialPrompt,
  onConsumeInitialPrompt,
  onOpenGraph,
  onOpenApprovals,
  onOpenTimeMachine,
}) => {
  const [sessions, setSessions] = useState<GatewaySession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [events, setEvents] = useState<GatewayStreamEvent[]>([]);
  const [bridges, setBridges] = useState<FirewallBridge[]>([]);
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [newTitle, setNewTitle] = useState('');
  const [testFailureMode, setTestFailureMode] = useState('none');
  const [streamState, setStreamState] = useState<StreamState>('idle');
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [lastEventId, setLastEventId] = useState<string | undefined>(undefined);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [busyDecision, setBusyDecision] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAllTelemetry, setShowAllTelemetry] = useState(true);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const skipHistorySessionRef = useRef<string | null>(null);
  const sendLockRef = useRef(false);
  const decisionLockRef = useRef<Set<string>>(new Set());

  const storageKey = `accesspilot.mission.${user.id}`;
  const canInjectFaults = Boolean(envInfo?.demo_controls_enabled && ALLOWED_FAILURE_ROLES.has(user.role));

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          sessionId?: string;
          turnId?: string;
          lastEventId?: string;
        };
        if (parsed.sessionId && !selectedSessionId) setSelectedSessionId(parsed.sessionId);
        if (parsed.turnId) setActiveTurnId(parsed.turnId);
        if (parsed.lastEventId) setLastEventId(parsed.lastEventId);
      }
    } catch {
      // Ignore storage error
    }
  }, [storageKey]);

  useEffect(() => {
    if (!selectedSessionId) return;
    try {
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          sessionId: selectedSessionId,
          turnId: activeTurnId,
          lastEventId,
        }),
      );
    } catch {
      // Ignore storage error
    }
  }, [storageKey, selectedSessionId, activeTurnId, lastEventId]);

  useEffect(() => {
    if (initialPrompt) {
      setPrompt(initialPrompt);
      onConsumeInitialPrompt?.();
    }
  }, [initialPrompt, onConsumeInitialPrompt]);

  const loadSessionsAndBridges = async () => {
    setLoadingSessions(true);
    setError(null);
    try {
      const [sessRes, bridgeRows] = await Promise.all([
        gatewayApi.listSessions(token),
        api.listBridges(token),
      ]);
      const list = sessRes.data ?? [];
      setSessions((prev) => {
        const merged = new Map<string, GatewaySession>();
        list.forEach((item) => merged.set(item.id, item));
        prev.forEach((item) => {
          if (!merged.has(item.id)) merged.set(item.id, item);
        });
        return Array.from(merged.values());
      });
      setBridges(bridgeRows);
      setSelectedSessionId((curr) => curr || (list[0]?.id ?? ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach TrueForge Gateway.');
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    void loadSessionsAndBridges();
    return () => {
      streamAbortRef.current?.abort();
    };
  }, [token]);

  useEffect(() => {
    if (!selectedSessionId) return;
    if (skipHistorySessionRef.current === selectedSessionId) {
      skipHistorySessionRef.current = null;
      return;
    }
    let active = true;
    setLoadingHistory(true);
    setError(null);
    void (async () => {
      try {
        const [evRes, bridgeRows] = await Promise.all([
          gatewayApi.getSessionEvents(token, selectedSessionId),
          api.listBridges(token),
        ]);
        if (!active) return;
        const normalized = (evRes.data ?? []).map(normalizeHistoricalEvent);
        setEvents(normalized);
        setBridges(bridgeRows);

        let recoveredTurn: string | null = null;
        let recoveredEventId: string | undefined;
        normalized.forEach((ev) => {
          if (ev.id && !ev.id.startsWith('hist-')) recoveredEventId = ev.id;
          if (typeof ev.data.turnId === 'string') recoveredTurn = ev.data.turnId;
        });
        if (recoveredTurn) setActiveTurnId(recoveredTurn);
        if (recoveredEventId) setLastEventId(recoveredEventId);
        if (
          bridgeRows.some(
            (b) => b.status === 'pending' && b.trueforge_session_id === selectedSessionId,
          )
        ) {
          setStreamState('paused_hitl');
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load session event history.');
      } finally {
        if (active) setLoadingHistory(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedSessionId, token]);

  useEffect(() => {
    const el = feedContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [events.length]);

  const sessionPendingBridges = useMemo(
    () =>
      bridges.filter(
        (b) =>
          b.status === 'pending' &&
          (!selectedSessionId || b.trueforge_session_id === selectedSessionId),
      ),
    [bridges, selectedSessionId],
  );

  const metrics = useMemo(() => {
    const subagents = new Set<string>();
    let toolCalls = 0;
    let compactions = 0;
    events.forEach((ev) => {
      const d = ev.data;
      if (
        ev.eventType === 'thread.created' ||
        Boolean(d.subagent) ||
        (typeof d.agentName === 'string' && d.agentName !== 'accesspilot-helpdesk')
      ) {
        subagents.add(String(d.agentName ?? d.subagent ?? d.threadId ?? 'specialist'));
      }
      if (Array.isArray(d.toolCalls)) toolCalls += d.toolCalls.length;
      if (Array.isArray(d.tool_calls)) toolCalls += d.tool_calls.length;
      if (ev.eventType === 'tool.response') toolCalls += 1;
      if (ev.eventType.includes('compaction')) compactions += 1;
    });
    return {
      eventsCount: events.length,
      subagentsCount: subagents.size,
      toolCalls,
      compactions,
      pendingHitl: sessionPendingBridges.length,
    };
  }, [events, sessionPendingBridges.length]);

  const handleCreateSession = async (skipAutoHistory = false): Promise<string | null> => {
    setError(null);
    try {
      const res = await gatewayApi.createSession(token, {
        title: newTitle.trim() || `AccessPilot Ops (${user.employee_code})`,
        agentName: 'accesspilot-helpdesk',
      });
      const created = res.data;
      if (skipAutoHistory) {
        skipHistorySessionRef.current = created.id;
      }
      setNewTitle('');
      setSessions((prev) => [created, ...prev]);
      setSelectedSessionId(created.id);
      setEvents([]);
      setActiveTurnId(null);
      setLastEventId(undefined);
      setStreamState('idle');
      return created.id;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create TrueForge session.');
      return null;
    }
  };

  const handleIncomingEvent = (ev: GatewayStreamEvent) => {
    if (ev.id) setLastEventId(ev.id);
    if (typeof ev.data.turnId === 'string') {
      setActiveTurnId(ev.data.turnId);
    }
    if (ev.eventType === 'firewall.approval_pending') {
      setStreamState('paused_hitl');
      void api.listBridges(token).then(setBridges).catch(() => {});
    }
    if (ev.eventType === 'turn.done' || ev.eventType === 'turn.completed') {
      const stateObj = (ev.data.state && typeof ev.data.state === 'object' ? ev.data.state : null) as Record<string, unknown> | null;
      if (stateObj?.status === 'error') {
        setStreamState('error');
        setError(String(stateObj.message ?? 'TrueForge turn failed with runtime error.'));
      }
    }
    setEvents((prev) => {
      if (ev.eventType.includes('delta') && ev.id) {
        const idx = prev.findIndex((existing) => existing.id === ev.id);
        const deltaObj = ev.data as Record<string, unknown>;
        const deltaText = extractTextField(
          (deltaObj.delta && typeof deltaObj.delta === 'object'
            ? deltaObj.delta
            : deltaObj) as Record<string, unknown>,
        );
        if (idx >= 0) {
          const target = prev[idx];
          const prevText = extractTextField(target.data);
          const merged: GatewayStreamEvent = {
            ...target,
            data: {
              ...target.data,
              ...(deltaText ? { text: `${prevText}${deltaText}` } : {}),
            },
          };
          const next = [...prev];
          next[idx] = merged;
          return next;
        }
      }
      if (ev.id && prev.some((existing) => existing.id === ev.id)) {
        return prev;
      }
      return [...prev, ev];
    });
  };

  const handleSendTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || sendLockRef.current || streamState === 'streaming') return;
    sendLockRef.current = true;

    try {
      let targetSessionId = selectedSessionId;
      if (!targetSessionId) {
        const createdId = await handleCreateSession(true);
        if (!createdId) return;
        targetSessionId = createdId;
      }

      streamAbortRef.current?.abort();
      setError(null);
      setStreamState('streaming');

      const sentText = prompt.trim();
      setPrompt('');
      setEvents((prev) => [
        ...prev,
        {
          eventType: 'user.message',
          id: `local-${Date.now()}`,
          data: { text: sentText, actor: user.email },
          receivedAt: new Date().toISOString(),
        },
      ]);

      streamAbortRef.current = streamGatewayTurn({
        token,
        sessionId: targetSessionId,
        message: sentText,
        previousTurnId: activeTurnId ?? undefined,
        testFailureMode: canInjectFaults && testFailureMode !== 'none' ? testFailureMode : undefined,
        onEvent: handleIncomingEvent,
        onError: (msg) => {
          setStreamState('error');
          setError(msg);
        },
        onComplete: () => {
          setStreamState((curr) => (curr === 'paused_hitl' || curr === 'error' ? curr : 'completed'));
          void api.listBridges(token).then(setBridges).catch(() => {});
        },
      });
    } finally {
      sendLockRef.current = false;
    }
  };

  const handleDisconnect = () => {
    streamAbortRef.current?.abort();
    setStreamState('disconnected');
  };

  const handleReconnect = async () => {
    if (!selectedSessionId) return;
    setError(null);
    try {
      const [evRes, bridgeRows] = await Promise.all([
        gatewayApi.getSessionEvents(token, selectedSessionId),
        api.listBridges(token),
      ]);
      const normalized = (evRes.data ?? []).map(normalizeHistoricalEvent);
      setEvents(normalized);
      setBridges(bridgeRows);

      const hasPendingBridge = bridgeRows.some(
        (b) => b.status === 'pending' && b.trueforge_session_id === selectedSessionId,
      );
      const lastEv = normalized[normalized.length - 1];
      const isTurnAlreadyFinished =
        lastEv && ['turn.done', 'turn.completed', 'turn.cancelled'].includes(lastEv.eventType);

      if (hasPendingBridge) {
        setStreamState('paused_hitl');
        return;
      }
      if (isTurnAlreadyFinished || !activeTurnId) {
        setStreamState(isTurnAlreadyFinished ? 'completed' : 'idle');
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authoritative session sync failed.');
      return;
    }

    streamAbortRef.current?.abort();
    setStreamState('streaming');
    streamAbortRef.current = subscribeGatewayTurn({
      token,
      sessionId: selectedSessionId,
      turnId: activeTurnId,
      afterEventId: lastEventId,
      onEvent: handleIncomingEvent,
      onError: (msg) => {
        setStreamState('error');
        setError(msg);
      },
      onComplete: () => {
        setStreamState((curr) => (curr === 'paused_hitl' || curr === 'error' ? curr : 'completed'));
        void api.listBridges(token).then(setBridges).catch(() => {});
      },
    });
  };

  const handleCancelRun = async () => {
    if (!selectedSessionId) return;
    try {
      await gatewayApi.cancelSession(token, selectedSessionId);
      streamAbortRef.current?.abort();
      setStreamState('idle');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel request rejected by gateway.');
    }
  };

  const handleInlineBridgeDecision = async (bridge: FirewallBridge, decision: 'approved' | 'rejected') => {
    if (decisionLockRef.current.has(bridge.id)) return;
    decisionLockRef.current.add(bridge.id);
    setBusyDecision(bridge.id);
    setError(null);
    try {
      await gatewayApi.decideBridge(token, bridge.id, {
        decision,
        reason:
          decision === 'approved'
            ? `Verified & approved by ${user.employee_code} (${user.role}) in Mission Control.`
            : `Denied by ${user.employee_code} (${user.role}) in Mission Control.`,
        expected_version: bridge.version,
      });
      await loadSessionsAndBridges();
      if (selectedSessionId) {
        const refreshed = await gatewayApi.getSessionEvents(token, selectedSessionId);
        setEvents((refreshed.data ?? []).map(normalizeHistoricalEvent));
      }
      setStreamState('completed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'HITL decision failed policy check.');
    } finally {
      decisionLockRef.current.delete(bridge.id);
      setBusyDecision(null);
    }
  };

  const handleCopyText = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    } catch {
      // Clipboard blocked in headless mode cleanly
    }
  };

  const handleExportConversation = () => {
    const lines = [
      '# AccessPilot AI 2.0 — Session Transcript',
      `- Session: \`${selectedSessionId || 'new'}\``,
      `- Actor: ${user.full_name} (${user.employee_code}, ${user.role})`,
      `- Stream State: \`${streamState}\``,
      `- Exported: ${new Date().toISOString()}`,
      '',
      ...events.map((ev) => {
        const s = summarizeEvent(ev);
        return `### [${new Date(ev.receivedAt).toLocaleTimeString()}] ${s.title} (\`${ev.eventType}\`)\n${s.detail}\n`;
      }),
    ].join('\n');
    downloadReport(`session-${selectedSessionId || 'transcript'}.md`, lines, 'text/markdown');
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        eyebrow="TrueForge Live Runtime"
        title="Agent Mission Control"
        description="Real-time SSE conversation stream, specialist sub-agent delegations, Policy Firewall checkpoints, and controlled fault testing."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenTimeMachine && (
              <button
                type="button"
                onClick={onOpenTimeMachine}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3DCEF] bg-white px-3 py-1.5 text-xs font-medium text-[#5E5B72] hover:border-[#7C3AED]/45 hover:text-[#181826] focus-ring"
              >
                <History className="h-3.5 w-3.5 text-[#7C3AED]" />
                Time Machine
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenGraph(selectedSessionId || undefined)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD3FA] bg-white px-3 py-1.5 text-xs font-semibold text-[#181826] hover:border-[#7C3AED] focus-ring"
            >
              <GitBranch className="h-3.5 w-3.5 text-[#7C3AED]" />
              Open Execution Graph
            </button>
            <button
              type="button"
              onClick={handleExportConversation}
              disabled={events.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3DCEF] bg-white px-3 py-1.5 text-xs font-medium text-[#5E5B72] hover:text-[#181826] disabled:opacity-45 focus-ring"
            >
              <Download className="h-3.5 w-3.5" />
              Export Transcript
            </button>
            <button
              type="button"
              onClick={() => void loadSessionsAndBridges()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3DCEF] bg-white px-3 py-1.5 text-xs font-medium text-[#5E5B72] hover:text-[#181826] focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync
            </button>
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadSessionsAndBridges()} />}

      {/* Compact Runtime Telemetry Bar */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Activity className="h-3.5 w-3.5 text-[#7C3AED]" />
            <span className="font-medium text-[#5E5B72]">Stream:</span>
            <StatusBadge
              label={streamState.toUpperCase()}
              tone={streamState === 'paused_hitl' ? 'amber' : streamState === 'error' ? 'red' : 'teal'}
            />
          </div>
          <span className="font-mono text-[11px] text-[#5E5B72]">
            <Terminal className="mr-1 inline h-3 w-3 text-[#7E7B94]" />
            Events <strong className="text-[#181826]">{metrics.eventsCount}</strong>
          </span>
          <span className="font-mono text-[11px] text-[#5E5B72]">
            <Bot className="mr-1 inline h-3 w-3 text-[#7C3AED]" />
            Sub-Agents <strong className="text-[#181826]">{metrics.subagentsCount}</strong>
          </span>
          <span className="font-mono text-[11px] text-[#5E5B72]">
            <Wrench className="mr-1 inline h-3 w-3 text-[#EC4899]" />
            Tool Calls <strong className="text-[#181826]">{metrics.toolCalls}</strong>
          </span>
          <span className="font-mono text-[11px] text-[#5E5B72]">
            <ShieldAlert className="mr-1 inline h-3 w-3 text-amber-600" />
            HITL Pending <strong className="text-[#181826]">{metrics.pendingHitl}</strong>
            {metrics.compactions > 0 ? ` · ${metrics.compactions} compact` : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowAllTelemetry((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-[#E3DCEF] bg-[#FAF8FE] px-2.5 py-1 text-[11px] font-medium text-[#5E5B72] hover:text-[#181826] focus-ring"
        >
          {showAllTelemetry ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          {showAllTelemetry ? 'Full Execution Timeline' : 'Conversation Only'}
        </button>
      </div>

      {/* Main Two-Column Conversation Workspace */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Sessions Sidebar */}
        <section className="glass-card xl:col-span-3 rounded-2xl flex flex-col overflow-hidden shadow-glass">
          <div className="border-b border-[#EDE8F6] px-4 py-3">
            <h2 className="text-xs font-bold text-[#181826]">TrueForge Sessions</h2>
            <p className="text-[11px] text-[#68667A]">Scoped to {user.employee_code}</p>
          </div>
          <div className="p-3 space-y-2.5 flex-1">
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="New session title..."
                aria-label="New session title"
                className="min-w-0 flex-1 rounded-xl border border-[#DDD3FA] bg-[#FAF8FE] px-2.5 py-1.5 text-xs text-[#181826] placeholder:text-[#9893AD] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCreateSession()}
                className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 focus-ring"
              >
                <Plus className="h-3.5 w-3.5" />
                New
              </button>
            </div>

            {loadingSessions ? (
              <SkeletonList rows={4} />
            ) : sessions.length === 0 ? (
              <EmptyState
                title="No TrueForge sessions"
                description="Send a message below or click New to start a session."
              />
            ) : (
              <div className="max-h-[500px] space-y-1 overflow-y-auto pr-0.5">
                {sessions.map((s) => {
                  const selected = s.id === selectedSessionId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSessionId(s.id)}
                      className={`w-full rounded-xl border px-3 py-2 text-left transition-all duration-150 focus-ring ${
                        selected
                          ? 'border-[#DDD3FA] bg-gradient-to-r from-[#EFE9FE] to-[#F7ECFC]'
                          : 'border-transparent hover:bg-[#FAF8FE]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[#181826]">
                          {s.title || 'AccessPilot Session'}
                        </span>
                        {selected && <span className="h-2 w-2 rounded-full bg-[#7C3AED] shrink-0" />}
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-[#7E7B94]">{s.id}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Conversational Stream & Prompt Composer */}
        <section className="glass-card xl:col-span-9 rounded-2xl flex flex-col overflow-hidden shadow-glass">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDE8F6] px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-xs font-bold text-[#181826]">
                Live Orchestrator &amp; Sub-Agent Stream
              </h2>
              <p className="font-mono text-[11px] text-[#68667A] truncate">
                {selectedSessionId ? `Session: ${selectedSessionId}` : 'Select or create a session'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {streamState === 'streaming' ? (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 focus-ring"
                >
                  <WifiOff className="h-3 w-3" />
                  Disconnect SSE
                </button>
              ) : (
                activeTurnId && (
                  <button
                    type="button"
                    onClick={handleReconnect}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 focus-ring"
                  >
                    <Wifi className="h-3 w-3" />
                    Reconnect Turn
                  </button>
                )
              )}
              {selectedSessionId && (
                <button
                  type="button"
                  onClick={() => void handleCancelRun()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 focus-ring"
                >
                  <Square className="h-3 w-3" />
                  Cancel
                </button>
              )}
            </div>
          </div>

          <div className="p-4 space-y-4">
            {/* Pending HITL Bridge Alert */}
            {sessionPendingBridges.length > 0 && (
              <div className="space-y-2">
                {sessionPendingBridges.map((bridge) => {
                  const isSelf = bridge.requester_id === user.id;
                  const roleMismatch = user.role !== bridge.required_role;
                  const canDecide = !isSelf && !roleMismatch;
                  return (
                    <div
                      key={bridge.id}
                      className="rounded-2xl border border-amber-200 bg-amber-50/95 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-amber-600" />
                          <span className="text-xs font-bold text-[#181826]">
                            Native TrueForge Approval Pause — {bridge.mcp_server}.{bridge.tool_name}
                          </span>
                        </div>
                        <StatusBadge label={`REQUIRED: ${bridge.required_role.toUpperCase()}`} tone="amber" />
                      </div>
                      <p className="mt-1.5 text-xs text-[#5E5B72]">
                        Resource <span className="font-mono font-semibold text-[#181826]">{bridge.resource_type}:{bridge.resource_id}</span>{' '}
                        • Policy <span className="font-mono font-semibold text-[#6D28D9]">{bridge.policy_code}</span> ({bridge.policy_version})
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {canDecide ? (
                          <>
                            <button
                              type="button"
                              disabled={busyDecision === bridge.id}
                              onClick={() => void handleInlineBridgeDecision(bridge, 'approved')}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 focus-ring"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve &amp; Resume Turn
                            </button>
                            <button
                              type="button"
                              disabled={busyDecision === bridge.id}
                              onClick={() => void handleInlineBridgeDecision(bridge, 'rejected')}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 focus-ring"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-800">
                            {isSelf
                              ? 'Self-approval blocked by Policy Firewall.'
                              : `Waiting for ${bridge.required_role} review.`}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={onOpenApprovals}
                          className="ml-auto text-[11px] font-semibold text-[#7C3AED] hover:underline focus-ring rounded px-1"
                        >
                          Open Approval Center →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Conversational Feed */}
            <div
              ref={feedContainerRef}
              className="max-h-[430px] space-y-2.5 overflow-y-auto rounded-2xl border border-[#EDE8F6] bg-[#FAF8FE] p-3.5"
            >
              {loadingHistory ? (
                <SkeletonList rows={4} />
              ) : events.length === 0 ? (
                <EmptyState
                  title="Awaiting prompt"
                  description="Send an IT/HR access, onboarding, leave, or incident diagnosis instruction to start live orchestration."
                />
              ) : (
                events
                  .filter((ev) => {
                    if (showAllTelemetry) return true;
                    const kind = summarizeEvent(ev).kind;
                    return kind === 'user' || kind === 'assistant' || kind === 'shield' || kind === 'warn';
                  })
                  .map((ev, index) => {
                    const summary = summarizeEvent(ev);
                    const isUser = summary.kind === 'user';
                    const isAssistant = summary.kind === 'assistant';
                    return (
                      <motion.div
                        key={`${ev.id ?? 'ev'}-${index}`}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.14 }}
                        className={`rounded-2xl border p-3.5 ${
                          isUser
                            ? 'ml-auto max-w-[90%] border-[#DDD3FA] bg-gradient-to-r from-[#EFE9FE] to-[#F7ECFC]'
                            : isAssistant
                              ? 'border-[#DDD3FA] border-l-4 border-l-[#7C3AED] bg-white shadow-sm'
                              : 'border-[#E5E0F0] bg-white/90'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {summary.kind === 'assistant' && <AccessPilotMark className="h-5 w-5 rounded-md" />}
                            {summary.kind === 'tool' && <Wrench className="h-3.5 w-3.5 text-[#7C3AED] shrink-0" />}
                            {summary.kind === 'shield' && <ShieldCheck className="h-3.5 w-3.5 text-amber-600 shrink-0" />}
                            {summary.kind === 'step' && <Layers className="h-3.5 w-3.5 text-[#7E7B94] shrink-0" />}
                            {summary.kind === 'warn' && <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0" />}
                            {summary.kind === 'user' && <Terminal className="h-3.5 w-3.5 text-[#6D28D9] shrink-0" />}
                            <span className="text-xs font-bold text-[#181826] truncate">{summary.title}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {(isAssistant || isUser) && summary.detail && (
                              <button
                                type="button"
                                onClick={() => void handleCopyText(summary.detail, index)}
                                aria-label="Copy message"
                                className="rounded-lg p-1 text-[#7E7B94] hover:bg-[#F2ECFE] hover:text-[#181826] transition-colors focus-ring"
                              >
                                {copiedIdx === index ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                            <StatusBadge label={ev.eventType} tone={statusTone(summary.tone)} />
                            <span className="font-mono text-[10px] text-[#7E7B94]">
                              {new Date(ev.receivedAt).toLocaleTimeString()}
                            </span>
                          </div>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-[#27243A]">
                          {summary.detail}
                        </p>
                        <div className="mt-2">
                          <JsonDisclosure label="Event Telemetry" data={ev.data} />
                        </div>
                      </motion.div>
                    );
                  })
              )}
            </div>

            {/* Prompt Composer */}
            <form onSubmit={(e) => void handleSendTurn(e)} className="space-y-2.5">
              <label
                htmlFor="mission-prompt"
                className="block text-xs font-semibold text-[#181826]"
              >
                Dispatch Task to AccessPilot Main Orchestrator
              </label>
              <textarea
                id="mission-prompt"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask AccessPilot to run an access check, submit leave, investigate incidents, or produce a verified Proof-of-Work report..."
                className="w-full rounded-2xl border border-[#DDD3FA] bg-[#FAF8FE] px-4 py-3 text-sm text-[#181826] placeholder:text-[#9893AD] transition-colors focus:bg-white focus:border-[#7C3AED] focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                {canInjectFaults ? (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5">
                    <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-800">
                      Synthetic Dev Testing Only:
                    </span>
                    <select
                      aria-label="Synthetic failure injection mode"
                      value={testFailureMode}
                      onChange={(e) => setTestFailureMode(e.target.value)}
                      className="rounded-lg border border-amber-200 bg-white px-2 py-0.5 text-[11px] text-[#181826] focus-ring"
                    >
                      <option value="none">Normal Execution</option>
                      <option value="timeout">Inject Gateway Timeout</option>
                      <option value="service_failure">Inject Downstream Failure</option>
                      <option value="silent_noop">Inject Silent No-Op (Proof Test)</option>
                    </select>
                  </div>
                ) : (
                  <span className="text-[11px] text-[#68667A]">
                    Sensitive tools pause automatically through Policy Firewall &amp; TrueForge HITL.
                  </span>
                )}

                <button
                  type="submit"
                  disabled={streamState === 'streaming' || !prompt.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45 focus-ring"
                >
                  <Play className="h-3.5 w-3.5" />
                  {streamState === 'streaming' ? 'Streaming...' : 'Run Orchestrator'}
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
};
