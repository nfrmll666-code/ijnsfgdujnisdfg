import React from 'react';

interface AmbientBackgroundProps {
  liteMode: boolean;
}

export const AmbientBackground: React.FC<AmbientBackgroundProps> = ({ liteMode }) => {
  if (liteMode) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none"
    >
      {/* Primary British Racing Green radial gradient plane (GPU transform only) */}
      <div
        className="animate-jag-drift-a absolute -top-[22%] -left-[18%] w-[85vw] h-[85vw] max-w-[780px] max-h-[780px] rounded-full opacity-55 dark:opacity-35"
        style={{
          background:
            'radial-gradient(circle at 40% 40%, rgba(11, 79, 58, 0.24) 0%, rgba(11, 79, 58, 0.06) 45%, transparent 72%)',
        }}
      />

      {/* Secondary warm champagne brass radial plane */}
      <div
        className="animate-jag-drift-b absolute top-[38%] -right-[22%] w-[78vw] h-[78vw] max-w-[680px] max-h-[680px] rounded-full opacity-45 dark:opacity-25"
        style={{
          background:
            'radial-gradient(circle at 55% 45%, rgba(200, 169, 106, 0.20) 0%, rgba(154, 123, 62, 0.05) 48%, transparent 74%)',
        }}
      />

      {/* Subtle Jaguar grille geometric diamond mesh SVG pattern */}
      <svg
        className="absolute inset-0 w-full h-full opacity-[0.032] dark:opacity-[0.045] text-[#0B4F3A] dark:text-[#C8A96A]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="jag-grille-mesh" width="44" height="44" patternUnits="userSpaceOnUse">
            <path
              d="M22 2 L42 22 L22 42 L2 22 Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.75"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#jag-grille-mesh)" />
      </svg>
    </div>
  );
};
