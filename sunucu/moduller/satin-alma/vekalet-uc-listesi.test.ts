import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { modulUclariniKesfet } from '#cekirdek/uygulama.ts';
import { ILETILER, VEKALET_UCLARI, kendiYetkisi, vekaletDortGozu, vekaletSec, vekaletleYazamazReddi } from './kurallar.ts';

describe('satin-alma onay vekaleti kuralları ve uç listesi (4421 D4)', () => {
  test('Risk k1: yetkisinde satin-alma.onayla geçen her kayıtlı uç VEKALET_UCLARI\'nda; listede fazla uç yok', async () => {
    const uclar = await modulUclariniKesfet();
    const onayli = uclar.filter((u) => JSON.stringify(u.yetki ?? null).includes('"satin-alma.onayla"')).map((u) => `${u.yontem} ${u.yol}`).sort();
    assert.deepEqual(onayli, [...VEKALET_UCLARI.kabul, ...VEKALET_UCLARI.ret].sort());
    assert.equal(new Set([...VEKALET_UCLARI.kabul, ...VEKALET_UCLARI.ret]).size, onayli.length, 'iki listede birden uç yok');
  });

  test('SAT-V1 kendiYetkisi ve ret uçları: yalnız vekaletle onayı olan yazamaz; kendi yazma ya da onayı olan yazar', () => {
    const vekil = { islemler: ['satin-alma.talep-ac', 'satin-alma.onayla'], vekaletIslemleri: ['satin-alma.onayla'] };
    assert.equal(kendiYetkisi(vekil, 'satin-alma.onayla'), false);
    assert.equal(kendiYetkisi(vekil, 'satin-alma.talep-ac'), true);
    assert.equal(vekaletleYazamazReddi(vekil), ILETILER.vekaletleYazilmaz);
    assert.equal(vekaletleYazamazReddi({ ...vekil, islemler: [...vekil.islemler, 'satin-alma.yaz'] }), null);
    assert.equal(vekaletleYazamazReddi({ islemler: ['satin-alma.onayla'] }), null, 'kendi onayı olan');
    assert.equal(vekaletleYazamazReddi({ islemler: ['satin-alma.yaz'] }), null);
  });

  test('SAT-V2, SAT-V3 vekaletDortGozu: vekil kendi belgesini ayardan bağımsız onaylayamaz; veren ayar açıkken; ret serbest', () => {
    const VEKIL = 1;
    const VEREN = 2;
    // Vekil kararı verdi ya da talebi açtı: ayar kapalı da onay reddedilir, ret geçer.
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, VEKIL, false, [], 'onay'), { ret: ILETILER.vekilKendiBelgesi });
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, null, false, [VEKIL], 'onay'), { ret: ILETILER.vekilKendiBelgesi });
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, null, false, [VEKIL], 'ret'), { dortGozsuz: true });
    // Ayar açıkken olağan dört göz iletileri.
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, VEKIL, true, [], 'onay'), { ret: ILETILER.dortGoz });
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, null, true, [VEREN], 'onay'), { ret: ILETILER.dortGozTalepEden });
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, VEREN, true, [], 'onay'), { ret: ILETILER.dortGoz });
    // Veren talep etti, ayar kapalı: geçer, dört gözsüz işaretlenir.
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, null, false, [VEREN], 'onay'), { dortGozsuz: true });
    assert.deepEqual(vekaletDortGozu(VEKIL, VEREN, 3, true, [4], 'onay'), { dortGozsuz: false });
  });

  test('SAT-V5 vekaletSec: sıradaki ilk geçen; hiçbiri geçmezse ilk ret; aday yoksa vekalet yok', () => {
    assert.deepEqual(vekaletSec([{ aday: 'a', ret: 'x' }, { aday: 'b', ret: null }, { aday: 'c', ret: null }]), { aday: 'b' });
    assert.deepEqual(vekaletSec([{ aday: 'a', ret: 'x' }, { aday: 'b', ret: 'y' }]), { ret: 'x' });
    assert.deepEqual(vekaletSec([]), { ret: ILETILER.vekaletYok });
  });
});
