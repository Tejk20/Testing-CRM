import type { ServiceRequestOptions } from '../../../lib/api/client.ts'

export type Tokens = { access: string; refresh: string }
export type Organization = { id: string; name: string }
export type Identity = {
  user: { id: string; email: string; full_name: string }
  organization: Organization
  role: 'ceo' | 'admin' | 'sales' | 'accounts' | 'operations'
  permissions: string[]
}
export type LiveLoginInput = { email: string; password: string; organization_id?: string }
export type LiveRegistrationInput = { organization_name: string; full_name: string; email: string; password: string }
export type LoginResponse =
  | { requires_org_selection: true; organizations: Organization[] }
  | { requires_org_selection: false; tokens: Tokens }
export interface DjangoAuthService {
  login(input: LiveLoginInput, options?: ServiceRequestOptions): Promise<LoginResponse>
  register(input: LiveRegistrationInput, options?: ServiceRequestOptions): Promise<{ organization: Organization; tokens: Tokens }>
  refresh(token: string, options?: ServiceRequestOptions): Promise<Tokens>
  me(access: string, options?: ServiceRequestOptions): Promise<Identity>
}
