import type { League } from '@moonlander/shared';

interface LeaguePatchIconProps {
  readonly league: League;
  readonly active?: boolean;
}

export function LeaguePatchIcon({ league, active = false }: LeaguePatchIconProps) {
  return (
    <span
      className={`league-patch league-patch--${league} ${active ? 'league-patch--active' : ''}`}
      aria-hidden="true"
    >
      <svg width="26" height="26" viewBox="0 0 28 28" fill="none">
        <path
          d="M14 2.2L23.5 7.4V20.6L14 25.8L4.5 20.6V7.4L14 2.2Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M8.8 20.4C10.4 19.4 12.1 18.9 14 18.9C15.9 18.9 17.6 19.4 19.2 20.4"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
          opacity="0.65"
        />

        {league === 'cadets' && (
          <path
            d="M9.6 11.4L14 15.6L18.4 11.4"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {league === 'engineers' && (
          <>
            <path
              d="M9.6 9.3L14 13.4L18.4 9.3"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M9.6 13.7L14 17.8L18.4 13.7"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {league === 'testers' && (
          <>
            <path
              d="M9.8 7.5L14 11.2L18.2 7.5"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M9.8 11.3L14 15L18.2 11.3"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M9.8 15.1L14 18.8L18.2 15.1"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
    </span>
  );
}
