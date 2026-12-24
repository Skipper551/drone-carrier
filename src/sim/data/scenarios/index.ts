import type { ScenarioDef } from '../scenario.ts';
import { BAD_WEATHER } from './badWeather.ts';
import { FIRST_WATCH } from './firstWatch.ts';
import { ENDLESS_WATCH } from '../endless.ts';
import { SATURATION } from './saturation.ts';
import { NIGHT_WATCH } from './nightWatch.ts';
import { SANDBOX } from './sandbox.ts';

export const SCENARIOS: Record<string, ScenarioDef> = { firstWatch: FIRST_WATCH, badWeather: BAD_WEATHER, saturation: SATURATION, nightWatch: NIGHT_WATCH, endless: ENDLESS_WATCH, sandbox: SANDBOX };
