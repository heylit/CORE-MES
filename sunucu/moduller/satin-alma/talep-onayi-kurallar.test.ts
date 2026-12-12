import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  GECISLER, ILETILER, VEKALET_UCLARI, gecisVarMi, haftaIciGunleri, hatirlatmalar, talepEdenGovdeDurumu, talepOnayiDortGozReddi, talepOnayiHali,
  talepOnayindaKayitReddi, tedarikAsamasi, type HatirlatmaAyarlari, type HatirlatmaTalebi,
} from './kurallar.ts';

// 4420 E1 (4416 a): talep onayının saf kuralları.
const g = (tur: 'gonder' | 'onay' | 'ret') => ({ tur });
const bos = { teklifler: [], teklifIstekleri: [], karar: null };

test('talep onayı hâli son kayıttan: kayıtsız null, gönderim bekliyor, ret sahibinde, onay geçmiş', () => {
  assert.equal(talepOnayiHali([]), null);
  assert.equal(talepOnayiHali([g('gonder')]), 'bekliyor');
  assert.equal(talepOnayiHali([g('gonder'), g('ret')]), 'ret');
  assert.equal(talepOnayiHali([g('gonder'), g('ret'), g('gonder')]), 'bekliyor');
  assert.equal(talepOnayiHali([g('gonder'), g('onay')]), 'onay');
});

test('onaydaki talep: içerik yalnız ret sonrası değişir; teklif, teklif isteği ve karar hiç yazılmaz (Risk k1)', () => {
  assert.equal(talepOnayindaKayitReddi('bekliyor', bos), ILETILER.talepOnayiDuzenleme);
  assert.equal(talepOnayindaKayitReddi(null, bos), ILETILER.talepOnayiDuzenleme);
  assert.equal(talepOnayindaKayitReddi('ret', bos), null);
  assert.equal(talepOnayindaKayitReddi('ret', { ...bos, teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-01', sonTarih: null }] }), ILETILER.talepOnayinda);
  assert.equal(talepOnayindaKayitReddi('ret', { ...bos, karar: {} as never }), ILETILER.talepOnayinda);
});

test('2398 a: açan, talep eden ve geçmişi onaylayamaz; ret serbest', () => {
  assert.equal(talepOnayiDortGozReddi(5, [5, 6], 'onay'), ILETILER.talepOnayiDortGoz);
  assert.equal(talepOnayiDortGozReddi(6, [5, 6], 'onay'), ILETILER.talepOnayiDortGoz);
  assert.equal(talepOnayiDortGozReddi(7, [5, 6], 'onay'), null);
  assert.equal(talepOnayiDortGozReddi(5, [5, 6], 'ret'), null);
});

test('geçişler: talep_onayda yalnız iptale (onay kendi ucuyla taslağa geçirir); taslaktan talep_onayda yok; sahibi onaydaki talebin gövdesini düzeltir', () => {
  assert.deepEqual(GECISLER.talep_onayda, ['iptal']);
  assert.equal(gecisVarMi('talep_onayda', 'teklif_isteniyor'), false);
  assert.equal(gecisVarMi('talep_onayda', 'taslak'), false);
  assert.equal(gecisVarMi('taslak', 'talep_onayda'), false);
  assert.equal(gecisVarMi('talep_onayda', 'iptal'), true);
  assert.equal(talepEdenGovdeDurumu('talep_onayda', 'talep_onayda'), true);
  assert.equal(talepEdenGovdeDurumu('talep_onayda', 'teklif_isteniyor'), false);
});

test('emir tedarik aşaması: onaydaki talep açık talep sayılır', () => {
  assert.equal(tedarikAsamasi({ talepDurumu: 'talep_onayda', miktar: null, teslim: '0', kapali: false }), 'talep');
});

test('hatırlatma: onaydaki talebin ihtiyacı yaklaşırsa satın almaya hatırlatılır (açık sipariş öncesi)', () => {
  const ayar = { 'ihtiyac-yaklasiyor': 7 } as HatirlatmaAyarlari;
  const t: HatirlatmaTalebi = {
    talepId: 't1', talepEdenId: null, no: 'ST-1', durum: 'talep_onayda', ihtiyacTarihi: '2026-11-16', durumAni: '2026-11-02T08:00:00.000Z', durumGunu: '2026-11-02',
    teklifIstegiVar: false, kararVar: false, kararOnayli: false, sonOnay: null, kurKilidiBitisi: null, istekler: [], teklifler: [], siparisler: [],
  };
  const o = hatirlatmalar([t], ayar, '2026-11-09', haftaIciGunleri('2026-10-01', '2026-11-09', new Set()));
  assert.deepEqual(o.map((x) => x.tur), ['satin-alma.hatirlatma-ihtiyac-yaklasiyor']);
});

test('açık talep koşulu: satın alma sorgularındaki her açık durum listesi talep_onayda taşır (biri unutulursa plan ihtiyacı çift ister)', () => {
  const metin = readFileSync(new URL('./sorgular.ts', import.meta.url), 'utf8');
  const listeler = [...metin.matchAll(/durum IN \(([^)]*)\)/g)].map((m) => m[1]!).filter((l) => l.includes("'taslak'") && l.includes("'teklif_isteniyor'"));
  assert.ok(listeler.length >= 6, `liste sayısı ${listeler.length}`);
  for (const l of listeler) assert.match(l, /'talep_onayda'/, l);
});

test('vekalet uç listesi: talep onayı ucu kabulde', () => {
  assert.ok(VEKALET_UCLARI.kabul.includes('POST /satin-alma-talepleri/:id/talep-onayi'));
});
