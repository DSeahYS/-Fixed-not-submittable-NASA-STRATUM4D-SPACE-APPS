import { Pause, Play, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

export const TIMELINE_MIN = 2002;
export const TIMELINE_LAST_OBSERVED = 2026;
export const TIMELINE_MAX = 2035;

export interface TimelineProps {
  year: number;
  onYearChange: (y: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  speed: 1 | 5 | 10;
  onCycleSpeed: () => void;
  onReset: () => void;
}

/** Five controls only: play, speed, reset, year slider, year readout. */
export default function Timeline({ year, onYearChange, isPlaying, onTogglePlay, speed, onCycleSpeed, onReset }: TimelineProps) {
  const { t } = useI18n();
  const span = TIMELINE_MAX - TIMELINE_MIN;
  const observedPct = ((TIMELINE_LAST_OBSERVED - TIMELINE_MIN) / span) * 100;
  const extrapolated = year > TIMELINE_LAST_OBSERVED;

  return (
    <div
      role="group"
      aria-label={t('timeline.label')}
      className="shrink-0 flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-2.5 px-3 sm:px-4 py-2 sm:py-2.5 bg-surface-1 border-t border-line"
    >
      <button
        type="button"
        className="btn btn-secondary w-9 px-0 shrink-0"
        aria-label={isPlaying ? t('timeline.pause') : t('timeline.play')}
        title={isPlaying ? t('timeline.pause') : t('timeline.play')}
        aria-pressed={isPlaying}
        onClick={onTogglePlay}
      >
        {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="btn btn-ghost border-line px-2 sm:px-2.5 tnum shrink-0"
        aria-label={t('timeline.speedAria', { speed })}
        onClick={onCycleSpeed}
      >
        {speed}×
      </button>
      <button
        type="button"
        className="btn btn-ghost border-line px-2 sm:px-2.5 shrink-0"
        onClick={onReset}
        title={`Back to ${TIMELINE_LAST_OBSERVED}, the last observed year`}
      >
        <RotateCcw size={14} aria-hidden="true" />
        <span className="hidden sm:inline">{t('timeline.reset')}</span>
      </button>

      <span className="hidden sm:inline text-caption text-ink-3 tnum shrink-0" aria-hidden="true">
        {TIMELINE_MIN}
      </span>
      <div className="flex-1 min-w-28 flex flex-col gap-0.5">
        <input
          type="range"
          min={TIMELINE_MIN}
          max={TIMELINE_MAX}
          step={1}
          value={year}
          onChange={(e) => onYearChange(parseInt(e.target.value, 10))}
          aria-label={t('timeline.year')}
          aria-valuetext={extrapolated ? `${year}, ${t('timeline.projected')}` : `${year}, ${t('timeline.observed')}`}
          className="w-full h-6 accent-[var(--color-accent)] cursor-pointer"
        />
        <div className="flex items-start justify-between gap-2 text-micro whitespace-nowrap text-ink-3" aria-hidden="true">
          <span style={{ width: `${observedPct}%` }} className="min-w-0 truncate border-t border-line-strong pt-0.5">
            {t('timeline.observed')}
          </span>
          <span className="shrink-0 border-t border-dashed border-warn pt-0.5 text-right text-warn">
            {t('timeline.projected')}
          </span>
        </div>
      </div>
      <span className="hidden sm:inline text-caption text-ink-3 tnum shrink-0" aria-hidden="true">
        {TIMELINE_MAX}
      </span>
      <output
        aria-live={isPlaying ? 'off' : 'polite'}
        className={`shrink-0 min-w-11 text-right text-base leading-6 font-semibold tnum ${extrapolated ? 'text-warn' : 'text-ink-1'}`}
      >
        {year}
      </output>
    </div>
  );
}
