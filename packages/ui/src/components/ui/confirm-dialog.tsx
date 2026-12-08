import { useRef, type ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogReviewBody,
} from './dialog';
import { Button } from './button';
import {
  ConfirmationFields,
  useConfirmationGate,
  type ConfirmationRequirements,
} from './confirmation-gate';

export interface ConfirmDialogProps extends ConfirmationRequirements {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  loading?: boolean;
  destructive?: boolean;
  variant?: 'primary' | 'destructive' | 'warning';
  focusTitle?: boolean;
  pinConfirmation?: boolean;
  /** Captured target/review identity; changing it withdraws previous approval. */
  scope?: unknown;
  children?: ReactNode;
  /** The caller supplies translated phrase instructions, including the exact phrase. */
}
/** Controlled dialog. Keep errors in children and close only after a verified write. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open && !props.loading) props.onCancel();
      }}
    >
      <ConfirmContent key={String(props.open)} {...props} />
    </Dialog>
  );
}
function ConfirmContent({
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  loading = false,
  destructive = false,
  variant = destructive ? 'destructive' : 'primary',
  scope,
  confirmation,
  acknowledgement,
  children,
  focusTitle = false,
  pinConfirmation = false,
}: ConfirmDialogProps) {
  const gate = useConfirmationGate(scope, { confirmation, acknowledgement });
  const fields = <ConfirmationFields gate={gate} disabled={loading} />;
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <DialogContent
      showCloseButton={false}
      initialFocus={focusTitle ? heading : cancel}
      className="review-dialog max-h-[calc(100dvh-2rem)]"
    >
      <DialogHeader>
        <DialogTitle ref={heading} tabIndex={focusTitle ? -1 : undefined}>
          {title}
        </DialogTitle>
      </DialogHeader>
      <DialogReviewBody label={title} description={description}>
        {children}
        {!pinConfirmation && fields}
      </DialogReviewBody>
      <DialogFooter>
        {pinConfirmation && <div className="w-full">{fields}</div>}
        <Button ref={cancel} variant="outline" disabled={loading} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          variant={variant === 'primary' ? 'default' : variant}
          loading={loading}
          disabled={!gate.allowed}
          onClick={() => {
            if (!loading && gate.allowed) onConfirm();
          }}
        >
          {confirmLabel}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function DestructiveConfirmDialog(
  props: Omit<ConfirmDialogProps, 'variant' | 'destructive'> & {
    confirmation: NonNullable<ConfirmDialogProps['confirmation']>;
  }
) {
  return <ConfirmDialog {...props} variant="destructive" />;
}

export function FinancialConfirmDialog(
  props: Omit<ConfirmDialogProps, 'variant'> & {
    acknowledgement: string;
    children: ReactNode;
  }
) {
  return <ConfirmDialog {...props} variant={props.destructive ? 'destructive' : 'warning'} />;
}
