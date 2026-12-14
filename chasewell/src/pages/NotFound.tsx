import { Link } from 'react-router'
import { MapPinOff } from 'lucide-react'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

// Any path the app does not know.
export function NotFound() {
  return (
    <Card className="mt-6">
      <EmptyState
        icon={<MapPinOff />}
        title="Page not found."
        action={
          <Button asChild>
            <Link to="/">Go to Overview</Link>
          </Button>
        }
      />
    </Card>
  )
}
