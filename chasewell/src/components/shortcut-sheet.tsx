import { Kbd } from '@/components/ui/button'
import { Dialog } from '@/components/ui/sheet'
import { modKey, SHORTCUT_GROUPS, SHORTCUTS } from '@/lib/shortcuts'
import { useUi } from '@/lib/ui'

// "?": every shortcut, grouped, from the same list the handlers use.
export function ShortcutSheet() {
  const { helpOpen, setHelpOpen } = useUi()
  return (
    <Dialog open={helpOpen} onOpenChange={setHelpOpen} title="Keyboard shortcuts" keyboardOwner className="max-w-[560px]">
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{group.title}</h3>
            <ul>
              {group.names.map((name) => (
                <li key={name} className="flex h-8 items-center justify-between gap-3 text-[13px]">
                  <span>{SHORTCUTS[name].label}</span>
                  <span className="flex shrink-0 gap-0.5">
                    {SHORTCUTS[name].keys.map((k) => (
                      <Kbd key={k}>{k === '⌘' ? modKey : k}</Kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  )
}
