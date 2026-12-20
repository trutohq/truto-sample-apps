import * as React from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { KeyRound, Loader2, MessageSquareText, PlugZap, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { SIGNUP_URL } from '@/components/brand'
import { CopyButton } from '@/components/copy-button'
import { PageHeader } from '@/components/shell'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, SectionTitle } from '@/components/ui/card'
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc'
import { ConfirmDialog } from '@/components/ui/sheet'
import { api, type Collections } from '@/lib/api'
import { useAccounts, useCollections } from '@/lib/hooks'
import { formatDate } from '../../shared/format.mjs'

// The example questions, the last one about a customer in the current data:
// the first in Chase first, else the one who owes most. Without data (loading,
// an error, nobody owes money) only the general questions show.
export function exampleQuestions(data: Collections | undefined) {
  const questions = ['Who should I chase first this week?', 'Which invoices are more than 60 days overdue?']
  const customers = data?.customers || []
  // owed is in the home currency, so a yen balance does not outrank a larger dollar one.
  const top = customers.find((c) => c.id === data?.chaseFirst?.[0]) || [...customers].sort((a, b) => b.owed - a.owed)[0]
  if (top) questions.push(`What does ${top.name} owe, and for what?`)
  return questions
}

function Snippet({ text }: { text: string }) {
  return (
    <div className="mt-3 overflow-hidden rounded-lg border bg-background">
      {/* Each command stays whole: it scrolls sideways inside the block instead of breaking mid-word. */}
      <pre className="max-h-80 overflow-auto p-4 font-mono text-xs leading-relaxed whitespace-pre">{text}</pre>
      <div className="flex justify-end border-t px-3 py-2">
        <CopyButton text={text} variant="ghost" />
      </div>
    </div>
  )
}

export function Agent() {
  const accounts = useAccounts()
  const collections = useCollections()
  const location = useLocation()
  const navigate = useNavigate()
  const create = useMutation({ mutationFn: api.createMcp, onError: (e) => toast.error('Couldn\'t create the MCP servers', { description: e.message }) })
  const remove = useMutation({
    mutationFn: api.deleteMcp,
    onSuccess: ({ deleted }) => {
      create.reset()
      toast.success(deleted ? `Deleted ${deleted} MCP ${deleted === 1 ? 'server' : 'servers'}` : 'There were no MCP servers to delete')
    },
    onError: (e) => toast.error('Couldn\'t delete the MCP servers', { description: e.message }),
  })
  const connected = accounts.data?.apps.filter((a) => a.account?.status === 'active') || []
  const result = create.data

  // "Create MCP servers" from the command menu arrives here with state.create.
  const wantsCreate = Boolean((location.state as { create?: boolean } | null)?.create)
  const { mutate } = create
  React.useEffect(() => {
    if (!wantsCreate || !connected.length) return
    navigate('/agent', { replace: true, state: null })
    mutate()
  }, [wantsCreate, connected.length, navigate, mutate])

  return (
    <>
      <PageHeader title="AI agent" />
      {accounts.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-8 w-44" />
        </div>
      ) : connected.length === 0 ? (
        <Card>
          <EmptyState
            icon={<PlugZap />}
            title="Connect an app first."
            action={
              <Button asChild>
                <Link to="/connections">Go to Connections</Link>
              </Button>
            }
          >
            The agent reads HubSpot and QuickBooks through their own read-only servers.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-10 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:gap-12">
          <section className="min-w-0">
            <SectionTitle title="Connect your agent" />
            <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <ShieldCheck className="size-3.5 text-primary" /> Read only
              </span>
              <span>· {connected.map((a) => a.label).join(', ')} · Expires in 7 days</span>
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <Button onClick={() => create.mutate()} disabled={create.isPending || remove.isPending}>
                {create.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {result ? 'Create new MCP servers' : 'Create MCP servers'}
              </Button>
              <ConfirmDialog
                title="Delete Chasewell's MCP servers?"
                description="Agents using them stop working."
                action="Delete"
                onConfirm={() => remove.mutate()}
                trigger={
                  <Button variant="ghost" disabled={create.isPending || remove.isPending}>
                    {remove.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete MCP servers
                  </Button>
                }
              />
            </div>
            <AnimatePresence>
              {result && (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }} className="mt-6">
                  <p className="flex items-start gap-2 text-[13px]">
                    <KeyRound className="mt-0.5 size-4 shrink-0 text-age-2" />
                    <span>
                      Each link is shown once. <span className="text-muted-foreground">Expires on {formatDate(result.expiresAt)}.</span>
                    </span>
                  </p>
                  {accounts.data?.workspace.demo && (
                    <p data-testid="sample-links" className="mt-3 rounded-md border border-dashed px-3 py-2 text-[13px] text-muted-foreground">
                      <span className="font-medium text-foreground">Sample links</span> from the demo: they don't connect to anything.{' '}
                      <a href={SIGNUP_URL} target="_blank" rel="noreferrer" className="font-medium text-foreground underline underline-offset-4 hover:text-primary">
                        Sign up free
                      </a>{' '}
                      to make real ones.
                    </p>
                  )}
                  <Tabs defaultValue="claude" className="mt-4">
                    <TabsList>
                      <TabsTrigger value="claude">Claude Code</TabsTrigger>
                      <TabsTrigger value="cursor">Cursor</TabsTrigger>
                    </TabsList>
                    <TabsContent value="claude">
                      <Snippet text={result.snippets.claudeCode} />
                    </TabsContent>
                    <TabsContent value="cursor">
                      <p className="mt-3 font-mono text-xs text-muted-foreground">mcp.json</p>
                      <Snippet text={result.snippets.cursor} />
                    </TabsContent>
                  </Tabs>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          <section>
            <SectionTitle title="Try asking" />
            <ul className="space-y-1.5">
              {exampleQuestions(collections.data).map((q) => (
                <li key={q} className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]">
                  <MessageSquareText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">{q}</span>
                </li>
              ))}
              {/* Holds the customer question's place while the books load, so the list does not jump. */}
              {collections.isLoading && (
                <li data-testid="question-loading" className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]">
                  <MessageSquareText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <Skeleton className="my-0.5 h-4 w-56 max-w-full" />
                </li>
              )}
            </ul>
          </section>
        </div>
      )}
    </>
  )
}
