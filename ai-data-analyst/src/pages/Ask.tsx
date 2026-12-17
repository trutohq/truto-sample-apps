import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { AnswerView } from '@/components/AnswerView'
import { ErrorNote } from '@/components/ErrorNote'
import { useAsk, useConnections, useQuestions, useStatus } from '@/lib/hooks'

export function Ask() {
  const status = useStatus()
  const questions = useQuestions()
  const connections = useConnections()
  const ask = useAsk()
  const [question, setQuestion] = useState('')
  const answerRef = useRef<HTMLElement>(null)

  // On a phone the answer is below the questions: bring it into view when a
  // question starts, and again when the answer (or an error) arrives.
  function showAnswer() {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    answerRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }
  function start(input: Parameters<typeof ask.mutate>[0]) {
    ask.mutate(input, { onSettled: () => requestAnimationFrame(showAnswer) })
    showAnswer()
  }

  const freeQuestions = status.data?.free_questions ?? false
  const connected = connections.data?.filter((c) => c.account).length ?? null

  function submit(event: FormEvent) {
    event.preventDefault()
    if (question.trim()) start({ question: question.trim() })
  }

  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">Ask</h1>

      {connected === 0 && (
        <p className="text-sm">
          No app is connected yet. <Link to="/connections" className="underline">Connect HubSpot, Stripe or Zendesk</Link> to ask about your data.
        </p>
      )}
      {connections.error && <ErrorNote error={connections.error} />}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Ready-made questions</h2>
        {questions.error && <ErrorNote error={questions.error} />}
        <ul className="flex flex-wrap gap-2">
          {questions.data?.map((q) => (
            <li key={q.id}>
              <button
                type="button"
                disabled={ask.isPending}
                onClick={() => start({ ready_made_id: q.id })}
                className="min-h-11 rounded border border-gray-300 px-3 py-2 text-left text-sm hover:bg-gray-50 disabled:opacity-50"
              >
                {q.question}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Your own question</h2>
        <form onSubmit={submit} className="space-y-2">
          <label htmlFor="question" className="block text-sm">
            Question
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={!freeQuestions}
              maxLength={1000}
              placeholder="Which customers paid the most this year?"
              className="min-h-11 flex-1 rounded border border-gray-300 px-3 text-sm disabled:bg-gray-100"
            />
            <button
              type="submit"
              disabled={!freeQuestions || ask.isPending || !question.trim()}
              className="min-h-11 rounded bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Ask
            </button>
          </div>
          {status.data && !freeQuestions && (
            <p className="text-xs text-gray-600">
              {status.data.demo
                ? 'Free questions are off in the demo. Pick a ready-made question, or run the app with your own Anthropic API key.'
                : 'Free questions are off: add ANTHROPIC_API_KEY to the .env file and start the app again.'}
            </p>
          )}
        </form>
      </section>

      <section ref={answerRef} aria-live="polite" className="scroll-mt-4 space-y-3">
        {ask.isPending && <p className="text-sm text-gray-600">Working out the answer…</p>}
        {ask.error && <ErrorNote error={ask.error} />}
        {ask.data && !ask.isPending && <AnswerView answer={ask.data} />}
      </section>
    </div>
  )
}
