import { useMutation } from '@tanstack/react-query'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { Bot, KeyRound, Loader2, MessageSquareText, PlugZap, Sparkles, Trash2 } from 'lucide-react'
import { CopyButton } from '@/components/copy-button'
import { PageHeader } from '@/components/shell'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc'
import { ConfirmDialog } from '@/components/ui/sheet'
import { api } from '@/lib/api'
import { useAccounts } from '@/lib/hooks'
import { formatDate } from '../../shared/format.mjs'

const QUESTIONS = ['Who should I chase first this week?', 'Which invoices are more than 60 days overdue?', 'What does Summit Smiles Dental Group owe, and since when?']

function Snippet({ text }: { text: string }) {
  return (
    <div className="mt-3 overflow-hidden rounded-lg border bg-slate-950">
      {/* Each command stays whole: it scrolls sideways instead of breaking mid-word. */}
      <pre data-lenis-prevent className="max-h-80 overflow-auto p-4 font-mono text-[13px] leading-relaxed whitespace-pre text-slate-100">
        {text}
      </pre>
      <div className="flex justify-end border-t border-white/10 bg-slate-900 px-3 py-2">
        <CopyButton text={text} variant="secondary" />
      </div>
    </div>
  )
}

export function Agent() {
  const accounts = useAccounts()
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

  return (
    <>
      <PageHeader title="AI agent" description={`Ask Claude or Cursor about ${name}'s customers and invoices. The agent can read, not change, your data.`} />
      {accounts.isPending ? (
        <Card className="p-6">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="mt-4 h-10 w-44" />
        </Card>
      ) : connected.length === 0 ? (
        <Card>
          <EmptyState
            icon={<PlugZap />}
            title="Connect an app first."
            action={
              <Button asChild size="lg">
                <Link to="/connections">Go to Connections</Link>
              </Button>
            }
          >
            The agent reads HubSpot and QuickBooks through their own read-only servers.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 sm:gap-6 xl:grid-cols-[1.5fr_1fr]">
          <Card className="min-w-0">
            <CardHeader>
              <div>
                <CardTitle>Connect your agent</CardTitle>
                <CardDescription>
                  One read-only MCP server for each connected app: {connected.map((a) => a.label).join(' and ')}. They expire after 7 days.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button size="lg" onClick={() => create.mutate()} disabled={create.isPending || remove.isPending}>
                  {create.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  {result ? 'Create new MCP servers' : 'Create MCP servers'}
                </Button>
                <ConfirmDialog
                  title="Delete Chasewell's MCP servers?"
                  description="Agents using them stop working."
                  action="Delete"
                  onConfirm={() => remove.mutate()}
                  trigger={
                    <Button size="lg" variant="outline" disabled={create.isPending || remove.isPending}>
                      {remove.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete MCP servers
                    </Button>
                  }
                />
              </div>
              <AnimatePresence>
                {result && (
                  <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-6">
                    <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                      <KeyRound className="mt-0.5 size-4 shrink-0" />
                      Each link is shown once. Copy it now: Chasewell doesn't keep it. Expires on {formatDate(result.expiresAt)}.
                    </p>
                    <Tabs defaultValue="claude" className="mt-5">
                      <TabsList>
                        <TabsTrigger value="claude">Claude Code</TabsTrigger>
                        <TabsTrigger value="cursor">Cursor</TabsTrigger>
                      </TabsList>
                      <TabsContent value="claude">
                        <p className="mt-3 text-sm text-muted-foreground">Run these in your terminal.</p>
                        <Snippet text={result.snippets.claudeCode} />
                      </TabsContent>
                      <TabsContent value="cursor">
                        <p className="mt-3 text-sm text-muted-foreground">Paste this into Cursor's MCP settings (mcp.json).</p>
                        <Snippet text={result.snippets.cursor} />
                      </TabsContent>
                    </Tabs>
                  </motion.div>
                )}
              </AnimatePresence>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <div>
                <CardTitle>Try asking</CardTitle>
                <CardDescription>The agent answers from your live HubSpot and QuickBooks data.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2">
                {QUESTIONS.map((q) => (
                  <li key={q} className="flex items-start gap-3 rounded-lg border bg-secondary/40 px-3 py-3 text-sm">
                    <MessageSquareText className="mt-0.5 size-4 shrink-0 text-brand-700" />
                    <span className="min-w-0 flex-1">{q}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
                <Bot className="mt-px size-4 shrink-0" />
                Only Chasewell's Mark as reminded button writes to HubSpot. The agent can only read.
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  )
}
