import React from 'react';
import { ToolId } from '../engine/types';

interface IconProps {
  className?: string;
}

/**
 * Handcrafted, pure geometric studio SVG icons for every ToonSe tool.
 * Zero novelty/AI/sparkle/robotic motifs — clean 1.65px drafting strokes
 * inspired by traditional animation & illustration toolboxes.
 */
export const ToolSvgIcon: React.FC<{ toolId: ToolId; className?: string }> = ({
  toolId,
  className = 'w-[18px] h-[18px]',
}) => {
  const base = {
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };

  switch (toolId) {
    // === SELECTION & VECTOR PATHS ===
    case 'select':
      return (
        <svg {...base}>
          <path d="M4.5 2.8L15.2 10.6L10.3 11.4L12.6 16.5L10.4 17.5L8.1 12.4L4.5 15.2Z" />
        </svg>
      );
    case 'cutter':
      return (
        <svg {...base}>
          <path d="M10.2 3.2C5.8 3.2 2.8 6.1 2.8 9.2C2.8 12.1 5.6 13.9 9.5 13.9C13.8 13.9 17.2 11.4 17.2 8.4C17.2 5.4 14.3 3.2 10.2 3.2Z" />
          <circle cx="8.2" cy="14.2" r="1.4" fill="currentColor" stroke="none" />
          <path d="M8.2 15.3C8.2 16.8 9.5 17.6 11.2 17.4" />
        </svg>
      );
    case 'polyLasso':
      return (
        <svg {...base}>
          <polygon points="4,5.5 11.5,3 17,7.8 14.2,14.2 6.8,14.8" />
          <path d="M7.2 14.8L5.2 17.5" />
          <circle cx="4" cy="5.5" r="1" fill="currentColor" stroke="none" />
          <circle cx="11.5" cy="3" r="1" fill="currentColor" stroke="none" />
          <circle cx="17" cy="7.8" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'objectSelect':
      return (
        <svg {...base}>
          <path d="M3 6.5V3.5H6" />
          <path d="M14 3.5H17V6.5" />
          <path d="M17 13.5V16.5H14" />
          <path d="M6 16.5H3V13.5" />
          <circle cx="10" cy="10" r="3.1" />
        </svg>
      );
    case 'magicWand':
      // Pure color-range droplet + dashed target selection ring (zero wand/sparkle!)
      return (
        <svg {...base}>
          <path d="M10 3.2C10 3.2 6.2 7.6 6.2 10.4A3.8 3.8 0 0 0 13.8 10.4C13.8 7.6 10 3.2 10 3.2Z" />
          <circle cx="10" cy="10.4" r="7.2" strokeDasharray="2.2 2.4" strokeWidth={1.3} />
        </svg>
      );
    case 'contour':
      return (
        <svg {...base}>
          <path d="M3.5 14.5C5.2 8.2 14.8 8.2 16.5 14.5" />
          <line x1="4.5" y1="7.5" x2="15.5" y2="7.5" strokeWidth={1.2} />
          <rect x="8.2" y="5.7" width="3.6" height="3.6" fill="currentColor" stroke="none" />
          <circle cx="4.5" cy="7.5" r="1.4" />
          <circle cx="15.5" cy="7.5" r="1.4" />
        </svg>
      );
    case 'centerline':
      return (
        <svg {...base}>
          <path d="M3.5 15.5C6.5 11.5 13.5 8.5 16.5 4.5" strokeDasharray="2.5 2" />
          <path d="M3 11.5C6.5 7.5 11.5 5.5 14.5 3" strokeWidth={1.2} />
          <path d="M5.5 17C8.5 14.5 13.5 12.5 17 8.5" strokeWidth={1.2} />
        </svg>
      );
    case 'penBezier':
      return (
        <svg {...base}>
          <path d="M10 2.8L15.4 10.2L12.6 16.5H7.4L4.6 10.2L10 2.8Z" />
          <line x1="10" y1="2.8" x2="10" y2="10.2" />
          <circle cx="10" cy="10.8" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'curvePull':
      return (
        <svg {...base}>
          <path d="M3 14.5Q10 3.5 17 14.5" />
          <path d="M10 9.5V4.2" />
          <path d="M7.8 6.4L10 4.2L12.2 6.4" />
          <circle cx="3" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="17" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      );

    // === DRAW & PAINT ===
    case 'brush':
      return (
        <svg {...base}>
          <path d="M15.8 3.2L17 4.4L9.8 11.6L8.2 10L15.8 3.2Z" />
          <path d="M8.4 10.4C6.5 10.7 5.4 12.2 4.8 14.2C4.5 15.2 3.8 15.9 2.8 16.3C4.4 17.2 7 17.1 8.6 15.7C9.8 14.7 10.1 13.1 9.6 11.6" />
        </svg>
      );
    case 'pencil':
      return (
        <svg {...base}>
          <path d="M13.6 3.2L16.8 6.4L7.1 16.1L3.2 17L4.1 13.1L13.6 3.2Z" />
          <line x1="11.5" y1="5.3" x2="14.7" y2="8.5" />
        </svg>
      );
    case 'mixerBrush':
      return (
        <svg {...base}>
          <path d="M14.8 2.8L16.8 4.8L10.4 11.2L8.4 9.2L14.8 2.8Z" />
          <path d="M8.4 9.4C6.6 10 5.5 11.8 5.4 13.5C5.4 14.7 4.4 15.6 3.2 16C5 16.8 7.5 16.5 9 15C10.1 13.9 10.4 12.3 10.2 11" />
          <path d="M15.6 13.2C15.6 13.2 13.6 15.4 13.6 16.5A2 2 0 0 0 17.6 16.5C17.6 15.4 15.6 13.2 15.6 13.2Z" />
        </svg>
      );
    case 'paint':
      return (
        <svg {...base}>
          <path d="M3.5 10.5L9.8 4.2L15.2 9.6L9.4 15.4C8.8 16 7.8 16 7.2 15.4L3.5 11.7C2.9 11.1 2.9 11.1 3.5 10.5Z" />
          <line x1="6.8" y1="3.4" x2="10.2" y2="6.8" />
          <path d="M16 12C16 12 14.2 14.1 14.2 15.3A1.8 1.8 0 0 0 17.8 15.3C17.8 14.1 16 12 16 12Z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'gradientTool':
      return (
        <svg {...base}>
          <rect x="3" y="4" width="14" height="12" rx="1.5" />
          <line x1="7" y1="4.5" x2="7" y2="15.5" strokeWidth={1.3} />
          <line x1="10.5" y1="4.5" x2="10.5" y2="15.5" strokeWidth={1.2} strokeDasharray="1.8 1.4" />
          <line x1="13.8" y1="4.5" x2="13.8" y2="15.5" strokeWidth={1.1} strokeDasharray="1.2 2" />
          <rect x="3.5" y="4.5" width="3.2" height="11" fill="currentColor" opacity="0.5" stroke="none" />
        </svg>
      );
    case 'closeGap':
      return (
        <svg {...base}>
          <path d="M3 10H7" />
          <path d="M13 10H17" />
          <path d="M7.5 10H12.5" strokeDasharray="1.8 1.8" />
          <circle cx="7" cy="10" r="1.5" />
          <circle cx="13" cy="10" r="1.5" />
          <path d="M10 5.5V7.5M10 12.5V14.5" />
        </svg>
      );
    case 'eraser':
      return (
        <svg {...base}>
          <path d="M4.2 12.2L11.2 5.2C11.9 4.5 13 4.5 13.7 5.2L16.3 7.8C17 8.5 17 9.6 16.3 10.3L10.6 16H6.6L4.2 13.6C3.5 12.9 3.5 12.9 4.2 12.2Z" />
          <line x1="8.4" y1="8" x2="13.5" y2="13.1" />
          <line x1="10.6" y1="16" x2="16.8" y2="16" />
        </svg>
      );
    case 'dropper':
      return (
        <svg {...base}>
          <path d="M12.5 4.2L15.8 7.5" />
          <path d="M14.2 3.2C15.1 2.3 16.5 2.3 17.2 3.1C17.9 3.9 17.8 5.2 16.9 6.1L14.5 8.5L11.5 5.5L14.2 3.2Z" />
          <path d="M12.8 6.8L6.2 13.4L4.5 16.5L7.6 14.8L14.2 8.2" />
        </svg>
      );
    case 'text':
      return (
        <svg {...base}>
          <path d="M4.5 5.2V4H15.5V5.2" />
          <line x1="10" y1="4" x2="10" y2="16" />
          <line x1="7.5" y1="16" x2="12.5" y2="16" />
        </svg>
      );

    // === VECTOR SHAPES ===
    case 'line':
      return (
        <svg {...base}>
          <line x1="4" y1="16" x2="16" y2="4" />
          <circle cx="4" cy="16" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="16" cy="4" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'rectangle':
      return (
        <svg {...base}>
          <rect x="3.5" y="4.5" width="13" height="11" rx="1" />
        </svg>
      );
    case 'ellipse':
      return (
        <svg {...base}>
          <ellipse cx="10" cy="10" rx="7" ry="5.2" />
        </svg>
      );
    case 'polyline':
      return (
        <svg {...base}>
          <polyline points="3.5,15 7.5,6.5 12.5,13 16.5,5" />
          <circle cx="3.5" cy="15" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="7.5" cy="6.5" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="12.5" cy="13" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="16.5" cy="5" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );

    // === RIG & DEFORMERS ===
    case 'bone':
      return (
        <svg {...base}>
          <circle cx="5.2" cy="14.8" r="2.2" />
          <path d="M6.8 13.2L15.4 4.6L11.8 11.4L6.8 13.2Z" />
          <circle cx="15.4" cy="4.6" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'ikBone':
      return (
        <svg {...base}>
          <circle cx="4.2" cy="15.5" r="1.8" />
          <circle cx="10.2" cy="9.8" r="1.8" />
          <circle cx="16" cy="4.5" r="2" />
          <line x1="5.6" y1="14.1" x2="8.8" y2="11.2" />
          <line x1="11.6" y1="8.4" x2="14.4" y2="5.9" />
        </svg>
      );
    case 'curveDeform':
      return (
        <svg {...base}>
          <path d="M4 16C4 8.5 16 11.5 16 4" />
          <circle cx="4" cy="16" r="1.6" fill="currentColor" stroke="none" />
          <circle cx="16" cy="4" r="1.6" fill="currentColor" stroke="none" />
          <line x1="4" y1="16" x2="4" y2="9.5" strokeWidth={1.1} />
          <circle cx="4" cy="9.5" r="1.2" />
          <line x1="16" y1="4" x2="16" y2="10.5" strokeWidth={1.1} />
          <circle cx="16" cy="10.5" r="1.2" />
        </svg>
      );
    case 'envelopeDeform':
      return (
        <svg {...base}>
          <path d="M4.5 5.2Q10 3.2 15.5 5.2Q17 10 15.5 14.8Q10 16.8 4.5 14.8Q3 10 4.5 5.2Z" />
          <circle cx="4.5" cy="5.2" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="5.2" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="14.8" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="4.5" cy="14.8" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'meshWarp':
      return (
        <svg {...base}>
          <path d="M3.5 5.2Q10 3.6 16.5 5.2" />
          <path d="M3.5 10Q10 11.4 16.5 10" />
          <path d="M3.5 14.8Q10 16.4 16.5 14.8" />
          <path d="M4.2 4.8Q5.6 10 4.2 15.2" />
          <path d="M10 4.3V15.7" />
          <path d="M15.8 4.8Q14.4 10 15.8 15.2" />
        </svg>
      );
    case 'puppetWarp':
      return (
        <svg {...base}>
          <path d="M12.5 3.4L16.6 7.5L14.8 9.3L13.5 8.1L10.3 11.3L11.4 12.4L9.7 14.1L5.9 10.3L7.6 8.6L8.7 9.7L11.9 6.5L10.7 5.2L12.5 3.4Z" />
          <line x1="7.8" y1="12.2" x2="3.5" y2="16.5" />
        </svg>
      );
    case 'liquify':
      return (
        <svg {...base}>
          <path d="M3 7C5.5 5 7.5 9 10 7C12.5 5 14.5 9 17 7" />
          <path d="M3 11.2C5.5 9.2 7.5 13.2 10 11.2C12.5 9.2 14.5 13.2 17 11.2" />
          <path d="M3 15.4C5.5 13.4 7.5 17.4 10 15.4C12.5 13.4 14.5 17.4 17 15.4" />
        </svg>
      );
    case 'freezeMask':
      return (
        <svg {...base}>
          <path d="M10 3L16 5.6V10.4C16 14 13.2 16.4 10 17.4C6.8 16.4 4 14 4 10.4V5.6L10 3Z" />
          <line x1="10" y1="7" x2="10" y2="13" />
          <line x1="7.2" y1="10" x2="12.8" y2="10" />
        </svg>
      );

    // === TRANSFORM & RETOUCH ===
    case 'transform':
      return (
        <svg {...base}>
          <rect x="4.5" y="4.5" width="11" height="11" strokeDasharray="2.2 1.8" />
          <rect x="3" y="3" width="3" height="3" fill="currentColor" stroke="none" />
          <rect x="14" y="3" width="3" height="3" fill="currentColor" stroke="none" />
          <rect x="14" y="14" width="3" height="3" fill="currentColor" stroke="none" />
          <rect x="3" y="14" width="3" height="3" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'freeTransform':
      return (
        <svg {...base}>
          <rect x="4" y="5.5" width="12" height="10.5" />
          <circle cx="10" cy="10.7" r="1.8" />
          <line x1="10" y1="5.5" x2="10" y2="3" />
          <circle cx="10" cy="2.6" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'perspectiveWarp':
      return (
        <svg {...base}>
          <polygon points="5.2,4 14.8,4 17.2,16 2.8,16" />
          <line x1="10" y1="4" x2="10" y2="16" strokeWidth={1.2} />
          <line x1="4" y1="10" x2="16" y2="10" strokeWidth={1.2} />
        </svg>
      );
    case 'smudge':
      return (
        <svg {...base}>
          <path d="M8.5 11V4.8A1.5 1.5 0 0 1 11.5 4.8V10" />
          <path d="M11.5 8.8A1.3 1.3 0 0 1 14.1 8.8V11.2" />
          <path d="M14.1 10A1.2 1.2 0 0 1 16.5 10V13.2C16.5 15.6 14.5 17 11.8 17H9.4C7.2 17 5.5 15.4 5 13.4L4.2 10.8A1.3 1.3 0 0 1 6.5 9.8L8.5 11.8" />
        </svg>
      );
    case 'cloneStamp':
      return (
        <svg {...base}>
          <path d="M8.2 9.5C7.2 8.2 7.1 5.6 8.4 4.5C9.3 3.7 10.7 3.7 11.6 4.5C12.9 5.6 12.8 8.2 11.8 9.5" />
          <path d="M4.2 12.2H15.8V14.8H4.2Z" />
          <line x1="3.5" y1="16.8" x2="16.5" y2="16.8" />
          <path d="M8.2 9.5L7.5 12.2M11.8 9.5L12.5 12.2" />
        </svg>
      );
    case 'spotHeal':
      return (
        <svg {...base}>
          <path d="M4.2 11.8L11.8 4.2A2.6 2.6 0 0 1 15.5 7.9L7.9 15.5A2.6 2.6 0 0 1 4.2 11.8Z" />
          <line x1="7.8" y1="8.2" x2="11.8" y2="12.2" />
          <circle cx="9.8" cy="10.2" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="11.4" cy="8.6" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="8.2" cy="11.8" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'contentAwareMove':
      return (
        <svg {...base}>
          <path d="M10 3V17M3 10H17" />
          <path d="M7.6 5.2L10 2.8L12.4 5.2" />
          <path d="M7.6 14.8L10 17.2L12.4 14.8" />
          <path d="M5.2 7.6L2.8 10L5.2 12.4" />
          <path d="M14.8 7.6L17.2 10L14.8 12.4" />
        </svg>
      );
    case 'cropTool':
      return (
        <svg {...base}>
          <path d="M6.2 3V13.8H17" />
          <path d="M3 6.2H13.8V17" />
        </svg>
      );

    // === STAGE NAVIGATION ===
    case 'hand':
      return (
        <svg {...base}>
          <path d="M7 10.5V5.2A1 1 0 0 1 9 5.2V9.2" />
          <path d="M9 9V4.2A1 1 0 0 1 11 4.2V9" />
          <path d="M11 9.2V5A1 1 0 0 1 13 5V10" />
          <path d="M13 10V7A1 1 0 0 1 15 7V12.6C15 15.2 13 17 10.3 17H9.2C6.8 17 5.2 15.2 4.8 12.8L4.2 9.8A1 1 0 0 1 6.1 9.2L7 11" />
        </svg>
      );
    case 'zoom':
      return (
        <svg {...base}>
          <circle cx="9" cy="9" r="5.2" />
          <line x1="13" y1="13" x2="17" y2="17" />
          <line x1="9" y1="6.8" x2="9" y2="11.2" />
          <line x1="6.8" y1="9" x2="11.2" y2="9" />
        </svg>
      );
    case 'rotateView':
      return (
        <svg {...base}>
          <path d="M15.8 7.8A6.2 6.2 0 1 0 15.4 13.4" />
          <polyline points="16.2,3.8 16.2,8 12,8" />
        </svg>
      );

    // === ANIMSTUDIO TOOLS (Knife Slice, Pivot, MWP Warp, 360 Studio, Shapes) ===
    case 'knife':
      return (
        <svg {...base}>
          <path d="M15.5 3.2L17 4.7L8.2 13.5L5.2 14.8L6.5 11.8L15.5 3.2Z" />
          <line x1="3" y1="16.8" x2="17" y2="16.8" strokeDasharray="2.2 2" strokeWidth={1.3} />
          <line x1="11.2" y1="7.5" x2="12.7" y2="9" />
        </svg>
      );
    case 'pivot':
      return (
        <svg {...base}>
          <circle cx="10" cy="10" r="4.2" />
          <line x1="10" y1="2.5" x2="10" y2="6.2" />
          <line x1="10" y1="13.8" x2="10" y2="17.5" />
          <line x1="2.5" y1="10" x2="6.2" y2="10" />
          <line x1="13.8" y1="10" x2="17.5" y2="10" />
          <circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'mwpWarp':
      return (
        <svg {...base}>
          <rect x="3.5" y="3.5" width="13" height="13" rx="1.2" strokeDasharray="2.5 2" />
          <path d="M4 10Q10 5.5 16 10" />
          <circle cx="6.2" cy="7.5" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="13.8" cy="12.5" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'studio360':
      return (
        <svg {...base}>
          <ellipse cx="10" cy="10" rx="7" ry="3.8" />
          <path d="M14.5 5.4A6.5 6.5 0 0 0 5.5 5.4" />
          <polyline points="14.5,3.2 14.8,5.8 12.2,5.8" />
        </svg>
      );
    case 'shapeStar':
      return (
        <svg {...base}>
          <polygon points="10,2.8 12.2,7.3 17.2,8 13.6,11.5 14.5,16.5 10,14.1 5.5,16.5 6.4,11.5 2.8,8 7.8,7.3" />
        </svg>
      );
    case 'arcDeform':
      return (
        <svg {...base}>
          <path d="M3.2 14.5C5.2 6.2 9.4 5.2 10.6 9.8C11.8 14.4 15.2 13.4 16.8 5.2" />
          <circle cx="3.2" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="16.8" cy="5.2" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      );

    default:
      return (
        <svg {...base}>
          <circle cx="10" cy="10" r="6" />
        </svg>
      );
  }
};

/** Clean Edit Pencil SVG icon for renaming layers & drawings inline */
export const EditPencilIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M11.2 2.4L13.6 4.8L5.4 13L2.5 13.6L3.1 10.7L11.2 2.4Z" />
    <line x1="9.6" y1="4" x2="12" y2="6.4" />
  </svg>
);

/** Clean Sun SVG icon for Light Mode toggle */
export const ThemeSunIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.65}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <circle cx="9" cy="9" r="3.4" />
    <line x1="9" y1="2" x2="9" y2="3.6" />
    <line x1="9" y1="14.4" x2="9" y2="16" />
    <line x1="2" y1="9" x2="3.6" y2="9" />
    <line x1="14.4" y1="9" x2="16" y2="9" />
    <line x1="4.1" y1="4.1" x2="5.2" y2="5.2" />
    <line x1="12.8" y1="12.8" x2="13.9" y2="13.9" />
    <line x1="13.9" y1="4.1" x2="12.8" y2="5.2" />
    <line x1="5.2" y1="12.8" x2="4.1" y2="13.9" />
  </svg>
);

/** Clean Moon SVG icon for Dark Mode toggle */
export const ThemeMoonIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.65}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M14.5 10.9A5.9 5.9 0 0 1 7.1 3.5A6 6 0 1 0 14.5 10.9Z" />
  </svg>
);
