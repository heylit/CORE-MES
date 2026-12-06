import { describe, expect, it } from 'vitest';
import type { Derleme } from '../motor/kurallar.ts';
import { kisitYazisi, tezgahKisitlari, uyarisizlarOnce } from './kisit.ts';
import type { KokpitEmri, KokpitIsi, KokpitModeli } from './kurallar.ts';

// Saatler planın ekseninde (gün 24 saat); tezgâhlar her gün 8-24 açık. Uydurma veri (ORN-).
const W = [[8, 24], [32, 48], [56, 72]] as const;
const is = (o: Partial<KokpitIsi>): KokpitIsi => ({ id: 'x', job: '9', ad: 'Freze', m: 'F2', S: 38, C: 44, basladi: false, fason: false, kilitli: false, sira: 1, ...o });
const TEZ = ['T1', 'F1', 'F2', 'F3', 'F4'];
const tasinan = is({ id: '31.20', job: '31', m: 'F2', S: 38, C: 44 });
const model = (ek: KokpitIsi[] = []): KokpitModeli => {
  const isler: Record<string, KokpitIsi> = {
    '31.10': is({ id: '31.10', job: '31', ad: 'Torna', m: 'T1', S: 9, C: 12, sira: 0 }),
    '31.20': tasinan,
    '30.20': is({ id: '30.20', job: '30', m: 'F2', S: 14, C: 20 }),
    '9.20': is({ id: '9.20', job: '9', m: 'F3', S: 8.5, C: 16, basladi: true }),
    '27.20': is({ id: '27.20', job: '27', m: 'F4', S: 13, C: 18 }),
    '38.20': is({ id: '38.20', job: '38', m: 'F1', S: 13.5, C: 16.5 }),
  };
  for (const x of ek) isler[x.id] = x;
  return { simdi: 11 + 1 / 3, bas: 0, son: 96, tezgahlar: TEZ.map((id) => ({ id, kod: `ORN-${id}` })) as KokpitModeli['tezgahlar'], isler, emirler: [], acik: Object.fromEntries(TEZ.map((t) => [t, W])), durus: {} };
};
const emir = { id: '31', adimlar: [{ id: '31.10', adaylar: ['T1'] }, { id: '31.20', adaylar: ['F1', 'F2', 'F3', 'F4'] }] } as unknown as KokpitEmri;
interface Veri { personel?: unknown[]; ikincilKaynaklar?: unknown[]; opKaynak?: Record<string, unknown>; opOran?: Record<string, number> }
const derleme = (v: Veri = {}): Derleme => ({
  g: { D: { tezgahlar: TEZ.map((id) => ({ id, grup: id.startsWith('F') ? 'FREZE' : 'TORNA', ...(v.opOran?.[id] === undefined ? {} : { opOran: v.opOran[id] }) })), personel: v.personel ?? [], ikincilKaynaklar: v.ikincilKaynaklar, opKaynak: v.opKaynak ?? {}, meta: { baslangic: '2026-12-07' } } },
  M: Object.fromEntries(TEZ.map((id) => [id, { id, grup: id.startsWith('F') ? 'FREZE' : 'TORNA' }])),
}) as unknown as Derleme;
const zaman = (t: number): string => `${String(7 + Math.floor(t / 24)).padStart(2, '0')}.12 ${['Pzt', 'Sal', 'Çar'][Math.floor(t / 24)] ?? 'Per'} ${String(Math.floor(t % 24)).padStart(2, '0')}:${String(Math.round((t % 1) * 60)).padStart(2, '0')}`;
const yaz = (k: Parameters<typeof kisitYazisi>[0]) => kisitYazisi(k, zaman, (id) => `ORN-${id}`, (j) => `000${j}`);
const APARAT = { id: 'k7', kart: 'APR-07', kod: 'ORN-APR-07', istasyon: null, adet: 1, tur: 'aparat' };

describe('4236 K3 kısıt nedenleri', () => {
  it('aday olmayan tezgâh "bu adımı yapmaz"; adayda ilk boş yer, en erken işaretli', () => {
    const k = tezgahKisitlari(model(), derleme(), emir, tasinan, TEZ);
    expect(k.get('T1')).toEqual({ tur: 'degil', ilkBos: null, enErken: false, uyari: null });
    expect([k.get('F1')?.ilkBos, k.get('F2')?.ilkBos, k.get('F3')?.ilkBos, k.get('F4')?.ilkBos]).toEqual([16.5, 20, 16, 18]);
    expect(k.get('F3')?.enErken).toBe(true);
    expect(k.get('F1')?.enErken).toBe(false);
    expect(yaz(k.get('F3')!)).toEqual({ kisa: 'ilk boş Pzt 16:00 · en erken', dar: '16:00 · en erken', uzun: 'İlk boş yer Pzt 16:00 (en erken).', uyariCumlesi: null });
    expect(yaz(k.get('T1')!).kisa).toBe('bu adımı yapmaz');
  });
  it('ilk boş yer önceki adımın bitişinden önce olmaz', () => {
    const m = model([is({ id: '31.10', job: '31', ad: 'Torna', m: 'T1', S: 9, C: 17, sira: 0 })]);
    expect(tezgahKisitlari(m, derleme(), emir, tasinan, TEZ).get('F1')?.ilkBos).toBe(17);
  });
  it('sert aparat o aralıkta başka işteyse uyarı; adet yetiyorsa, kaynak izlenirse ya da istek yoksa uyarı yok', () => {
    const ek = [is({ id: '25.20', job: '25', m: 'F1', S: 32, C: 38 })];
    const opKaynak = { '31.20': [{ kart: 'APR-07', adet: 1 }], '25.20': [{ kart: 'APR-07', adet: 1 }] };
    // 25.20 Salı 08-14 aparatı kullanır: F2'de Pzt 20:00'dan 6 saatlik iş Sal 02'ye uzar, F4'te 18-24 çakışmaz.
    const ek2 = [is({ id: '25.20', job: '25', m: 'F1', S: 17, C: 23 })];
    const k = tezgahKisitlari(model(ek2), derleme({ ikincilKaynaklar: [APARAT], opKaynak }), emir, tasinan, TEZ);
    expect(k.get('F3')).toMatchObject({ tur: 'uyari', uyari: { tur: 'kaynak', kaynak: 'ORN-APR-07', takim: false, tezgah: 'F1', job: '25', kesinti: null } });
    expect(k.get('F2')?.tur).toBe('uyari');
    expect(yaz(k.get('F3')!)).toEqual({
      kisa: 'ilk boş Pzt 16:00 · aparat başka işte', dar: '16:00 · aparat',
      uzun: 'İlk boş yer Pzt 16:00 (en erken). Aparat ORN-APR-07 o saatte başka işte (ORN-F1, 00025); plan yeniden çözülünce iş kayabilir.',
      uyariCumlesi: 'Aparat ORN-APR-07 o saatte başka işte (ORN-F1, 00025); plan yeniden çözülünce iş kayabilir.',
    });
    expect(tezgahKisitlari(model(ek), derleme({ ikincilKaynaklar: [APARAT], opKaynak }), emir, tasinan, TEZ).get('F3')?.tur).toBe('uygun');
    expect(tezgahKisitlari(model(ek2), derleme({ ikincilKaynaklar: [{ ...APARAT, adet: 2 }], opKaynak }), emir, tasinan, TEZ).get('F3')?.tur).toBe('uygun');
    expect(tezgahKisitlari(model(ek2), derleme({ ikincilKaynaklar: [{ ...APARAT, kisit: 'izle' }], opKaynak }), emir, tasinan, TEZ).get('F3')?.tur).toBe('uygun');
    expect(tezgahKisitlari(model(ek2), derleme({ ikincilKaynaklar: [APARAT], opKaynak: { '25.20': opKaynak['25.20'] } }), emir, tasinan, TEZ).get('F3')?.tur).toBe('uygun');
  });
  it('kaynak kesintisi adedi düşürür', () => {
    const opKaynak = { '31.20': [{ kart: 'APR-07', adet: 1 }] };
    const kesik = (bas: number, bit: number) => ({ ...APARAT, kesintiler: [{ neden: 'bakim', bas, bit, adet: 1 }] });
    const k = tezgahKisitlari(model(), derleme({ ikincilKaynaklar: [kesik(15, 23)], opKaynak }), emir, tasinan, ['F3']).get('F3')!;
    expect(k.tur).toBe('uyari');
    expect(yaz(k).uzun).toBe('İlk boş yer Pzt 16:00. Aparat ORN-APR-07 o saatte kullanılamaz (Bakım); plan yeniden çözülünce iş kayabilir.');
    expect(yaz(k).kisa).toBe('ilk boş Pzt 16:00 · aparat kullanılamaz');
    expect(tezgahKisitlari(model(), derleme({ ikincilKaynaklar: [kesik(22, 23)], opKaynak }), emir, tasinan, ['F3']).get('F3')?.tur).toBe('uygun');
  });
  it('tezgâhı çalıştıran kişi yoksa operatör uyarısı; kişisiz tezgâh ve kişi tanımsız çalışma uyarılmaz', () => {
    const personel = [{ id: 'p1', gruplar: ['TORNA'] }, { id: 'p2', gruplar: [], makineler: ['F1'] }, { id: 'p3', gruplar: ['FREZE-X'] }];
    const k = tezgahKisitlari(model(), derleme({ personel }), emir, tasinan, TEZ);
    expect(k.get('F1')?.tur).toBe('uygun');
    expect(k.get('F4')).toMatchObject({ tur: 'uyari', uyari: { tur: 'operator' } });
    expect(yaz(k.get('F4')!).kisa).toBe('ilk boş Pzt 18:00 · operatör yok');
    expect(yaz(k.get('F4')!).dar).toBe('18:00 · kişi');
    expect(tezgahKisitlari(model(), derleme({ personel, opOran: { F4: 0 } }), emir, tasinan, TEZ).get('F4')?.tur).toBe('uygun');
    expect(tezgahKisitlari(model(), derleme(), emir, tasinan, TEZ).get('F4')?.tur).toBe('uygun');
    expect(tezgahKisitlari(model(), derleme({ personel: [{ id: 'p1', gruplar: ['FREZE'] }] }), emir, tasinan, TEZ).get('F4')?.tur).toBe('uygun');
  });
  it('fason satırı neden almaz; dar yazı yalnız saat, gün adı kısa ve uzun yazıda', () => {
    const k = tezgahKisitlari(model(), null, emir, tasinan, ['@ORN-FASON', 'F2']);
    expect(k.has('@ORN-FASON')).toBe(false);
    const sal = { tur: 'uygun' as const, ilkBos: 32, enErken: false, uyari: null };
    expect(yaz(sal)).toEqual({ kisa: 'ilk boş Sal 08:00', dar: '08:00', uzun: 'İlk boş yer Sal 08:00.', uyariCumlesi: null });
  });
  it('biten ve fason iş aparat tutmaz; sürüklenen işin kendi eski yeri sayılmaz', () => {
    const opKaynak = { '31.20': [{ kart: 'APR-07', adet: 1 }], '25.20': [{ kart: 'APR-07', adet: 1 }] };
    const v = derleme({ ikincilKaynaklar: [APARAT], opKaynak });
    const diger = (o: Partial<KokpitIsi>) => model([is({ id: '25.20', job: '25', m: 'F1', S: 17, C: 23, ...o })]);
    expect(tezgahKisitlari(diger({}), v, emir, tasinan, ['F3']).get('F3')?.tur).toBe('uyari');
    expect(tezgahKisitlari(diger({ bitti: true }), v, emir, tasinan, ['F3']).get('F3')?.tur).toBe('uygun');
    expect(tezgahKisitlari(diger({ fason: true }), v, emir, tasinan, ['F3']).get('F3')?.tur).toBe('uygun');
    // Taşınan iş eski yerinde (F2, 16-22) aynı aparatı tutuyor; F3'teki yeni yeri (16-22) kendisiyle çakışmış sayılmaz.
    const kendi = is({ id: '31.20', job: '31', m: 'F2', S: 16, C: 22 });
    expect(tezgahKisitlari(model([kendi]), v, emir, kendi, ['F3']).get('F3')).toMatchObject({ tur: 'uygun', ilkBos: 16 });
  });
  it('özel takım kendi adıyla yazılır', () => {
    const opKaynak = { '31.20': [{ kart: 'APR-07', adet: 1 }], '25.20': [{ kart: 'APR-07', adet: 1 }] };
    const m = model([is({ id: '25.20', job: '25', m: 'F1', S: 17, C: 23 })]);
    const k = tezgahKisitlari(m, derleme({ ikincilKaynaklar: [{ ...APARAT, tur: 'ozel_takim' }], opKaynak }), emir, tasinan, ['F3']).get('F3')!;
    expect(k.uyari).toMatchObject({ tur: 'kaynak', takim: true });
    expect(yaz(k)).toEqual({
      kisa: 'ilk boş Pzt 16:00 · özel takım başka işte', dar: '16:00 · takım',
      uzun: 'İlk boş yer Pzt 16:00. Özel takım ORN-APR-07 o saatte başka işte (ORN-F1, 00025); plan yeniden çözülünce iş kayabilir.',
      uyariCumlesi: 'Özel takım ORN-APR-07 o saatte başka işte (ORN-F1, 00025); plan yeniden çözülünce iş kayabilir.',
    });
  });
  it('taşınacak yerlerde uyarısızlar önce, sıra korunur', () => {
    const l = [{ tezgah: 'F1' }, { tezgah: 'F2' }, { tezgah: 'F3' }, { tezgah: 'F4' }];
    expect(uyarisizlarOnce(l, new Map([['F1', 'x'], ['F3', 'y']])).map((b) => b.tezgah)).toEqual(['F2', 'F4', 'F1', 'F3']);
    expect(uyarisizlarOnce(l, new Map()).map((b) => b.tezgah)).toEqual(['F1', 'F2', 'F3', 'F4']);
  });
});
