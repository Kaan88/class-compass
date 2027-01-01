/** THM-10 D-373: dense tile encoding and real package checks. */
import { describe } from 'vitest';
import { testDenseTiles } from './theme-build-tile-fixtures.ts';

describe('D-373 dense tiles', () => testDenseTiles(25));
