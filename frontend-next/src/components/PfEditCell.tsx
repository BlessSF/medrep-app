'use client';

import { useState, type KeyboardEvent, type ReactNode } from 'react';

// Click-to-edit cell for the profile tables. Same behaviour as EditableCell
// (Enter saves, Esc cancels, blur saves) but the resting view can be any
// node, so dates and amounts can be formatted while the raw value is edited.
export default function PfEditCell({
  value,
  display,
  title = 'Click to edit',
  onSave,
}: {
  value: string;
  display?: ReactNode;
  title?: string;
  onSave: (newValue: string) => Promise<void> | void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);

  async function commit() {
    if (saving) return;
    if (draft === value) { setEditing(false); return; }
    setSaving(true);
    try {
      await onSave(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') { setDraft(value); setEditing(false); }
  }

  if (editing) {
    return (
      <input
        className="pf-edit-input"
        autoFocus
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
    );
  }

  return (
    <button type="button" className="pf-edit" title={title} onClick={() => { setDraft(value); setEditing(true); }}>
      {display ?? (value || <span className="pf-dash">—</span>)}
    </button>
  );
}