import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { taskApi } from '../../services/api';
import { tasks as tasksData } from '../../queries/projectData';
import type { Project, Task } from '../../types';
import { getTodayPassword } from './taskUtils';
import { buildSuggestionPreview } from './taskSuggestions';

/* Suggest-dates hook. Part of the Tasks tab; saves go through the task mutations of React Query. */

/** "Suggest dates": the preview, applying it, and the password lock around it. */
export function useDateSuggestions({ projectId, activeProject, projectTasks, setLoading }: {
  projectId: string; activeProject: Project | null; projectTasks: Task[]; setLoading: (loading: boolean) => void;
}) {
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [isSuggestionLocked, setIsSuggestionLocked] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('task-suggestion-locked') === 'true';
  });
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');

  const suggestionPreview = useMemo(() => buildSuggestionPreview(activeProject, projectTasks), [activeProject?.endDate, activeProject?.startDate, projectTasks]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('task-suggestion-locked', String(isSuggestionLocked));
  }, [isSuggestionLocked]);

  const openSuggestionModal = () => {
    if (isSuggestionLocked) {
      toast.error('Suggestion is locked. Please unlock first.');
      return;
    }
    setSuggestModalOpen(true);
  };

  const toggleSuggestionLock = () => {
    if (!isSuggestionLocked) {
      setIsSuggestionLocked(true);
      setSuggestModalOpen(false);
      toast.success('Suggestion locked');
      return;
    }
    setUnlockPassword('');
    setUnlockModalOpen(true);
  };

  const confirmUnlockSuggestion = () => {
    if (unlockPassword.trim() !== getTodayPassword()) {
      toast.error('Invalid password.');
      return;
    }
    setIsSuggestionLocked(false);
    setUnlockModalOpen(false);
    setUnlockPassword('');
    toast.success('Suggestion unlocked');
  };

  const applySuggestedDates = async () => {
    if (!activeProject?.startDate || !activeProject?.endDate) {
      toast.error('Project start/end date is required');
      return;
    }
    if (suggestionPreview.workingDayCount <= 0) {
      toast.error('Project duration has no working days to suggest');
      return;
    }
    if (!suggestionPreview.assignments.length) {
      toast.error('No leaf tasks found to update');
      return;
    }

    try {
      setLoading(true);
      const result = await taskApi.bulkUpdateDates(projectId, suggestionPreview.assignments.map((assignment) => ({
        id: assignment.id,
        startDate: assignment.startDate,
        endDate: assignment.endDate,
      })));
      tasksData.setProject(projectId, result.allTasks);
      toast.success(`Suggested dates applied to ${suggestionPreview.assignments.length} task(s)`);
      setSuggestModalOpen(false);
    } catch {
      toast.error('Failed to apply suggested dates');
    } finally {
      setLoading(false);
    }
  };

  return {
    suggestionPreview, suggestModalOpen, setSuggestModalOpen, isSuggestionLocked, openSuggestionModal, toggleSuggestionLock, applySuggestedDates,
    unlockModalOpen, setUnlockModalOpen, unlockPassword, setUnlockPassword, confirmUnlockSuggestion,
  };
}
