import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { log } from '@teamai/shared/log';
import { DocsHandler, isPrunedDoc, removeTeamDocs, resolveDesiredDocs, resolveDocsDestination } from '../resources/docs.js';
import { buildDocsCheck } from '../doctor-delivery.js';
import { deliveredIndexSources } from '../resources/desired.js';
import { LocalConfigSchema, TeamaiConfigSchema, type LocalConfig, type TeamaiConfig } from '../types.js';

const ROLES = [
  'version: 1',
  'roles:',
  '  - id: dev-role',
  '    resources:',
  '      knowledge: []',
  '      skills: []',
  '      agents: []',
  '      docs: [dev]',
  '  - id: life-role',
  '    resources:',
  '      knowledge: []',
  '      skills: []',
  '      agents: []',
  '      docs: [life]',
  '',
].join('\n');

let tmp: string;
let teamRepo: string;
let projectRoot: string;
let teamConfig: TeamaiConfig;
let projectConfig: LocalConfig;
let warn: ReturnType<typeof vi.spyOn>;

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=tester@example.com', ...args], { cwd, stdio: 'ignore' });
}

async function writeTeamFile(rel: string, content: string): Promise<void> {
  const file = path.join(teamRepo, ...rel.split('/'));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

async function commitTeam(): Promise<void> {
  git(teamRepo, 'add', '.');
  git(teamRepo, 'commit', '--quiet', '-m', 'update');
}

function configFor(fields: Partial<LocalConfig> = {}): LocalConfig {
  return LocalConfigSchema.parse({
    repo: { localPath: teamRepo, remote: 'acme/team' },
    username: 'tester',
    scope: 'project',
    projectRoot,
    primaryRole: 'dev-role',
    ...fields,
  });
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'teamai-docs-'));
  teamRepo = path.join(tmp, 'team-repo');
  projectRoot = path.join(tmp, 'project');
  await fs.mkdir(projectRoot, { recursive: true });
  await writeTeamFile('manifest/roles.yaml', ROLES);
  await writeTeamFile('docs/README.md', '# docs\n');
  await writeTeamFile('docs/guide/intro.md', '# intro\n');
  await writeTeamFile('docs/api/ref.md', '# ref\n');
  await writeTeamFile('docs/dev/knowledge/a.md', 'team a\n');
  await writeTeamFile('docs/life/journal/b.md', 'life b\n');
  git(teamRepo, 'init', '--quiet', '-b', 'main');
  await commitTeam();
  teamConfig = TeamaiConfigSchema.parse({ team: 'acme', repo: 'acme/team' });
  projectConfig = configFor();
  warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  warn.mockRestore();
  await fs.rm(tmp, { recursive: true, force: true });
});

async function exists(file: string): Promise<boolean> {
  return await fs.stat(file).then(() => true, () => false);
}

async function mirrorPath(): Promise<string> {
  return resolveDocsDestination(teamConfig, projectConfig);
}

describe('docs namespace resolution', () => {
  it('flattens an active declared namespace and keeps shared and undeclared paths', async () => {
    const desired = await resolveDesiredDocs(projectConfig);

    expect(desired.entries.map((entry) => [entry.file, entry.source])).toEqual([
      ['README.md', 'README.md'],
      ['api/ref.md', 'api/ref.md'],
      ['guide/intro.md', 'guide/intro.md'],
      ['knowledge/a.md', 'dev/knowledge/a.md'],
    ]);
    expect(desired.withheld).toEqual([{
      dir: 'life',
      files: ['journal/b.md'],
      entries: [{ source: 'life/journal/b.md', file: 'journal/b.md' }],
    }]);
  });

  it('lets an active namespace document replace the shared root document at the same flat path', async () => {
    await writeTeamFile('docs/guide/over.md', 'root\n');
    await writeTeamFile('docs/dev/guide/over.md', 'dev\n');
    await commitTeam();

    const desired = await resolveDesiredDocs(projectConfig);
    const entry = desired.entries.find((one) => one.file === 'guide/over.md');

    expect(entry?.source).toBe('dev/guide/over.md');
  });

  it('rejects two active namespaces delivering the same flat path', async () => {
    await writeTeamFile('docs/life/knowledge/a.md', 'life a\n');
    await commitTeam();
    const twoRoles = configFor({ additionalRoles: ['life-role'] });

    await expect(resolveDesiredDocs(twoRoles)).rejects.toThrow(/docs\/dev\/knowledge\/a\.md.*docs\/life\/knowledge\/a\.md/);
  });

  it('flattens declared namespaces in legacy mode as well', async () => {
    const legacy = configFor({ primaryRole: undefined });
    const desired = await resolveDesiredDocs(legacy);

    expect(desired.files).toContain('knowledge/a.md');
    expect(desired.files).toContain('journal/b.md');
    expect(desired.withheld).toEqual([]);
  });

  it('matches a case-folded namespace directory', async () => {
    await writeTeamFile('docs/Frontend/page.md', 'page\n');
    await writeTeamFile('manifest/roles.yaml', ROLES.replace('docs: [dev]', 'docs: [dev, Frontend]'));
    await commitTeam();
    const desired = await resolveDesiredDocs(projectConfig);

    expect(desired.files).toContain('page.md');
  });
});

describe('docs mirror delivery', () => {
  it('copies flattened files and removes an old namespace-prefixed layout', async () => {
    const mirror = await mirrorPath();
    const oldPath = path.join(mirror, 'dev', 'knowledge', 'a.md');
    await fs.mkdir(path.dirname(oldPath), { recursive: true });
    await fs.writeFile(oldPath, 'team a\n');
    const desired = await resolveDesiredDocs(projectConfig);

    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);

    expect(await fs.readFile(path.join(mirror, 'knowledge', 'a.md'), 'utf8')).toBe('team a\n');
    expect(await fs.readFile(path.join(mirror, 'guide', 'intro.md'), 'utf8')).toBe('# intro\n');
    expect(await exists(oldPath)).toBe(false);
  });

  it('keeps a member-owned file at a flattened target and warns', async () => {
    const mirror = await mirrorPath();
    const target = path.join(mirror, 'knowledge', 'a.md');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'my own a\n');
    const desired = await resolveDesiredDocs(projectConfig);

    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);

    expect(await fs.readFile(target, 'utf8')).toBe('my own a\n');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('docs/dev/knowledge/a.md'));
  });

  it('withdraws an unchanged copy of an inactive namespace and keeps an edited one', async () => {
    const mirror = await mirrorPath();
    const target = path.join(mirror, 'knowledge', 'a.md');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'team a\n');
    const lifeOnly = configFor({ primaryRole: 'life-role' });
    const desired = await resolveDesiredDocs(lifeOnly);

    await new DocsHandler().pullDocs(desired, teamConfig, lifeOnly);
    expect(await exists(target)).toBe(false);

    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'edited a\n');
    warn.mockClear();
    await new DocsHandler().pullDocs(desired, teamConfig, lifeOnly);

    expect(await fs.readFile(target, 'utf8')).toBe('edited a\n');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('docs namespace "dev"'));
  });

  it('prunes an old flattened document after the team removes it', async () => {
    const mirror = await mirrorPath();
    const desired = await resolveDesiredDocs(projectConfig);
    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);
    const target = path.join(mirror, 'knowledge', 'a.md');
    expect(await exists(target)).toBe(true);

    await fs.rm(path.join(teamRepo, 'docs', 'dev', 'knowledge', 'a.md'));
    await commitTeam();
    const next = await resolveDesiredDocs(projectConfig);

    await new DocsHandler().pullDocs(next, teamConfig, projectConfig);

    expect(await exists(target)).toBe(false);
    expect(await isPrunedDoc(target, 'knowledge/a.md', teamRepo, next.namespaceDirs)).toBe(true);
  });
});

describe('docs push and index mapping', () => {
  it('maps a flattened mirror edit to its original team path', async () => {
    const mirror = await mirrorPath();
    const desired = await resolveDesiredDocs(projectConfig);
    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);
    await writeTeamFile('docs/dev/knowledge/copy.md', 'copy\n');
    await commitTeam();
    const target = path.join(mirror, 'knowledge', 'a.md');
    await fs.writeFile(target, 'my edit\n');
    const copy = path.join(mirror, 'knowledge', 'copy.md');
    await fs.writeFile(copy, 'copy\n');

    const items = await new DocsHandler().scanLocalForPush(teamConfig, projectConfig);

    expect(items.map((item) => [item.relativePath, item.name])).toEqual([['docs/dev/knowledge/a.md', 'knowledge/a.md']]);
  });

  it('indexes active team source paths, not inactive namespaces', async () => {
    const sources = await deliveredIndexSources(projectConfig);

    expect(sources.docFiles).toContain('dev/knowledge/a.md');
    expect(sources.docFiles).not.toContain('life/journal/b.md');
  });

  it('uninstall removes flattened team docs and keeps member files', async () => {
    const mirror = await mirrorPath();
    const desired = await resolveDesiredDocs(projectConfig);
    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);
    const own = path.join(mirror, 'mine.md');
    await fs.writeFile(own, 'mine\n');

    const kept = await removeTeamDocs(mirror, teamRepo);

    expect(await exists(path.join(mirror, 'knowledge', 'a.md'))).toBe(false);
    expect(await exists(own)).toBe(true);
    expect(kept.some((line) => line.includes('mine.md'))).toBe(true);
  });
});

describe('docs doctor', () => {
  function doctorCtx() {
    return {
      localConfig: projectConfig,
      teamConfig,
      toolPaths: teamConfig.toolPaths,
      hookToolPaths: teamConfig.toolPaths,
      baseDir: projectRoot,
    };
  }

  it('reports a missing flattened document and passes after pull', async () => {
    const before = await buildDocsCheck(doctorCtx());
    expect(await before[0]!.check()).toBe(false);
    expect(before[0]!.fix).toContain('knowledge/a.md');

    const desired = await resolveDesiredDocs(projectConfig);
    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);
    const after = await buildDocsCheck(doctorCtx());

    expect(after).toHaveLength(1);
    expect(await after[0]!.check()).toBe(true);
    expect(after[0]!.fix).toBe('');
  });

  it('reports an old namespace-prefixed copy as stale', async () => {
    const desired = await resolveDesiredDocs(projectConfig);
    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);
    const mirror = await mirrorPath();
    const old = path.join(mirror, 'dev', 'knowledge', 'a.md');
    await fs.mkdir(path.dirname(old), { recursive: true });
    await fs.writeFile(old, 'team a\n');

    const checks = await buildDocsCheck(doctorCtx());

    expect(await checks[0]!.check()).toBe(false);
    expect(checks[0]!.fix).toContain('dev/knowledge/a.md');
  });

  it('gives the original team path for an edited flattened document', async () => {
    const desired = await resolveDesiredDocs(projectConfig);
    await new DocsHandler().pullDocs(desired, teamConfig, projectConfig);
    const mirror = await mirrorPath();
    const target = path.join(mirror, 'knowledge', 'a.md');
    await fs.writeFile(target, 'edited\n');

    const checks = await buildDocsCheck(doctorCtx());

    expect(await checks[0]!.check()).toBe(false);
    expect(checks[0]!.fix).toContain('docs/dev/knowledge/a.md');
    expect(checks[0]!.fix).toContain('--path "docs/dev/knowledge/a.md"');
  });
});
