// The one script in the app: opens Truto's Connect UI for the clicked app.
// The browser asks this app's server for a link token; it never sees the API token.
import authenticate from 'https://esm.sh/@truto/truto-link-sdk@1.3.6'

const errorBox = document.getElementById('connect-error')

function showError(message) {
  errorBox.textContent = message
  errorBox.hidden = false
}

for (const button of document.querySelectorAll('button[data-integration]')) {
  button.addEventListener('click', async () => {
    errorBox.hidden = true
    button.disabled = true
    try {
      const response = await fetch('/api/link-token', { method: 'POST' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not start the connection.')
      await authenticate(body.link_token, { integration: button.dataset.integration })
      // The webhook records the account; reloading also reads it from Truto.
      location.reload()
    } catch (error) {
      if (error !== 'closed') showError(error?.message || error?.error || 'The connection did not finish. Try again.')
    } finally {
      button.disabled = false
    }
  })
}
