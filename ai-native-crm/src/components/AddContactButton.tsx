// "Add to HubSpot" on a suggested person. Writes only on this click.
import { useAddContact } from '@/lib/hooks'
import { ErrorBox } from './states'

export function AddContactButton({ email }: { email: string }) {
  const add = useAddContact()
  return (
    <div>
      <button
        type="button"
        className="rounded border border-gray-400 px-3 py-1 text-sm"
        disabled={add.isPending || add.isSuccess}
        onClick={() => add.mutate(email)}
      >
        {add.isPending ? 'Adding…' : add.isSuccess ? 'Added' : 'Add to HubSpot'}
      </button>
      {add.isError && <ErrorBox error={add.error} />}
    </div>
  )
}
