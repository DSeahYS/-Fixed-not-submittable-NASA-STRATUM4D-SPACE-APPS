import type { ReactNode } from 'react';
import { Search, Share2, Upload } from 'lucide-react';
import MenuButton, { type MenuItem } from './MenuButton';
import { shortcutHint } from './shellUtils';
import { useI18n } from '../../i18n/I18nContext';

export type ViewMode = '3D' | '2D' | '4D';

export interface HeaderBarProps {
  viewMode: ViewMode;
  subsurfaceOpen: boolean;
  onChangeView: (v: ViewMode) => void;
  onOpenSearch: () => void;
  onOpenCsv?: () => void;
  learnItems: MenuItem[];
  toolItems: MenuItem[];
  extraRightControls?: ReactNode;
  onShare: () => void;
}

const VIEWS: { id: '3D' | '2D'; labelKey: 'header.view3D' | 'header.view2D'; titleKey: 'header.view3DTitle' | 'header.view2DTitle' }[] = [
  { id: '3D', labelKey: 'header.view3D', titleKey: 'header.view3DTitle' },
  { id: '2D', labelKey: 'header.view2D', titleKey: 'header.view2DTitle' },
];

export default function HeaderBar({
  viewMode,
  subsurfaceOpen,
  onChangeView,
  onOpenSearch,
  onOpenCsv,
  learnItems,
  toolItems,
  extraRightControls,
  onShare,
}: HeaderBarProps) {
  const { t } = useI18n();
  const hint = shortcutHint();
  const activeView: ViewMode | null = subsurfaceOpen ? null : viewMode;

  return (
    <header className="shrink-0 flex flex-wrap lg:flex-nowrap items-center gap-x-2 gap-y-1.5 sm:gap-x-3 py-2 lg:py-0 min-h-14 lg:h-14 px-3 sm:px-4 bg-surface-1 border-b border-line min-w-0">
      <h1 className="m-0 mr-1 sm:mr-2 text-base leading-6 font-semibold tracking-tight text-ink-1 whitespace-nowrap shrink-0">
        Stratum-4D
      </h1>

      <button
        type="button"
        onClick={onOpenSearch}
        className="flex items-center justify-center md:justify-start gap-2 h-9 px-2.5 shrink-0 md:shrink md:flex-[1_1_220px] max-w-[420px] md:min-w-[160px] bg-canvas border border-line rounded-md text-left text-ink-3 hover:border-line-strong cursor-pointer"
        aria-label={`${t('header.searchAria')} (${hint})`}
        aria-keyshortcuts="Control+K Meta+K"
      >
        <Search size={16} aria-hidden="true" className="shrink-0" />
        <span className="hidden md:inline flex-1 min-w-0 truncate text-body">{t('header.searchPlaceholder')}</span>
        <kbd className="hidden lg:inline shrink-0 font-sans text-caption text-ink-3 border border-line rounded px-1.5">{hint}</kbd>
      </button>

      <div className="seg shrink-0" role="group" aria-label={t('header.viewGroupAria')}>
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            className="seg-item whitespace-nowrap px-2.5 sm:px-3"
            aria-pressed={activeView === v.id}
            title={t(v.titleKey)}
            onClick={() => onChangeView(v.id)}
          >
            {t(v.labelKey)}
          </button>
        ))}
      </div>

      <div className="hidden lg:block flex-1 min-w-0" aria-hidden="true" />

      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 max-w-full">
        {onOpenCsv && (
          <button
            type="button"
            className="btn btn-secondary btn-sm lg:h-9 lg:px-3 shrink-0 whitespace-nowrap"
            onClick={onOpenCsv}
            title={t('header.importCsvTitle')}
          >
            <Upload size={15} aria-hidden="true" />
            <span className="hidden sm:inline">{t('header.importCsv')}</span>
          </button>
        )}

        <nav aria-label={t('header.navAria')} className="flex items-center gap-1.5 shrink-0">
          <MenuButton label={t('header.learn')} items={learnItems} />
          <MenuButton label={t('header.tools')} items={toolItems} />
        </nav>
        {extraRightControls}
        <button type="button" className="btn btn-secondary btn-sm lg:h-9 lg:px-3 shrink-0 whitespace-nowrap" onClick={onShare} title={t('header.shareTitle')}>
          <Share2 size={15} aria-hidden="true" />
          <span className="hidden sm:inline">{t('header.share')}</span>
        </button>
      </div>
    </header>
  );
}
