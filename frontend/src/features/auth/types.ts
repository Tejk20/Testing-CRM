import type { ServiceRequestOptions } from '../../lib/api/client.ts'

export type LoginInput = { email: string; password: string }
export type RegistrationInput = LoginInput & { fullName: string }
export type RegistrationValues = RegistrationInput & { confirmPassword: string }
export type PasswordResetInput = { email: string }

export type AuthPreviewReceipt = {
  kind: 'demo-preview'
  action: 'login' | 'registration' | 'password-reset'
  authenticated: false
  message: string
}

/** UI preview boundary only. Production session and identity contracts are not yet agreed. */
export interface AuthPreviewService {
  previewLogin(input: LoginInput, options?: ServiceRequestOptions): Promise<AuthPreviewReceipt>
  previewRegistration(input: RegistrationInput, options?: ServiceRequestOptions): Promise<AuthPreviewReceipt>
  previewPasswordReset(input: PasswordResetInput, options?: ServiceRequestOptions): Promise<AuthPreviewReceipt>
}
