import {
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  ChevronDown,
  Download,
  FileText,
  Image as ImageIcon,
} from 'lucide-react'

interface DownloadMenuProps {
  disabled: boolean
  isExporting?: boolean
  compact?: boolean
  menuId?: string
  onExportPdf?: () => void
  onExportPng?: () => void
}

export function DownloadMenu({
  disabled,
  isExporting = false,
  compact = false,
  menuId = 'cora-download-menu',
  onExportPdf,
  onExportPng,
}: DownloadMenuProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const isDisabled = disabled || isExporting

  useEffect(() => {
    if (!open) return

    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false)
      }
    }

    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  function focusItem(index: number) {
    const items =
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    if (!items || items.length === 0) return
    items[(index + items.length) % items.length]?.focus()
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      requestAnimationFrame(() => focusItem(0))
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]',
      ) ?? [],
    )
    if (items.length === 0) return
    const currentIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    )
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusItem(currentIndex < 0 ? 0 : currentIndex + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusItem(currentIndex < 0 ? items.length - 1 : currentIndex - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusItem(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusItem(items.length - 1)
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        disabled={isDisabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        title={
          !disabled
            ? 'Download resume'
            : 'Add resume content before exporting'
        }
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] font-semibold text-white shadow-[0_1px_2px_rgba(79,70,229,0.25)] transition-[color,background-color,transform] duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
        } ${
          !isDisabled
            ? 'hover:bg-indigo-700 active:scale-[0.98]'
            : 'cursor-not-allowed opacity-50'
        }`}
      >
        <Download className="size-3.5" aria-hidden="true" />
        <span>{isExporting ? 'Exporting...' : 'Download'}</span>
        <ChevronDown
          className={`size-3.5 opacity-85 transition-transform duration-150 motion-reduce:transition-none ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && !isDisabled && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Download format"
          onKeyDown={handleMenuKeyDown}
          className="cora-menu-in origin-top-right absolute top-full right-0 z-50 mt-1.5 w-60 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              if (onExportPdf) onExportPdf()
              else window.print()
            }}
            className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors duration-150 hover:bg-slate-50 focus:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
          >
            <FileText
              className="mt-0.5 size-4 shrink-0 text-[#4F46E5]"
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-900">
                PDF Document (.pdf)
              </span>
              <span className="block text-[11px] text-slate-500">
                ATS-safe, selectable text
              </span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onExportPng?.()
            }}
            className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors duration-150 hover:bg-slate-50 focus:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
          >
            <ImageIcon
              className="mt-0.5 size-4 shrink-0 text-slate-500"
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-slate-900">
                Image (.png)
              </span>
              <span className="block text-[11px] text-slate-500">
                High-res preview snapshot
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  )
}
