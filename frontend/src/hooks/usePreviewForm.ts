import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { ServiceRequestOptions } from '../lib/api/client.ts'
import { previewErrorMessage, type FieldErrors } from '../lib/forms/validation.ts'

type PreviewFormOptions<Values, Result> = {
  initialValues: Values
  validate: (values: Values) => FieldErrors<Values>
  submit: (values: Values, options: ServiceRequestOptions) => Promise<Result>
  onSuccess?: (result: Result) => void
  getErrorMessage?: (cause: unknown) => string
}

/** Local form state only: no credential persistence, session state or network assumptions. */
export function usePreviewForm<Values extends object, Result>({ initialValues, validate, submit, onSuccess, getErrorMessage = previewErrorMessage }: PreviewFormOptions<Values, Result>) {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState<FieldErrors<Values>>({})
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  function setValue<Key extends keyof Values>(key: Key, value: Values[Key]) {
    request.current?.abort()
    request.current = null
    setPending(false)
    setValues((previous) => ({ ...previous, [key]: value }))
    setErrors((previous) => { const next = { ...previous }; delete next[key]; return next })
    setResult(null)
    setSubmitError(null)
  }

  function reset() {
    request.current?.abort()
    request.current = null
    setValues(initialValues)
    setErrors({})
    setPending(false)
    setResult(null)
    setSubmitError(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    const fieldErrors = validate(values)
    setErrors(fieldErrors)
    setSubmitError(null)
    setResult(null)
    const firstField = Object.keys(fieldErrors)[0]
    if (firstField) {
      const element = event.currentTarget.elements.namedItem(firstField)
      if (element instanceof HTMLElement) element.focus()
      return
    }
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    try {
      const receipt = await submit(values, { signal: controller.signal })
      if (controller.signal.aborted) return
      setValues(initialValues)
      setResult(receipt)
      onSuccess?.(receipt)
    } catch (cause) {
      if (!controller.signal.aborted) setSubmitError(getErrorMessage(cause))
    } finally {
      if (request.current === controller) {
        request.current = null
        setPending(false)
      }
    }
  }

  return { values, errors, pending, result, submitError, hasErrors: Object.keys(errors).length > 0, setValue, reset, handleSubmit }
}
