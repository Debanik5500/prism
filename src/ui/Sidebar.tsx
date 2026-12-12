import { NODE_DEFS, NODE_KINDS } from '../domain/nodeDefs';
import type { NodeKind } from '../domain/types';
import type { ProjectSummary } from '../storage/projects';

interface SidebarProps {
  projects: ProjectSummary[];
  currentId: string | null;
  onAdd: (kind: NodeKind) => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
}

export function Sidebar({ projects, currentId, onAdd, onOpen, onDelete, onNew }: SidebarProps) {
  return (
    <aside className="sidebar" aria-label="Palette and projects">
      <section className="panel">
        <h2>Add node</h2>
        <div className="palette">
          {NODE_KINDS.map((kind) => (
            <button type="button" key={kind} className={`palette-item palette-${kind}`} data-testid={`add-${kind}`} onClick={() => onAdd(kind)} title={NODE_DEFS[kind].description}>
              <strong>{NODE_DEFS[kind].title}</strong>
              <span className="muted small">{NODE_DEFS[kind].description}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Projects</h2>
          <button type="button" className="small-btn" onClick={onNew} data-testid="new-project">
            New
          </button>
        </div>
        <ul className="project-list" data-testid="project-list">
          {projects.map((p) => (
            <li key={p.id} className={p.id === currentId ? 'current' : ''}>
              <button type="button" className="project-open" onClick={() => onOpen(p.id)} data-testid="project-item">
                {p.name}
              </button>
              <button
                type="button"
                className="small-btn danger-text"
                aria-label={`Delete ${p.name}`}
                onClick={() => {
                  if (window.confirm(`Delete "${p.name}"? This cannot be undone.`)) onDelete(p.id);
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
        {projects.length === 0 && <p className="muted small">No saved projects.</p>}
      </section>
    </aside>
  );
}
