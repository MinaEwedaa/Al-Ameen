import { request } from '../../../core/api/apiClient';

interface ApiOverview {
  data: {
    available_rooms: number;
    occupied_rooms: number;
    cleaning_requests: number;
    maintenance_requests: number;
    payments_today_count: number;
    revenue_today_egp: number;
    departures_today: number;
    arrivals_today: number;
  };
}

export interface ChatOverview {
  availableRooms: number;
  occupiedRooms: number;
  cleaningRequests: number;
  maintenanceRequests: number;
  paymentsToday: number;
  revenueToday: number;
  departuresToday: number;
  arrivalsToday: number;
}

export interface ConversationSummary {
  id: string;
  title: string;
  questionCount: number;
  updatedAt: number;
}

export interface LoadedConversation {
  id: string;
  messages: { role: 'user' | 'assistant'; text: string; at: number }[];
}

/** POST /chatbot/messages */
export async function sendChatMessage(
  content: string,
  conversationId: string | null,
): Promise<{ answer: string; conversationId: string | null }> {
  const response = await request<{ data: { conversation_id: string | null; answer: string } }>(
    '/chatbot/messages',
    {
      method: 'POST',
      body: conversationId ? { content, conversation_id: conversationId } : { content },
    },
  );
  return { answer: response.data.answer, conversationId: response.data.conversation_id };
}

/** GET /chatbot/overview */
export async function getChatOverview(): Promise<ChatOverview> {
  const { data } = await request<ApiOverview>('/chatbot/overview');
  return {
    availableRooms: data.available_rooms,
    occupiedRooms: data.occupied_rooms,
    cleaningRequests: data.cleaning_requests,
    maintenanceRequests: data.maintenance_requests,
    paymentsToday: data.payments_today_count,
    revenueToday: data.revenue_today_egp,
    departuresToday: data.departures_today,
    arrivalsToday: data.arrivals_today,
  };
}

/** GET /chatbot/conversations */
export async function getConversations(): Promise<ConversationSummary[]> {
  const response = await request<{
    data: { conversation_id: string; title: string; question_count: number; updated_at: string }[];
  }>('/chatbot/conversations');
  return (response.data ?? []).map((c) => ({
    id: c.conversation_id,
    title: c.title,
    questionCount: c.question_count,
    updatedAt: Date.parse(c.updated_at),
  }));
}

/** GET /chatbot/conversations/:id */
export async function getConversation(id: string): Promise<LoadedConversation> {
  const response = await request<{
    data: {
      conversation_id: string;
      messages: { role: 'user' | 'assistant'; content: string; created_at: string }[];
    };
  }>(`/chatbot/conversations/${id}`);
  return {
    id: response.data.conversation_id,
    messages: response.data.messages.map((m) => ({
      role: m.role,
      text: m.content,
      at: Date.parse(m.created_at),
    })),
  };
}