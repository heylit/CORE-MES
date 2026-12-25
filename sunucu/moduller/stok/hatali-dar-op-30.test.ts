import { describe } from 'node:test';
import { darOpTestleri } from './hatali-dar-op-ortak.test.ts';

describe('5085 dar op aralığında art arda tekrar işleme, OP 30 (gerçek PostgreSQL)', () => { darOpTestleri('stok_hatali_dar_op_30', 3); });
