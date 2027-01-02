import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Controller, Post, Put, RequestMethod, UseGuards } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { StaffGuard } from '../staff-auth/staff.guard';
import { StaffAuditModule } from './staff-audit.module';
import { STAFF_AUDITED_KEY, StaffAudited, type StaffAuditedOptions } from './staff-audited.decorator';

const SRC_ROOT = path.resolve(import.meta.dirname, '..');
const MUTATING_METHODS: number[] = [RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE];

type Handler = (...args: never[]) => unknown;
type ControllerClass = { name: string; prototype: Record<string, unknown> };
type HandlerInfo = { id: string; handler: Handler; controllerPath: string; guarded: boolean };

const KNOWN_AUDITED_ACTIONS = [
  'bib.approve',
  'bib.document_view',
  'bib.reject',
  'bidder.ban',
  'bidder.unban',
  'bidder_strike.reverse',
  'dispute.claim',
  'dispute.refund',
  'dispute.uphold',
  'payout.nudge',
  'proof.approve',
  'proof.reject',
  'race.archive',
  'race.create',
  'race.unarchive',
  'race.update',
  'result.approve',
  'result.reject',
  'settlement.adopt_charge',
  'settlement.fail_payment',
  'strike.reverse',
];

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

function pathOf(target: object): string {
  const value = Reflect.getMetadata(PATH_METADATA, target) as string | string[] | undefined;

  if (Array.isArray(value)) {
    return value.join('/');
  }

  return value ?? '';
}

function handlerNames(controller: ControllerClass): string[] {
  const names = new Set<string>();
  let prototype: object | null = controller.prototype;

  while (prototype !== null && prototype !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(prototype)) {
      names.add(name);
    }

    prototype = Object.getPrototypeOf(prototype) as object | null;
  }

  names.delete('constructor');

  return [...names];
}

function routeHandlers(controller: ControllerClass): HandlerInfo[] {
  return handlerNames(controller)
    .map((name) => ({ name, handler: controller.prototype[name] as Handler }))
    .filter(({ handler }) => typeof handler === 'function')
    .filter(({ handler }) => Reflect.getMetadata(METHOD_METADATA, handler) !== undefined)
    .map(({ name, handler }) => ({
      id: `${controller.name}.${name}`,
      handler,
      controllerPath: pathOf(controller),
      guarded: guardsOf(controller).includes(StaffGuard) || guardsOf(handler).includes(StaffGuard),
    }));
}

function isMutating(info: HandlerInfo): boolean {
  return MUTATING_METHODS.includes(Reflect.getMetadata(METHOD_METADATA, info.handler) as number);
}

function auditedOptions(info: HandlerInfo): StaffAuditedOptions | undefined {
  return Reflect.getMetadata(STAFF_AUDITED_KEY, info.handler) as StaffAuditedOptions | undefined;
}

function guardedHandlers(controllers: ControllerClass[]): HandlerInfo[] {
  return controllers.flatMap((controller) => routeHandlers(controller)).filter((info) => info.guarded);
}

function unauditedMutations(controllers: ControllerClass[]): string[] {
  return guardedHandlers(controllers)
    .filter((info) => isMutating(info) && auditedOptions(info) === undefined)
    .map((info) => info.id);
}

function auditedHandlers(controllers: ControllerClass[]): { info: HandlerInfo; options: StaffAuditedOptions }[] {
  return guardedHandlers(controllers).flatMap((info) => {
    const options = auditedOptions(info);

    return options === undefined ? [] : [{ info, options }];
  });
}

function missingTargetParams(controllers: ControllerClass[]): string[] {
  return auditedHandlers(controllers)
    .filter(({ options }) => options.targetParam !== undefined)
    .filter(({ info, options }) => {
      const route = `${info.controllerPath}/${pathOf(info.handler)}`;

      return !route.split('/').includes(`:${options.targetParam ?? ''}`);
    })
    .map(({ info }) => info.id);
}

async function loadControllers(): Promise<ControllerClass[]> {
  const controllers: ControllerClass[] = [];

  for (const file of controllerFiles(SRC_ROOT)) {
    if (!readFileSync(file, 'utf8').includes('StaffGuard')) {
      continue;
    }

    const exported = (await import(pathToFileURL(file).href)) as Record<string, unknown>;

    for (const value of Object.values(exported)) {
      if (typeof value === 'function' && Reflect.getMetadata(PATH_METADATA, value) !== undefined) {
        controllers.push(value as unknown as ControllerClass);
      }
    }
  }

  return controllers;
}

@Controller('probe')
class ProbeBaseController {
  @Put('inherited/:probeId')
  inheritedUndecorated(): void {}
}

@Controller('probe')
@UseGuards(StaffGuard)
class ProbeController extends ProbeBaseController {
  @Post('undecorated/:probeId')
  undecorated(): void {}

  @Post('wrong-param/:otherId')
  @StaffAudited({ action: 'probe.wrong', targetType: 'probe', targetParam: 'probeId' })
  wrongParam(): void {}

  @Post('audited/:probeId')
  @StaffAudited({ action: 'probe.ok', targetType: 'probe', targetParam: 'probeId' })
  audited(): void {}
}

describe('staff mutation audit coverage', () => {
  let controllers: ControllerClass[];

  beforeAll(async () => {
    controllers = await loadControllers();
  });

  describe('when every StaffGuard-protected mutation is decorated', () => {
    it('finds no unaudited handler', () => {
      expect(unauditedMutations(controllers)).toEqual([]);
    });
  });

  describe('when the scan runs over the real controllers', () => {
    it('finds the known audited actions', () => {
      const actions = auditedHandlers(controllers)
        .map(({ options }) => options.action)
        .sort();

      expect(actions).toEqual(KNOWN_AUDITED_ACTIONS);
    });

    it('finds guarded mutating handlers', () => {
      expect(guardedHandlers(controllers).filter(isMutating).length).toBeGreaterThanOrEqual(
        KNOWN_AUDITED_ACTIONS.length - 1,
      );
    });
  });

  describe('when every audited handler names a target param', () => {
    it('finds each targetParam as a route segment', () => {
      expect(missingTargetParams(controllers)).toEqual([]);
    });
  });

  describe('when a probe controller breaks the rules', () => {
    it('reports the undecorated own and inherited mutations', () => {
      expect(unauditedMutations([ProbeController as unknown as ControllerClass]).sort()).toEqual([
        'ProbeController.inheritedUndecorated',
        'ProbeController.undecorated',
      ]);
    });

    it('reports a targetParam missing from the route path', () => {
      expect(missingTargetParams([ProbeController as unknown as ControllerClass])).toEqual([
        'ProbeController.wrongParam',
      ]);
    });
  });

  describe('when AppModule is composed', () => {
    it('imports StaffAuditModule', () => {
      const source = readFileSync(path.join(SRC_ROOT, 'app.module.ts'), 'utf8');
      const importsBlock = /imports:\s*\[([\s\S]*?)\n\s*\],/.exec(source)?.[1] ?? '';

      expect(importsBlock).toMatch(/\bStaffAuditModule\b/);
    });

    it('provides the interceptor as APP_INTERCEPTOR from StaffAuditModule', () => {
      const providers = Reflect.getMetadata('providers', StaffAuditModule) as { provide?: unknown }[];

      expect(providers.some((provider) => provider.provide === APP_INTERCEPTOR)).toBe(true);
    });
  });
});
