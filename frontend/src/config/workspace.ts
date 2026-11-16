/** Demo identity only. Real workspace membership will come from the backend. */
export type WorkspaceScope = {
  readonly workspaceId: string
  readonly companyId: string
}

export const demoWorkspace = {
  scope: {
    workspaceId: 'sunraj-demo',
    companyId: 'sunraj-travels',
  },
  companyName: 'SunRaj Travels',
} as const
