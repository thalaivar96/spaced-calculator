// SPACED elemental release status scale (Periodic Table badges).

export const SPACED_STATUS = Object.freeze({
  H: Object.freeze({ atomicNumber: 1, code: 'H', badge: '[ H ]', label: 'PROTOTYPE', description: 'Early AI build' }),
  He: Object.freeze({ atomicNumber: 2, code: 'He', badge: '[ He ]', label: 'ALPHA', description: 'Lightweight testable build' }),
  Li: Object.freeze({ atomicNumber: 3, code: 'Li', badge: '[ Li ]', label: 'BETA', description: 'Actively changing' }),
  Be: Object.freeze({ atomicNumber: 4, code: 'Be', badge: '[ Be ]', label: 'RC', description: 'Release candidate / hardening' }),
  B: Object.freeze({ atomicNumber: 5, code: 'B', badge: '[ B ]', label: 'STABLE', description: 'Reviewed for daily use' }),
  C: Object.freeze({ atomicNumber: 6, code: 'C', badge: '[ C ]', label: 'CORE', description: 'Essential daily driver' }),
  Ne: Object.freeze({ atomicNumber: 10, code: 'Ne', badge: '[ Ne ]', label: 'ARCHIVED', description: 'Frozen complete' }),
});

export function getStatusMeta(code = 'H') {
  return SPACED_STATUS[code] || SPACED_STATUS.H;
}
