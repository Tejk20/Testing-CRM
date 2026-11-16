import { useState } from 'react'
import { createRecordIdProvider } from '../lib/browser/uuid.ts'

export function useRecordId() {
  const [getId] = useState(() => createRecordIdProvider())
  return getId
}
