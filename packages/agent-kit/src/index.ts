import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function getAgentKitRoot(): string {
  return PACKAGE_ROOT;
}

export function getAgentKitPaths() {
  return {
    root: PACKAGE_ROOT,
    skillMd: path.join(PACKAGE_ROOT, 'SKILL.md'),
    agentsMd: path.join(PACKAGE_ROOT, 'AGENTS.md'),
    schemasDir: path.join(PACKAGE_ROOT, 'schemas'),
    promptsDir: path.join(PACKAGE_ROOT, 'prompts')
  };
}

/** Copy portable SKILL.md, AGENTS.md, schemas/, and prompts/ into a target repo directory. */
export async function copyAgentKitTo(destDir: string): Promise<string[]> {
  const target = path.resolve(destDir);
  await mkdir(target, { recursive: true });
  const paths = getAgentKitPaths();
  const copied: string[] = [];

  for (const [src, name] of [
    [paths.skillMd, 'SKILL.md'],
    [paths.agentsMd, 'AGENTS.md'],
    [paths.schemasDir, 'schemas'],
    [paths.promptsDir, 'prompts']
  ] as const) {
    const out = path.join(target, name);
    await cp(src, out, { recursive: true, force: true });
    copied.push(out);
  }
  return copied;
}
