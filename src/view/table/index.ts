import type { Game } from '../../game/game.ts';
import type { TableView } from '../contracts.ts';
import { Table } from './table.ts';

export function createTableView(game: Game): TableView { return new Table(game); }
export { Table };
