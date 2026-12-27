import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { PfmeaYayinCevabi } from '#paylasilan/sozlesme/proses.ts';
import type { NcSurumIcerigi } from './sorgular.ts';
import { ncSurumFarki, pfmeaYayinFarki } from './yururluk-kurallari.ts';

const dizi = (s: { yer: string | null; alan: string; eski: string | null; yeni: string | null }[]) => s.map((x) => [x.yer, x.alan, x.eski, x.yeni]);

const PROGRAM = {
  programKimligi: 'O1001', cizimRevizyonKodu: 'A', kontrol: 'heidenhain', makineId: 1, camYazilimi: null, camDosyasi: 'ORN-10.50.cam', sifirNoktasi: null, cevrimSuresiDk: '14.20', aciklama: null,
};
const TAKIM = { tNo: 'T4', malzemeId: 11, tutucu: 'ORN-TUT', cikintiMm: '32.00', islem: 'Finiş' };
const APARAT = { malzemeId: 21, aciklama: null };
const nc = (p: Partial<NcSurumIcerigi> = {}, program: object = {}, takimlar: object[] = [TAKIM], aparatlar: object[] = [APARAT]): NcSurumIcerigi =>
  ({ surum: 2, ad: 'ORN-10.H', operasyonId: 101, opNo: 10, icerik: { program: { ...PROGRAM, ...program }, takimlar, aparatlar } as NcSurumIcerigi['icerik'], ...p });
const ADLAR = { kart: (id: number) => (id === 99 ? null : `ORN-K${id}`), makine: (id: number) => (id === 9 ? null : `ORN-M${id}`) };
const ncFarki = (...y: Parameters<typeof nc>) => dizi(ncSurumFarki(nc(), nc(...y), ADLAR));

describe('onaylanan NC sürümü öncekinden neyle ayrılıyor (4952)', () => {
  test('programın her alanı görünen adıyla yazılır; sürüm numarası fark değildir', () => {
    const degisenler: [object, unknown[]][] = [
      [{ programKimligi: 'O1002' }, ['Program kimliği', 'O1001', 'O1002']], [{ cizimRevizyonKodu: null }, ['Teknik resim revizyonu', 'A', null]], [{ kontrol: 'iso' }, ['Kontrol', 'Heidenhain', 'ISO']],
      [{ makineId: 2 }, ['Tezgâh', 'ORN-M1', 'ORN-M2']], [{ makineId: 9 }, ['Tezgâh', 'ORN-M1', 'No 9']], [{ makineId: null }, ['Tezgâh', 'ORN-M1', null]], [{ camYazilimi: 'ORN-CAM' }, ['CAM yazılımı', null, 'ORN-CAM']],
      [{ camDosyasi: 'ORN-11.cam' }, ['CAM dosyası', 'ORN-10.50.cam', 'ORN-11.cam']], [{ sifirNoktasi: 'Preset 1' }, ['Sıfır noktası', null, 'Preset 1']], [{ cevrimSuresiDk: '15.00' }, ['Çevrim süresi (dk)', '14,2', '15']],
      [{ aciklama: 'ORN' }, ['Açıklama', null, 'ORN']],
      [{ cizimRevizyonKodu: '1.10' }, ['Teknik resim revizyonu', 'A', '1.10']], [{ programKimligi: '12.50' }, ['Program kimliği', 'O1001', '12.50']],
    ];
    for (const [p, beklenen] of degisenler) assert.deepEqual(ncFarki({}, p), [[null, ...beklenen]], JSON.stringify(p));
    assert.deepEqual(ncFarki({ ad: 'ORN-10B.H', opNo: 20 }), [[null, 'Program adı', 'ORN-10.H', 'ORN-10B.H'], [null, 'Operasyon', 'OP 10', 'OP 20']]);
    assert.deepEqual(ncFarki({ surum: 4 }), []);
  });

  test('takım numarasıyla, aparat kartıyla eşlenir', () => {
    assert.deepEqual(ncFarki({}, {}, [{ ...TAKIM, malzemeId: 99, tutucu: null, cikintiMm: '35.50', islem: 'Kaba' }]),
      [['T4', 'Takım', 'ORN-K11', 'No 99'], ['T4', 'Tutucu', 'ORN-TUT', null], ['T4', 'Çıkıntı (mm)', '32', '35,5'], ['T4', 'İşlem', 'Finiş', 'Kaba']]);
    assert.deepEqual(ncFarki({}, {}, [{ ...TAKIM, tNo: 'T5' }]), [['T5', 'Satır', null, 'Eklendi'], ['T4', 'Satır', null, 'Çıkarıldı']]);
    assert.deepEqual(ncFarki({}, {}, [TAKIM], [{ ...APARAT, aciklama: 'Dişli çene' }]), [['Aparat ORN-K21', 'Açıklama', null, 'Dişli çene']]);
    assert.deepEqual(ncFarki({}, {}, [TAKIM], []), [['Aparat ORN-K21', 'Satır', null, 'Çıkarıldı']]);
  });

  test('program kimliği taşımayan eski sürümde eski değer uydurulmaz', () => {
    const { programKimligi: _k, ...eskiProgram } = PROGRAM;
    const eski = nc();
    assert.deepEqual(dizi(ncSurumFarki({ ...eski, icerik: { ...eski.icerik, program: eskiProgram } }, nc(), ADLAR)), [[null, 'Program kimliği', 'Kayıtta yok', 'O1001']]);
  });
});

type Yayin = PfmeaYayinCevabi['icerik'];
type Zincir = Yayin['pfmea']['satirlar'][number];
const ZINCIR: Zincir = {
  zincirNo: 7, sira: 1, operasyonId: 101, opNo: 10, islev: 'Çap işleme', hataTuru: 'Çap büyük', etki: 'Montaj olmaz', siddet: 9, neden: 'Aşınma', olasilik: 4, onleme: null, tespit: 'Ölçüm', tespitPuani: 5,
  balonNo: 1, nedenIsOgesiSira: null, aksiyonlar: [], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, oncelik: 'yuksek', sonraOncelik: null,
};
const AKSIYON: Zincir['aksiyonlar'][number] = {
  tur: 'onleme', metin: 'Takım ömrü', sorumlu: 'Deneme Kişi', sorumluKisiId: 5, gorevId: null, sonGun: '2026-12-30', durum: 'acik', tamamlanma: null, kanit: null, gorevDurumu: null,
};
const OPERASYONLAR: Yayin['operasyonlar'] = [{ opNo: 10, ad: 'Torna', operasyonId: 101, rotada: true }, { opNo: 20, ad: 'Freze', operasyonId: 102, rotada: true }];
const PFMEA: Yayin['pfmea'] = {
  surum: 3, guncelleme: '2026-12-01T08:00:00.000Z', guncelleyen: 'Deneme Kişi', satirlar: [ZINCIR], kapsam: 'ORN- kapsam', baslangic: null, hedefTarih: null, ekip: [{ ad: 'Deneme Kişi', gorev: null }],
  isOgeleri: [{ sira: 1, operasyonId: 101, opNo: 10, tur: 'makine', ad: 'ORN- tezgâh' }],
  islevler: [{ sira: 1, operasyonId: 101, opNo: 10, isOgesiSira: null, metin: 'Çapı işler', balonNo: null }] as Yayin['pfmea']['islevler'],
} as Yayin['pfmea'];
const yayin = (pfmea: Partial<Yayin['pfmea']> = {}, p: Partial<Yayin> = {}): Yayin => ({
  bicim: 1, pfmea: { ...PFMEA, ...pfmea }, balonlar: [{ no: 1, nominal: 'Ø10', sinif: null, kritik: false }], operasyonlar: OPERASYONLAR,
  bosOperasyonlar: [{ operasyonId: 102, opNo: 20, ad: 'Freze', gerekce: 'ORN- gerekmez' }], ...p,
});
const pfmeaFarki = (...y: Parameters<typeof yayin>) => dizi(pfmeaYayinFarki(yayin(), yayin(...y)));

describe('yayınlanan PFMEA öncekinden neyle ayrılıyor (4952)', () => {
  test('hata zincirinin her alanı zincir numarasıyla yazılır; sırası, sürüm ve güncelleyen fark değildir', () => {
    const degisenler: [Partial<Zincir>, unknown[]][] = [
      [{ operasyonId: 102, opNo: 20 }, ['Operasyon', 'OP 10 Torna', 'OP 20 Freze']], [{ islev: null }, ['İşlev', 'Çap işleme', null]], [{ etki: 'Sızdırır' }, ['Hata etkisi', 'Montaj olmaz', 'Sızdırır']],
      [{ siddet: 8 }, ['Şiddet', '9', '8']], [{ neden: 'Isı' }, ['Neden', 'Aşınma', 'Isı']], [{ olasilik: 3 }, ['Olasılık', '4', '3']], [{ onleme: 'ORN' }, ['Önleme', null, 'ORN']], [{ tespit: null }, ['Tespit', 'Ölçüm', null]],
      [{ tespitPuani: 2 }, ['Tespit puanı', '5', '2']], [{ balonNo: 2 }, ['Balon', '1', '2']], [{ nedenIsOgesiSira: 1 }, ['Nedenin iş öğesi', null, '1']], [{ sonraSiddet: 8 }, ['Aksiyon sonrası şiddet', null, '8']],
      [{ sonraOlasilik: 2 }, ['Aksiyon sonrası olasılık', null, '2']], [{ sonraTespit: 2 }, ['Aksiyon sonrası tespit puanı', null, '2']], [{ gerekce: 'ORN' }, ['Gerekçe', null, 'ORN']],
      [{ oncelik: 'orta' }, ['Öncelik', 'Yüksek', 'Orta']], [{ sonraOncelik: 'dusuk' }, ['Aksiyon sonrası öncelik', null, 'Düşük']],
      [{ aksiyonlar: [AKSIYON] }, ['Aksiyonlar', null, 'Önleme: Takım ömrü, Deneme Kişi, 2026-12-30, Açık']],
    ];
    for (const [z, beklenen] of degisenler) assert.deepEqual(pfmeaFarki({ satirlar: [{ ...ZINCIR, ...z }] }), [['Hata zinciri 7: Çap büyük', ...beklenen]], JSON.stringify(z));
    assert.deepEqual(pfmeaFarki({ satirlar: [{ ...ZINCIR, sira: 4 }], surum: 9, guncelleme: '2026-12-02T08:00:00.000Z', guncelleyen: 'Başka' }), []);
    assert.deepEqual(pfmeaFarki({ satirlar: [ZINCIR, { ...ZINCIR, zincirNo: 8, hataTuru: 'Çapak' }] }), [['Hata zinciri 8: Çapak', 'Satır', null, 'Eklendi']]);
  });

  test('aksiyonun görev bağı ve görevin durumu fark değildir; türü ve tamamlanması farktır', () => {
    const aksiyonlu = (a: Partial<typeof AKSIYON>) => yayin({ satirlar: [{ ...ZINCIR, aksiyonlar: [{ ...AKSIYON, ...a }] }] });
    const fark = (a: Partial<typeof AKSIYON>) => dizi(pfmeaYayinFarki(aksiyonlu({}), aksiyonlu(a))).map((x) => x[3]);
    assert.deepEqual(fark({ gorevId: 3, gorevDurumu: 'suruyor' }), []);
    assert.deepEqual(fark({ tur: 'tespit' }), ['Tespit: Takım ömrü, Deneme Kişi, 2026-12-30, Açık']);
    assert.deepEqual(fark({ durum: 'tamam', tamamlanma: '2026-12-28', kanit: 'ORN-R1' }), ['Önleme: Takım ömrü, Deneme Kişi, 2026-12-30, Tamamlandı, 2026-12-28, ORN-R1']);
  });

  test('planlama, yapı, balon ve zincirsiz operasyon gerekçesi', () => {
    assert.deepEqual(pfmeaFarki({ kapsam: 'ORN- geniş', baslangic: '2026-12-01', hedefTarih: '2027-01-15', ekip: [{ ad: 'Deneme Kişi', gorev: 'Lider' }] } as Partial<Yayin['pfmea']>), [
      [null, 'Kapsam', 'ORN- kapsam', 'ORN- geniş'], [null, 'Başlangıç', null, '2026-12-01'], [null, 'Hedef tarih', null, '2027-01-15'], [null, 'Ekip', 'Deneme Kişi', 'Deneme Kişi (Lider)']]);
    assert.deepEqual(pfmeaFarki({ isOgeleri: [{ ...PFMEA.isOgeleri[0]!, tur: 'insan', ad: 'Operatör' }], islevler: [{ ...PFMEA.islevler[0]!, metin: 'Delik deler' }] }),
      [['İş öğesi 1', 'Tür', 'Makine', 'İnsan'], ['İş öğesi 1', 'Adı', 'ORN- tezgâh', 'Operatör'], ['İşlev 1', 'İşlev', 'Çapı işler', 'Delik deler']]);
    assert.deepEqual(pfmeaFarki({}, { balonlar: [{ no: 1, nominal: 'Ø11', sinif: 'CC', kritik: true }], bosOperasyonlar: [{ operasyonId: 102, opNo: 20, ad: 'Freze', gerekce: 'ORN- başka' }] }), [
      ['OP 20 Freze: hata zinciri yok', 'Gerekçe', 'ORN- gerekmez', 'ORN- başka'], ['Balon 1', 'Ölçü', 'Ø10', 'Ø11'], ['Balon 1', 'Sınıf', null, 'CC'], ['Balon 1', 'Kritik', 'Hayır', 'Evet']]);
  });

  test('yalnız numarası yeniden dizilen operasyon fark değildir; rotaya giren operasyon farktır', () => {
    const yeniden = OPERASYONLAR.map((o) => ({ ...o, opNo: o.opNo * 10 }));
    assert.deepEqual(pfmeaFarki({ satirlar: [{ ...ZINCIR, opNo: 100 }], isOgeleri: [{ ...PFMEA.isOgeleri[0]!, opNo: 100 }], islevler: [{ ...PFMEA.islevler[0]!, opNo: 100 }] }, { operasyonlar: yeniden }), []);
    assert.deepEqual(pfmeaFarki({}, { operasyonlar: [...OPERASYONLAR, { opNo: 30, ad: 'Taşlama', operasyonId: 103, rotada: true }] }),
      [[null, 'Operasyonlar', 'OP 10 Torna, OP 20 Freze', 'OP 10 Torna, OP 20 Freze, OP 30 Taşlama']]);
  });

  test('operasyon kimliği taşımayan eski yayınla karşılaştırma numarayladır: içerik aynıysa fark yoktur', () => {
    const kimliksiz = <T extends object>(l: readonly T[]) => l.map((x) => ({ ...x, operasyonId: null }));
    const eski = yayin({ satirlar: kimliksiz(PFMEA.satirlar), isOgeleri: kimliksiz(PFMEA.isOgeleri), islevler: kimliksiz(PFMEA.islevler) }, { operasyonlar: kimliksiz(OPERASYONLAR) });
    assert.deepEqual(dizi(pfmeaYayinFarki(eski, yayin())), []);
    assert.deepEqual(dizi(pfmeaYayinFarki(eski, yayin({ satirlar: [{ ...ZINCIR, operasyonId: 102, opNo: 20 }] }))), [['Hata zinciri 7: Çap büyük', 'Operasyon', 'OP 10 Torna', 'OP 20 Freze']]);
  });
});
