import * as React from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { KeyRound, Loader2, MessageSquareText, PlugZap, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { CopyButton } from '@/components/copy-button'
import { PageHeader } from '@/components/shell'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, SectionTitle } from '@/components/ui/card'
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc'
import { ConfirmDialog } from '@/components/ui/sheet'
import { api } from '@/lib/api'
import { useAccounts } from '@/lib/hooks'
import { formatDate } from '../../shared/format.mjs'

const QUESTIONS = ['Who should I chase first this week?', 'Which invoices are more than 60 days overdue?', 'What does Summit Smiles Dental Group owe, and for what?']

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
  const name = accounts.data?.workspace.name || 'Northwind Dental'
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
      <PageHeader title="AI agent" description={`Ask Claude or Cursor about ${name}'s customers and invoices. The agent can read, not change, your data.`} />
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
            <p className="max-w-xl text-[13px] text-muted-foreground">
              One read-only MCP server for each connected app: {connected.map((a) => a.label).join(' and ')}. They expire after 7 days.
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
                      Each link is shown once. Copy it now: Chasewell doesn't keep it. <span className="text-muted-foreground">Expires on {formatDate(result.expiresAt)}.</span>
                    </span>
                  </p>
                  <Tabs defaultValue="claude" className="mt-4">
                    <TabsList>
                      <TabsTrigger value="claude">Claude Code</TabsTrigger>
                      <TabsTrigger value="cursor">Cursor</TabsTrigger>
                    </TabsList>
                    <TabsContent value="claude">
                      <p className="mt-3 text-[13px] text-muted-foreground">Run these in your terminal.</p>
                      <Snippet text={result.snippets.claudeCode} />
                    </TabsContent>
                    <TabsContent value="cursor">
                      <p className="mt-3 text-[13px] text-muted-foreground">Paste this into Cursor's MCP settings (mcp.json).</p>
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
              {QUESTIONS.map((q) => (
                <li key={q} className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]">
                  <MessageSquareText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">{q}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-px size-3.5 shrink-0" />
              Only Chasewell's Mark as reminded button writes to HubSpot. The agent can only read.
            </p>
          </section>
        </div>
      )}
    </>
  )
}
