import React from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { C } from './index';

/**
 * Hide the project list on One Page and External Status (presenting to a customer:
 * they should not see which other projects exist). One setting for both pages, kept in this browser.
 */
const KEY = 'hmc-report-project-list-hidden';

export function useProjectListHidden(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = React.useState(() => {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
  });
  const set = React.useCallback((value: boolean) => {
    setHidden(value);
    try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* storage unavailable */ }
  }, []);
  return [hidden, set];
}

const F = 'Poppins, sans-serif';

/** In the list header: hide the list. */
export function HideProjectListButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Hide project list" title="Hide the project list (for presenting to the customer)"
      className="w-[30px] h-[30px] shrink-0 grid place-items-center rounded-lg border border-line bg-white text-ink-2 cursor-pointer">
      <PanelLeftClose size={16} />
    </button>
  );
}

/** Where the list was: bring it back. Small and quiet so it does not catch the customer's eye. */
export function ShowProjectListButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Show project list" title="Show the project list"
      className="inline-flex items-center gap-1.5 h-[30px] py-0 px-2.5 rounded-lg border border-line bg-white text-ink-2 cursor-pointer font-sans text-[12px] font-semibold shrink-0">
      <PanelLeftOpen size={15} /> Projects
    </button>
  );
}
