import { useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'

type FieldProps = { id: string; label: string; hint?: string; error?: string }
type TextFieldProps = FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'>
type SelectFieldProps = FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & { children: ReactNode }

function descriptionIds({ id, hint, error }: FieldProps): string | undefined {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
}

function FieldText({ id, hint, error }: FieldProps) {
  return (
    <>
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-xs leading-5 text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1.5 text-xs leading-5 text-danger"><span className="sr-only">Error: </span>{error}</p>}
    </>
  )
}

function inputClass(error?: string, hasAction = false) {
  return `mt-2 block w-full min-w-0 rounded-md border bg-paper px-3 py-2.5 text-sm text-ink placeholder:text-muted disabled:bg-canvas disabled:opacity-70 ${error ? 'border-danger' : 'border-control'} ${hasAction ? 'pr-12' : ''}`
}

export function TextField({ id, label, hint, error, ...input }: TextFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink-soft">{label}</label>
      <input {...input} id={id} aria-invalid={!!error} aria-describedby={descriptionIds({ id, label, hint, error })} className={inputClass(error)} />
      <FieldText id={id} label={label} hint={hint} error={error} />
    </div>
  )
}

export function PasswordField({ id, label, hint, error, ...input }: Omit<TextFieldProps, 'type'>) {
  const [visible, setVisible] = useState(false)
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink-soft">{label}</label>
      <div className="relative">
        <input {...input} id={id} type={visible ? 'text' : 'password'} aria-invalid={!!error} aria-describedby={descriptionIds({ id, label, hint, error })} className={inputClass(error, true)} />
        <button type="button" disabled={input.disabled} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={visible} aria-controls={id} onClick={() => setVisible((value) => !value)} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted hover:text-ink">
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
      <FieldText id={id} label={label} hint={hint} error={error} />
    </div>
  )
}

export function SelectField({ id, label, hint, error, children, ...select }: SelectFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink-soft">{label}</label>
      <select {...select} id={id} aria-invalid={!!error} aria-describedby={descriptionIds({ id, label, hint, error })} className={inputClass(error)}>{children}</select>
      <FieldText id={id} label={label} hint={hint} error={error} />
    </div>
  )
}

export function TextAreaField({ id, label, hint, error, ...input }: FieldProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'>) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink-soft">{label}</label>
      <textarea {...input} id={id} rows={3} aria-invalid={!!error} aria-describedby={descriptionIds({ id, label, hint, error })} className={inputClass(error)} />
      <FieldText id={id} label={label} hint={hint} error={error} />
    </div>
  )
}
