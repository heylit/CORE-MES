import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tesisGunu } from '#paylasilan/zaman.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { VEKALET_ADAY_ISLEMLERI, VEKALET_ISLEMLERI } from '#paylasilan/sozlesme/kisiler.ts';
import { ILETILER, VEKIL_OKUMA_ISLEMI, devredebildikleri, iptalYetkisiVar, islemReddi, tanimYetkisiReddi, vekaletDurumu } from './kurallar.ts';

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

// 4456 (KIS-V7): onay bazında vekalet; devredilebilir liste parametredir (M dilimleri genişletir).
const IKI = ['satin-alma.onayla', 'malzemeler.onayla'];
const kisi = (id: number, islemler: string[], vekaletIslemleri?: string[]) =>
  ({ id, islemler, ...(vekaletIslemleri ? { vekaletIslemleri } : {}) }) as Pick<Kullanici, 'id' | 'islemler' | 'vekaletIslemleri'>;

test('KIS-V7: seçilen onaylar boş değil, tekrarsız ve devredilebilir', () => {
  assert.equal(islemReddi(['satin-alma.onayla']), null);
  assert.notEqual(islemReddi([]), null);
  assert.notEqual(islemReddi(['satin-alma.onayla', 'malzemeler.onayla']), null, 'biri devredilemezse hepsi reddedilir');
  assert.notEqual(islemReddi(['satin-alma.onayla', 'satin-alma.onayla']), null);
  assert.notEqual(islemReddi(['malzemeler.onayla']), null, 'modülü sınıflanmamış onay bugün devredilemez');
  assert.equal(islemReddi(IKI, IKI), null);
});

test('KIS-V7: devredebildikleri yalnız kişinin taşıdığı devredilebilir onaylar, aday sırasıyla', () => {
  assert.deepEqual(devredebildikleri(['malzemeler.onayla', 'satin-alma.onayla', 'malzemeler.oku'], IKI), ['satin-alma.onayla', 'malzemeler.onayla']);
  assert.deepEqual(devredebildikleri(['malzemeler.onayla']), [], 'bugün yalnız satın alma devredilebilir');
});

test('KIS-V4 (4456): onaycı kendi adına yalnız kendi onaylarını; vekaletle gelen devredilmez; rol yöneticisi herkes adına', () => {
  assert.equal(tanimYetkisiReddi(kisi(1, IKI), 1, IKI), null);
  assert.equal(tanimYetkisiReddi(kisi(1, IKI), 2, IKI), ILETILER.baskasiAdina);
  assert.equal(tanimYetkisiReddi(kisi(1, ['satin-alma.onayla']), 1, IKI), ILETILER.kendiYetkisiYok, 'kendisinde olmayan onay');
  assert.equal(tanimYetkisiReddi(kisi(1, IKI, ['malzemeler.onayla']), 1, IKI), ILETILER.kendiYetkisiYok, 'zincir');
  assert.equal(tanimYetkisiReddi(kisi(9, ['kisiler.rol-yonet']), 2, IKI), null);
});

test('KIS-V4/V6 (4456): satın alma yöneticisi herkes adına yalnız satın alma satırında tanımlar ve iptal eder', () => {
  const ayar = kisi(9, ['satin-alma.ayar']);
  assert.equal(tanimYetkisiReddi(ayar, 2, ['satin-alma.onayla']), null);
  assert.equal(tanimYetkisiReddi(ayar, 2, IKI), ILETILER.baskasiAdina);
  assert.equal(iptalYetkisiVar(ayar, { verenId: 2, islem: 'satin-alma.onayla' }), true);
  assert.equal(iptalYetkisiVar(ayar, { verenId: 2, islem: 'malzemeler.onayla' }), false);
  assert.equal(iptalYetkisiVar(kisi(3, IKI), { verenId: 2, islem: 'malzemeler.onayla' }), false, 'vekil ya da başkası iptal edemez');
  assert.equal(iptalYetkisiVar(kisi(2, []), { verenId: 2, islem: 'malzemeler.onayla' }), true, 'veren');
  assert.equal(iptalYetkisiVar(kisi(9, ['kisiler.rol-yonet']), { verenId: 2, islem: 'finans.onay' }), true);
});

test('KIS-V7: vekilin okuma işlemi eşlemesi yalnız aday onaylar için ve satın almada talep açma', () => {
  assert.equal(VEKIL_OKUMA_ISLEMI['satin-alma.onayla'], 'satin-alma.talep-ac');
  for (const i of VEKALET_ISLEMLERI) assert.ok(VEKIL_OKUMA_ISLEMI[i] !== undefined, `${i} devredilebilir ama vekil okuması yok`);
  for (const i of VEKALET_ISLEMLERI) assert.ok((VEKALET_ADAY_ISLEMLERI as readonly string[]).includes(i));
});
