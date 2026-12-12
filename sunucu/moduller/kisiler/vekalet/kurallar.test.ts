import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { vekaletDurumu } from './kurallar.ts';

const v = (baslangic: string, bitis: string, iptal = false) => ({ baslangic, bitis, iptal });

test('KIS-V5: durum sabit günle; iki uç dahil, iptal tarihten bağımsız', () => {
  const bugun = '2026-12-12';
  assert.equal(vekaletDurumu(v('2026-12-13', '2026-12-20'), bugun), 'planli');
  assert.equal(vekaletDurumu(v('2026-12-12', '2026-12-20'), bugun), 'etkin', 'başlangıç günü dahil');
  assert.equal(vekaletDurumu(v('2026-12-01', '2026-12-12'), bugun), 'etkin', 'bitiş günü dahil');
  assert.equal(vekaletDurumu(v('2026-12-01', '2026-12-11'), bugun), 'bitti');
  assert.equal(vekaletDurumu(v('2026-12-10', '2026-12-20', true), bugun), 'iptal');
});

test('KIS-V5 gün dönümü: tesis günü İstanbul saatiyle döner (UTC 21:00)', () => {
  assert.equal(tesisGunu(Date.parse('2026-12-12T20:59:00Z')), '2026-12-12');
  assert.equal(tesisGunu(Date.parse('2026-12-12T21:30:00Z')), '2026-12-13');
});
