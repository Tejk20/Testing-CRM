import type { ServiceRequestOptions } from '../../../lib/api/client.ts'
import { throwIfAborted } from '../../../lib/browser/abort.ts'
import type { AuthPreviewReceipt, AuthPreviewService } from '../types.ts'

async function preview(action: AuthPreviewReceipt['action'], message: string, { signal }: ServiceRequestOptions = {}): Promise<AuthPreviewReceipt> {
  throwIfAborted(signal)
  await Promise.resolve()
  throwIfAborted(signal)
  return { kind: 'demo-preview', action, authenticated: false, message }
}

/** No credential verification, account lookup, email delivery or session creation occurs here. */
export const demoAuthService: AuthPreviewService = {
  previewLogin(_input, options) {
    return preview('login', 'The sign-in form preview is complete. Your identity was not verified and no session was created.', options)
  },
  previewRegistration(_input, options) {
    return preview('registration', 'The registration form preview is complete. No account was created and no verification email was sent.', options)
  },
  previewPasswordReset(_input, options) {
    return preview('password-reset', 'This is a password-reset preview only. No email was sent and no password was changed.', options)
  },
}
