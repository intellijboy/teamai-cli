import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathExists } from './utils/fs.js';
import { log } from '@teamai/shared/log';
import type { TeamaiConfig, LocalConfig } from './types.js';
import { resolveBaseDir, isAgentExcluded, scopedToolPaths } from './types.js';
import { installOf, locate, SHARED_AGENT_SKILLS_PATH, writable } from './locate.js';
import { readsCodexSharedSkills, skillOrigin } from './resources/skills.js';
import { getUserHome } from '@teamai/shared/home';
import { PACKAGED_SKILL_DIGESTS } from './packaged-skill-digests.js';
import { BUILTIN_SKILL_NAMES, LEGACY_BUILTIN_SKILL_NAMES } from './cli-skill-names.js';
import { ownedSkillFiles, prunedWhole, removeOwnedFiles, skillsGuardBase } from './skill-owned-files.js';
import { isTeamaiCopy, skillFileOrigin } from './resources/delivered-copies.js';
import { generatedSkillAt } from './workflow/discovery/generated-marker.js';
import type { DeliveryRecorder } from './git-exclude-delivered.js';

// ─── Retired built-in skills ─────────────────────────────
//
//  The CLI no longer deploys its built-in `teamai` skill. Its packaged source
//  (skills/teamai/SKILL.md) stays for manual installation and `teamai skill
//  show`; `skill-data/` is still served on demand by `teamai skill get`.
//
//  Pull, init and recall toggle clean up copies earlier releases deployed, and
//  copies a team repo shipped under the reserved `teamai` name, by file
//  ownership: packaged or team versions go, member files stay.
//

/**
 * Every file a release ever packaged under `skills/`, by directory name: the
 * paths of PACKAGED_SKILL_DIGESTS. A path alone does not make a file ours —
 * `removeOwnedFiles` also needs its content to match a shipped version — but
 * the list is the paths a retired skill's cleanup reads.
 *
 * `teamai-wiki` (0.13.0, 0.16.x) is deliberately absent: it predates the trees
 * this migration is about, and widening a destructive set is its own change.
 */
export const PACKAGED_SKILL_FILES: ReadonlyMap<string, readonly string[]> = new Map(
  [...PACKAGED_SKILL_DIGESTS].map(([skill, files]) => [skill, [...files.keys()]]),
);

/** Built-in names no longer deployed, whose earlier copies pull, init and recall clean up. */
const RETIRED_BUILTIN_SKILL_NAMES = new Set([...BUILTIN_SKILL_NAMES, ...LEGACY_BUILTIN_SKILL_NAMES]);

/**
 * One backup root per process run. A date alone collides: two pulls on the same
 * day would have the second overwrite the first's copies.
 */
const PRUNE_RUN_ID = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;

/**
 * Where the prune parks what it removes: outside every agent directory, so no
 * agent reads it back as a skill, and under the member's own `~/.teamai`.
 *
 * The skill root is part of the path because one tool can prune the same skill
 * name from two roots — Codex reads `.codex/skills` and the shared
 * `.agents/skills` — and those two copies are different files.
 */
function skillBackupDir(baseDir: string, tool: string, skillRoot: string, skillName: string): string {
  const rootSlug = skillRoot.replace(/[\\/:]+/g, '-').replace(/^-+/, '');
  // `inheritUserScope` deploys to the user base and then the project base in one
  // process, with the same tool, root and skill name. Without the base in the
  // path the second pass collides with the first, and `existing: 'fail'` turns that
  // into files it can neither archive nor prune.
  const baseSlug = `${path.basename(baseDir) || 'root'}-${createHash('sha256').update(baseDir).digest('hex').slice(0, 8)}`;

  // Machine data, not project data: under project scope `baseDir` is the repo
  // root, where a backup per session start would show up as a dirty tree.
  return path.join(getUserHome(), '.teamai', 'removed-skills', PRUNE_RUN_ID, baseSlug, tool, rootSlug, skillName);
}

/** Where a tool keeps its skills on this machine, and where the link guard starts. */
export interface BuiltinSkillsTarget {
  skillsDir: string;
  /**
   * The scope root (home, or the project root) when the skills directory sits
   * under it, else the parent of the tool home holding it: `COPILOT_HOME`,
   * `HERMES_HOME` and OpenClaw's workspace can live anywhere, and the guard
   * must still check that root and every component below it.
   */
  guardBase: string;
}

/**
 * The skills directory `tool` received built-ins into, or null when it cannot
 * receive them. The same resolver team-skill sync uses (`locate`), so cleanup
 * looks where every other skill lands — OpenClaw's workspace, `HERMES_HOME`, a
 * home `XDG_CONFIG_HOME` moves.
 */
export async function builtinSkillsTarget(
  tool: string,
  teamConfig: Pick<TeamaiConfig, 'toolPaths'>,
  localConfig: LocalConfig,
): Promise<BuiltinSkillsTarget | null> {
  const skillsDir = writable(await locate(tool, 'skills', installOf(teamConfig, localConfig)))?.path ?? null;

  if (skillsDir === null) return null;

  return { skillsDir, guardBase: await skillsGuardBase(resolveBaseDir(localConfig), skillsDir) };
}

/**
 * Remove the skill directories earlier releases deployed, and copies a team
 * repo shipped under the reserved `teamai` name.
 *
 * Only files whose content a release packaged or a team repo version holds:
 * a member's own file beside them is never touched and keeps the directory; a
 * directory that still holds one is kept, and the member is told. Tracked
 * files stay too, named by `keepsTrackedCopy`.
 */
export async function pruneLegacyBuiltinSkills(
  tool: string,
  { skillsDir, guardBase }: BuiltinSkillsTarget,
  names: ReadonlySet<string> = LEGACY_BUILTIN_SKILL_NAMES,
  options: { repoPath?: string } = {},
): Promise<void> {
  // The shared .agents/skills directory belongs to the Codex builds alone, Codex's
  // and an instance's. Reaching it from another tool's pass would delete Codex's
  // copies while Codex is excluded or not installed, which the enabledAgents
  // whitelist rules out.
  const skillRoots = [skillsDir];

  if (readsCodexSharedSkills(tool)) skillRoots.push(path.join(guardBase, SHARED_AGENT_SKILLS_PATH));

  for (const legacyName of names) {
    const retiredCurrent = BUILTIN_SKILL_NAMES.has(legacyName);
    const label = retiredCurrent ? 'retired built-in' : 'legacy built-in';
    const retiredNote = retiredCurrent ? ' TeamAI no longer installs this skill.' : '';
    const teamOrigin = retiredCurrent && options.repoPath !== undefined ? skillOrigin(options.repoPath, legacyName) : undefined;

    const alsoOwned = teamOrigin === undefined ? undefined
      : (file: string, relative: string) => isTeamaiCopy(file, skillFileOrigin(teamOrigin, relative));

    for (const root of skillRoots) {
      const dir = path.join(root, legacyName);

      // teamai-share-learnings is now also the skill pull generates for that default workflow.
      if (!await pathExists(dir) || (await generatedSkillAt(dir)).kind === 'ours') continue;

      try {
        const backupDir = skillBackupDir(guardBase, tool, path.relative(guardBase, root), legacyName);
        const result = await removeOwnedFiles(dir, await ownedSkillFiles(legacyName), guardBase, { backupDir, alsoOwned });
        const saved = result.backedUp > 0 ? `; a copy is in ${backupDir}` : '';

        if (prunedWhole(result)) {
          log.debug(`Removed ${label} skill ${legacyName} from ${tool} (${dir})${saved}`);
        } else if (result.skippedSymlink) {
          // Never the "delete the rest yourself" sentence here: following it
          // would destroy exactly what the guard just protected.
          log.warn(`Skipped "${legacyName}" (${tool}): ${dir} is reached through a symlink, so TeamAI left it alone. Nothing was read, copied or removed.`);
        } else if (result.unbackedUp.length > 0) {
          log.warn(`Kept "${legacyName}" (${tool}): ${result.unbackedUp.length} file(s) in ${dir} could not be backed up, so they were not removed. First: ${result.unbackedUp[0].file} — ${result.unbackedUp[0].error}${retiredNote}`);
        } else if (result.notRemoved.length > 0) {
          log.warn(`Partly removed "${legacyName}" (${tool}): ${result.notRemoved.length} file(s) in ${dir} were archived but could not be deleted. First: ${result.notRemoved[0].file} — ${result.notRemoved[0].error}`);
        } else if (result.foreign > 0) {
          log.warn(`Kept "${legacyName}" (${tool}): ${dir} holds files TeamAI did not put there. The packaged files were removed${saved}; delete the rest yourself once you have saved what you need.${retiredNote}`);
        }
      } catch (e) {
        const message = `Could not finish removing "${legacyName}" (${tool}) from ${dir}: ${e instanceof Error ? e.message : String(e)}. Whatever is left there stays until the next pull, which tries again.`;
        log.warn(message);
        // A detached SessionStart pull discards its output; debug.log keeps the record.
        log.persist(message);
      }
    }
  }
}

/**
 * Clean the copies of retired built-in skills (the `teamai` skill and older
 * built-in trees) from every tool's skills directory. Nothing is deployed:
 * `skills/teamai/SKILL.md` stays packaged for manual install and on-demand
 * reads, and pull, init and recall toggle only remove what earlier releases
 * wrote there. Returns 0, kept for callers that logged the deployed count.
 */
export async function deployBuiltinSkills(
  teamConfig: TeamaiConfig,
  localConfig: LocalConfig,
  options?: {
    recorder?: DeliveryRecorder;
    dryRun?: boolean;
  },
): Promise<number> {
  const toolPaths = scopedToolPaths(teamConfig, localConfig);

  for (const [tool, toolPath] of Object.entries(toolPaths)) {
    if (!toolPath.skills) continue;

    if (isAgentExcluded(localConfig, tool)) continue;

    const target = await builtinSkillsTarget(tool, teamConfig, localConfig);

    if (!target) {
      log.debug(`Skipping built-in skill cleanup for ${tool}: tool not installed`);
      continue;
    }

    if (options?.dryRun) continue;

    await pruneLegacyBuiltinSkills(tool, target, RETIRED_BUILTIN_SKILL_NAMES, { repoPath: localConfig.repo.localPath });
  }

  if (!options?.dryRun) options?.recorder?.judgedAll('builtin');

  return 0;
}
