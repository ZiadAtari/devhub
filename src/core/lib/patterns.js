/* =============================================================================
   SHARED PROCEDURAL TEXTURE PATTERNS (Pure, zero DOM imports)
   ============================================================================= */
import { clamp, round } from './guards.js';

export const TEXTURE_PATTERNS = [
  'none',
  'speaker-grille',
  'micro-grid',
  'dot-paper',
  'brushed',
  'scanlines',
  'diagonal-hatch',
];

export function buildPatternLayer(pattern, pitch, colorCss) {
  const p = clamp(Number(pitch) || 6, 3, 64);
  const half = Math.max(1, round(p * 0.5));
  switch (pattern) {
    case 'speaker-grille':
      return {
        image: `radial-gradient(circle, ${colorCss} 1.15px, transparent 1.25px)`,
        size: `${p}px ${Math.max(4, p - 1)}px`,
        pos: '1px 1px',
      };
    case 'micro-grid':
      return {
        image: `linear-gradient(to right, ${colorCss} 1px, transparent 1px), linear-gradient(to bottom, ${colorCss} 1px, transparent 1px)`,
        size: `${p}px ${p}px`,
        pos: '0 0',
        double: true,
      };
    case 'dot-paper':
      return {
        image: `radial-gradient(circle, ${colorCss} 1px, transparent 1.1px)`,
        size: `${p}px ${p}px`,
        pos: `${half}px ${half}px`,
      };
    case 'brushed':
      return {
        image: `repeating-linear-gradient(90deg, ${colorCss} 0px, ${colorCss} 1px, transparent 1px, transparent ${Math.max(3, Math.round(p / 2))}px)`,
        size: 'auto',
        pos: '0 0',
      };
    case 'scanlines':
      return {
        image: `repeating-linear-gradient(0deg, ${colorCss} 0px, ${colorCss} 1px, transparent 1px, transparent ${p}px)`,
        size: 'auto',
        pos: '0 0',
      };
    case 'diagonal-hatch':
      return {
        image: `repeating-linear-gradient(-45deg, ${colorCss} 0px, ${colorCss} 1px, transparent 1px, transparent ${p}px)`,
        size: 'auto',
        pos: '0 0',
      };
    default:
      return null;
  }
}
