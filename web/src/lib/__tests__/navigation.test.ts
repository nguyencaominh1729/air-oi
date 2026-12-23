import { describe, expect, it } from 'vitest';
import {
  filterQuickJumpCommands,
  modeToHash,
  parseModeFromHash,
  QUICK_JUMP_COMMANDS,
  shouldIgnoreModeShortcut,
} from '../navigation';

describe('hash mode synchronization', () => {
  it('maps #stage (case-insensitive) to stage and all other hashes to lab', () => {
    expect(parseModeFromHash('#stage')).toBe('stage');
    expect(parseModeFromHash('#STAGE')).toBe('stage');
    expect(parseModeFromHash('#lab')).toBe('lab');
    expect(parseModeFromHash('')).toBe('lab');
    expect(parseModeFromHash('#unknown')).toBe('lab');
  });

  it('converts modes back to canonical hash values', () => {
    expect(modeToHash('lab')).toBe('#lab');
    expect(modeToHash('stage')).toBe('#stage');
  });
});

describe('shouldIgnoreModeShortcut', () => {
  it('blocks shortcuts when focused inside editable controls', () => {
    expect(shouldIgnoreModeShortcut({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreModeShortcut({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreModeShortcut({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      shouldIgnoreModeShortcut({
        tagName: 'DIV',
        isContentEditable: true,
      } as unknown as EventTarget),
    ).toBe(true);
  });

  it('allows shortcuts on non-editable targets', () => {
    expect(shouldIgnoreModeShortcut({ tagName: 'BODY', isContentEditable: false } as unknown as EventTarget)).toBe(false);
    expect(shouldIgnoreModeShortcut(null)).toBe(false);
  });
});

describe('QUICK_JUMP_COMMANDS', () => {
  it('contains all 7 required quick-jump commands mapped to the expected modes', () => {
    const labels = QUICK_JUMP_COMMANDS.map((cmd) => cmd.label);
    expect(labels).toEqual([
      'Hà Nội ô nhiễm nền',
      'Hải Phòng 19/05/2023',
      'TP.HCM NO2',
      'Chuẩn WHO 2021',
      'Random Forest R2=0.84',
      '3D Storytelling',
      'Air Ninja (Chém bụi mịn)',
    ]);

    expect(
      QUICK_JUMP_COMMANDS.filter((cmd) => cmd.mode === 'lab'),
    ).toHaveLength(5);
    expect(
      QUICK_JUMP_COMMANDS.filter((cmd) => cmd.mode === 'stage'),
    ).toHaveLength(2);

    const matched = filterQuickJumpCommands('air ninja');
    expect(matched).toHaveLength(1);
    expect(matched[0].id).toBe('air-ninja');
    expect(filterQuickJumpCommands('chem bui')[0]?.id).toBe('air-ninja');
  });
});
