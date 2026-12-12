import { useEffect, useRef, useState } from 'react';

interface ToolbarProps {
  name: string;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: string;
  onRename: (name: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onExportPng: () => void;
  onExportJson: () => void;
  onImportFile: (file: File) => void;
  onResetSamples: () => void;
}

export function Toolbar(p: ToolbarProps) {
  const [draft, setDraft] = useState(p.name);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(p.name), [p.name]);

  const commitName = () => {
    if (draft.trim() && draft.trim() !== p.name) p.onRename(draft);
    else setDraft(p.name);
  };

  return (
    <header className="toolbar">
      <div className="brand">Prism</div>
      <input
        className="project-name"
        aria-label="Project name"
        data-testid="project-name"
        value={draft}
        maxLength={80}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <div className="tool-group">
        <button type="button" onClick={p.onUndo} disabled={!p.canUndo} data-testid="undo" title="Undo (Ctrl/Cmd+Z)">
          Undo
        </button>
        <button type="button" onClick={p.onRedo} disabled={!p.canRedo} data-testid="redo" title="Redo (Ctrl/Cmd+Shift+Z)">
          Redo
        </button>
      </div>
      <div className="tool-group">
        <button type="button" onClick={p.onExportPng} data-testid="export-png">
          Export PNG
        </button>
        <button type="button" onClick={p.onExportJson} data-testid="export-json">
          Export JSON
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} data-testid="import-json">
          Import JSON
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          data-testid="import-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) p.onImportFile(file);
            e.target.value = '';
          }}
        />
      </div>
      <div className="tool-group end">
        <span className="save-status" data-testid="save-status" aria-live="polite">
          {p.saveStatus}
        </span>
        <button type="button" className="danger-text" onClick={p.onResetSamples} data-testid="reset-samples">
          Reset to samples
        </button>
      </div>
    </header>
  );
}
