import { useQuery } from '@tanstack/react-query';
import { getConversations } from '../services/chatbot.api';

export const conversationsKey = ['chatbot', 'conversations'] as const;

export function useChatConversations() {
  return useQuery({
    queryKey: conversationsKey,
    queryFn: getConversations,
    staleTime: 15_000,
  });
}