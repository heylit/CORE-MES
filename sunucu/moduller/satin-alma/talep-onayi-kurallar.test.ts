import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GECISLER, ILETILER, talepFisiGiderMi, VEKALET_UCLARI, gecisVarMi, haftaIciGunleri, hatirlatmalar, talepEdenGovdeDurumu, talepOnayiDortGozu, talepOnayiVekaletDortGozu, talepOnayiHali,
  talepOnayindaKayitReddi, tedarikAsamasi, type HatirlatmaAyarlari, type HatirlatmaTalebi,
} from './kurallar.ts';
import { SATIN_ALMA_AYARLARI } from '#paylasilan/ayarlar/satin-alma.ts';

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

test('4577: dört göz açıkken açan, talep eden ve geçmişi onaylayamaz; kapalıyken onaylar ve onay dört gözsüz; ret her zaman serbest', () => {
  assert.deepEqual(talepOnayiDortGozu(5, [5, 6], true, 'onay'), { ret: ILETILER.talepOnayiDortGoz });
  assert.deepEqual(talepOnayiDortGozu(6, [5, 6], true, 'onay'), { ret: ILETILER.talepOnayiDortGoz });
  assert.deepEqual(talepOnayiDortGozu(7, [5, 6], true, 'onay'), { dortGozsuz: false });
  assert.deepEqual(talepOnayiDortGozu(5, [5, 6], true, 'ret'), { dortGozsuz: false });
  assert.deepEqual(talepOnayiDortGozu(5, [5, 6], false, 'onay'), { dortGozsuz: true });
  // Başkasının onayı ayar kapalıyken de olağandır: işaret yalnız talep edenlerin onayında.
  assert.deepEqual(talepOnayiDortGozu(7, [5, 6], false, 'onay'), { dortGozsuz: false });
  assert.deepEqual(talepOnayiDortGozu(5, [5, 6], false, 'ret'), { dortGozsuz: false });
});

test('4577: dört göz ayarının varsayılanı kapalı (ayar kaydı olmayan kurulum)', () => {
  assert.equal(SATIN_ALMA_AYARLARI['satin-alma.dort-goz'].varsayilan, false);
});

test('4577: vekaletli talep onayı aynı ayara bağlı; vekil ya da veren talep edenlerdense açıkken ret, kapalıyken dört gözsüz', () => {
  assert.deepEqual(talepOnayiVekaletDortGozu(5, 9, [5, 6], true, 'onay'), { ret: ILETILER.dortGozTalepEden });
  assert.deepEqual(talepOnayiVekaletDortGozu(9, 5, [5, 6], true, 'onay'), { ret: ILETILER.dortGozTalepEden });
  assert.deepEqual(talepOnayiVekaletDortGozu(8, 9, [5, 6], true, 'onay'), { dortGozsuz: false });
  assert.deepEqual(talepOnayiVekaletDortGozu(5, 9, [5, 6], false, 'onay'), { dortGozsuz: true });
  assert.deepEqual(talepOnayiVekaletDortGozu(9, 6, [5, 6], false, 'onay'), { dortGozsuz: true });
  assert.deepEqual(talepOnayiVekaletDortGozu(8, 9, [5, 6], false, 'onay'), { dortGozsuz: false });
  assert.deepEqual(talepOnayiVekaletDortGozu(5, 9, [5, 6], true, 'ret'), { dortGozsuz: false });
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
    talepId: 't1', talepEdenId: null, no: 'ST-1', durum: 'talep_onayda', ihtiyacTarihi: '2026-11-16', durumAni: '2026-11-02T08:00:00.000Z', durumGunu: '2026-11-02', incelendi: true,
    talepOnayiBekliyor: true, sonGonderim: null, teklifIstegiVar: false, kararVar: false, kararOnayli: false, sonOnay: null, kurKilidiBitisi: null, istekler: [], teklifler: [], siparisler: [],
  };
  const o = hatirlatmalar([t], ayar, '2026-11-09', haftaIciGunleri('2026-10-01', '2026-11-09', new Set()));
  assert.deepEqual(o.map((x) => x.tur), ['satin-alma.hatirlatma-ihtiyac-yaklasiyor']);
});

test('vekalet uç listesi: talep onayı ucu kabulde', () => {
  assert.ok(VEKALET_UCLARI.kabul.includes('POST /satin-alma-talepleri/:id/talep-onayi'));
});

test('Logo talep fişi: onaydaki talep ve talep onayından dönen taslak fiş göndermez (fiş karar onayıyla gider)', () => {
  assert.equal(talepFisiGiderMi([], [], 'talep_onayda'), false);
  assert.equal(talepFisiGiderMi([], [{ sonuc: 'onay' }], 'talep_onayda'), false);
  assert.equal(talepFisiGiderMi([], [], 'taslak'), false);
  assert.equal(talepFisiGiderMi([], [{ sonuc: 'onay' }], 'onayda'), true);
});
