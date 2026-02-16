import { isArray, isString } from '@sindresorhus/is';
import { GlobalConfig } from '../../../config/global.ts';
import { logger } from '../../../logger/index.ts';
import {
  findLocalSiblingOrParent,
  getParentDir,
  getSiblingFileName,
  readLocalFile,
} from '../../../util/fs/index.ts';
import { newlineRegex, regEx } from '../../../util/regex.ts';

import { extractPackageJson } from '../npm/extract/common/package-file.ts';
import type { NpmPackage } from '../npm/extract/types.ts';
import type { NpmManagerData } from '../npm/types.ts';
import type { ExtractConfig, PackageFile } from '../types.ts';
import { filesMatchingWorkspaces } from './utils.ts';

function matchesFileName(fileNameWithPath: string, fileName: string): boolean {
  return (
    fileNameWithPath === fileName || fileNameWithPath.endsWith(`/${fileName}`)
  );
}

export async function processPackageFile(
  packageFile: string,
  config: ExtractConfig,
): Promise<PackageFile | null> {
  const fileContent = await readLocalFile(packageFile, 'utf8');
  if (!fileContent) {
    logger.warn({ fileName: packageFile }, 'Could not read file content');
    return null;
  }
  let packageJson: NpmPackage;
  try {
    packageJson = JSON.parse(fileContent);
  } catch (err) {
    logger.debug({ err }, 'Error parsing package.json');
    return null;
  }
  const result = extractPackageJson(packageJson, packageFile);
  if (!result) {
    logger.debug({ packageFile }, 'No dependencies found');
    return null;
  }

  let npmrc: string | undefined;
  const npmrcFileName = await findLocalSiblingOrParent(packageFile, '.npmrc');
  if (npmrcFileName) {
    let repoNpmrc = await readLocalFile(npmrcFileName, 'utf8');
    if (isString(repoNpmrc)) {
      if (isString(config.npmrc) && !config.npmrcMerge) {
        logger.debug(
          { npmrcFileName },
          'Repo .npmrc file is ignored due to config.npmrc with config.npmrcMerge=false',
        );
        npmrc = config.npmrc;
      } else {
        npmrc = config.npmrc ?? '';
        if (npmrc.length) {
          if (!npmrc.endsWith('\n')) {
            npmrc += '\n';
          }
        }
        if (repoNpmrc?.includes('package-lock')) {
          logger.debug('Stripping package-lock setting from .npmrc');
          repoNpmrc = repoNpmrc.replace(
            regEx(/(^|\n)package-lock.*?(\n|$)/g),
            '\n',
          );
        }
        if (repoNpmrc.includes('=${') && !GlobalConfig.get('exposeAllEnv')) {
          logger.debug(
            { npmrcFileName },
            'Stripping .npmrc file of lines with variables',
          );
          repoNpmrc = repoNpmrc
            .split(newlineRegex)
            .filter((line) => !line.includes('=${'))
            .join('\n');
        }
        npmrc += repoNpmrc;
      }
    }
  } else if (isString(config.npmrc)) {
    npmrc = config.npmrc;
  }

  return {
    ...result,
    packageFile,
    npmrc,
  };
}
export async function extractAllPackageFiles(
  config: ExtractConfig,
  matchedFiles: string[],
): Promise<PackageFile[]> {
  const packageFiles: PackageFile<NpmManagerData>[] = [];
  const allLockFiles = matchedFiles.filter(
    (file) =>
      matchesFileName(file, 'bun.lock') || matchesFileName(file, 'bun.lockb'),
  );
  if (allLockFiles.length === 0) {
    logger.debug('No bun lockfiles found');
    return packageFiles;
  }
  const allPackageJson = matchedFiles.filter((file) =>
    matchesFileName(file, 'package.json'),
  );
  for (const lockFile of allLockFiles) {
    const packageFile = getSiblingFileName(lockFile, 'package.json');
    const res = await processPackageFile(packageFile, config);
    if (res) {
      packageFiles.push({ ...res, lockFiles: [lockFile] });
    }
    // Check if package.json contains workspaces
    const workspaces = res?.managerData?.workspaces;

    if (!isArray(workspaces, isString)) {
      continue;
    }

    logger.debug(`Found bun workspaces in ${packageFile}`);
    const pwd = getParentDir(packageFile);
    const workspacePackageFiles = filesMatchingWorkspaces(
      pwd,
      allPackageJson,
      workspaces,
    );
    if (workspacePackageFiles.length) {
      logger.debug({ workspacePackageFiles }, 'Found bun workspace files');
      for (const workspaceFile of workspacePackageFiles) {
        const res = await processPackageFile(workspaceFile, config);
        if (res) {
          packageFiles.push({ ...res, lockFiles: [lockFile] });
        }
      }
    }
  }

  return packageFiles;
}
