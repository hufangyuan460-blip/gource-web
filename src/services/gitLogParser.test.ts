import { describe, expect, it } from 'vitest';
import { GIT_LOG_EXPORT_COMMAND, parseLocalRepoText } from './gitLogParser';

const SAMPLE_LOG = [
  '===COMMIT===a1b2c3d|2026-01-02T10:00:00+08:00|Ada|feat: add parser',
  'A\tsrc/parser.ts',
  'M\tREADME.md',
  '',
  '===COMMIT===e4f5a6b|2026-01-03T09:30:00+08:00|Bob|fix: rename | keep pipe',
  'R100\tsrc/old.ts\tsrc/new.ts',
  'C100\tsrc/a.ts\tsrc/b.ts',
  'D\tsrc/dead.ts',
].join('\n');

describe('parseLocalRepoText (git log)', () => {
  it('exports a usable command hint', () => {
    expect(GIT_LOG_EXPORT_COMMAND).toContain('===COMMIT===');
  });

  it('parses commits, authors and file statuses', () => {
    const ds = parseLocalRepoText(SAMPLE_LOG, 'local/demo.log');

    expect(ds.schemaVersion).toBe(1);
    expect(ds.repo.fullName).toBe('local/demo');
    expect(ds.commits).toHaveLength(2);

    const [first, second] = ds.commits;
    expect(first.sha).toBe('a1b2c3d');
    expect(first.message).toBe('feat: add parser');
    expect(first.files).toEqual([
      { path: 'src/parser.ts', action: 'A' },
      { path: 'README.md', action: 'M' },
    ]);

    // Rename becomes delete + add, copy becomes a single add, plain delete stays delete.
    expect(second.files).toEqual([
      { path: 'src/old.ts', action: 'D' },
      { path: 'src/new.ts', action: 'A' },
      { path: 'src/b.ts', action: 'A' },
      { path: 'src/dead.ts', action: 'D' },
    ]);

    expect(Object.keys(ds.authors)).toEqual(['ada', 'bob']);
    expect(ds.authors.ada.name).toBe('Ada');
    expect(ds.authors.ada.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('keeps pipes inside commit messages', () => {
    const ds = parseLocalRepoText(SAMPLE_LOG);
    expect(ds.commits[1].message).toBe('fix: rename | keep pipe');
  });

  it('sorts commits by timestamp ascending', () => {
    const ds = parseLocalRepoText(SAMPLE_LOG);
    expect(ds.commits.map((c) => c.timestamp)).toEqual(
      [...ds.commits.map((c) => c.timestamp)].sort((a, b) => a - b)
    );
  });

  it('drops commits that have no file changes', () => {
    const log = [
      '===COMMIT===1111111|2026-01-01T00:00:00Z|Ada|empty commit',
      '===COMMIT===2222222|2026-01-02T00:00:00Z|Ada|real commit',
      'A\tsrc/index.ts',
    ].join('\n');
    const ds = parseLocalRepoText(log);
    expect(ds.commits).toHaveLength(1);
    expect(ds.commits[0].sha).toBe('2222222');
  });

  it('caps file changes at 60 per commit', () => {
    const lines = ['===COMMIT===aaaaaaa|2026-01-01T00:00:00Z|Ada|bulk'];
    for (let i = 0; i < 80; i += 1) lines.push(`A\tsrc/file-${i}.ts`);
    const ds = parseLocalRepoText(lines.join('\n'));
    expect(ds.commits[0].files).toHaveLength(60);
  });

  it('throws on empty input and on logs with no commits', () => {
    expect(() => parseLocalRepoText('   ')).toThrow();
    expect(() => parseLocalRepoText('just some random text')).toThrow();
  });

  it('passes through a RepoDataset JSON snapshot untouched', () => {
    const snapshot = {
      schemaVersion: 1,
      repo: { owner: 'o', name: 'n', fullName: 'o/n', description: 'd', defaultBranch: 'main', url: '' },
      generatedAt: '2026-01-01T00:00:00Z',
      authors: {},
      commits: [],
      milestones: [],
    };
    const ds = parseLocalRepoText(JSON.stringify(snapshot));
    expect(ds.repo.fullName).toBe('o/n');
  });

  it('derives release and code-burst milestones', () => {
    const lines: string[] = [];
    lines.push('===COMMIT===1111111|2026-01-01T00:00:00Z|Ada|release: v1.2.0');
    for (let i = 0; i < 2; i += 1) lines.push(`A\tsrc/a-${i}.ts`);
    lines.push('===COMMIT===2222222|2026-01-02T00:00:00Z|Ada|bulk import');
    for (let i = 0; i < 7; i += 1) lines.push(`A\tsrc/b-${i}.ts`);

    const ds = parseLocalRepoText(lines.join('\n'));
    const kinds = ds.milestones.map((m) => m.kind);
    expect(kinds).toContain('release');
    expect(kinds).toContain('burst');
    expect(ds.milestones.map((m) => m.timestamp)).toEqual(
      [...ds.milestones.map((m) => m.timestamp)].sort((a, b) => a - b)
    );
  });
});
