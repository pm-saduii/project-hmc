import { create } from 'zustand';
import type { Project } from '../types';

/**
 * Screen state only: the project whose workspace is open (realtime subscriptions and the
 * project tabs key off it). Data from the database lives in React Query (src/queries).
 */
interface Store {
  activeProject: Project | null;
  setActiveProject: (p: Project | null) => void;
}

export const useStore = create<Store>((set) => ({
  activeProject: null,
  setActiveProject: (p) => set({ activeProject: p }),
}));
