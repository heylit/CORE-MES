import { describe } from 'node:test';
import { cokluTekrarDenemeleri } from './coklu-tekrar-ortak.test.ts';

describe('5068 düz rotada art arda tekrar işleme (gerçek PostgreSQL)', () => { cokluTekrarDenemeleri('stok_coklu_tekrar', undefined); });
