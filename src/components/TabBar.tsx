import { useEffect, useRef, useState } from 'react';
import type { VisualizationTab } from '../types';

export const HOLDINGS_TAB_ID = 'holdings';

interface TabBarProps {
  activeTabId: string;
  visualizationTabs: VisualizationTab[];
  onSelectTab: (tabId: string) => void;
  onAddTab: () => void;
  onRenameTab: (tabId: string, nextName: string) => void;
  onDeleteTab: (tabId: string) => void;
}

export function TabBar({
  activeTabId,
  visualizationTabs,
  onSelectTab,
  onAddTab,
  onRenameTab,
  onDeleteTab,
}: TabBarProps) {
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState<string>('');
  const [pendingDeleteTab, setPendingDeleteTab] = useState<VisualizationTab | null>(
    null,
  );
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingTabId !== null && renameInputRef.current !== null) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingTabId]);

  useEffect(() => {
    if (pendingDeleteTab === null) return;
    function handleKeyDown(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        setPendingDeleteTab(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingDeleteTab]);

  function startRename(tab: VisualizationTab): void {
    setEditingTabId(tab.id);
    setDraftName(tab.name);
  }

  function commitRename(tab: VisualizationTab): void {
    const trimmed = draftName.trim();
    setEditingTabId(null);
    if (trimmed !== '' && trimmed !== tab.name) {
      onRenameTab(tab.id, trimmed);
    }
  }

  function cancelRename(): void {
    setEditingTabId(null);
    setDraftName('');
  }

  return (
    <>
      <nav className="tab-bar" role="tablist" aria-label="Portfolio views">
        <div className="tab-list">
          <button
            type="button"
            role="tab"
            aria-selected={activeTabId === HOLDINGS_TAB_ID}
            className={`tab-item ${activeTabId === HOLDINGS_TAB_ID ? 'tab-item-active' : ''}`}
            onClick={() => onSelectTab(HOLDINGS_TAB_ID)}
          >
            <span className="tab-label">Holdings</span>
          </button>

          {visualizationTabs.map((tab) => {
            const isActive = activeTabId === tab.id;
            const isEditing = editingTabId === tab.id;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                className={`tab-item tab-item-viz ${isActive ? 'tab-item-active' : ''}`}
                onClick={() => {
                  if (!isEditing) {
                    onSelectTab(tab.id);
                  }
                }}
              >
                {isEditing ? (
                  <input
                    ref={renameInputRef}
                    className="tab-rename-input"
                    type="text"
                    value={draftName}
                    aria-label="Rename tab"
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={() => commitRename(tab)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename(tab);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                  />
                ) : (
                  <span
                    className="tab-label"
                    title="Double-click to rename"
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startRename(tab);
                    }}
                  >
                    {tab.name}
                  </span>
                )}

                <button
                  type="button"
                  className="tab-close-btn"
                  title={`Delete ${tab.name}`}
                  aria-label={`Delete ${tab.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPendingDeleteTab(tab);
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}

          <button
            type="button"
            className="tab-add-btn"
            title="Add visualization tab"
            aria-label="Add visualization tab"
            onClick={onAddTab}
          >
            +
          </button>
        </div>
      </nav>

      {pendingDeleteTab !== null && (
        <div
          className="modal-backdrop"
          onClick={() => setPendingDeleteTab(null)}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-tab-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-tab-title" className="modal-title">
              Delete visualization tab?
            </h2>
            <p className="modal-body">
              Remove <strong>{pendingDeleteTab.name}</strong> and its saved card
              positions? Your holdings data will not be affected.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn modal-btn-cancel"
                onClick={() => setPendingDeleteTab(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="modal-btn modal-btn-danger"
                onClick={() => {
                  const targetId = pendingDeleteTab.id;
                  setPendingDeleteTab(null);
                  onDeleteTab(targetId);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
