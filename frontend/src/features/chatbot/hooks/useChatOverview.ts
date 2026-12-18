import { useQuery } from '@tanstack/react-query';
import { getChatOverview } from '../services/chatbot.api';

export function useChatOverview() {
  return useQuery({
    queryKey: ['chatbot', 'overview'],
    queryFn: getChatOverview,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}