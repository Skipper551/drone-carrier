import type { ScenarioDef } from '../scenario.ts';
import { BAD_WEATHER } from './badWeather.ts';
import { FIRST_WATCH } from './firstWatch.ts';
import { SANDBOX } from './sandbox.ts';

export const SCENARIOS: Record<string, ScenarioDef> = { firstWatch: FIRST_WATCH, badWeather: BAD_WEATHER, sandbox: SANDBOX };
