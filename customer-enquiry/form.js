const form = document.querySelector('form')
const button = form.querySelector('button')
const error = document.querySelector('#error')
const confirmation = document.querySelector('#confirmation')
const source = new URLSearchParams(window.location.search).get('source') || ''
let submissionId

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (button.disabled || form.hidden) return

  const payload = Object.fromEntries(new FormData(form))
  button.disabled = true
  button.textContent = 'Submitting…'
  error.hidden = true

  try {
    submissionId ??= crypto.randomUUID()
    const response = await fetch('/api/v1/public/enquiries/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify({
        ...payload,
        source: /^[a-zA-Z0-9_-]{1,60}$/.test(source) ? source : 'website',
        submission_id: submissionId,
      }),
    })
    const result = await response.json()
    if (response.status === 429) {
      error.textContent = 'Too many attempts. Please wait a minute and try again.'
    } else if (response.status === 400) {
      error.textContent = 'Please check your contact details and try again.'
    } else if (!response.ok || result.success !== true || result.data?.received !== true) {
      throw new Error('Enquiry service unavailable')
    } else {
      form.hidden = true
      confirmation.hidden = false
      confirmation.focus()
      return
    }
    error.hidden = false
  } catch {
    error.textContent = 'We couldn’t confirm your submission. Please try again.'
    error.hidden = false
  } finally {
    button.disabled = false
    button.textContent = 'Submit enquiry'
  }
})
