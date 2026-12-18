import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  FileText,
  LogIn,
  LogOut,
  Plus,
  Send,
  Sparkles,
  User,
  Wallet,
  Wrench,
} from 'lucide-react';
import { getAuthSession } from '../../../core/auth/authManager';
import { useLanguage } from '../../../core/i18n/useLanguage';
import { conversationsKey, useChatConversations } from '../hooks/useChatConversations';
import { useChatOverview } from '../hooks/useChatOverview';
import {
  clearChat,
  ensureChatOwner,
  openConversation,
  sendQuestion,
  useChat,
  type ChatMessage,
} from '../services/chatStore';
import './ChatbotPage.css';

const MAX_LENGTH = 500;

const CHIP_KEYS = ['ready', 'occupied', 'cleaning', 'maintenance'] as const;
const TODAY_KEYS = ['departures', 'arrivals', 'revenue', 'surveys'] as const;

interface QuickTip {
  text: string;
  question: string;
}

export function ChatbotPage() {
  const { language, t } = useLanguage();
  const locale = language === 'ar' ? 'ar-EG' : 'en-US';
  const queryClient = useQueryClient();
  const chat = useChat();
  const overviewQuery = useChatOverview();
  const overview = overviewQuery.data;
  const conversationsQuery = useChatConversations();
  const conversations = conversationsQuery.data ?? [];
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  // لو موظفة تانية سجلت دخول، منعرضش محادثة اللي قبلها
  const userId = getAuthSession()?.userId ?? null;
  const sameUser = chat.owner === userId;
  const messages = sameUser ? chat.messages : [];
  const activeConversationId = sameUser ? chat.conversationId : null;
  const { loading } = chat;

  const fmt = (n: number | undefined): string => (n === undefined ? '—' : n.toLocaleString(locale));
  const timeOf = (at: number): string =>
    new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dateTimeOf = (at: number): string =>
    new Date(at).toLocaleString(locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  const textOf = (message: ChatMessage): string =>
    message.role === 'error' ? t(`chatbot.errors.${message.text}`) : message.text;

  useEffect(() => {
    ensureChatOwner();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  // بعد كل رد، بنحدّث قايمة المحادثات المحفوظة
  useEffect(() => {
    if (!loading) {
      void queryClient.invalidateQueries({ queryKey: conversationsKey });
    }
  }, [loading, queryClient]);

  function send(text: string) {
    if (!text.trim() || loading) return;
    setInput('');
    void sendQuestion(text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(input);
    }
  }

  function exportChat() {
    const label = (role: ChatMessage['role']) => t(`chatbot.exportLabels.${role}`);
    const text = messages
      .map((m) => `[${timeOf(m.at)}] ${label(m.role)}: ${textOf(m)}`)
      .join('\n\n');
    const blob = new Blob(['\uFEFF' + text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chat.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  const stats = [
    { key: 'available', value: overview?.availableRooms, icon: Check, tone: 'green' },
    { key: 'occupied', value: overview?.occupiedRooms, icon: User, tone: 'green' },
    { key: 'cleaning', value: overview?.cleaningRequests, icon: Sparkles, tone: 'gold' },
    { key: 'maintenance', value: overview?.maintenanceRequests, icon: Wrench, tone: 'gold' },
    { key: 'payments', value: overview?.paymentsToday, icon: Wallet, tone: 'green' },
    { key: 'departures', value: overview?.departuresToday, icon: LogOut, tone: 'green' },
    { key: 'arrivals', value: overview?.arrivalsToday, icon: LogIn, tone: 'gold' },
  ];

  // اقتراحات سريعة بتتحسب من أرقام الداتا الحقيقية
  const tips: QuickTip[] = [];
  if (overview) {
    const add = (count: number, tipKey: string, questionKey: string) => {
      if (count > 0) {
        tips.push({
          text: t(`chatbot.tips.${tipKey}`).replace('{count}', fmt(count)),
          question: t(`chatbot.questions.${questionKey}`),
        });
      }
    };
    add(overview.availableRooms, 'available', 'ready');
    add(overview.cleaningRequests, 'cleaning', 'cleaning');
    add(overview.maintenanceRequests, 'maintenance', 'maintenanceOpen');
    add(overview.departuresToday, 'departures', 'departures');
    add(overview.arrivalsToday, 'arrivals', 'arrivals');
  }

  return (
    <div className="chatbot-page">
      <header className="chatbot-hero">
        <div className="chatbot-hero__copy">
          <span className="chatbot-hero__label">{t('chatbot.eyebrow')}</span>
          <h1>{t('chatbot.title')}</h1>
          <p>{t('chatbot.description')}</p>
        </div>
        <div className="chatbot-hero__actions">
          <button
            type="button"
            className="chatbot-btn chatbot-btn--gold"
            onClick={clearChat}
            disabled={messages.length === 0 || loading}
          >
            <Plus aria-hidden="true" />
            <span>{t('chatbot.newChat')}</span>
          </button>
          <button
            type="button"
            className="chatbot-btn chatbot-btn--glass"
            onClick={exportChat}
            disabled={messages.length === 0}
          >
            <FileText aria-hidden="true" />
            <span>{t('chatbot.export')}</span>
          </button>
        </div>
      </header>

      <section className="chatbot-stats" aria-label={t('chatbot.stats.label')}>
        {stats.map((stat) => (
          <div key={stat.key} className="chatbot-stat">
            <span className={`chatbot-stat__icon chatbot-stat__icon--${stat.tone}`}>
              <stat.icon aria-hidden="true" />
            </span>
            <span className="chatbot-stat__copy">
              <span>{t(`chatbot.stats.${stat.key}`)}</span>
              <strong>{fmt(stat.value)}</strong>
            </span>
          </div>
        ))}
      </section>

      <section className="chatbot-tips" aria-label={t('chatbot.tips.title')}>
        <div className="chatbot-tips__header">
          <div>
            <h2>{t('chatbot.tips.title')}</h2>
            <p>{t('chatbot.tips.subtitle')}</p>
          </div>
          <span>{t('chatbot.tips.count').replace('{count}', fmt(tips.length))}</span>
        </div>
        {tips.length === 0 ? (
          <p className="chatbot-tips__empty">{t('chatbot.tips.empty')}</p>
        ) : (
          <div className="chatbot-tips__grid">
            {tips.map((tip) => (
              <button
                key={tip.text}
                type="button"
                className="chatbot-tip"
                disabled={loading}
                onClick={() => send(tip.question)}
              >
                <span className="chatbot-tip__check"><Check aria-hidden="true" /></span>
                <span>{tip.text}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="chatbot-main">
        <aside className="chatbot-side" aria-label={t('chatbot.side.title')}>
          <h2>{t('chatbot.side.title')}</h2>
          <p className="chatbot-side__sub">{t('chatbot.side.subtitle')}</p>

          <h3>{t('chatbot.side.saved')}</h3>
          {conversations.length === 0 ? (
            <p className="chatbot-side__empty">{t('chatbot.side.noSaved')}</p>
          ) : (
            <ul className="chatbot-side__list">
              {conversations.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className={c.id === activeConversationId ? 'is-active' : undefined}
                    disabled={loading}
                    onClick={() => void openConversation(c.id)}
                  >
                    <span dir="auto">{c.title}</span>
                    <small>
                      {t('chatbot.side.questionsCount').replace('{count}', fmt(c.questionCount))}
                      {' · '}
                      {dateTimeOf(c.updatedAt)}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <h3>{t('chatbot.side.today')}</h3>
          <ul className="chatbot-side__list">
            {TODAY_KEYS.map((key) => (
              <li key={key}>
                <button type="button" disabled={loading} onClick={() => send(t(`chatbot.questions.${key}`))}>
                  <span>{t(`chatbot.questions.${key}`)}</span>
                  <ChevronLeft aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="chatbot-card" aria-label={t('chatbot.title')}>
          <div className="chatbot-card__header">
            <span className="chatbot-card__icon"><Sparkles aria-hidden="true" /></span>
            <div>
              <strong>{t('chatbot.chat.title')}</strong>
              <span>{t('chatbot.chat.ready')}</span>
            </div>
          </div>

          <div className="chatbot-messages" aria-live="polite">
            {messages.length === 0 && <p className="chatbot-empty">{t('chatbot.chat.empty')}</p>}

            {messages.map((message) => (
              <div key={message.id} className={`chatbot-bubble chatbot-bubble--${message.role}`}>
                <p dir="auto">{textOf(message)}</p>
                <time>{timeOf(message.at)}</time>
              </div>
            ))}

            {loading && (
              <div className="chatbot-bubble chatbot-bubble--assistant chatbot-bubble--typing">
                <p>{t('chatbot.chat.thinking')}</p>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="chatbot-suggestions">
            {CHIP_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                className="chatbot-chip"
                disabled={loading}
                onClick={() => send(t(`chatbot.questions.${key}`))}
              >
                {t(`chatbot.questions.${key}`)}
              </button>
            ))}
          </div>

          <div className="chatbot-composer">
            <textarea
              value={input}
              maxLength={MAX_LENGTH}
              rows={1}
              placeholder={t('chatbot.chat.placeholder')}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onKeyDown}
              disabled={loading}
            />
            <button
              type="button"
              className="chatbot-send"
              aria-label={t('chatbot.chat.send')}
              disabled={loading || input.trim().length === 0}
              onClick={() => send(input)}
            >
              <Send aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}