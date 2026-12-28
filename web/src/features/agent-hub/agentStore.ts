import type { AgentTaskKind } from '@/shared/api/agentTypes';
import { create } from 'zustand';

export interface OpenAgentDrawerOptions {
  productId?: string;
  productTitle?: string;
  screenId?: string;
  screenTitle?: string;
  taskKind?: AgentTaskKind;
  briefId?: string;
  note?: string;
}

interface AgentUiState {
  drawerOpen: boolean;
  drawerContext: OpenAgentDrawerOptions;
  commandPaletteOpen: boolean;
  openAgentDrawer: (opts?: OpenAgentDrawerOptions) => void;
  closeAgentDrawer: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

export const useAgentUiStore = create<AgentUiState>((set) => ({
  drawerOpen: false,
  drawerContext: {},
  commandPaletteOpen: false,
  openAgentDrawer: (opts = {}) =>
    set({
      drawerOpen: true,
      drawerContext: { ...opts },
    }),
  closeAgentDrawer: () => set({ drawerOpen: false, drawerContext: {} }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
}));
