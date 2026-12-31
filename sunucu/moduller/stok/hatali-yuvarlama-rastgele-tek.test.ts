import { describe } from 'node:test';
import { rastgeleYuvarlama, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

describe('5728: yuvarlama, rastgele dizilerle, öteki yarı', { timeout: 280_000 }, () => { rastgeleYuvarlama(yuvarlamaOrtami('stok_hatali_yuvarlama_t'), 1); });
