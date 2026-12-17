import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface WishlistState {
  slugs: string[];
  hasItem: (slug: string) => boolean;
  toggleItem: (slug: string) => boolean;
  removeItem: (slug: string) => void;
  clearWishlist: () => void;
}

export const useWishlistStore = create<WishlistState>()(
  persist(
    (set, get) => ({
      slugs: [],
      hasItem: (slug: string) => get().slugs.includes(slug),
      toggleItem: (slug: string) => {
        const current = get().slugs;
        if (current.includes(slug)) {
          set({ slugs: current.filter((s) => s !== slug) });
          return false;
        }
        set({ slugs: [slug, ...current] });
        return true;
      },
      removeItem: (slug: string) => {
        set({ slugs: get().slugs.filter((s) => s !== slug) });
      },
      clearWishlist: () => set({ slugs: [] }),
    }),
    {
      name: 'lv-wishlist',
    }
  )
);
