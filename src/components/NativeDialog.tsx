import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface NativeDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  drawer?: boolean;
  children: ReactNode;
}

/**
 * Accessible native `<dialog>` wrapper following Modern Web Guidance:
 * - Uses `showModal()` for top-layer focus containment & Esc dismissal
 * - Uses `closedby="any"` + pointerdown/pointerup outside-click fallback for Safari
 * - Omits redundant `role="dialog"` and `aria-modal`
 */
export function NativeDialog({
  open,
  onClose,
  title,
  subtitle,
  drawer = false,
  children,
}: NativeDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for `closedby="any"` light dismiss
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    dialog.addEventListener('close', handleClose);

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!('closedBy' in HTMLDialogElement.prototype)) {
        pressedOutside = isOutside(e);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      data-drawer={drawer ? 'right' : undefined}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={
        drawer
          ? 'bg-transparent p-0 outline-none'
          : 'w-full bg-transparent p-2 outline-none'
      }
    >
      <div
        className={
          drawer
            ? 'flex h-full flex-col bg-[#FDFCFA] shadow-2xl border-l border-[#DEDAD0]'
            : 'flex max-h-[86vh] flex-col overflow-hidden rounded-2xl bg-[#FDFCFA] shadow-2xl border border-[#DEDAD0]'
        }
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#E7E3D9] px-6 py-4 bg-[#F7F5F0]">
          <div>
            <h1 id={titleId} className="text-lg font-bold tracking-tight text-[#18221E]">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#51625A]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="창 닫기"
            className="rounded-lg p-1.5 text-[#51625A] transition hover:bg-[#E7E3D9] hover:text-[#18221E]"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </dialog>
  );
}
