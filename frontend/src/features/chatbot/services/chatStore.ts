import { useSyncExternalStore } from 'react';
import { ApiError } from '../../../core/api/apiError';
import { getAuthSession } from '../../../core/auth/authManager';
import { getConversation, sendChatMessage } from './chatbot.api';

export type ChatRole = 'user' | 'assistant' | 'error';
export type ChatErrorKind = 'rateLimit' | 'unavailable' | 'generic' | 'noAnswer';

/** لو role = error يبقى text فيها نوع الخطأ، والصفحة هي اللي بتترجمه */
export interface ChatMessage {
  id: number;
  role: ChatRole;
  text: string;
  at: number;
}

interface ChatState {
  owner: string | null;
  conversationId: string | null;
  messages: ChatMessage[];
  loading: boolean;
}

const STORAGE_KEY = 'al-amin-chatbot-v2';
const listeners = new Set<() => void>();

function readStored(): ChatState {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        owner: string | null;
        conversationId?: string | null;
        messages: ChatMessage[];
      };
      return {
        owner: parsed.owner ?? null,
        conversationId: parsed.conversationId ?? null,
        messages: parsed.messages ?? [],
        loading: false,
      };
    }
  } catch {
    // لو التخزين باظ نبدأ من الأول
  }
  return { owner: null, conversationId: null, messages: [], loading: false };
}

let state: ChatState = readStored();

function setState(next: ChatState): void {
  state = next;
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        owner: state.owner,
        conversationId: state.conversationId,
        messages: state.messages,
      }),
    );
  } catch {
    // مش مشكلة لو التخزين مش متاح
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useChat(): ChatState {
  return useSyncExternalStore(subscribe, () => state);
}

function addMessage(role: ChatRole, text: string): void {
  const nextId = state.messages.reduce((max, m) => Math.max(max, m.id), 0) + 1;
  setState({
    ...state,
    messages: [...state.messages, { id: nextId, role, text, at: Date.now() }],
  });
}

function errorKind(error: unknown): ChatErrorKind {
  if (error instanceof ApiError) {
    if (error.statusCode === 429) return 'rateLimit';
    if (error.statusCode === 503) return 'unavailable';
  }
  return 'generic';
}

/** لو الموظفة اللي مسجلة دخول اتغيرت، بنمسح محادثة اللي قبلها */
export function ensureChatOwner(): void {
  const userId = getAuthSession()?.userId ?? null;
  if (state.owner !== userId) {
    setState({ owner: userId, conversationId: null, messages: [], loading: false });
  }
}

/** محادثة جديدة: بنفصل عن المحادثة الحالية (هي فضلت محفوظة) */
export function clearChat(): void {
  setState({ ...state, conversationId: null, messages: [] });
}

/** فتح محادثة محفوظة من الداتا بيز */
export async function openConversation(id: string): Promise<void> {
  if (state.loading) return;
  try {
    const conversation = await getConversation(id);
    setState({
      ...state,
      conversationId: conversation.id,
      messages: conversation.messages.map((m, index) => ({
        id: index + 1,
        role: m.role,
        text: m.text,
        at: m.at,
      })),
    });
  } catch {
    // لو فشل فتحها، بنسيب الشاشة زي ما هي
  }
}

export async function sendQuestion(text: string): Promise<void> {
  const content = text.trim();
  if (!content || state.loading) return;

  addMessage('user', content);
  setState({ ...state, loading: true });

  try {
    const reply = await sendChatMessage(content, state.conversationId);
    if (reply.conversationId) setState({ ...state, conversationId: reply.conversationId });
    if (reply.answer) addMessage('assistant', reply.answer);
    else addMessage('error', 'noAnswer');
  } catch (error) {
    addMessage('error', errorKind(error));
  } finally {
    setState({ ...state, loading: false });
  }
}