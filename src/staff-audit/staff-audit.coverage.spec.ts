import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { StaffGuard } from '../staff-auth/staff.guard';
import { STAFF_AUDITED_KEY } from './staff-audited.decorator';

const SRC_ROOT = path.resolve(import.meta.dirname, '..');
const MUTATING_METHODS: number[] = [RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE];

type Handler = (...args: never[]) => unknown;
type ControllerClass = { name: string; prototype: Record<string, unknown> };

function controllerFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      return controllerFiles(full);
    }

    return entry.name.endsWith('.controller.ts') ? [full] : [];
  });
}

function guardsOf(target: object): unknown[] {
  return (Reflect.getMetadata(GUARDS_METADATA, target) as unknown[] | undefined) ?? [];
}

function mutatingHandlers(controller: ControllerClass): { name: string; handler: Handler }[] {
  return Object.getOwnPropertyNames(controller.prototype)
    .filter((name) => name !== 'constructor')
    .map((name) => ({ name, handler: controller.prototype[name] as Handler }))
    .filter(({ handler }) => typeof handler === 'function')
    .filter(({ handler }) => MUTATING_METHODS.includes(Reflect.getMetadata(METHOD_METADATA, handler) as number));
}

function isStaffGuarded(controller: ControllerClass, handler: Handler): boolean {
  return guardsOf(controller).includes(StaffGuard) || guardsOf(handler).includes(StaffGuard);
}

async function staffMutations(): Promise<string[]> {
  const found: string[] = [];

  for (const file of controllerFiles(SRC_ROOT)) {
    if (!readFileSync(file, 'utf8').includes('StaffGuard')) {
      continue;
    }

    const exported = (await import(pathToFileURL(file).href)) as Record<string, unknown>;

    for (const value of Object.values(exported)) {
      const controller = value as ControllerClass;

      if (typeof value !== 'function' || Reflect.getMetadata(PATH_METADATA, value) === undefined) {
        continue;
      }

      for (const { name, handler } of mutatingHandlers(controller)) {
        if (isStaffGuarded(controller, handler) && Reflect.getMetadata(STAFF_AUDITED_KEY, handler) === undefined) {
          found.push(`${controller.name}.${name}`);
        }
      }
    }
  }

  return found;
}

describe('staff mutation audit coverage', () => {
  describe('when every StaffGuard-protected mutation is decorated', () => {
    it('finds no unaudited handler', async () => {
      expect(await staffMutations()).toEqual([]);
    });
  });
});
