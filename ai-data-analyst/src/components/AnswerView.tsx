import type { Answer } from '@/lib/api'
import { Chart } from './Chart'
import { SourceRows } from './SourceRows'

export function AnswerView({ answer }: { answer: Answer }) {
  return (
    <article className="space-y-6" aria-label="Answer">
      <div className="space-y-2">
        <h2 className="text-sm font-semibold">{answer.question}</h2>
        {/* Plain text: record text in the answer is never read as HTML or markdown. */}
        <p className="text-sm whitespace-pre-line">{answer.text}</p>
        {answer.unchecked.length > 0 && (
          <p className="text-xs text-amber-800">
            These numbers in the answer don't appear in the data it read, so check them: {answer.unchecked.join(', ')}
          </p>
        )}
        {answer.notes.map((note) => (
          <p key={note} className="text-xs text-gray-600">
            {note}
          </p>
        ))}
      </div>
      {answer.chart && <Chart chart={answer.chart} />}
      <SourceRows sources={answer.sources} />
    </article>
  )
}
