import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HATALI_KURUL_ISLEMLERI, HATALI_KURUL_YERINE, type HataliKurulBirimi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import {
  hataliImzaEngeli, hataliImzaGerekceIster, hataliKurulDurumu, hataliKurulHakki, hataliKurulSonucu,
  type HataliKurulGirdisi, type HataliKurulImzasi, type HataliKurulKisisi,
} from './kurallar.ts';

const kisi = (id: number, ...birimler: HataliKurulBirimi[]): HataliKurulKisisi => ({ id, sistemYoneticisi: false, islemler: birimler.map((b) => HATALI_KURUL_ISLEMLERI[b]) });
const YAZAN = kisi(1, 'kalite');
const URETIM = kisi(2, 'uretim');
const KYM = kisi(3, 'kalite-yonetim');
const SATIN = kisi(4, 'satin-alma');
const CAM = kisi(5, 'cam');
const GM = kisi(6, 'genel-mudur');
const YONETICI: HataliKurulKisisi = { id: 9, sistemYoneticisi: true, islemler: [HATALI_KURUL_YERINE] };
const YABANCI = kisi(20);
const HEPSI = [YAZAN, URETIM, KYM, SATIN, CAM, GM, YONETICI, YABANCI];
const imza = (birim: HataliKurulBirimi, k: HataliKurulKisisi, ek: Partial<HataliKurulImzasi> = {}): HataliKurulImzasi => ({ birim, karar: 'onay', kisiId: k.id, yerine: false, ...ek });
const kurul = (ek: Partial<HataliKurulGirdisi> = {}): HataliKurulGirdisi => ({ ciddiyet: 'Majör', acik: true, yazanKisiId: YAZAN.id, imzalar: [imza('kalite', YAZAN)], kisiler: HEPSI, ...ek });
const haller = (g: HataliKurulGirdisi) => hataliKurulDurumu(g).map((s) => `${s.birim}:${s.hal}`);
const engel = (g: HataliKurulGirdisi, b: HataliKurulBirimi, k: HataliKurulKisisi) => hataliImzaEngeli(g, b, k);

describe('hatalı parça kurulu', () => {
  it('KR-2, KR-3: majörde üretim imzalamadan kalite yönetim imzalayamaz', () => {
    const g = kurul();
    assert.deepEqual(haller(g), ['kalite:uygun', 'uretim:bekliyor', 'kalite-yonetim:sirada']);
    assert.deepEqual(engel(g, 'kalite-yonetim', KYM), { tur: 'cakisma', ileti: 'Önce değerlendirmeler tamamlanmalı.' });
    assert.equal(hataliKurulHakki(hataliKurulDurumu(g), KYM.id), null);
    assert.equal(engel(g, 'uretim', URETIM), null);
    const sonra = kurul({ imzalar: [...g.imzalar, imza('uretim', URETIM)] });
    assert.deepEqual(haller(sonra), ['kalite:uygun', 'uretim:uygun', 'kalite-yonetim:bekliyor']);
    assert.deepEqual(hataliKurulHakki(hataliKurulDurumu(sonra), KYM.id), { birim: 'kalite-yonetim', yerine: false });
    assert.equal(engel(sonra, 'kalite-yonetim', KYM), null);
  });

  it('KR-4: kritikte beş değerlendirme biter, sonra genel müdür; değerlendirmelerde sıra yok', () => {
    const dort = [imza('kalite', YAZAN), imza('cam', CAM), imza('kalite-yonetim', KYM), imza('satin-alma', SATIN)];
    const g = kurul({ ciddiyet: 'Kritik', imzalar: dort });
    assert.deepEqual(haller(g), ['kalite:uygun', 'uretim:bekliyor', 'satin-alma:uygun', 'cam:uygun', 'kalite-yonetim:uygun', 'genel-mudur:sirada']);
    assert.equal(hataliKurulSonucu('Kritik', dort), null);
    const bes = [...dort, imza('uretim', URETIM)];
    assert.equal(engel(kurul({ ciddiyet: 'Kritik', imzalar: bes }), 'genel-mudur', GM), null);
    assert.equal(hataliKurulSonucu('Kritik', bes), null);
    assert.equal(hataliKurulSonucu('Kritik', [...bes, imza('genel-mudur', GM)]), 'onaylandi');
  });

  it('KR-5: tek ret kurulu kapatır; kapalı kurula imza eklenmez', () => {
    const imzalar = [imza('kalite', YAZAN), imza('uretim', URETIM, { karar: 'ret' })];
    assert.equal(hataliKurulSonucu('Majör', imzalar), 'reddedildi');
    const g = kurul({ acik: false, imzalar });
    assert.deepEqual(haller(g), ['kalite:uygun', 'uretim:uygun-degil', 'kalite-yonetim:imzalanmadi']);
    assert.equal(engel(g, 'kalite-yonetim', KYM)?.tur, 'cakisma');
  });

  it('KR-6: birimde kimse yoksa yönetici yerine imzalar; bayrak ya da işlem tek başına yetmez', () => {
    const kisiler = HEPSI.filter((k) => k !== URETIM);
    const g = kurul({ kisiler });
    assert.deepEqual(haller(g), ['kalite:uygun', 'uretim:yetkilisiz', 'kalite-yonetim:sirada']);
    assert.deepEqual(hataliKurulHakki(hataliKurulDurumu(g), YONETICI.id), { birim: 'uretim', yerine: true });
    assert.equal(engel(g, 'uretim', YONETICI), null);
    for (const yarim of [{ ...YONETICI, sistemYoneticisi: false }, { ...YONETICI, islemler: [] }]) {
      const y = kurul({ kisiler: [...kisiler.filter((k) => k !== YONETICI), yarim] });
      assert.equal(haller(y)[1], 'uretim:imzacisiz');
      assert.equal(engel(y, 'uretim', yarim)?.tur, 'yetki');
    }
  });

  it('KR-7: her ret kendi iletisiyle', () => {
    assert.deepEqual(engel(kurul(), 'uretim', YONETICI), { tur: 'cakisma', ileti: 'Üretim biriminin yetkilisi var; yerine imzalanamaz.' });
    const ikili = kisi(1, 'kalite', 'uretim');
    const yazan = kurul({ kisiler: [ikili, ...HEPSI.slice(1)] });
    assert.deepEqual(engel(yazan, 'uretim', ikili), { tur: 'cakisma', ileti: 'Kararı siz yazdınız; aynı karara başka imza veremezsiniz.' });
    const cift = kisi(2, 'uretim', 'cam');
    const kritik = kurul({ ciddiyet: 'Kritik', imzalar: [imza('kalite', YAZAN), imza('uretim', cift)], kisiler: [YAZAN, cift, KYM, SATIN, GM, YONETICI] });
    assert.deepEqual(engel(kritik, 'cam', cift), { tur: 'cakisma', ileti: 'Bu kurulda başka imzanız var; bu birimi başka biri imzalar.' });
    assert.deepEqual(engel(kurul(), 'uretim', YABANCI), { tur: 'yetki', ileti: 'Kurul imzası verme yetkiniz yok.' });
    assert.deepEqual(engel(kurul(), 'uretim', CAM), { tur: 'yetki', ileti: 'Üretim adına imza yetkiniz yok.' });
    assert.equal(engel(kurul(), 'cam', CAM)?.tur, 'cakisma');
    assert.deepEqual(engel(kurul({ imzalar: [imza('kalite', YAZAN), imza('uretim', URETIM)] }), 'uretim', URETIM), { tur: 'cakisma', ileti: 'Üretim imzaladı; birim bir kez imzalar.' });
  });

  it('KR-7: kararı yazan sistem yöneticisi boş birimin yerine de imzalayamaz', () => {
    const g = kurul({ yazanKisiId: YONETICI.id, imzalar: [], kisiler: [YAZAN, KYM, YONETICI] });
    assert.deepEqual(haller(g), ['kalite:bekliyor', 'uretim:imzacisiz', 'kalite-yonetim:sirada']);
    assert.equal(engel(g, 'uretim', YONETICI)?.tur, 'cakisma');
  });

  it('KR-7: kararı yazan başka birimin de yetkilisiyse o birim ondan beklenmez; yetkilisiz sayılır, yönetici imzalar', () => {
    const cift = kisi(1, 'kalite', 'uretim', 'kalite-yonetim');
    const g = kurul({ kisiler: [cift, YONETICI] });
    const satirlar = hataliKurulDurumu(g);
    assert.deepEqual(haller(g), ['kalite:uygun', 'uretim:yetkilisiz', 'kalite-yonetim:sirada']);
    assert.equal(hataliKurulHakki(satirlar, cift.id), null);
    assert.deepEqual(hataliKurulHakki(satirlar, YONETICI.id), { birim: 'uretim', yerine: true });
    // Kalite kontrol yetkisi olmayan yazanın hiç imzası yoktur; kendi birimi yine ondan beklenmez.
    const imzasiz = kurul({ kisiler: [kisi(1, 'uretim'), YONETICI], imzalar: [] });
    assert.deepEqual(haller(imzasiz), ['kalite:yetkilisiz', 'uretim:yetkilisiz', 'kalite-yonetim:sirada']);
    const sonda = kurul({ kisiler: [cift, YONETICI], imzalar: [imza('kalite', cift), imza('uretim', URETIM)] });
    assert.deepEqual(haller(sonda), ['kalite:uygun', 'uretim:uygun', 'kalite-yonetim:yetkilisiz']);
  });
  it('KR-18: tek kişi iki birimin yetkilisiyse öteki birim yetkilisiz kalır, yönetici imzalar', () => {
    const cift = kisi(2, 'uretim', 'cam');
    const g = kurul({ ciddiyet: 'Kritik', imzalar: [imza('kalite', YAZAN), imza('uretim', cift)], kisiler: [YAZAN, cift, KYM, SATIN, GM, YONETICI] });
    assert.equal(hataliKurulDurumu(g).find((s) => s.birim === 'cam')?.hal, 'yetkilisiz');
    assert.equal(engel(g, 'cam', YONETICI), null);
  });

  it('KR-18: yönetici birden çok değerlendirmeyi yerine imzalar, onayı ise başka imzası varsa imzalayamaz', () => {
    const kisiler = [YAZAN, KYM, YONETICI];
    const yerine = imza('uretim', YONETICI, { yerine: true });
    const kritik = kurul({ ciddiyet: 'Kritik', imzalar: [imza('kalite', YAZAN), yerine], kisiler });
    assert.equal(engel(kritik, 'cam', YONETICI), null);
    const majorOnaycisiz = kurul({ imzalar: [imza('kalite', YAZAN), yerine], kisiler: [YAZAN, YONETICI] });
    assert.equal(haller(majorOnaycisiz)[2], 'kalite-yonetim:imzacisiz');
    assert.equal(engel(majorOnaycisiz, 'kalite-yonetim', YONETICI)?.tur, 'cakisma');
    const imzasiz = kurul({ imzalar: [imza('kalite', YAZAN), imza('uretim', URETIM)], kisiler: [YAZAN, URETIM, YONETICI] });
    assert.equal(engel(imzasiz, 'kalite-yonetim', YONETICI), null);
  });

  it('yerine imza atan yönetici aynı kurulda onay biriminin yetkilisi olsa da onaylayamaz', () => {
    const y: HataliKurulKisisi = { ...YONETICI, islemler: [HATALI_KURUL_YERINE, HATALI_KURUL_ISLEMLERI['kalite-yonetim']] };
    const g = kurul({ imzalar: [imza('kalite', YAZAN), imza('uretim', y, { yerine: true })], kisiler: [YAZAN, y] });
    assert.equal(haller(g)[2], 'kalite-yonetim:imzacisiz');
  });

  it('kararı kalite kontrol yetkisi olmayan yazdıysa kalite imzası ayrıca beklenir', () => {
    assert.deepEqual(haller(kurul({ yazanKisiId: 30, imzalar: [] })), ['kalite:bekliyor', 'uretim:bekliyor', 'kalite-yonetim:sirada']);
  });

  it('ret ve yerine imza gerekçe ister', () => {
    assert.deepEqual([hataliImzaGerekceIster('onay', false), hataliImzaGerekceIster('onay', true), hataliImzaGerekceIster('ret', false)], [false, true, true]);
  });
});
