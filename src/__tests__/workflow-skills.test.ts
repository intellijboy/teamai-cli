import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSkillsTarget } from '../builtin-skills.js';
import { autoDetectInit } from '../config.js';
import { createDeliveryRecorder } from '../git-exclude-delivered.js';
import { readsCodexSharedSkills, skillTargetsFor } from '../resources/skills.js';
import { shareBlock } from '../skill-content.js';
import { LocalConfigSchema, TeamaiConfigSchema, type LocalConfig, type TeamaiConfig } from '../types.js';
import { uninstall } from '../uninstall.js';
import { warnOnce } from '../utils/warn-once.js';
import { listCachedWorkflows, loadWorkflowTree, startingAlias } from '../workflow/cache.js';
import { renderWorkflowSkill } from '../workflow/discovery/render.js';
import { deployWorkflowSkills } from '../workflow/discovery/workflow-skills.js';
import type { ResolvedWorkflow, WorkflowDefinition, WorkflowSource } from '../workflow/types.js';

vi.mock('../builtin-skills.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../builtin-skills.js')>();

  return { ...actual, builtinSkillsTarget: vi.fn() };
});

vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config.js')>();

  return { ...actual, autoDetectInit: vi.fn() };
});

vi.mock('../resources/skills.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../resources/skills.js')>();

  return { ...actual, readsCodexSharedSkills: vi.fn(), skillTargetsFor: vi.fn() };
});

vi.mock('../skill-content.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../skill-content.js')>();

  return { ...actual, shareBlock: vi.fn() };
});

vi.mock('../utils/warn-once.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/warn-once.js')>();

  return { ...actual, warnOnce: vi.fn(() => true) };
});

vi.mock('../workflow/cache.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../workflow/cache.js')>();

  return {
    ...actual,
    listCachedWorkflows: vi.fn(),
    loadWorkflowTree: vi.fn(),
    startingAlias: vi.fn(),
  };
});

function cached(
  definition: Pick<WorkflowDefinition, 'name' | 'invoke'> & { description?: string; alias?: string },
  source: WorkflowSource = 'team',
): ResolvedWorkflow {
  return {
    relativePath: `workflows/${definition.name}.yaml`,
    sourceHash: `hash-${definition.name}`,
    content: '',
    validatedAt: '',
    source,
    definition: {
      schemaVersion: 'v1alpha1',
      description: `${definition.name} workflow`,
      steps: [],
      ...definition,
    },
  };
}

/** A skill pull's previous version generated for a default workflow, with a valid marker. */
function defaultGeneratedSkill(name: string): string {
  return renderWorkflowSkill({
    name,
    description: `${name} workflow`,
    invoke: 'ask',
    source: 'default',
    skill: name,
  }, 'claude');
}

let tmp: string;
let skillsDir: string;
let teamConfig: TeamaiConfig;
let localConfig: LocalConfig;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'teamai-workflow-skills-'));
  skillsDir = path.join(tmp, '.claude', 'skills');
  teamConfig = TeamaiConfigSchema.parse({ team: 'acme', repo: 'acme/team' });
  localConfig = LocalConfigSchema.parse({
    repo: { localPath: path.join(tmp, 'team-repo'), remote: 'acme/team' },
    username: 'tester',
    scope: 'project',
    projectRoot: tmp,
  });

  vi.mocked(builtinSkillsTarget).mockImplementation(async (tool) => (
    tool === 'claude' ? { skillsDir, guardBase: tmp } : null
  ));
  vi.mocked(skillTargetsFor).mockReturnValue(async ({ skillName }) => path.join(skillsDir, skillName));
  vi.mocked(readsCodexSharedSkills).mockReturnValue(false);
  vi.mocked(shareBlock).mockResolvedValue(null);
  vi.mocked(loadWorkflowTree).mockResolvedValue({
    workflows: {},
    folders: {},
    sourceHash: 'tree-hash',
  });
  vi.mocked(startingAlias).mockImplementation(async (_config, definition) => definition.alias);
  vi.mocked(listCachedWorkflows).mockResolvedValue([]);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tmp, { recursive: true, force: true });
});

async function exists(file: string): Promise<boolean> {
  return await fs.stat(file).then(() => true, () => false);
}

describe('workflow skills deployment', () => {
  it('writes no skill for teamai default workflows', async () => {
    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'teamai-share-session', invoke: 'ask' }, 'default'),
      cached({ name: 'teamai-import-from-mr', invoke: 'ask' }, 'default'),
    ]);

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await exists(path.join(skillsDir, 'teamai-share-session'))).toBe(false);
    expect(await exists(path.join(skillsDir, 'teamai-import-from-mr'))).toBe(false);
  });

  it('keeps writing the workflow-<name> skill of a team workflow without an alias', async () => {
    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'release-notes', invoke: 'allow' }),
    ]);

    await deployWorkflowSkills({ teamConfig, localConfig });

    const file = path.join(skillsDir, 'workflow-release-notes', 'SKILL.md');
    expect(await exists(file)).toBe(true);
    expect(await fs.readFile(file, 'utf8')).toContain('name: workflow-release-notes');
  });

  it('names a team workflow skill after its alias', async () => {
    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'session-change', alias: 'session-fix', invoke: 'ask' }),
    ]);

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await exists(path.join(skillsDir, 'workflow-session-fix', 'SKILL.md'))).toBe(true);
    expect(await exists(path.join(skillsDir, 'workflow-session-change'))).toBe(false);
  });

  it('generates workflow-<alias> when a team file replaces a default workflow under an alias', async () => {
    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'teamai-share-session', alias: 'wrap-up', invoke: 'ask' }),
    ]);

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await exists(path.join(skillsDir, 'workflow-wrap-up', 'SKILL.md'))).toBe(true);
    expect(await exists(path.join(skillsDir, 'teamai-share-session'))).toBe(false);
  });

  it('writes no skill when a team file replaces a default workflow without an alias', async () => {
    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'teamai-share-session', invoke: 'ask' }),
    ]);

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await exists(path.join(skillsDir, 'teamai-share-session'))).toBe(false);
  });

  it('writes no skill for a deny workflow', async () => {
    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'private-check', invoke: 'deny' }),
    ]);

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await exists(path.join(skillsDir, 'workflow-private-check'))).toBe(false);
  });

  it('prunes an unedited old teamai-* skill and drops it from the delivery record', async () => {
    const oldDir = path.join(skillsDir, 'teamai-session-to-task');
    const oldFile = path.join(oldDir, 'SKILL.md');
    await fs.mkdir(oldDir, { recursive: true });
    await fs.writeFile(oldFile, defaultGeneratedSkill('teamai-session-to-task'));

    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'teamai-session-to-task', invoke: 'ask' }, 'default'),
      cached({ name: 'release-notes', invoke: 'allow' }),
    ]);
    const recorder = createDeliveryRecorder();

    await deployWorkflowSkills({ teamConfig, localConfig, recorder });
    const merged = await recorder.merge({ 'workflow-skills': [oldFile] });

    expect(await exists(oldFile)).toBe(false);
    expect(merged['workflow-skills'] ?? []).not.toContain(oldFile);
    expect((merged['workflow-skills'] ?? []).some((file) => file.endsWith(path.join('workflow-release-notes', 'SKILL.md')))).toBe(true);
  });

  it('keeps an edited old teamai-* skill and warns', async () => {
    const oldDir = path.join(skillsDir, 'teamai-new-scorer');
    const oldFile = path.join(oldDir, 'SKILL.md');
    const edited = `${defaultGeneratedSkill('teamai-new-scorer')}\nmember edit\n`;
    await fs.mkdir(oldDir, { recursive: true });
    await fs.writeFile(oldFile, edited);

    vi.mocked(listCachedWorkflows).mockResolvedValue([
      cached({ name: 'teamai-new-scorer', invoke: 'ask' }, 'default'),
    ]);

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await fs.readFile(oldFile, 'utf8')).toBe(edited);
    expect(warnOnce).toHaveBeenCalledWith(expect.stringContaining('teamai-new-scorer'));
    expect(warnOnce).toHaveBeenCalledWith(expect.stringContaining('edited since'));
  });

  it('leaves a same-named skill without the generated marker alone', async () => {
    const ownDir = path.join(skillsDir, 'teamai-notes');
    const ownFile = path.join(ownDir, 'SKILL.md');
    await fs.mkdir(ownDir, { recursive: true });
    await fs.writeFile(ownFile, '---\nname: teamai-notes\n---\nmine\n');

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await fs.readFile(ownFile, 'utf8')).toBe('---\nname: teamai-notes\n---\nmine\n');
  });

  it('keeps an old generated skill that git tracks', async () => {
    const oldDir = path.join(skillsDir, 'teamai-promote-learning');
    const oldFile = path.join(oldDir, 'SKILL.md');
    await fs.mkdir(oldDir, { recursive: true });
    await fs.writeFile(oldFile, defaultGeneratedSkill('teamai-promote-learning'));
    execFileSync('git', ['init', '-q'], { cwd: tmp });
    execFileSync('git', ['add', path.relative(tmp, oldFile)], { cwd: tmp });

    await deployWorkflowSkills({ teamConfig, localConfig });

    expect(await exists(oldFile)).toBe(true);
    expect(warnOnce).toHaveBeenCalledWith(expect.stringContaining('this repository tracks it'));
  });
});

describe('workflow skill uninstall', () => {
  it('removes an unedited generated teamai-* skill and keeps an edited or same-named non-generated one', async () => {
    vi.stubEnv('HOME', tmp);
    vi.stubEnv('USERPROFILE', tmp);
    await fs.mkdir(path.join(tmp, 'team-repo'), { recursive: true });
    const uneditedDir = path.join(skillsDir, 'teamai-session-to-task');
    const editedDir = path.join(skillsDir, 'teamai-sessions-to-tasks');
    const ownDir = path.join(skillsDir, 'teamai-notes');
    await fs.mkdir(uneditedDir, { recursive: true });
    await fs.writeFile(path.join(uneditedDir, 'SKILL.md'), defaultGeneratedSkill('teamai-session-to-task'));
    await fs.mkdir(editedDir, { recursive: true });
    await fs.writeFile(path.join(editedDir, 'SKILL.md'), `${defaultGeneratedSkill('teamai-sessions-to-tasks')}\nmember edit\n`);
    await fs.mkdir(ownDir, { recursive: true });
    await fs.writeFile(path.join(ownDir, 'SKILL.md'), '---\nname: teamai-notes\n---\nmine\n');
    vi.mocked(autoDetectInit).mockResolvedValue({
      localConfig: { ...localConfig, dataHome: path.join(tmp, 'data-home') },
      teamConfig,
    } as Awaited<ReturnType<typeof autoDetectInit>>);

    await uninstall({ force: true, agent: 'claude' });

    expect(await exists(uneditedDir)).toBe(false);
    expect(await exists(path.join(editedDir, 'SKILL.md'))).toBe(true);
    expect(await exists(path.join(ownDir, 'SKILL.md'))).toBe(true);
  });
});
