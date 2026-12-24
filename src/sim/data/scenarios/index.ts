import type { ScenarioDef } from '../scenario.ts';
import { FIRST_WATCH } from './firstWatch.ts';
import { SANDBOX } from './sandbox.ts';

export const SCENARIOS: Record<string, ScenarioDef> = { firstWatch: FIRST_WATCH, sandbox: SANDBOX };
