import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

export function Modal({ title, onClose, children, footer, narrow }: {
  title: string; onClose: () => void; children: ReactNode; footer: ReactNode; narrow?: boolean
}): ReactNode {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className={`modal${narrow ? ' narrow' : ''}`} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <header><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Fermer"><X size={18} /></button></header>
      <div className="modal-body">{children}</div>
      <footer>{footer}</footer>
    </dialog>
  )
}

export function Confirm({ title, text, action, onConfirm, onClose }: {
  title: string; text: string; action: string; onConfirm: () => void; onClose: () => void
}): ReactNode {
  return (
    <Modal narrow title={title} onClose={onClose} footer={<>
      <button className="button" autoFocus onClick={onClose}>Annuler</button>
      <button className="button danger" onClick={() => { onConfirm(); onClose() }}>{action}</button>
    </>}><p>{text}</p></Modal>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return <div className="field"><label><span>{label}</span>{children}</label>{hint && <small>{hint}</small>}</div>
}
