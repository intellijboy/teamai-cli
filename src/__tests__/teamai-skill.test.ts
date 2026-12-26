import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { log } from '@teamai/shared/log';
import { readRegularFile } from '@teamai/shared/regular-file';
import { deployBuiltinSkills, pruneLegacyBuiltinSkills } from '../builtin-skills.js';
import { autoDetectInit } from '../config.js';
import { createDeliveryRecorder } from '../git-exclude-delivered.js';
import { resolveDesiredSkills } from '../resources/desired.js';
import { readTeamSkills } from '../resources/skills.js';
import { packagedSkillRoots } from '../skill-content.js';
import { LocalConfigSchema, TeamaiConfigSchema, type LocalConfig, type TeamaiConfig } from '../types.js';
import { uninstall } from '../uninstall.js';

vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config.js')>();

  return { ...actual, autoDetectInit: vi.fn() };
});

const TEAM_TEAMAI_SKILL = ['---', 'name: teamai', 'description: team teamai skill', '---', 'Team copy.', ''].join('\n');
const TEAMAI_NAMES = new Set(['teamai', 'teamai-share-learnings', 'team-wiki-codebase']);

let builtinTeamaiSkill: string;
let tmp: string;
let teamRepo: string;
let teamConfig: TeamaiConfig;
let localConfig: LocalConfig;
let projectRoot: string;
let warn: ReturnType<typeof vi.spyOn>;

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=tester@example.com', ...args], { cwd, stdio: 'ignore' });
}

async function seedTeamRepo(root: string): Promise<void> {
  await fs.mkdir(path.join(root, 'skills', 'common', 'teamai'), { recursive: true });
  await fs.mkdir(path.join(root, 'skills', 'common', 'other'), { recursive: true });
  await fs.writeFile(path.join(root, 'skills', 'common', 'teamai', 'SKILL.md'), TEAM_TEAMAI_SKILL);
  await fs.writeFile(path.join(root, 'skills', 'common', 'teamai', 'CONTRIBUTORS'), 'alice\n');
  await fs.writeFile(path.join(root, 'skills', 'common', 'other', 'SKILL.md'), ['---', 'name: other', 'description: other', '---', ''].join('\n'));
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'init');
}

beforeEach(async () => {
  builtinTeamaiSkill = await readRegularFile(path.join(packagedSkillRoots().deployRoot, 'teamai', 'SKILL.md'), 'utf8');
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'teamai-skill-'));
  projectRoot = path.join(tmp, 'project');
  teamRepo = path.join(tmp, 'team-repo');
  await fs.mkdir(path.join(projectRoot, '.claude', 'skills'), { recursive: true });
  await seedTeamRepo(teamRepo);
  teamConfig = TeamaiConfigSchema.parse({ team: 'acme', repo: 'acme/team' });
  localConfig = LocalConfigSchema.parse({
    repo: { localPath: teamRepo, remote: 'acme/team' },
    username: 'tester',
    scope: 'project',
    projectRoot,
    enabledAgents: ['claude'],
  });
  vi.stubEnv('HOME', tmp);
  vi.stubEnv('USERPROFILE', tmp);
  vi.stubEnv('TMP', path.join(tmp, 'tmp'));
  vi.stubEnv('TEMP', path.join(tmp, 'tmp'));
  vi.stubEnv('TMPDIR', path.join(tmp, 'tmp'));
  await fs.mkdir(path.join(tmp, 'tmp'), { recursive: true });
  warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  warn.mockRestore();
  await fs.rm(tmp, { recursive: true, force: true });
});

async function exists(file: string): Promise<boolean> {
  return await fs.stat(file).then(() => true, () => false);
}

describe('retired teamai skill cleanup', () => {
  it('removes packaged and team-owned files while keeping member files', async () => {
    const dir = path.join(projectRoot, '.claude', 'skills', 'teamai');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'SKILL.md'), builtinTeamaiSkill);
    await fs.writeFile(path.join(dir, 'CONTRIBUTORS'), 'alice\n');
    await fs.writeFile(path.join(dir, 'notes.txt'), 'mine\n');

    await pruneLegacyBuiltinSkills('claude', { skillsDir: path.join(projectRoot, '.claude', 'skills'), guardBase: projectRoot }, TEAMAI_NAMES, { repoPath: teamRepo });

    expect(await exists(path.join(dir, 'SKILL.md'))).toBe(false);
    expect(await exists(path.join(dir, 'CONTRIBUTORS'))).toBe(false);
    expect(await fs.readFile(path.join(dir, 'notes.txt'), 'utf8')).toBe('mine\n');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no longer installs this skill'));
  });

  it('removes an unedited teamai skill directory and stays idempotent', async () => {
    const dir = path.join(projectRoot, '.claude', 'skills', 'teamai');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'SKILL.md'), builtinTeamaiSkill);
    const target = { skillsDir: path.join(projectRoot, '.claude', 'skills'), guardBase: projectRoot };

    await pruneLegacyBuiltinSkills('claude', target, TEAMAI_NAMES, { repoPath: teamRepo });
    expect(await exists(dir)).toBe(false);

    warn.mockClear();
    await pruneLegacyBuiltinSkills('claude', target, TEAMAI_NAMES, { repoPath: teamRepo });
    expect(await exists(dir)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps an edited teamai skill file and warns', async () => {
    const dir = path.join(projectRoot, '.claude', 'skills', 'teamai');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'SKILL.md'), `${builtinTeamaiSkill}\nmember edit\n`);

    await pruneLegacyBuiltinSkills('claude', { skillsDir: path.join(projectRoot, '.claude', 'skills'), guardBase: projectRoot }, TEAMAI_NAMES, { repoPath: teamRepo });

    expect(await fs.readFile(path.join(dir, 'SKILL.md'), 'utf8')).toContain('member edit');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Kept "teamai"'));
  });

  it('keeps a tracked teamai skill file', async () => {
    const dir = path.join(projectRoot, '.claude', 'skills', 'teamai');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'SKILL.md'), builtinTeamaiSkill);
    git(projectRoot, 'init', '--quiet', '-b', 'main');
    git(projectRoot, 'add', path.relative(projectRoot, path.join(dir, 'SKILL.md')));

    await pruneLegacyBuiltinSkills('claude', { skillsDir: path.join(projectRoot, '.claude', 'skills'), guardBase: projectRoot }, TEAMAI_NAMES, { repoPath: teamRepo });

    expect(await exists(path.join(dir, 'SKILL.md'))).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('this repository tracks it'));
  });

  it('cleans the shared Codex skills copy', async () => {
    const codexDir = path.join(projectRoot, '.codex', 'skills');
    const sharedDir = path.join(projectRoot, '.agents', 'skills');
    await fs.mkdir(path.join(sharedDir, 'teamai'), { recursive: true });
    await fs.mkdir(codexDir, { recursive: true });
    await fs.writeFile(path.join(sharedDir, 'teamai', 'SKILL.md'), builtinTeamaiSkill);

    await pruneLegacyBuiltinSkills('codex', { skillsDir: codexDir, guardBase: projectRoot }, TEAMAI_NAMES, { repoPath: teamRepo });

    expect(await exists(path.join(sharedDir, 'teamai'))).toBe(false);
  });
});

describe('teamai skill deployment stop', () => {
  it('does not write teamai and removes old copies through the recorder', async () => {
    const skillsDir = path.join(projectRoot, '.claude', 'skills');
    const oldDir = path.join(skillsDir, 'teamai');
    const oldFile = path.join(oldDir, 'SKILL.md');
    await fs.mkdir(oldDir, { recursive: true });
    await fs.writeFile(oldFile, builtinTeamaiSkill);
    const recorder = createDeliveryRecorder();

    await deployBuiltinSkills(teamConfig, localConfig, { recorder });

    expect(await exists(oldDir)).toBe(false);
    const merged = await recorder.merge({ builtin: [oldFile] });
    expect(merged.builtin ?? []).not.toContain(oldFile);
  });

  it('writes no teamai skill into a fresh project', async () => {
    await deployBuiltinSkills(teamConfig, localConfig);

    expect(await exists(path.join(projectRoot, '.claude', 'skills', 'teamai'))).toBe(false);
  });
});

describe('reserved teamai team skill', () => {
  it('ignores teamai in root and namespaces without reporting it as a non-skill', async () => {
    await fs.mkdir(path.join(teamRepo, 'skills', 'teamai'), { recursive: true });
    await fs.writeFile(path.join(teamRepo, 'skills', 'teamai', 'SKILL.md'), builtinTeamaiSkill);

    const read = await readTeamSkills(teamRepo);

    expect(read.skills.map((skill) => skill.name)).not.toContain('teamai');
    expect(read.skills.map((skill) => skill.name)).toContain('other');
    expect(read.notSkills).toEqual([]);
    expect(read.diagnostics).toEqual([]);
  });

  it('keeps the team skill directory listing consistent', async () => {
    const read = await readTeamSkills(teamRepo);

    expect(read.skills.map((skill) => `${skill.namespace ?? ''}/${skill.name}`)).toEqual(['common/other']);
  });

  it('excludes teamai from the desired skills', async () => {
    const desired = await resolveDesiredSkills(teamConfig, { ...localConfig, dataHome: path.join(tmp, 'data-home') }, null);

    expect(desired.kind).toBe('resolved');
    if (desired.kind === 'resolved') {
      expect(desired.items.map((item) => item.name)).toEqual(['other']);
      expect(desired.teamItems.map((item) => item.name)).toEqual(['other']);
    }
  });
});

describe('teamai skill uninstall', () => {
  function mockConfig(): void {
    vi.mocked(autoDetectInit).mockResolvedValue({
      localConfig: { ...localConfig, dataHome: path.join(tmp, 'data-home') },
      teamConfig,
    } as Awaited<ReturnType<typeof autoDetectInit>>);
  }

  it('removes an unedited teamai skill directory', async () => {
    const dir = path.join(projectRoot, '.claude', 'skills', 'teamai');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'SKILL.md'), builtinTeamaiSkill);
    await fs.writeFile(path.join(dir, 'CONTRIBUTORS'), 'alice\n');
    mockConfig();

    await uninstall({ force: true, agent: 'claude' });

    expect(await exists(dir)).toBe(false);
  });

  it('removes teamai-owned files but keeps member files with a warning', async () => {
    const dir = path.join(projectRoot, '.claude', 'skills', 'teamai');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'SKILL.md'), builtinTeamaiSkill);
    await fs.writeFile(path.join(dir, 'CONTRIBUTORS'), 'alice\n');
    await fs.writeFile(path.join(dir, 'notes.txt'), 'mine\n');
    mockConfig();

    await uninstall({ force: true, agent: 'claude' });

    expect(await exists(path.join(dir, 'SKILL.md'))).toBe(false);
    expect(await exists(path.join(dir, 'CONTRIBUTORS'))).toBe(false);
    expect(await fs.readFile(path.join(dir, 'notes.txt'), 'utf8')).toBe('mine\n');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Kept'));
  });
});

describe('teamai skill on-demand content', () => {
  it('still resolves the packaged teamai skill for show/get', async () => {
    const { resolveServableSkill } = await import('../skill-content.js');

    for (const name of ['teamai', 'core']) {
      const resolved = await resolveServableSkill(name, undefined, { kind: 'none' });

      expect(resolved.kind).toBe('found');
      if (resolved.kind === 'found') expect(resolved.skill.name).toBe(name);
    }
  });

  it('keeps teamai a CLI-owned name', async () => {
    const { isCliOwnedSkillName } = await import('../cli-skill-names.js');

    expect(isCliOwnedSkillName('teamai')).toBe(true);
  });
});
