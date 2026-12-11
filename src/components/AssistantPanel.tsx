import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AssistantActionProposal, Promotion, PublicUser } from '../types/domain';
import { api } from '../services/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  provider?: 'gemini' | 'local-advisor';
  insights?: string[];
  proposedAction?: AssistantActionProposal | null;
  actionState?: 'pending' | 'confirmed' | 'dismissed';
}

const SUGGESTED_PROMPTS = [
  'Which products are low in stock?',
  'What sold best this week?',
  'How did the Diwali offer perform?',
  'Show customers eligible for a loyalty reward.',
  'Create a 10% weekend offer for slow-moving products.',
  'Suggest a bundle offer for our best-selling products.',
];

export function AssistantPanel({
  user,
  embedded = false,
  onClose,
  onPromotionCreated,
  onToast,
}: {
  user: PublicUser;
  embedded?: boolean;
  onClose?: () => void;
  onPromotionCreated: (promo: Promotion) => void;
  onToast: (tone: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  async function sendPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setError(null);
    const userMsg: ChatMessage = {
      id: `m_${Date.now()}_u`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await api.askAssistant({
        prompt: trimmed,
        history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
      });
      const botMsg: ChatMessage = {
        id: `m_${Date.now()}_a`,
        role: 'assistant',
        text: res.reply,
        provider: res.provider,
        insights: res.insights,
        proposedAction: res.proposedAction ?? null,
        actionState: res.proposedAction ? 'pending' : undefined,
      };
      setMessages((prev) => [...prev, botMsg]);
      setTimeout(() => {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
      }, 40);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Inventory Assistant.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmProposal(msgId: string, proposal: AssistantActionProposal) {
    setConfirmingId(msgId);
    try {
      if (proposal.actionType === 'create_promotion') {
        const res = await api.createPromotion(proposal.payload as Partial<Promotion>);
        onPromotionCreated(res.promotion);
        onToast('success', `Promotion "${res.promotion.name}" activated.`);
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, actionState: 'confirmed' } : m)),
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to execute proposed action.');
    } finally {
      setConfirmingId(null);
    }
  }

  function handleDismissProposal(msgId: string) {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, actionState: 'dismissed' } : m)),
    );
  }

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-900 ${
        embedded
          ? 'rounded-xl border border-slate-200 dark:border-slate-800 h-[calc(100vh-11rem)] min-h-[520px]'
          : 'h-full'
      }`}
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Inventory Assistant
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Role-scoped advisor ({user.role}) · Confirmation required for changes
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" /> New chat
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close assistant"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Messages Area */}
      <div ref={listRef} className="flex-1 overflow-y-auto p-5 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-5 py-4">
            <div className="text-center max-w-md mx-auto">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ask anything about stock, sales, or promotions
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Answers follow your {user.role} permissions. Suggested offers always require your review before publishing.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-2xl mx-auto">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendPrompt(prompt)}
                  className="text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-600 bg-slate-50/70 dark:bg-slate-800/50 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-xs leading-relaxed space-y-2.5 ${
                  m.role === 'user'
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-slate-800 dark:text-slate-100'
                }`}
              >
                <div className="whitespace-pre-line">{m.text.replace(/\*\*/g, '')}</div>

                {m.insights && m.insights.length > 0 && (
                  <ul className="space-y-1 pt-2 border-t border-slate-200/80 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
                    {m.insights.map((ins, idx) => (
                      <li key={idx}>• {ins}</li>
                    ))}
                  </ul>
                )}

                {m.proposedAction && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      <span>Review Proposed Action: {m.proposedAction.title}</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {m.proposedAction.description}
                    </p>
                    <div className="text-[11px] text-slate-500">
                      <strong>Impact:</strong> {m.proposedAction.impactSummary}
                    </div>
                    {m.proposedAction.riskNote && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400">
                        <strong>Margin & Risk:</strong> {m.proposedAction.riskNote}
                      </div>
                    )}

                    {m.actionState === 'pending' && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={confirmingId === m.id}
                          onClick={() => handleConfirmProposal(m.id, m.proposedAction!)}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium"
                        >
                          {confirmingId === m.id ? 'Applying...' : 'Confirm & Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismissProposal(m.id)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                    {m.actionState === 'confirmed' && (
                      <div className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed and published.
                      </div>
                    )}
                    {m.actionState === 'dismissed' && (
                      <div className="text-[11px] text-slate-400">Proposal dismissed.</div>
                    )}
                  </div>
                )}

                {m.role === 'assistant' && m.provider && (
                  <div className="text-[10px] text-slate-400 flex items-center gap-1 pt-0.5">
                    <ShieldCheck className="h-3 w-3" />
                    <span>
                      {m.provider === 'gemini' ? 'Gemini AI · Role-verified' : 'Built-in Store Advisor · Role-verified'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs text-slate-500">
              Analyzing store metrics...
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendPrompt(input);
        }}
        className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about low stock, best sellers, or promo ideas..."
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-2 focus:outline-indigo-600"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label="Send message"
          className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          Send
        </button>
      </form>
    </div>
  );
}
