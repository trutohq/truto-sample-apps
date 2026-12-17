// The Ask page's conversation and the chosen asker. They live above the pages,
// so going to HR inbox or Connections and back keeps them. A reload clears them.
import { createContext, useContext, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import type { Turn } from './types'

function useConversationState() {
  const client = useQueryClient()
  const [chosenId, setChosenId] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const ask = useMutation({
    mutationFn: ({ employeeId, question }: { employeeId: string; question: string; id: number }) => api.ask(employeeId, question),
    onMutate: ({ question, id }) => setTurns((t) => [...t, { id, question, answer: null, error: null }]),
    onSuccess: (answer, { id }) => {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer } : x)))
      if (answer.sentToHr) void client.invalidateQueries({ queryKey: ['inbox'] })
    },
    onError: (error, { id }) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, error } : x))),
  })
  return { chosenId, setChosenId, turns, setTurns, ask }
}

const ConversationContext = createContext<ReturnType<typeof useConversationState> | null>(null)

export function ConversationProvider({ children }: { children: ReactNode }) {
  return <ConversationContext.Provider value={useConversationState()}>{children}</ConversationContext.Provider>
}

// The conversation for the person chosen in "Asking as", among `ids` (the
// directory, in order). Until someone is chosen, or when the chosen person is
// no longer in the directory, it asks as the first. Choosing someone else
// starts a new conversation.
export function useConversation(ids: string[]) {
  const state = useContext(ConversationContext)
  if (!state) throw new Error('useConversation needs a ConversationProvider above it.')
  const { chosenId, setChosenId, turns, setTurns, ask } = state
  const askerId = chosenId && ids.includes(chosenId) ? chosenId : ids[0] || ''
  return {
    askerId,
    choose: (id: string) => {
      if (id === askerId) return
      setChosenId(id)
      setTurns([])
    },
    turns,
    sending: ask.isPending,
    send: (question: string) => {
      if (!askerId || !question.trim() || ask.isPending) return
      ask.mutate({ employeeId: askerId, question: question.trim(), id: Date.now() })
    },
  }
}
