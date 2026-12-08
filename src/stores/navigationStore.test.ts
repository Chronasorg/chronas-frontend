import { describe, it, expect, beforeEach } from 'vitest';
import { useNavigationStore, type DrawerContent } from './navigationStore';

const DRAWER_CONTENTS: DrawerContent[] = ['layers', 'collections', 'settings', 'search'];

describe('navigationStore', () => {
  beforeEach(() => {
    useNavigationStore.setState({ drawerOpen: false, drawerContent: null, activeItem: null });
  });

  it('starts with the drawer closed', () => {
    const { drawerOpen, drawerContent } = useNavigationStore.getState();
    expect(drawerOpen).toBe(false);
    expect(drawerContent).toBeNull();
  });

  it('opens the drawer with each content, search included', () => {
    for (const content of DRAWER_CONTENTS) {
      useNavigationStore.getState().openDrawer(content);
      expect(useNavigationStore.getState()).toMatchObject({
        drawerOpen: true,
        drawerContent: content,
      });
    }
  });

  it('toggleDrawer opens, and closes when the same content is toggled again', () => {
    for (const content of DRAWER_CONTENTS) {
      useNavigationStore.getState().toggleDrawer(content);
      expect(useNavigationStore.getState()).toMatchObject({
        drawerOpen: true,
        drawerContent: content,
      });

      useNavigationStore.getState().toggleDrawer(content);
      expect(useNavigationStore.getState()).toMatchObject({
        drawerOpen: false,
        drawerContent: null,
      });
    }
  });

  it('toggleDrawer swaps the content without closing (Layers → Search → Settings)', () => {
    const { toggleDrawer } = useNavigationStore.getState();

    toggleDrawer('layers');
    toggleDrawer('search');
    expect(useNavigationStore.getState()).toMatchObject({
      drawerOpen: true,
      drawerContent: 'search',
    });

    toggleDrawer('settings');
    expect(useNavigationStore.getState()).toMatchObject({
      drawerOpen: true,
      drawerContent: 'settings',
    });
  });

  it('closeDrawer clears the content', () => {
    useNavigationStore.getState().openDrawer('search');
    useNavigationStore.getState().closeDrawer();
    expect(useNavigationStore.getState()).toMatchObject({
      drawerOpen: false,
      drawerContent: null,
    });
  });
});
