// SPACED elemental release status scale.

export const SPACED_STATUS = Object.freeze({
  H: Object.freeze({ code: 'H', badge: '[ H ]', label: 'PROTOTYPE', description: 'Initial working prototype' }),
  He: Object.freeze({ code: 'He', badge: '[ He ]', label: 'ALPHA', description: 'Lightweight testable build' }),
  Li: Object.freeze({ code: 'Li', badge: '[ Li ]', label: 'BETA', description: 'Feature-complete testing build' }),
  Be: Object.freeze({ code: 'Be', badge: '[ Be ]', label: 'RC', description: 'Release candidate' }),
  B: Object.freeze({ code: 'B', badge: '[ B ]', label: 'STABLE', description: 'Public stable release' }),
  C: Object.freeze({ code: 'C', badge: '[ C ]', label: 'CORE', description: 'Core cross-platform release' }),
});

export function getStatusMeta(code = 'H') {
  return SPACED_STATUS[code] || SPACED_STATUS.H;
}
