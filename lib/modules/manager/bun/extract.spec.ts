import { fs } from '~test/util.ts';
import { logger } from '../../../logger/index.ts';
import { extractAllPackageFiles } from './extract.ts';

vi.mock('../../../util/fs/index.ts');

describe('modules/manager/bun/extract', () => {
  describe('extractAllPackageFiles()', () => {
    it('ignores non-bun files', async () => {
      expect(await extractAllPackageFiles({}, ['package.json'])).toEqual([]);
    });

    describe('when using the .lockb lockfile format', () => {
      it('ignores missing package.json file', async () => {
        expect(await extractAllPackageFiles({}, ['bun.lockb'])).toEqual([]);
      });

      it('ignores invalid package.json file', async () => {
        vi.mocked(fs.readLocalFile).mockResolvedValueOnce('invalid');
        expect(await extractAllPackageFiles({}, ['bun.lockb'])).toEqual([]);
      });

      it('handles null response', async () => {
        fs.getSiblingFileName.mockReturnValueOnce('package.json');
        fs.readLocalFile.mockResolvedValueOnce(
          // This package.json returns null from the extractor
          JSON.stringify({
            _id: 1,
            _args: 1,
            _from: 1,
          }),
        );
        expect(await extractAllPackageFiles({}, ['bun.lockb'])).toEqual([]);
      });

      it('parses valid package.json file', async () => {
        fs.getSiblingFileName.mockReturnValueOnce('package.json');
        fs.readLocalFile.mockResolvedValueOnce(
          JSON.stringify({
            name: 'test',
            version: '0.0.1',
            dependencies: {
              dep1: '1.0.0',
            },
          }),
        );
        const packageFiles = await extractAllPackageFiles({}, ['bun.lockb']);
        expect(packageFiles).toMatchObject([
          {
            deps: [
              {
                currentValue: '1.0.0',
                datasource: 'npm',
                depName: 'dep1',
                depType: 'dependencies',
                prettyDepType: 'dependency',
              },
            ],
            extractedConstraints: {},
            lockFiles: ['bun.lockb'],
            managerData: {
              hasPackageManager: false,
              packageJsonName: 'test',
            },
            packageFile: 'package.json',
            packageFileVersion: '0.0.1',
          },
        ]);
      });
    });

    describe('when using the .lock lockfile format', () => {
      it('ignores missing package.json file', async () => {
        expect(await extractAllPackageFiles({}, ['bun.lock'])).toEqual([]);
      });

      it('ignores invalid package.json file', async () => {
        vi.mocked(fs.readLocalFile).mockResolvedValueOnce('invalid');
        expect(await extractAllPackageFiles({}, ['bun.lock'])).toEqual([]);
      });

      it('handles null response', async () => {
        fs.getSiblingFileName.mockReturnValueOnce('package.json');
        fs.readLocalFile.mockResolvedValueOnce(
          // This package.json returns null from the extractor
          JSON.stringify({
            _id: 1,
            _args: 1,
            _from: 1,
          }),
        );
        const packageFiles = await extractAllPackageFiles({}, ['bun.lock']);
        expect(packageFiles).toEqual([]);
      });

      it('parses valid package.json file', async () => {
        fs.getSiblingFileName.mockReturnValueOnce('package.json');
        fs.readLocalFile.mockResolvedValueOnce(
          JSON.stringify({
            name: 'test',
            version: '0.0.1',
            dependencies: {
              dep1: '1.0.0',
            },
          }),
        );
        expect(await extractAllPackageFiles({}, ['bun.lock'])).toMatchObject([
          {
            deps: [
              {
                currentValue: '1.0.0',
                datasource: 'npm',
                depName: 'dep1',
                depType: 'dependencies',
                prettyDepType: 'dependency',
              },
            ],
            extractedConstraints: {},
            lockFiles: ['bun.lock'],
            managerData: {
              hasPackageManager: false,
              packageJsonName: 'test',
            },
            packageFile: 'package.json',
            packageFileVersion: '0.0.1',
          },
        ]);
      });
    });
  });

  describe('workspaces', () => {
    it('processes workspace package files when workspaces are detected', async () => {
      vi.mocked(fs.getSiblingFileName).mockReturnValue('package.json');

      vi.mocked(fs.readLocalFile)
        // First call: main package file (with workspaces)
        .mockResolvedValueOnce(
          JSON.stringify({
            name: 'test',
            version: '0.0.1',
            dependencies: { dep1: '1.0.0' },
            workspaces: ['packages/*'],
          }),
        )
        // Second call: workspace package file
        .mockResolvedValueOnce(
          JSON.stringify({
            name: 'pkg1',
            version: '1.0.0',
            dependencies: { dep2: '2.0.0' },
          }),
        );

      vi.mocked(fs.getParentDir).mockReturnValueOnce('');

      const matchedFiles = [
        'bun.lock',
        'package.json',
        'packages/pkg1/package.json',
      ];

      const packageFiles = await extractAllPackageFiles({}, matchedFiles);

      expect(packageFiles).toMatchObject([
        {
          packageFile: 'package.json',
          packageFileVersion: '0.0.1',
          lockFiles: ['bun.lock'],
        },
        {
          packageFile: 'packages/pkg1/package.json',
          packageFileVersion: '1.0.0',
          lockFiles: ['bun.lock'],
        },
      ]);
    });

    it('skips workspace processing when workspaces is not a valid array', async () => {
      vi.mocked(fs.getSiblingFileName).mockReturnValue('package.json');
      vi.mocked(fs.readLocalFile).mockResolvedValueOnce(
        JSON.stringify({
          name: 'test',
          version: '0.0.1',
          dependencies: { dep1: '1.0.0' },
          workspaces: 'invalid',
        }),
      );

      const packageFiles = await extractAllPackageFiles({}, [
        'bun.lock',
        'package.json',
        'packages/pkg1/package.json',
      ]);

      expect(packageFiles).toMatchObject([
        {
          packageFile: 'package.json',
          packageFileVersion: '0.0.1',
          lockFiles: ['bun.lock'],
          deps: [
            {
              depName: 'dep1',
              currentValue: '1.0.0',
              datasource: 'npm',
              depType: 'dependencies',
              prettyDepType: 'dependency',
            },
          ],
          extractedConstraints: {},
          managerData: {
            hasPackageManager: false,
            packageJsonName: 'test',
          },
        },
      ]);
    });
  });

  describe('.npmrc support', () => {
    it('extracts .npmrc from sibling or parent directory', async () => {
      fs.getSiblingFileName.mockReturnValueOnce('package.json');
      fs.findLocalSiblingOrParent.mockImplementation(
        (packageFile, configFile): Promise<string | null> => {
          if (packageFile === 'package.json' && configFile === '.npmrc') {
            return Promise.resolve('.npmrc');
          }
          return Promise.resolve(null);
        },
      );
      fs.readLocalFile.mockImplementation((fileName): Promise<any> => {
        if (fileName === '.npmrc') {
          return Promise.resolve('registry=https://custom.registry.com\n');
        }
        if (fileName === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test',
              version: '0.0.1',
              dependencies: { dep1: '1.0.0' },
            }),
          );
        }
        return Promise.resolve(null);
      });

      const packageFiles = await extractAllPackageFiles({}, ['bun.lockb']);
      expect(packageFiles).toHaveLength(1);
      expect(packageFiles[0].npmrc).toBe(
        'registry=https://custom.registry.com\n',
      );
    });

    it('filters package-lock settings from .npmrc', async () => {
      fs.getSiblingFileName.mockReturnValueOnce('package.json');
      fs.findLocalSiblingOrParent.mockImplementation(
        (packageFile, configFile): Promise<string | null> => {
          if (packageFile === 'package.json' && configFile === '.npmrc') {
            return Promise.resolve('.npmrc');
          }
          return Promise.resolve(null);
        },
      );
      fs.readLocalFile.mockImplementation((fileName): Promise<any> => {
        if (fileName === '.npmrc') {
          return Promise.resolve(
            'save-exact = true\npackage-lock = false\nregistry=https://custom.registry.com\n',
          );
        }
        if (fileName === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test',
              version: '0.0.1',
              dependencies: { dep1: '1.0.0' },
            }),
          );
        }
        return Promise.resolve(null);
      });

      const packageFiles = await extractAllPackageFiles({}, ['bun.lockb']);
      expect(packageFiles).toHaveLength(1);
      expect(packageFiles[0].npmrc).toBe(
        'save-exact = true\nregistry=https://custom.registry.com\n',
      );
      expect(packageFiles[0].npmrc).not.toContain('package-lock');
    });

    it('uses config.npmrc if no .npmrc file is found', async () => {
      fs.getSiblingFileName.mockReturnValueOnce('package.json');
      fs.findLocalSiblingOrParent.mockResolvedValueOnce(null);
      fs.readLocalFile.mockResolvedValueOnce(
        JSON.stringify({
          name: 'test',
          version: '0.0.1',
          dependencies: { dep1: '1.0.0' },
        }),
      );

      const packageFiles = await extractAllPackageFiles(
        { npmrc: 'config-npmrc-content' },
        ['bun.lockb'],
      );
      expect(packageFiles).toHaveLength(1);
      expect(packageFiles[0].npmrc).toBe('config-npmrc-content');
    });

    it('merges config.npmrc and repo .npmrc when npmrcMerge is true', async () => {
      fs.getSiblingFileName.mockReturnValueOnce('package.json');
      fs.findLocalSiblingOrParent.mockImplementation(
        (packageFile, configFile): Promise<string | null> => {
          if (packageFile === 'package.json' && configFile === '.npmrc') {
            return Promise.resolve('.npmrc');
          }
          return Promise.resolve(null);
        },
      );
      fs.readLocalFile.mockImplementation((fileName): Promise<any> => {
        if (fileName === '.npmrc') {
          return Promise.resolve('repo-setting=value\n');
        }
        if (fileName === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test',
              version: '0.0.1',
              dependencies: { dep1: '1.0.0' },
            }),
          );
        }
        return Promise.resolve(null);
      });

      const packageFiles = await extractAllPackageFiles(
        { npmrc: 'config-setting=value', npmrcMerge: true },
        ['bun.lockb'],
      );
      expect(packageFiles).toHaveLength(1);
      expect(packageFiles[0].npmrc).toBe(
        'config-setting=value\nrepo-setting=value\n',
      );
    });

    it('filters .npmrc with variables when merging', async () => {
      fs.getSiblingFileName.mockReturnValueOnce('package.json');
      fs.findLocalSiblingOrParent.mockImplementation(
        (packageFile, configFile): Promise<string | null> => {
          if (packageFile === 'package.json' && configFile === '.npmrc') {
            return Promise.resolve('.npmrc');
          }
          return Promise.resolve(null);
        },
      );
      fs.readLocalFile.mockImplementation((fileName): Promise<any> => {
        if (fileName === '.npmrc') {
          return Promise.resolve(
            'registry=https://registry.npmjs.org\n//registry.npmjs.org/:_authToken=${NPM_AUTH_TOKEN}\n',
          );
        }
        if (fileName === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test',
              version: '0.0.1',
              dependencies: { dep1: '1.0.0' },
            }),
          );
        }
        return Promise.resolve(null);
      });

      const packageFiles = await extractAllPackageFiles(
        { npmrc: 'config-setting=value', npmrcMerge: true },
        ['bun.lockb'],
      );
      expect(packageFiles).toHaveLength(1);
      expect(packageFiles[0].npmrc).toBe(
        'config-setting=value\nregistry=https://registry.npmjs.org\n',
      );
    });

    it('uses only config.npmrc when npmrcMerge is false', async () => {
      fs.getSiblingFileName.mockReturnValueOnce('package.json');
      fs.findLocalSiblingOrParent.mockImplementation(
        (packageFile, configFile): Promise<string | null> => {
          if (packageFile === 'package.json' && configFile === '.npmrc') {
            return Promise.resolve('.npmrc');
          }
          return Promise.resolve(null);
        },
      );
      fs.readLocalFile.mockImplementation((fileName): Promise<any> => {
        if (fileName === '.npmrc') {
          return Promise.resolve('repo-setting=value\n');
        }
        if (fileName === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test',
              version: '0.0.1',
              dependencies: { dep1: '1.0.0' },
            }),
          );
        }
        return Promise.resolve(null);
      });

      const packageFiles = await extractAllPackageFiles(
        { npmrc: 'config-npmrc', npmrcMerge: false },
        ['bun.lockb'],
      );
      expect(packageFiles).toHaveLength(1);
      expect(packageFiles[0].npmrc).toBe('config-npmrc');
      expect(logger.debug).toHaveBeenCalledWith(
        {
          npmrcFileName: '.npmrc',
        },
        'Repo .npmrc file is ignored due to config.npmrc with config.npmrcMerge=false',
      );
    });

    it('applies .npmrc to workspace packages', async () => {
      vi.mocked(fs.getSiblingFileName).mockReturnValue('package.json');
      vi.mocked(fs.findLocalSiblingOrParent).mockImplementation(
        (_packageFile, configFile): Promise<string | null> => {
          if (configFile === '.npmrc') {
            return Promise.resolve('.npmrc');
          }
          return Promise.resolve(null);
        },
      );
      vi.mocked(fs.readLocalFile).mockImplementation(
        (fileName): Promise<any> => {
          if (fileName === '.npmrc') {
            return Promise.resolve('registry=https://custom.registry.com\n');
          }
          if (fileName === 'package.json') {
            return Promise.resolve(
              JSON.stringify({
                name: 'test',
                version: '0.0.1',
                dependencies: { dep1: '1.0.0' },
                workspaces: ['packages/*'],
              }),
            );
          }
          if (fileName === 'packages/pkg1/package.json') {
            return Promise.resolve(
              JSON.stringify({
                name: 'pkg1',
                version: '1.0.0',
                dependencies: { dep2: '2.0.0' },
              }),
            );
          }
          return Promise.resolve(null);
        },
      );

      vi.mocked(fs.getParentDir).mockReturnValueOnce('');

      const matchedFiles = [
        'bun.lock',
        'package.json',
        'packages/pkg1/package.json',
      ];

      const packageFiles = await extractAllPackageFiles({}, matchedFiles);

      expect(packageFiles).toHaveLength(2);
      expect(packageFiles[0].npmrc).toBe(
        'registry=https://custom.registry.com\n',
      );
      expect(packageFiles[1].npmrc).toBe(
        'registry=https://custom.registry.com\n',
      );
    });
  });
});
