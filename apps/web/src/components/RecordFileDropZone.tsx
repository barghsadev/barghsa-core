import { useState, type ReactNode } from 'react';
import { recordFilePicker } from './RecordEditorLayout.js';

export function RecordFileDropZone({
  children,
  disabled,
  onFiles,
}: {
  children: ReactNode;
  disabled: boolean;
  onFiles: (files: File[]) => void;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      data-slot="record-file-drop"
      data-dragging={(dragging && !disabled) || undefined}
      className={`${recordFilePicker} data-[dragging]:border-solid data-[dragging]:border-primary data-[dragging]:bg-primary/10`}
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
