import { Clapperboard, Film, Heart, Inbox, ListChecks, Search, Settings } from 'lucide-react';
import type { SystemHealth } from '../types';

export type NavTab = 'home' | 'wishlist' | 'inbox' | 'jobs' | 'settings' | 'search';

interface TopBarProps {
  activeTab: NavTab;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onSelectTab: (tab: NavTab) => void;
  activeJobCount: number;
  inboxPendingCount: number;
  health: SystemHealth | null;
}

export function TopBar({
  activeTab,
  searchQuery,
  onSearchQueryChange,
  onSearchSubmit,
  onSelectTab,
  activeJobCount,
  inboxPendingCount,
  health
}: TopBarProps) {
  const jellyfinOk = health?.jellyfin.ok && health?.jellyfin.authenticated;
  const driveOk = health?.drive.ok;
  const dotClass = jellyfinOk && driveOk ? 'ok' : health?.jellyfin.ok || driveOk ? 'warn' : 'err';
  const healthLabel =
    jellyfinOk && driveOk
      ? 'Cinema Ready'
      : !health
        ? 'Checking'
        : !health.jellyfin.ok
          ? 'Jellyfin Offline'
          : !health.jellyfin.authenticated
            ? 'API Key Needed'
            : 'Drive Unmounted';

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button className="brand" onClick={() => onSelectTab('home')} type="button">
          <span className="brand-mark">
            <Clapperboard size={17} />
          </span>
          <span>
            <span className="brand-name">Personal Cinema</span>
            <span className="brand-sub">Home Screening Deck · 4K / 1080p</span>
          </span>
        </button>

        <form
          className="search-form"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
        >
          <Search size={16} className="search-icon" />
          <input
            className="search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search movies by title, e.g. Zootopia, Tears of Steel…"
            aria-label="Search movies"
          />
          <button className="search-submit" type="submit">
            Search
          </button>
        </form>

        <nav className="nav-cluster" aria-label="Main navigation">
          <button
            type="button"
            className={`nav-btn ${activeTab === 'home' ? 'active' : ''}`}
            onClick={() => onSelectTab('home')}
          >
            <Film size={15} />
            Library
          </button>
          <button
            type="button"
            className={`nav-btn ${activeTab === 'wishlist' ? 'active' : ''}`}
            onClick={() => onSelectTab('wishlist')}
          >
            <Heart size={15} />
            Wishlist
          </button>
          <button
            type="button"
            className={`nav-btn ${activeTab === 'inbox' ? 'active' : ''}`}
            onClick={() => onSelectTab('inbox')}
          >
            <Inbox size={15} />
            Inbox
            {inboxPendingCount > 0 && <span className="nav-count tabular">{inboxPendingCount}</span>}
          </button>
          <button
            type="button"
            className={`nav-btn ${activeTab === 'jobs' ? 'active' : ''}`}
            onClick={() => onSelectTab('jobs')}
          >
            <ListChecks size={15} />
            Jobs
            {activeJobCount > 0 && <span className="nav-count tabular">{activeJobCount}</span>}
          </button>
          <button
            type="button"
            className={`nav-btn ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => onSelectTab('settings')}
          >
            <Settings size={15} />
            Settings
          </button>
          <button
            type="button"
            className="health-pill"
            onClick={() => onSelectTab('settings')}
            title={
              health
                ? `${health.jellyfin.message} | ${health.drive.message}`
                : 'Checking Jellyfin and Google Drive status'
            }
          >
            <span className={`status-dot ${dotClass}`} />
            <span>{healthLabel}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
