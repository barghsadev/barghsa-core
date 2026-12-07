import { useState, type ReactNode } from 'react';
import { cn } from '@barghsa/ui';
import { recordFilePicker } from './RecordEditorLayout.js';

export function syncSingleFileInput(input: HTMLInputElement | undefined | null, file: File | null) {
  if (!input || (input.files?.[0] ?? null) === file) return;
  if (!file) {
    input.value = '';
    return;
  }
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
}

export function RecordFileDropZone({
  children,
  disabled,
  onFiles,
  className,
}: {
  children: ReactNode;
  disabled: boolean;
  onFiles: (files: File[]) => void;
  className?: string;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      data-slot="record-file-drop"
      data-dragging={(dragging && !disabled) || undefined}
      className={cn(recordFilePicker, className)}
      onDragOver={(event) => {
        event.preventDefault();
        if (event.dataTransfer.types.includes('Files')) {
          event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
          setDragging(!disabled);
        }
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled && event.dataTransfer.files.length) onFiles([...event.dataTransfer.files]);
      }}
    >
      {children}
    </div>
  );
}
