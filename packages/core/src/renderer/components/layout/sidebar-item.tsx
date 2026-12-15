/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isShownInSidebarTree } from "@freelensapp/cluster-sidebar";
import { Icon } from "@freelensapp/icon";
import { NavLink } from "@freelensapp/routing";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React, { useEffect, useRef } from "react";
import { sideBarItemCustomResourcePrefix } from "../custom-resource-definitions/groups-sidebar-items-computed.injectable";
import favoritesOverviewSidebarItemInjectable from "../favorites/overview/sidebar-item.injectable";
import favoritesStoreInjectable, { FavoritesStore } from "../favorites/store.injectable";
import styles from "./sidebar-items.module.scss";
import sidebarStorageInjectable from "./sidebar-storage/sidebar-storage.injectable";

import type { SidebarItemDeclaration } from "@freelensapp/cluster-sidebar";

import type { StorageLayer } from "../../utils/storage-helper";
import type { SidebarStorageState } from "./sidebar-storage/sidebar-storage.injectable";

interface Dependencies {
  sidebarStorage: StorageLayer<SidebarStorageState>;
  favoritesStore: FavoritesStore;
}

export interface SidebarItemProps {
  item: SidebarItemDeclaration;
}

/** Whether the page open now is one of the item's descendants. */
const containsActiveItem = (item: SidebarItemDeclaration): boolean =>
  item.children.some((child) => isShownInSidebarTree(child) && (child.isActive.get() || containsActiveItem(child)));

const NonInjectedSidebarItem = observer((props: SidebarItemProps & Dependencies) => {
  const { item, sidebarStorage, favoritesStore } = props;
  const id = item.id;
  const expanded = sidebarStorage.get().expanded[id] ?? false;
  const isExpandable = item.children.length > 0 && item.children.some(isShownInSidebarTree);
  const isActive = item.isActive.get();
  const isFavorite = favoritesStore.has(id);
  const containsActive = isExpandable && containsActiveItem(item);
  const ref = useRef<HTMLDivElement>(null);

  // Opening a page expands the groups above it, so the item of the page is
  // always in sight; a group can still be collapsed while the page stays open.
  useEffect(() => {
    if (containsActive && !sidebarStorage.get().expanded[id]) {
      sidebarStorage.merge((draft) => {
        draft.expanded[id] = true;
      });
    }
  }, [containsActive, id, sidebarStorage]);

  useEffect(() => {
    if (isActive && !isExpandable) {
      ref.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [isActive, isExpandable]);

  const toggleExpand = () => {
    sidebarStorage.merge((draft) => {
      draft.expanded[id] = !draft.expanded[id];
    });
  };

  const toggleFavorite = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    item.id.includes(sideBarItemCustomResourcePrefix)
      ? favoritesStore.toggle(item, "crd")
      : favoritesStore.toggle(item, "static");
  };

  const renderSubMenu = () => {
    if (!isExpandable || !expanded) {
      return null;
    }

    return (
      <div className={styles.subMenu}>
        {item.children.map((child) => (
          <SidebarItem key={child.id} item={child} />
        ))}
      </div>
    );
  };

  if (!isShownInSidebarTree(item)) {
    return null;
  }

  return (
    <div
      ref={ref}
      className={cssNames(styles.SidebarItem, { [styles.containsActive]: containsActive })}
      data-testid={id}
      data-is-active-test={isActive}
      data-parent-id-test={item.parentId}
    >
      <NavLink
        to={""}
        isActive={() => isActive}
        className={styles.navItem}
        aria-expanded={isExpandable ? expanded : undefined}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();

          if (isExpandable) {
            toggleExpand();
          } else {
            item.onClick();
          }
        }}
        data-testid={`link-for-${id}`}
      >
        <span className={styles.chevron} aria-hidden>
          {isExpandable && (
            <Icon
              material={expanded ? "expand_more" : "chevron_right"}
              size={16}
              data-testid={`expand-icon-for-${id}`}
            />
          )}
        </span>
        {item.getIcon && <span className={styles.icon}>{item.getIcon()}</span>}
        <span className={styles.label} data-testid={`label-for-${id}`}>
          {item.title}
        </span>
        {item.parentId && !isExpandable && id !== favoritesOverviewSidebarItemInjectable.id && (
          <Icon
            className={styles.pinIcon}
            svg={isFavorite ? "push_off" : "push_pin"}
            data-testid={`pin-icon-for-${id}`}
            onClick={(event) => toggleFavorite(event)}
            size={14}
          />
        )}
      </NavLink>
      {renderSubMenu()}
    </div>
  );
});

export const SidebarItem = withInjectables<Dependencies, SidebarItemProps>(NonInjectedSidebarItem, {
  getProps: (di, props) => ({
    ...props,
    sidebarStorage: di.inject(sidebarStorageInjectable),
    favoritesStore: di.inject(favoritesStoreInjectable),
  }),
});

SidebarItem.displayName = "SidebarItem";
