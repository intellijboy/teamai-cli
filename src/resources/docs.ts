import path from 'node:path';
import fs from 'node:fs/promises';
import fse from 'fs-extra';
import { copyRegularTree, readRegularFile } from '@teamai/shared/regular-file';
import { ResourceHandler } from './base.js';
import { installScopeName, isSelfMode, resolveBaseDir, type ResourceItem, type TeamaiConfig, type LocalConfig } from '../types.js';
import { isDraft, listDirs, pruneEmptyDirs } from '../utils/fs.js';
import { expandHome } from '@teamai/shared/home';
import { log } from '@teamai/shared/log';
import { caseFoldKey } from '../manifest-schema.js';
import { declaredDirectories } from '../namespace-resolver.js';
import { declaredDocsNamespacesForRepo, resolveDocsNamespaceScope } from '../resource-namespaces.js';
import { describeKeptEntry, describeMembersDirLeft, isLink, isTeamaiCopy, isTeamaiSkillCopy } from './delivered-copies.js';
import { blobIdOf, historicalVersions, type HistoricalVersion } from '../utils/team-history.js';
import { createGitWithBlockTimeout } from '../utils/git.js';
import { gitTracks, realFilePath, updateFileLocked, withOwnerLines } from '../git-exclude.js';
import type { DeliveryRecorder } from '../git-exclude-delivered.js';
import { listRepoFilesRecursive, pushRepoResourceItem, scanRepoResourceForPush } from './repo-resource.js';

/**
 * The single directory the team docs bundle is copied into. In project scope a
 * `~/`-prefixed `sharing.docs.localDir` is relative to the project root, not to
 * HOME. `pull` writes here and `doctor` checks here (#598).
 */
export function resolveDocsDestination(teamConfig: TeamaiConfig, localConfig: LocalConfig): string {
  const localDir = teamConfig.sharing.docs.localDir;

  if (localConfig.scope === 'project' && localConfig.projectRoot && localDir.startsWith('~/')) {
    return path.join(localConfig.projectRoot, localDir.substring(2));
  }

  const expanded = expandHome(localDir);

  return path.isAbsolute(expanded) ? expanded : path.resolve(resolveBaseDir(localConfig), expanded);
}

// ─── Docs search whitelist (#915) ─────────────────────────────
//
//  With the docs mirror at its default location, `<root>/.teamai/docs`, and
//  its files in teamai's `delivered` git exclude block, ripgrep-based search
//  (the agents' grep tools) would skip them. `<root>/.teamai/.ignore`, which
//  ripgrep reads and git does not, re-includes them from a block of teamai's:
//  `!/docs/**`, anchored, matching the files themselves since each has its own
//  exclude line, and nothing else under `.teamai/`.

const WHITELIST_OWNER = 'delivered';
const WHITELIST = ['!/docs/**'];

/** What keepDocsSearchWhitelist did, or in a dry run would do. */
export interface DocsSearchWhitelist {
  /** `docsPaths` as the `delivered` block should list them: the `.ignore` file only while it holds nothing but teamai's block. */
  paths: string[];
  file: string;
  change: 'write' | 'remove' | null;
  /** Why the file could not be read or written; it is then left as it was, and not listed. */
  failure: string | null;
}

/**
 * Keep teamai's block in `<root>/.teamai/.ignore` while the delivered git
 * exclude block lists docs of the mirror at its default location: the
 * setting is on (`enabled`), the project is not in self mode (whose
 * `.teamai/` is the team's, never excluded), and `docsPaths` (the docs
 * writer's list, absolute real paths) holds a file of `<root>/.teamai/docs`.
 * Otherwise remove the block, and the file when nothing else is in it. The
 * member's lines stay byte for byte. Returns `docsPaths` with the `.ignore`
 * file listed only while teamai's block is all it holds. `dryRun` writes nothing.
 */
export async function keepDocsSearchWhitelist(
  localConfig: LocalConfig, teamConfig: TeamaiConfig | null, enabled: boolean, docsPaths: readonly string[], options: { dryRun?: boolean } = {},
): Promise<DocsSearchWhitelist> {
  const root = localConfig.projectRoot!;
  const mirror = path.join(root, '.teamai', 'docs');
  const file = path.join(root, '.teamai', '.ignore');
  const [listed, realMirror] = await Promise.all([realFilePath(file), realFilePath(mirror)]);
  const paths = docsPaths.filter((p) => p !== listed);

  const wanted = enabled && !isSelfMode(localConfig) && teamConfig !== null
    && path.resolve(resolveDocsDestination(teamConfig, localConfig)) === mirror
    && paths.some((p) => p.startsWith(`${realMirror}${path.sep}`));

  const result: DocsSearchWhitelist = { paths, file, change: null, failure: null };

  try {
    const edit = await editDocsSearchWhitelist(file, wanted, options);
    result.change = edit.change;

    if (edit.teamaiOnly) result.paths = [...paths, listed].sort();
  } catch (e) {
    result.failure = describeWhitelistFailure(file, e instanceof Error ? e.message : String(e), 'run `teamai pull` again');
  }

  return result;
}

/**
 * Remove teamai's block from `<projectRoot>/.teamai/.ignore`, and the file when
 * nothing else is in it, for uninstall. Returns whether there was a block
 * (in a dry run, whether there is one), or the failure to say.
 */
export async function removeDocsSearchWhitelist(projectRoot: string, options: { dryRun?: boolean } = {}): Promise<{ file: string; removed: boolean; failure: string | null }> {
  const file = path.join(projectRoot, '.teamai', '.ignore');

  try {
    return { file, removed: (await editDocsSearchWhitelist(file, false, options)).change === 'remove', failure: null };
  } catch (e) {
    return { file, removed: false, failure: describeWhitelistFailure(file, e instanceof Error ? e.message : String(e), 'delete its lines from `# [teamai:delivered:start]` to `# [teamai:delivered:end]` yourself') };
  }
}

function describeWhitelistFailure(file: string, reason: string, next: string): string {
  return `Could not update teamai's docs search whitelist in ${file}: ${reason}. Fix the cause, then ${next}.`;
}

/**
 * Make `file` hold teamai's whitelist block (`wanted`) or not, member text kept;
 * a file left with nothing else is deleted. Throws when it cannot be read or written.
 */
async function editDocsSearchWhitelist(
  file: string, wanted: boolean, options: { dryRun?: boolean },
): Promise<{ change: 'write' | 'remove' | null; teamaiOnly: boolean }> {
  const lines = wanted ? WHITELIST : [];

  const content = await readRegularFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });

  if (content === null && !wanted) return { change: null, teamaiOnly: false };
  const next = withOwnerLines(content ?? '', WHITELIST_OWNER, lines);
  const after = next ?? content ?? '';
  const teamaiOnly = wanted && (withOwnerLines(after, WHITELIST_OWNER, []) ?? after).trim() === '';

  if (next === null) return { change: null, teamaiOnly };

  // A file the repository tracks is the team's: teamai leaves it as committed,
  // and so it does while git cannot say.
  if (content !== null && (await gitTracks(file, 'entry')).kind !== 'untracked') return { change: null, teamaiOnly: false };
  const change = wanted ? 'write' : 'remove';

  if (options.dryRun) return { change, teamaiOnly };

  if (after.trim() === '') await fs.rm(file, { force: true });
  else if (await updateFileLocked(file, (current) => withOwnerLines(current, WHITELIST_OWNER, lines)) === 'locked') {
    throw new Error('another teamai command held it past the wait');
  }

  return { change, teamaiOnly };
}

/** Only absence means an empty bundle; permission and I/O errors must stop pruning. */
async function readEntries(dir: string) {
  try {
    return await fse.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

/** Files in the docs mirror, including links themselves but never their targets. */
export async function listDocFiles(dir: string): Promise<string[]> {
  const files: string[] = [];

  for (const entry of await readEntries(expandHome(dir))) {
    if (entry.name.startsWith('.')) continue;

    if (entry.isDirectory()) {
      const nested = await listDocFiles(path.join(dir, entry.name));
      files.push(...nested.map(file => `${entry.name}/${file}`));
    } else {
      files.push(entry.name);
    }
  }

  return files;
}

/** Empty leaf directories that pruning would remove from the flat delivery tree. */
export async function listStaleDocDirectories(desired: Pick<DesiredDocs, 'files'>, destination: string): Promise<string[]> {
  const expectedDirs = new Set<string>();

  for (const file of desired.files) {
    const parts = file.split('/');

    for (let depth = 1; depth < parts.length; depth++) expectedDirs.add(parts.slice(0, depth).join('/'));
  }

  const walk = async (current: string, rel: string): Promise<string[]> => {
    const stale: string[] = [];

    for (const entry of await readEntries(current)) {
      if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
      const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
      const target = path.join(current, entry.name);
      const children = await readEntries(target);

      if (children.length === 0) {
        if (!expectedDirs.has(entryRel)) stale.push(`${entryRel}/`);
        continue;
      }

      const nested = await walk(target, entryRel);
      stale.push(...nested.map((dir) => `${entry.name}/${dir}`));
    }

    return stale;
  };

  return walk(destination, '');
}

/**
 * Whether the prune may delete `file`, at `rel` in the mirror (`/`-separated),
 * which the team repo no longer has (#993): only a version of the team doc once
 * at that path (a link included, by its target). Anything else is the member's:
 * an entry at a path the team history never had (no team version is no proof
 * that teamai put it there), any other entry at a removed doc's path, and any
 * entry while the history cannot be read. Read-only.
 */
export async function isPrunableDoc(file: string, rel: string, repoPath: string, namespaceDirs: readonly string[] = []): Promise<boolean> {
  const stat = await fse.lstat(file).catch(() => null);

  if (!stat) return true;
  const versions = await teamDocVersions(rel, repoPath, namespaceDirs);

  if (versions === null || versions.length === 0) return false;

  return isDocVersion(file, stat, versions, repoPath);
}

/** Team repo `docs/` paths a local mirror path may correspond to: shared/legacy direct, and namespace-prefixed. */
export function teamDocPathsFor(rel: string, namespaceDirs: readonly string[]): string[] {
  const normalized = rel.split(path.sep).join('/');
  const paths = [`docs/${normalized}`];

  for (const dir of namespaceDirs) {
    const prefixed = `docs/${dir}/${normalized}`;

    if (!paths.includes(prefixed)) paths.push(prefixed);
  }

  return paths;
}

async function teamDocVersions(rel: string, repoPath: string, namespaceDirs: readonly string[]): Promise<HistoricalVersion[] | null> {
  const versions: HistoricalVersion[] = [];
  let readable = false;

  for (const docPath of teamDocPathsFor(rel, namespaceDirs)) {
    const found = await historicalVersions(repoPath, docPath);

    if (found !== null) {
      readable = true;
      versions.push(...found);
    }
  }

  return readable ? versions : null;
}

async function isTeamaiDocCopy(local: string, rel: string, desired: Pick<DesiredDocs, 'namespaceDirs'>, repoPath: string): Promise<boolean> {
  for (const docPath of teamDocPathsFor(rel, desired.namespaceDirs)) {
    if (await isTeamaiCopy(local, { repoPath, pathspec: docPath })) return true;
  }

  return false;
}

/**
 * Whether the mirror entry at `file` (`stat`, from lstat) is one of `versions` of a team doc,
 * compared by git blob id. Anything but a file or a link is not: no team version can match it.
 * git stores a link as a blob of its target, so a link the team delivered matches by id; it is
 * never followed.
 */
async function isDocVersion(file: string, stat: fse.Stats, versions: readonly HistoricalVersion[], repoPath: string): Promise<boolean> {
  if (versions.length === 0 || (!stat.isFile() && !stat.isSymbolicLink())) return false;

  const bytes = stat.isSymbolicLink()
    ? await fs.readlink(file).then((target) => Buffer.from(target), () => null)
    : await readBytes(file);

  if (bytes === null) return false;
  const id = await blobIdOf(repoPath, bytes);
  // A link matches only a link the team had, a file only a file: the same bytes are not the same entry.
  const link = stat.isSymbolicLink();

  return versions.some((version) => version.blob === id && (version.mode === '120000') === link);
}

/**
 * Whether the docs mirror's root `dir` is itself a link (#993): the member's, pointing at a directory
 * of their own. teamai never writes through it, walks it or deletes anything behind it.
 */
export async function isLinkedDocsRoot(dir: string): Promise<boolean> {
  return (await fse.lstat(dir).catch(() => null))?.isSymbolicLink() ?? false;
}

/** The line naming a linked docs root, for the command that left it. */
export function describeLinkedDocsRoot(dir: string, command: 'pull' | 'uninstall'): string {
  return `Kept ${dir}: it is a link of yours, so ${command === 'pull' ? 'teamai delivers no docs through it' : 'uninstall left it and what it points at'}. `
    + (command === 'pull' ? 'Make sharing.docs.localDir a directory, or remove the link, then run `teamai pull`.' : 'Delete it when you no longer need it.');
}

/**
 * Remove from the docs mirror `dir` what is teamai's, for `uninstall` (#993): each file or link
 * at `<rel>` that is a version of `docs/<rel>` in the team repo's history. Anything else is the
 * member's and stays, named; hidden entries stay silently, as pull leaves them. A directory goes
 * once nothing is left in it. While the history cannot be read, nothing goes, since nothing proves
 * a doc teamai's. Returns the lines naming what stayed.
 */
async function docsNamespaceDirsForRepo(repoPath: string): Promise<string[]> {
  const declared = await declaredDocsNamespacesForRepo(repoPath).catch(() => []);
  const top = await listDirs(path.join(expandHome(repoPath), 'docs'));
  const declaredFolded = new Set(declared.map(caseFoldKey));

  return [...new Set([...declared, ...top.filter((dir) => declaredFolded.has(caseFoldKey(dir)))])];
}

export async function removeTeamDocs(dir: string, repoPath: string): Promise<string[]> {
  if (await isLinkedDocsRoot(dir)) return [describeLinkedDocsRoot(dir, 'uninstall')];
  const history = await historicalVersions(repoPath, 'docs');

  if (history === null) {
    return [`Kept ${dir}: the team repo's history cannot be read, so nothing proves a doc there teamai's, and uninstall left it.`];
  }

  const namespaceDirs = await docsNamespaceDirsForRepo(repoPath);
  const kept: string[] = [];

  const walk = async (current: string, rel: string): Promise<void> => {
    for (const entry of await readEntries(current)) {
      const target = path.join(current, entry.name);

      // teamai never delivers a hidden entry: it is the member's, and keeps the mirror (and the data home around it).
      if (entry.name.startsWith('.')) {
        kept.push(`Kept ${target}: it is a hidden file of yours, so uninstall left it.`);
        continue;
      }

      const entryRel = rel ? `${rel}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        await walk(target, entryRel);

        if ((await fse.readdir(target)).length === 0) await fse.rmdir(target);
        continue;
      }

      const candidates = new Set(teamDocPathsFor(entryRel, namespaceDirs));
      const versions = history.filter((version) => candidates.has(version.path));

      if (await isDocVersion(target, await fse.lstat(target), versions, repoPath)) await fse.unlink(target);
      else kept.push(describeMembersDirLeft(target, versions[0]?.path ?? `docs/${entryRel}`, 'uninstall'));
    }
  };

  await walk(dir, '');

  // The mirror itself goes once nothing is left in it.
  if ((await fse.lstat(dir)).isDirectory() && (await fse.readdir(dir)).length === 0) await fse.rmdir(dir);

  return kept;
}

/**
 * Remove stale visible entries without following local symlinks or removing
 * dotfiles. A file at a removed team doc's path that is no version of that doc
 * is kept and named (`isPrunableDoc`).
 */
async function pruneDocs(desired: DesiredDocs, destination: string, repoPath: string, scope: string): Promise<void> {
  const expectedFiles = new Set(desired.files);
  const expectedDirs = new Set<string>();
  const withheldLocal = new Set(desired.withheld.flatMap(({ dir, entries }) => entries.flatMap(({ file }) => [file, `${dir}/${file}`])));

  for (const file of desired.files) {
    for (const prefix of ancestorPrefixes(file)) expectedDirs.add(prefix);
  }

  const walk = async (current: string, rel: string): Promise<void> => {
    for (const entry of await readEntries(current)) {
      if (entry.name.startsWith('.')) continue;
      const target = path.join(current, entry.name);
      const entryRel = rel ? `${rel}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        if (expectedFiles.has(entryRel)) continue;
        // A directory where the team once had a doc file, holding anything that is
        // no team version, is the member's, put in place of that file: all of it stays (#993).
        const kept = await describeMembersDocDirectory(target, entryRel, repoPath, desired.namespaceDirs);

        if (kept !== null) {
          log.warn(`[${scope}] ${kept}`);
          continue;
        }

        await walk(target, entryRel);

        // A stale directory containing hidden local files, or a file kept above, must survive.
        if (!expectedDirs.has(entryRel) && (await fse.readdir(target)).length === 0) await fse.rmdir(target);
      } else {
        if (expectedFiles.has(entryRel) || withheldLocal.has(entryRel)) continue;

        if (!await isPrunableDoc(target, entryRel, repoPath, desired.namespaceDirs)) {
          const line = await describeKeptRemovedDoc(target, entryRel, repoPath, entry.isSymbolicLink(), desired.namespaceDirs);

          if (line !== null) log.warn(`[${scope}] ${line}`);
          continue;
        }

        await fse.unlink(target);
      }
    }
  };

  await walk(destination, '');
}

/**
 * Pull's line for an entry it keeps at `docs/<rel>`, a path the team repo no longer has,
 * because it is no team version of that doc (#993). A link at a path the team never had is
 * named as the member's; a file there is null: it stays without a word, like a personal rule.
 */
export async function describeKeptRemovedDoc(target: string, rel: string, repoPath: string, link: boolean, namespaceDirs: readonly string[] = []): Promise<string | null> {
  const versions = await teamDocVersions(rel, repoPath, namespaceDirs);
  const neverTeams = (versions ?? []).length === 0;

  if (neverTeams && !link) return null;

  const teamPath = versions?.find((version) => version.path)?.path ?? `docs/${rel}`;

  return neverTeams
    ? `Kept ${target}: it is a link of yours, and the team does not have docs/${rel}. Delete it when you no longer need it.`
    : `Kept ${target}: the team removed ${teamPath}, but this copy matches no team version of it. Delete it when you no longer need it.`;
}

/**
 * Pull's line for the mirror's directory `dir` at `rel`, a path the team repo no longer has,
 * when it is one the member put where the team history had a doc file: pull keeps it whole.
 * Null otherwise.
 */
export async function describeMembersDocDirectory(dir: string, rel: string, repoPath: string, namespaceDirs: readonly string[] = []): Promise<string | null> {
  if (!await isMembersDocDirectory(dir, rel, repoPath, namespaceDirs)) return null;

  return `Kept ${dir}: the team removed docs/${rel}, but this is a directory of yours in its place. Delete it when you no longer need it.`;
}

/**
 * Whether the mirror's directory `dir`, at `rel`, is one the member put where the team
 * history had a doc file, holding anything that is no team version (#993): pull keeps it whole.
 */
async function isMembersDocDirectory(dir: string, rel: string, repoPath: string, namespaceDirs: readonly string[] = []): Promise<boolean> {
  if (!await wasTeamDocFile(repoPath, rel, namespaceDirs)) return false;

  for (const docPath of teamDocPathsFor(rel, namespaceDirs)) {
    if (await isTeamaiSkillCopy(dir, { repoPath, pathspec: docPath })) return false;
  }

  return true;
}

/**
 * Whether the prune deletes the mirror's `file` at `rel`, a path the team repo no longer has:
 * not inside a directory pull keeps whole, and `isPrunableDoc`. For doctor, which lists
 * files rather than walking directories as the prune does. Read-only.
 */
export async function isPrunedDoc(file: string, rel: string, repoPath: string, namespaceDirs: readonly string[] = []): Promise<boolean> {
  const parts = rel.split('/');
  const root = file.slice(0, file.length - rel.length);

  for (let depth = 1; depth < parts.length; depth++) {
    const dirRel = parts.slice(0, depth).join('/');

    if (await isMembersDocDirectory(path.join(root, dirRel), dirRel, repoPath, namespaceDirs)) return false;
  }

  return isPrunableDoc(file, rel, repoPath, namespaceDirs);
}

/** Whether the team history ever had a file at one of the team docs paths of `rel`, not only under it. */
async function wasTeamDocFile(repoPath: string, rel: string, namespaceDirs: readonly string[] = []): Promise<boolean> {
  for (const pathspec of teamDocPathsFor(rel, namespaceDirs)) {
    const versions = await historicalVersions(repoPath, pathspec);

    if ((versions ?? []).some((version) => version.path === pathspec || version.path.endsWith(`/${pathspec}`))) return true;
  }

  return false;
}

/**
 * Whether the docs directory `localDocsDir` is the team repo's own `docs/`, as
 * in self mode: nothing is mirrored there, and nothing is delivered.
 */
export async function isTeamDocsDirectory(localDocsDir: string, repoPath: string): Promise<boolean> {
  const real = (dir: string) => fse.realpath(dir).catch(() => path.resolve(dir));

  return await real(localDocsDir) === path.join(await real(repoPath), 'docs');
}

function containsPath(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);

  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

/** Team docs entries to write, minus those the member blocks or that sit beneath a blocked path. */
export function entriesToWrite(desired: DesiredDocs, members: readonly string[]): DesiredDocEntry[] {
  return desired.entries.filter((entry) => !members.some((rel) => entry.file === rel || entry.file.startsWith(`${rel}/`)));
}

interface DocWriteConflict {
  readonly rel: string;
  readonly target: string;
  readonly entries: readonly DesiredDocEntry[];
}

function ancestorPrefixes(rel: string): string[] {
  const parts = rel.split('/');
  const prefixes: string[] = [];

  for (let depth = 1; depth < parts.length; depth++) prefixes.push(parts.slice(0, depth).join('/'));

  return prefixes;
}

/**
 * Find replacements without traversing destination links or touching either
 * tree. A conflict at an ancestor directory or file replaces that whole path by
 * staging the source entries beneath it and renaming it into place.
 */
async function findDocConflicts(desired: DesiredDocs, destination: string, entries: readonly DesiredDocEntry[]): Promise<DocWriteConflict[]> {
  const conflictTargets = new Map<string, string>();

  for (const entry of entries) {
    const sourcePath = path.join(desired.sourceDir, ...entry.source.split('/'));
    const source = await fse.lstat(sourcePath).catch(() => null);

    if (!source) continue;
    let conflictRel: string | undefined;

    for (const prefix of ancestorPrefixes(entry.file)) {
      const local = await fse.lstat(path.join(destination, ...prefix.split('/'))).catch(() => null);

      if (local && (local.isSymbolicLink() || !local.isDirectory())) {
        conflictRel = prefix;
        break;
      }
    }

    if (conflictRel === undefined) {
      const target = path.join(destination, ...entry.file.split('/'));
      const local = await fse.lstat(target).catch(() => null);

      if (local) {
        if (local.isDirectory()) {
          if ((await readEntries(target)).some((child) => child.name.startsWith('.'))) {
            throw new Error(`Cannot replace ${target}: it contains hidden local entries. Move them before retrying.`);
          }

          conflictRel = entry.file;
        } else if (local.isSymbolicLink() || source.isSymbolicLink() || local.isFile() !== source.isFile()) {
          conflictRel = entry.file;
        }
      }
    }

    if (conflictRel !== undefined) conflictTargets.set(conflictRel, path.join(destination, ...conflictRel.split('/')));
  }

  const minimal = [...conflictTargets.keys()].filter((rel) => !ancestorPrefixes(rel).some((prefix) => conflictTargets.has(prefix)));

  return minimal.map((rel) => ({
    rel,
    target: conflictTargets.get(rel)!,
    entries: entries.filter((entry) => entry.file === rel || entry.file.startsWith(`${rel}/`)),
  }));
}

/** Copy flattened `entries` over `destination`, replacing conflicts through a staging directory with rollback. */
async function copyDocs(desired: DesiredDocs, destination: string, entries: readonly DesiredDocEntry[]): Promise<void> {
  const conflicts = await findDocConflicts(desired, destination, entries);
  const conflictPaths = conflicts.map((conflict) => conflict.rel);
  const staging = conflicts.length ? await fse.mkdtemp(path.join(destination, '.teamai-docs-')) : undefined;
  const moved: Array<{ target: string; backup: string }> = [];
  const sourceOf = (entry: DesiredDocEntry): string => path.join(desired.sourceDir, ...entry.source.split('/'));

  const copyEntry = async (entry: DesiredDocEntry, root: string): Promise<void> => {
    const targetPath = path.join(root, ...entry.file.split('/'));

    await fse.ensureDir(path.dirname(targetPath));
    await copyRegularTree(sourceOf(entry), targetPath);
  };

  try {
    for (const [index, conflict] of conflicts.entries()) {
      const newRoot = path.join(staging!, `new-${index}`);

      if (conflict.entries.length === 1 && conflict.entries[0]?.file === conflict.rel) {
        await copyRegularTree(sourceOf(conflict.entries[0]!), newRoot);
      } else {
        await fse.ensureDir(newRoot);

        for (const entry of conflict.entries) {
          const nested = entry.file.slice(conflict.rel.length).replace(/^\//, '');

          await copyEntry(nested === '' ? entry : { ...entry, file: nested }, newRoot);
        }
      }
    }

    for (const entry of entries) {
      if (conflictPaths.some((rel) => entry.file === rel || entry.file.startsWith(`${rel}/`))) continue;
      await copyEntry(entry, destination);
    }

    // Copying has finished before any rename: no copy worker can write into
    // a conflicting path while it is being replaced or restored.
    for (const [index, conflict] of conflicts.entries()) {
      const backup = path.join(staging!, `old-${index}`);
      const existing = await fse.lstat(conflict.target).catch(() => null);

      if (existing) {
        await fse.rename(conflict.target, backup);
        moved.push({ target: conflict.target, backup });
      }

      await fse.ensureDir(path.dirname(conflict.target));
      await fse.rename(path.join(staging!, `new-${index}`), conflict.target);
    }
  } catch (error) {
    for (const { target, backup } of moved.toReversed()) {
      // oxlint-disable-next-line teamai/remove-delivered -- a docs target put back from its backup; the delivery record never names docs
      await fse.remove(target);
      await fse.rename(backup, target);
    }

    // If restoration itself fails, leave the backup directory for recovery.
    // oxlint-disable-next-line teamai/remove-delivered -- docs' own staging directory, which the record never names
    if (staging) await fse.remove(staging);
    throw error;
  }

  // oxlint-disable-next-line teamai/remove-delivered -- docs' own staging directory, which the record never names
  if (staging) await fse.remove(staging);
}

/** One delivered document: its team repo path and its flattened local mirror path. */
export interface DesiredDocEntry {
  /** Team repo `docs/`-relative path, `/`-separated, such as `dev/knowledge/a.md`. */
  readonly source: string;
  /** Local mirror path relative to `sharing.docs.localDir`, namespace directory stripped (`knowledge/a.md`). */
  readonly file: string;
  /** The declared docs namespace directory stripped from `source`, when any. */
  readonly namespace?: string;
}

/** One withheld document of an inactive namespace, with its flat mirror path if it were active. */
export interface WithheldDocEntry {
  readonly source: string;
  readonly file: string;
}

export interface WithheldDocs {
  /** The inactive declared docs namespace directory. */
  readonly dir: string;
  /** Its files relative to `dir`. */
  readonly files: readonly string[];
  /** Each source path and the flat path it takes when active. */
  readonly entries: readonly WithheldDocEntry[];
}

/** What pull delivers from the team repo's `docs/`, and what it withholds (#707). */
export interface DesiredDocs {
  /** The team repo's `docs/`. */
  readonly sourceDir: string;
  /** Delivered local mirror files, relative and `/`-separated, sorted. */
  readonly files: readonly string[];
  /** Delivered documents with their team source paths. */
  readonly entries: readonly DesiredDocEntry[];
  /** Each declared `docs/<dir>/` not active here, with its files. */
  readonly withheld: readonly WithheldDocs[];
  /** Declared docs namespace names and the top-level directories they own under `docs/`. */
  readonly namespaceDirs: readonly string[];
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function addDocCandidate(candidates: Map<string, DesiredDocEntry[]>, entry: DesiredDocEntry): void {
  const list = candidates.get(entry.file);

  if (list) list.push(entry);
  else candidates.set(entry.file, [entry]);
}

/**
 * The docs this member receives, flattened: an active declared namespace
 * directory is stripped (`docs/dev/knowledge/a.md` → `knowledge/a.md`), while
 * undeclared directories and root files keep their relative path. An active
 * namespace document replaces a shared root document at the same flat path;
 * two active namespaces providing one flat path conflict. Legacy (no
 * role/project filter) delivers every declared namespace and applies the same
 * rules.
 */
export async function resolveDesiredDocs(localConfig: LocalConfig): Promise<DesiredDocs> {
  const sourceDir = path.join(expandHome(localConfig.repo.localPath), 'docs');
  const scope = await resolveDocsNamespaceScope(localConfig);
  const dirs = await listDirs(sourceDir);
  const namespaceDirs = dirs.filter((dir) => scope.declared.some((declared) => caseFoldKey(declared) === caseFoldKey(dir)));
  const activeDirs = declaredDirectories(scope.active, namespaceDirs);
  const namespaceSet = new Set(namespaceDirs);
  const candidates = new Map<string, DesiredDocEntry[]>();
  const withheld = new Map<string, { files: string[]; entries: WithheldDocEntry[] }>();

  for (const dir of namespaceDirs) {
    if (!activeDirs.has(dir)) withheld.set(dir, { files: [], entries: [] });
  }

  for (const source of (await listDocFiles(sourceDir)).filter((doc) => !isDraft(doc))) {
    const slash = source.indexOf('/');
    const first = slash === -1 ? undefined : source.slice(0, slash);

    if (first !== undefined && namespaceSet.has(first)) {
      const file = source.slice(slash + 1);

      if (activeDirs.has(first)) {
        addDocCandidate(candidates, { source, file, namespace: first });
      } else {
        const bucket = withheld.get(first)!;

        bucket.files.push(file);
        bucket.entries.push({ source, file });
      }
    } else {
      addDocCandidate(candidates, { source, file: source });
    }
  }

  const entries = [...candidates.entries()].flatMap(([file, list]): DesiredDocEntry[] => {
    const namespaced = list.filter((entry) => entry.namespace !== undefined).sort((a, b) => compareStrings(a.source, b.source));

    if (namespaced.length > 1) {
      throw new Error(`Docs "${file}" would be delivered from both docs/${namespaced[0]!.source} and docs/${namespaced[1]!.source}; rename one of them in the team repo.`);
    }

    if (namespaced.length === 1) return [namespaced[0]!];

    return list.filter((entry) => entry.namespace === undefined).slice(0, 1);
  }).sort((a, b) => compareStrings(a.file, b.file));

  return {
    sourceDir,
    files: entries.map((entry) => entry.file),
    entries,
    withheld: [...withheld].map(([dir, bucket]) => ({ dir, files: bucket.files, entries: bucket.entries })),
    namespaceDirs: [...new Set([...namespaceDirs, ...scope.declared])].sort(),
  };
}

/**
 * `resolveDesiredDocs` for a caller that holds no pull context (recall,
 * contribute, doctor, push): the same namespaces pull resolves. Throws when
 * the scope's manifests cannot be read, as pull stops the scope then.
 */
export async function resolveDocsForDirectory(localConfig: LocalConfig): Promise<DesiredDocs> {
  return resolveDesiredDocs(localConfig);
}

/**
 * The paths of `desired` the mirror at `localDocsDir` must not write over,
 * because they are the member's (#993), relative and `/`-separated. The mirror
 * keeps no delivery record, so an entry there is teamai's only when the team
 * history holds it: a file at a team doc's path, a file where the team now has
 * a directory, or a directory where the team now has a file (every file in it).
 * A link is teamai's only when the team has the same link there now; it is
 * never followed. Anything else is the member's own: pull neither writes over
 * nor moves it, and names the entry. Read-only.
 */
export async function membersDocs(desired: DesiredDocs, localDocsDir: string, repoPath: string): Promise<string[]> {
  const members = new Set<string>();

  for (const entry of desired.entries) {
    const parts = entry.file.split('/');
    const teamPrefix = entry.namespace === undefined ? '' : `${entry.namespace}/`;
    // A file of the member's where the team now has a directory holds back every doc under it.
    let blocked = false;

    for (let depth = 1; depth < parts.length && !blocked; depth++) {
      const rel = parts.slice(0, depth).join('/');
      const localRel = path.join(localDocsDir, ...rel.split('/'));
      const stat = await fse.lstat(localRel).catch(() => null);

      if (!stat?.isFile() && !stat?.isSymbolicLink()) continue;
      blocked = true;
      const teamRel = `${teamPrefix}${rel}`;

      if (stat.isSymbolicLink()) {
        if (!await sameLink(localRel, path.join(desired.sourceDir, ...teamRel.split('/')))) members.add(rel);
      } else if (!await isTeamaiDocCopy(localRel, teamRel, desired, repoPath)) {
        members.add(rel);
      }
    }

    if (blocked) continue;
    const local = path.join(localDocsDir, ...entry.file.split('/'));
    const stat = await fse.lstat(local).catch(() => null);
    const sourceFile = path.join(desired.sourceDir, ...entry.source.split('/'));

    if (stat?.isSymbolicLink()) {
      if (!await sameLink(local, sourceFile)) members.add(entry.file);
      continue;
    }

    if (stat?.isDirectory()) {
      if (!await isTeamaiSkillCopy(local, { repoPath, pathspec: `docs/${entry.source}` })) members.add(entry.file);
      continue;
    }

    if (!stat?.isFile()) continue;
    const current = await readBytes(local);
    // Equal bytes prove a copy only of a team file: a team link's target bytes do not make a file teamai's.
    const source = (await fse.lstat(sourceFile).catch(() => null))?.isFile() ? await readBytes(sourceFile) : null;

    if (current === null || (source !== null && current.equals(source))) continue;

    if (!await isTeamaiDocCopy(local, entry.file, desired, repoPath)) members.add(entry.file);
  }

  return [...members];
}

/**
 * The files of `desired` the mirror writes: every one but those at a path `members`
 * names (membersDocs) or beneath one, since a kept entry of the member's holds back
 * every doc under it. Relative, `/`-separated.
 */
export function deliveredDocFiles(desired: DesiredDocs, members: readonly string[]): string[] {
  return desired.files.filter((file) => !members.some((rel) => file === rel || file.startsWith(`${rel}/`)));
}

/** Whether `local` and `team` are both links to the same target. Never follows either. */
async function sameLink(local: string, team: string): Promise<boolean> {
  const [mine, theirs] = await Promise.all([fs.readlink(local).catch(() => null), fs.readlink(team).catch(() => null)]);

  return mine !== null && mine === theirs;
}

/** Whether `rel` under `root`, or a directory on the way to it, is a link (never followed). */
async function passesThroughLink(root: string, rel: string): Promise<boolean> {
  let current = root;

  for (const part of rel.split(/[\\/]/)) {
    current = path.join(current, part);

    if (await isLink(current)) return true;
  }

  return false;
}

/** The file's bytes, or null when it is not a file this process can read. */
async function readBytes(filePath: string): Promise<Buffer | null> {
  try {
    return await readRegularFile(filePath);
  } catch {
    return null;
  }
}

/** Remove empty directories above `file`, stopping before `root` or a non-empty directory. */
async function pruneEmptyParents(root: string, file: string): Promise<void> {
  let current = path.dirname(file);

  while (current !== root && current.startsWith(`${root}${path.sep}`)) {
    if ((await fse.readdir(current).catch(() => [])).length > 0) break;
    await fse.rmdir(current).catch(() => undefined);
    current = path.dirname(current);
  }
}

/**
 * Remove the local copies of the docs `desired` withholds, the way a
 * deactivated namespace's skills and agents go: only a copy byte-equal to the
 * team file, now or in an earlier commit, is deleted. An older version is what
 * the mirror delivered before the team edited it, not a member edit. An edited
 * one is kept and named, so nothing a member wrote over a team doc is lost. A
 * local file the team repo does not have is the mirror's to prune, as anywhere
 * else in the destination.
 */
async function withdrawInactiveNamespaces(desired: DesiredDocs, localDocsDir: string, localConfig: LocalConfig): Promise<void> {
  const desiredFiles = new Set(desired.files);

  for (const { dir, entries } of desired.withheld) {
    const kept: string[] = [];

    for (const entry of entries) {
      const localPaths = [entry.file, `${dir}/${entry.file}`];

      for (const localRel of localPaths) {
        if (localRel === entry.file && desiredFiles.has(entry.file)) continue;

        // A link of the member's at the doc or on the way to it: never read through or deleted in (#993).
        if (await passesThroughLink(localDocsDir, localRel)) continue;
        const deployed = path.join(localDocsDir, ...localRel.split('/'));
        const current = await readBytes(deployed);

        if (current === null) continue;
        // The type is part of the proof (#993): a file is teamai's only as a team file, today's or one from
        // the history, never as the target of a team link.
        const sourceFile = path.join(desired.sourceDir, ...entry.source.split('/'));
        const source = (await fse.lstat(sourceFile).catch(() => null))?.isFile() ? await readBytes(sourceFile) : null;

        const unchanged = (source !== null && current.equals(source))
          || await isTeamaiDocCopy(deployed, localRel, desired, localConfig.repo.localPath);

        if (!unchanged) {
          kept.push(localRel);
          continue;
        }

        await fs.rm(deployed, { force: true });
        await pruneEmptyParents(localDocsDir, deployed);
        log.debug(`[${installScopeName(localConfig.scope)}] Removed ${localRel} of inactive docs namespace "${dir}"`);
      }
    }

    await pruneEmptyDirs(path.join(localDocsDir, dir));

    if (kept.length > 0) {
      log.warn(
        `[${installScopeName(localConfig.scope)}] Kept ${kept.length} doc(s) of docs namespace "${dir}", which is not active here: `
        + `they differ from the team copy (${kept.join(', ')} in ${localDocsDir}). Back them up, then delete them manually.`,
      );
    }
  }
}

export class DocsHandler extends ResourceHandler {
  readonly type = 'docs' as const;

  /**
   * The team's `docs/` in the clone, plus the member's edits to those docs in
   * the docs mirror (`sharing.docs.localDir`), so `status` and `push` see an
   * edit where the member reads it (#1851). Only a doc the team already has is
   * an edit of ours: the user-scope mirror is machine-wide and can hold other
   * teams' docs, and a new doc is authored in the team repo. A mirror file that
   * is a version of `docs/<rel>` in the team history is a copy, not an edit, so
   * a stale copy never proposes to overwrite the team's newer file. An edit of
   * `docs/<rel>` in the clone itself wins over the mirror's copy, since both
   * name the same team file.
   */
  async scanLocalForPush(teamConfig: TeamaiConfig, localConfig: LocalConfig): Promise<ResourceItem[]> {
    const items = await scanRepoResourceForPush('docs', 'docs', teamConfig, localConfig);

    // A config built without the schema defaults names no mirror; nothing says
    // where the member reads docs, so only the clone is scanned.
    if (!teamConfig.sharing?.docs?.localDir) return items;

    const mirror = resolveDocsDestination(teamConfig, localConfig);
    const repoDocs = path.join(localConfig.repo.localPath, 'docs');

    // Self mode's `.teamai/docs` is the team's own tree, scanned above.
    if (isSelfMode(localConfig) || path.resolve(mirror) === path.resolve(repoDocs)) return items;

    if (await isLinkedDocsRoot(mirror)) {
      log.debug(`[${installScopeName(localConfig.scope)}] Not reading ${mirror} for push: it is a link of yours`);

      return items;
    }

    const seen = new Set(items.map((item) => item.relativePath));
    const repoPath = localConfig.repo.localPath;
    const desired = await resolveDesiredDocs(localConfig);
    const mapped = new Map(desired.entries.map((entry) => [entry.file, `docs/${entry.source}`]));
    // The mirror is machine-wide in user scope, so it also holds docs of other
    // teams. Only a doc this team has is an edit of ours; a new doc is authored
    // in the team repo, not swept from whatever the member's mirror holds.

    const tracked = new Set(
      (await createGitWithBlockTimeout(repoPath).raw(['--literal-pathspecs', 'ls-files', '-z', '--', 'docs']))
        .split('\0')
        .filter(Boolean),
    );

    for (const rel of await listRepoFilesRecursive(mirror)) {
      const relativePath = mapped.get(rel) ?? `docs/${rel}`;

      if (seen.has(relativePath) || !tracked.has(relativePath)) continue;

      const localFile = path.join(mirror, ...rel.split('/'));

      if (await isTeamaiCopy(localFile, { repoPath, pathspec: relativePath })) continue;

      seen.add(relativePath);
      items.push({ name: rel, type: 'docs', sourcePath: localFile, relativePath, status: 'modified' });
    }

    return items;
  }

  async scanTeamForPull(_teamConfig: TeamaiConfig, localConfig: LocalConfig): Promise<ResourceItem[]> {
    const docsDir = path.join(localConfig.repo.localPath, 'docs');

    // Nested documents are synced as part of the same bundle.
    if (await this.countDocFiles(docsDir) === 0) return [];

    return [{
      name: 'docs',
      type: 'docs',
      sourcePath: docsDir,
      relativePath: 'docs/',
    }];
  }

  async countDocFiles(sourcePath: string): Promise<number> {
    return (await listDocFiles(sourcePath)).length;
  }

  async pushItem(item: ResourceItem, _teamConfig: TeamaiConfig, localConfig: LocalConfig): Promise<void> {
    await pushRepoResourceItem(item, localConfig);
  }

  /**
   * Mirror the docs this directory receives into the dedicated local
   * directory. `pull` resolves the set once and calls `pullDocs`.
   */
  async pullItem(_item: ResourceItem, teamConfig: TeamaiConfig, localConfig: LocalConfig): Promise<void> {
    await this.pullDocs(await resolveDocsForDirectory(localConfig), teamConfig, localConfig);
  }

  /**
   * Mirror `desired` into the dedicated local directory: copy the delivered
   * files, except those that are the member's own (`membersDocs`, named
   * here), remove every visible local entry the team repo does not have, then
   * withdraw the unchanged copies of a namespace not active here (#707).
   * Reports each file it delivered to `recorder` (#915), never a kept entry
   * of the member's or a doc beneath one. Returns how many entries of the
   * member's it kept.
   */
  async pullDocs(desired: DesiredDocs, teamConfig: TeamaiConfig, localConfig: LocalConfig, recorder?: DeliveryRecorder): Promise<number> {
    const localDocsDir = resolveDocsDestination(teamConfig, localConfig);
    const src = desired.sourceDir;
    // Validate the source before touching the destination, including an empty bundle.
    const sourceEntries = await readEntries(src);

    // A root that is a link is the member's: nothing is copied, pruned or withdrawn through it (#993).
    // It holds the docs back, as a file of the member's does, so the next pull tries again.
    if (await isLinkedDocsRoot(localDocsDir)) {
      log.warn(`[${installScopeName(localConfig.scope)}] ${describeLinkedDocsRoot(localDocsDir, 'pull')}`);

      return 1;
    }

    await fse.ensureDir(localDocsDir);
    const destination = await fse.realpath(localDocsDir);
    const repo = await fse.realpath(localConfig.repo.localPath);
    const base = await fse.realpath(resolveBaseDir(localConfig));

    // Withdrawing in the team's own docs would delete the team's own files.
    if (await isTeamDocsDirectory(destination, repo)) return 0;

    if (containsPath(destination, base) || containsPath(destination, repo) || containsPath(repo, destination)) {
      throw new Error('Docs pruning requires a dedicated localDir that does not overlap the team repo or contain the home or project root.');
    }

    const members = await membersDocs(desired, localDocsDir, localConfig.repo.localPath);

    for (const file of members) {
      const teamPath = desired.entries.find((entry) => entry.file === file)?.source;

      log.warn(`[${installScopeName(localConfig.scope)}] ${await describeKeptEntry(path.join(localDocsDir, file), teamPath ? `docs/${teamPath}` : `docs/${file}`)}`);
    }

    const writes = entriesToWrite(desired, members);

    if (sourceEntries.length > 0 && writes.length > 0) {
      await copyDocs(desired, localDocsDir, writes);
    }

    // Copy first: a failed copy must not trigger deletion of the previous bundle.
    await pruneDocs(desired, localDocsDir, localConfig.repo.localPath, installScopeName(localConfig.scope));
    await withdrawInactiveNamespaces(desired, localDocsDir, localConfig);

    for (const file of deliveredDocFiles(desired, members)) recorder?.report('docs', path.join(destination, file));
    log.debug(`Synced docs → ${localDocsDir}`);

    return members.length;
  }

  async removeItem(_name: string, _teamConfig: TeamaiConfig, _localConfig: LocalConfig): Promise<string[]> {
    log.warn('Removing docs is not supported via remove command. Delete from team repo directly.');

    return [];
  }
}
