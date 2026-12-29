import { describe, expect, it } from 'vitest';
import type { PlanCanliOzeti } from '#paylasilan/sozlesme/plan.ts';
import { gunFarki, planFarki, seritDurumu, seritOzeti, sonCanliyaAlmaMetni } from './plan-seridi.ts';
import type { EkranYerlesimi } from './veri.ts';
import type { PlanMotoru } from '../kopru.ts';

const is = (anahtar: string, ek: Partial<PlanCanliOzeti['kuyruklar'][number]['isler'][number]> = {}) => ({ anahtar, dondurulmus: false, sabit: false, ...ek });
const PLANLANACAK = ['A|10', 'B|10', 'C|10', 'D|10', 'E|10', 'K|10'];
const canli = (kuyruklar: PlanCanliOzeti['kuyruklar'], ek: Partial<PlanCanliOzeti> = {}): PlanCanliOzeti =>
  ({ planSurumu: 3, sonCanliyaAlma: null, kuyruklar, planlanacak: PLANLANACAK, ...ek });
const yer = (makineId: number | null, saat: string) => [{ makineId, baslangic: `2026-10-26T${saat}:00.000Z` }];
const kisiYer = (kisiId: number, saat: string) => [{ makineId: null, kisiId, baslangic: `2026-10-26T${saat}:00.000Z` }];
const surum = (planSurumu: number, kisi: string | null = null) =>
  ({ planSurumu, sonCanliyaAlma: kisi === null ? null : { zaman: '2026-10-25T07:15:00.000Z', kisi } });

describe('plan şeridi: motor yerleşimi ile canlı plan farkı (eski sayım, 492/2 a)', () => {
  it('aynı makine ve sıra fark değildir; canlıda olmayan iş "yok", başka makine ve ters sıra "farklı" sayılır', () => {
    const c = canli([{ makineId: 1, isler: [is('A|10'), is('B|10')] }, { makineId: 2, isler: [is('C|10')] }]);
    expect(planFarki(c, { 'A|10': yer(1, '08:00'), 'B|10': yer(1, '09:00'), 'C|10': yer(2, '08:00') })).toMatchObject({ yok: 0, farkli: 0 });
    const y: EkranYerlesimi = { 'B|10': yer(1, '08:00'), 'A|10': yer(1, '09:00'), 'C|10': yer(1, '10:00'), 'D|10': yer(2, '08:00') };
    expect(planFarki(c, y)).toMatchObject({ yok: 1, farkli: 3 });
  });

  it('canlıda kilitli iş sayılmaz; canlıda dondurulmuş duran iş farklıdır; yerleşemeyen bölünmüş iş "yok" sayılmaz', () => {
    const c = canli([{ makineId: 1, isler: [is('A|10', { sabit: true }), is('B|10', { dondurulmus: true })] }],
      { yersizBolmeler: [{ anahtar: 'E|10', parcalar: [{ no: 1, adet: 2 }] }] });
    expect(planFarki(c, { 'A|10': yer(2, '08:00'), 'B|10': yer(1, '09:00'), 'E|10~1': yer(1, '10:00') })).toMatchObject({ yok: 0, farkli: 1 });
  });

  it('emirde karşılığı olmayan adım sayılmaz, uyarı listesine girer', () => {
    const c = canli([{ makineId: 1, isler: [is('A|10')] }], { kisiKuyruklari: [] });
    expect(planFarki(c, { 'A|10': yer(1, '08:00'), 'Z|20': yer(1, '09:00') })).toEqual({ yok: 0, farkli: 0, emirdeYok: ['Z OP 20'] });
  });

  it('4476: kişiye yerleşmiş ve canlıda aynı kişide olan adım fark değildir; canlıda olmayan kişi adımı "yok" sayılır', () => {
    const c = canli([{ makineId: 1, isler: [is('A|10')] }], { kisiKuyruklari: [{ kisiId: 7, isler: [is('K|10'), is('D|10')] }] });
    expect(planFarki(c, { 'A|10': yer(1, '08:00'), 'K|10': kisiYer(7, '08:00'), 'D|10': kisiYer(7, '09:00') })).toEqual({ yok: 0, farkli: 0, emirdeYok: [] });
    expect(planFarki(c, { 'K|10': kisiYer(7, '08:00'), 'D|10': kisiYer(7, '09:00'), 'E|10': kisiYer(7, '10:00') })).toMatchObject({ yok: 1, farkli: 0 });
  });

  it('4476: kişi adımı başka kişide ya da kişinin kuyruğunda başka sırada "farklı" sayılır; makine kuyruğuyla karışmaz', () => {
    const c = canli([{ makineId: 7, isler: [is('A|10')] }], { kisiKuyruklari: [{ kisiId: 7, isler: [is('K|10'), is('D|10')] }] });
    expect(planFarki(c, { 'K|10': kisiYer(8, '08:00'), 'D|10': kisiYer(7, '09:00') })).toMatchObject({ yok: 0, farkli: 1 });
    expect(planFarki(c, { 'D|10': kisiYer(7, '08:00'), 'K|10': kisiYer(7, '09:00') })).toMatchObject({ yok: 0, farkli: 2 });
    expect(planFarki(c, { 'A|10': kisiYer(7, '08:00') })).toMatchObject({ yok: 0, farkli: 1 });
  });

  it('4476: hiç canlıya alınmamış emrin kişi adımları "canlı planda yok" sayılır', () => {
    expect(planFarki(canli([], { kisiKuyruklari: [] }), { 'K|10': kisiYer(7, '08:00'), 'D|10': kisiYer(7, '09:00') })).toMatchObject({ yok: 2, farkli: 0 });
  });

  it('4476: bölünmüş kişi işi parçalarıyla karşılaştırılır', () => {
    const c = canli([], { kisiKuyruklari: [{ kisiId: 7, isler: [is('K|10', { parca: { no: 1, adet: 3 } })] }, { kisiId: 8, isler: [is('K|10', { parca: { no: 2, adet: 2 } })] }] });
    const y = { 'K|10~1': kisiYer(7, '08:00'), 'K|10~2': kisiYer(8, '08:00') };
    expect(planFarki(c, y, { 'K|10~1': 3, 'K|10~2': 2 })).toMatchObject({ yok: 0, farkli: 0 });
    expect(planFarki(c, { 'K|10~1': kisiYer(8, '08:00'), 'K|10~2': kisiYer(8, '09:00') }, { 'K|10~1': 3, 'K|10~2': 2 })).toMatchObject({ yok: 0, farkli: 1 });
    expect(planFarki(c, y, { 'K|10~1': 4, 'K|10~2': 1 })).toMatchObject({ yok: 0, farkli: 2 });
  });

  it('4476: kişiyi göndermeyen eski sunucu cevabında kişi adımı karşılaştırılmaz', () => {
    const c = canli([{ makineId: 1, isler: [is('A|10')] }]);
    expect(planFarki(c, { 'A|10': yer(1, '08:00'), 'K|10': yer(null, '08:00'), 'D|10': kisiYer(7, '08:00') })).toEqual({ yok: 0, farkli: 0, emirdeYok: [] });
  });

  it('bölünmüş iş parça anahtarıyla eşleşir; motorun parça adedi canlıdan farklıysa farklıdır, adedi yoksa (yazılamaz) sayılmaz', () => {
    const c = canli([{ makineId: 1, isler: [is('A|10', { parca: { no: 1, adet: 3 } })] }, { makineId: 2, isler: [is('A|10', { parca: { no: 2, adet: 2 } })] }]);
    const y = { 'A|10~1': yer(1, '08:00'), 'A|10~2': yer(2, '08:00') };
    expect(planFarki(c, y)).toMatchObject({ yok: 0, farkli: 0 });
    expect(planFarki(c, y, { 'A|10~1': 3, 'A|10~2': 2 })).toMatchObject({ yok: 0, farkli: 0 });
    expect(planFarki(c, y, { 'A|10~1': 4, 'A|10~2': 1 })).toMatchObject({ yok: 0, farkli: 2 });
    expect(planFarki(c, { ...y, 'A|10~3': yer(1, '09:00') }, { 'A|10~1': 3, 'A|10~2': 2, 'A|10~3': null })).toMatchObject({ yok: 0, farkli: 0 });
  });
});

describe('plan şeridi: durum', () => {
  const c = canli([{ makineId: 1, isler: [is('A|10')] }]);
  it('fark yoksa plan canlı, eski metinle', () => {
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00') }, surum(3)))
      .toMatchObject({ tur: 'canli', rozet: 'PLAN CANLI', degisiklik: 0, motorFarki: 0, metin: 'Terminal ve Üretim bu ekrandaki sırayı kullanıyor.' });
  });
  it('canlı plan varken motor farkı canlıya alınmadı demez: plan canlı, motor farkı ayrı sayı (500 a)', () => {
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00'), 'B|10': yer(1, '09:00') }, null)).toMatchObject({
      tur: 'canli', rozet: 'PLAN CANLI', degisiklik: 0, motorFarki: 1, parca: '1 iş canlı planda yok',
      metin: 'Terminal ve Üretim canlı planın sırasını kullanıyor.',
    });
    const kilitli = canli([], { sonCanliyaAlma: { zaman: '2026-10-24T09:30:00.000Z', kisi: 'Deneme 1' } });
    expect(seritDurumu(kilitli, { 'A|10': yer(1, '08:00') }, null)).toMatchObject({ tur: 'canli', motorFarki: 1 });
  });
  it('hiç canlı plan yoksa canlıya alınmadı ve motor önerisinin iş sayısı', () => {
    const bos = canli([]);
    expect(seritDurumu(bos, { 'A|10': yer(1, '08:00') }, null))
      .toMatchObject({ tur: 'bekliyor', rozet: 'CANLIYA ALINMADI', degisiklik: 1, motorFarki: 0, parca: '1 iş canlı planda yok' });
    expect(seritDurumu(bos, {}, null)).toMatchObject({ tur: 'canli', rozet: 'PLAN CANLI', degisiklik: 0 });
  });
  it('motorun rota ve bölme durumları uyarıdır, sayılmaz (493/2 a)', () => {
    const motor = { parcaAdetleri: {}, yerlesmeyen: [], emirler: [
      { uretimEmriId: 1, emirNo: 'A', teslim: null, bitis: null, bollukGun: null, rotaEski: true, bolmeYazilamaz: [10] },
      { uretimEmriId: 2, emirNo: 'B', teslim: null, bitis: null, bollukGun: null, rotaEski: false, bolmeYazilamaz: [] },
    ] };
    const d = seritDurumu(c, { 'A|10': yer(1, '08:00') }, null, motor);
    expect(d).toMatchObject({ tur: 'canli', degisiklik: 0 });
    expect(d.uyarilar).toEqual([
      '1 bölünmüş iş canlıya alınmaz (A OP 10): adımın adedi plandan okunamadı ya da bir parça bir tam adetten az kaldı; iş kartında parçaları birleştirip yeniden bölün.',
    ]);
  });
  const yerlesmeyenli = (yerlesmeyen: PlanMotoru['yerlesmeyen']): PlanMotoru => ({ parcaAdetleri: {}, emirler: [], yerlesmeyen });
  it('4476: makine uyarısı yalnız makineli istasyonda makinesi olmadığı için yerleşmeyen adımda çıkar; canlı durumda da yazılır', () => {
    const motor = yerlesmeyenli([{ emirNo: 'K', opNo: 10, neden: 'ORN-IST istasyonunda aktif makine yok.', nedenKodu: 'makine-yok' }]);
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00') }, null, motor).uyarilar)
      .toEqual(['1 adım makinesi olmayan istasyonda, canlıya alınmaz (K OP 10): istasyona makine tanımlayın ya da rotada adımın makinesini seçin.']);
  });
  it('4476: emirde planlanacak olmayan adımın yerleşmeme nedeni uyarı olmaz', () => {
    const motor = yerlesmeyenli([
      { emirNo: 'Z', opNo: 90, neden: 'ORN-FREZE istasyonunda aktif makine yok.', nedenKodu: 'makine-yok' },
      { emirNo: 'Z', opNo: 91, neden: 'ORN-TESVIYE istasyonunda yetkin kişi yok.', nedenKodu: 'yetkin-kisi-yok' },
    ]);
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00') }, null, motor).uyarilar).toEqual([]);
  });
  it('4476: vardiyası seçilmemiş kişi nedeni de motorun cümlesiyle uyarı olur', () => {
    const motor = yerlesmeyenli([{ emirNo: 'K', opNo: 10, neden: 'ORN-GKK istasyonundaki yetkin kişilerin hiçbirinin vardiyası seçilmemiş.', nedenKodu: 'kisi-vardiyasiz' }]);
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00') }, null, motor).uyarilar)
      .toEqual(['1 adım yerleşmedi (K OP 10): ORN-GKK istasyonundaki yetkin kişilerin hiçbirinin vardiyası seçilmemiş.']);
  });
  it('5525: iş merkezi kapalı olduğu için yerleşmeyen adım da motorun cümlesiyle uyarı olur', () => {
    const motor = yerlesmeyenli([{ emirNo: 'K', opNo: 10, neden: 'ORN-MERKEZ iş merkezinde açık vardiya yok.', nedenKodu: 'is-merkezi-kapali' }]);
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00') }, null, motor).uyarilar).toEqual(['1 adım yerleşmedi (K OP 10): ORN-MERKEZ iş merkezinde açık vardiya yok.']);
  });
  it('4476: kişi adımı başka kişideyse fark metni kişiyi de söyler', () => {
    const k = canli([], { sonCanliyaAlma: { zaman: '2026-10-24T09:30:00.000Z', kisi: 'Deneme 1' }, kisiKuyruklari: [{ kisiId: 7, isler: [is('K|10')] }] });
    expect(seritDurumu(k, { 'K|10': kisiYer(8, '08:00') }, null, yerlesmeyenli([])))
      .toMatchObject({ tur: 'canli', motorFarki: 1, parca: '1 iş canlıda başka sırada, makinede ya da kişide' });
  });
  it('4476: kişiye yerleşmiş ve canlıda olan adım hiçbir uyarıya ve fark sayısına girmez', () => {
    const k = canli([{ makineId: 1, isler: [is('A|10')] }], { kisiKuyruklari: [{ kisiId: 7, isler: [is('K|10')] }] });
    expect(seritDurumu(k, { 'A|10': yer(1, '08:00'), 'K|10': kisiYer(7, '08:00') }, null, yerlesmeyenli([])))
      .toMatchObject({ tur: 'canli', motorFarki: 0, parca: '', uyarilar: [] });
  });
  it('4476: eski sunucu cevabıyla (kisiId ve kisiKuyruklari yok) kişi adımı "makine tanımlayın" uyarısı vermez', () => {
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00'), 'K|10': yer(null, '08:00') }, null)).toMatchObject({ tur: 'canli', motorFarki: 0, uyarilar: [] });
  });
  it('4476: insanlı istasyonda yetkin ya da vardiyalı kişi yoksa motorun kendi nedeni yazılır', () => {
    const motor = yerlesmeyenli([
      { emirNo: 'K', opNo: 10, neden: 'ORN-TESVIYE istasyonunda yetkin kişi yok.', nedenKodu: 'yetkin-kisi-yok' },
      { emirNo: 'D', opNo: 10, neden: 'ORN-TESVIYE istasyonunda yetkin kişi yok.', nedenKodu: 'yetkin-kisi-yok' },
      { emirNo: 'E', opNo: 10, neden: 'Malzemesi planlama ufkunda karşılanmıyor.', nedenKodu: 'malzeme' },
    ]);
    expect(seritDurumu(c, { 'A|10': yer(1, '08:00') }, null, motor).uyarilar)
      .toEqual(['2 adım yerleşmedi (K OP 10, D OP 10): ORN-TESVIYE istasyonunda yetkin kişi yok.']);
  });
  it('sürüm değiştiyse plan değişti, kimin ne zaman canlıya aldığıyla; motor yerleşimi okunamazsa fark gösterilmez', () => {
    const d = seritDurumu(c, {}, surum(4, 'Deneme 2'));
    expect(d).toMatchObject({ tur: 'degisti', rozet: 'PLAN DEĞİŞTİ' });
    expect(d.metin).toMatch(/^Plan başkası tarafından canlıya alındı \(Deneme 2, 25\.10\.2026 \d\d:15\)\. Ekranı yenileyin/);
    expect(seritDurumu(c, {}, surum(4)).metin).toMatch(/^Plan başkası tarafından canlıya alındı\. /);
    expect(seritDurumu(c, null, surum(3))).toMatchObject({ tur: 'canli', degisiklik: 0, uyarilar: ['Plan motorunun yerleşimi okunamadı; motor önerisiyle fark gösterilemiyor.'] });
    expect(seritDurumu(canli([]), null, surum(3))).toMatchObject({ tur: 'bekliyor', rozet: 'CANLIYA ALINMADI', degisiklik: 0 });
  });
  it('son canlıya alma metni', () => {
    expect(sonCanliyaAlmaMetni(c)).toBe('Plan henüz hiç canlıya alınmadı');
    expect(sonCanliyaAlmaMetni({ ...c, sonCanliyaAlma: { zaman: '2026-10-24T09:30:00.000Z', kisi: 'Deneme 1' } })).toMatch(/^Son canlıya alma: 24\.10\.2026 \d\d:30, Deneme 1$/);
  });
});

describe('4101-3 şerit özeti: canlı planın tazeliği ve motor farkı birlikte söylenir', () => {
  const simdi = new Date(2026, 11, 1, 14, 0);
  const alinan = (gun: number) => canli([{ makineId: 1, isler: [is('A|10')] }], { sonCanliyaAlma: { zaman: new Date(2026, 11, 1 - gun, 10, 55).toISOString(), kisi: 'Deneme 1' } });
  const durumu = (c: PlanCanliOzeti, fark: number) => ({ ...seritDurumu(c, null, null), uyarilar: [], motorFarki: fark, parca: fark ? `${String(fark)} iş canlı planda yok` : '' });

  it('bugün alınan ve motorla aynı plan "Plan güncel"; dün alınan "Plan dünden"; iki gün ve üstü "Plan güncel değil"', () => {
    expect(seritOzeti(durumu(alinan(0), 0), alinan(0), simdi)).toMatchObject({ ton: 'guncel', rozet: 'Plan güncel', ek: 'bugün', motor: null, planlamaBagi: false });
    expect(seritOzeti(durumu(alinan(1), 0), alinan(1), simdi)).toMatchObject({ ton: 'dun', rozet: 'Plan dünden', ek: 'dün' });
    expect(seritOzeti(durumu(alinan(2), 0), alinan(2), simdi)).toMatchObject({ ton: 'eski', rozet: 'Plan güncel değil', ek: '2 gün önce' });
    const eski = seritOzeti(durumu(alinan(4), 0), alinan(4), simdi);
    expect(eski).toMatchObject({ ton: 'eski', rozet: 'Plan güncel değil', ek: '4 gün önce' });
    expect(eski.ana).toMatch(/^Terminaller 27\.11 10:55'te canlıya alınan planı kullanıyor$/);
  });

  it('bugün alınmış olsa da motor farkı varsa "Plan güncel değil", fark tek satırda ve Planlama bağı', () => {
    const o = seritOzeti(durumu(alinan(0), 9), alinan(0), simdi);
    expect(o).toMatchObject({ ton: 'eski', motor: 'Motor bugün 9 işi farklı diziyor', planlamaBagi: true });
    expect(o.maddeler.map((m) => m.baslik)).toEqual(['Canlı plan nedir?', 'Motor önerisi 9 iş farklı:']);
  });

  it('gün farkı yerel takvimle: gece yarısından sonra dünkü alma "dün" sayılır', () => {
    expect(gunFarki(new Date(2026, 10, 30, 23, 50).toISOString(), new Date(2026, 11, 1, 0, 10))).toBe(1);
    expect(gunFarki('bozuk', simdi)).toBeNull();
  });
});
