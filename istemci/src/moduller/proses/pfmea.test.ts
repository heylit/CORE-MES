import { describe, expect, it } from 'vitest';
import type { PfmeaAksiyonKaydi, PfmeaSatiri, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import { adimDurumlari, aksiyonGecikti, bosOperasyonlar, grupDegistir, kontrolPlaniAdaylari, listeKur, olcutBul, pfmeaSuz, pfmeaUyarilari, sayac, sonYayin, yayinKapisi, type RotaAdimi } from './pfmea.ts';
import { sinifTonu } from './kontrol-plani.ts';

const satir = (sira: number, ek: Partial<PfmeaSatiri> = {}): PfmeaSatiri => ({
  sira, zincirNo: sira, operasyonId: 1, opNo: 10, islev: null, hataTuru: `Hata ${String(sira)}`, etki: null, siddet: null, neden: null, olasilik: null, onleme: null, tespit: null,
  tespitPuani: null, balonNo: null, nedenIsOgesiSira: null, aksiyonlar: [], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, oncelik: null, sonraOncelik: null, ...ek,
});
const op = { operasyonId: 1, opNo: 10, ad: 'Torna', fason: false } as ProsesOperasyonu;
const aks = (metin: string, durum: PfmeaAksiyonKaydi['durum'] = 'acik'): PfmeaAksiyonKaydi => ({ tur: 'onleme', metin, sorumlu: null, sorumluKisiId: null, gorevId: null, gorevDurumu: null, sonGun: null, durum, tamamlanma: null, kanit: null });

describe('PFMEA yardımcıları (3848-2)', () => {
  const liste = [satir(1, { oncelik: 'dusuk' }), satir(2), satir(3, { oncelik: 'yuksek', aksiyonlar: [aks('A', 'tamam')] }), satir(4, { oncelik: 'yuksek', aksiyonlar: [aks('B'), aks('C', 'iptal')] })];
  it('PFM-1 süzgeç: Yüksek önce dizer (öncelik yok sonda); yalnız Yüksek; açık aksiyon; hepsi kayıt sırasında', () => {
    expect(pfmeaSuz(liste, 'oncelik').map((x) => x.sira)).toEqual([3, 4, 1, 2]);
    expect(pfmeaSuz(liste, 'yuksek').map((x) => x.sira)).toEqual([3, 4]);
    expect(pfmeaSuz(liste, 'acik').map((x) => x.sira)).toEqual([4]);
    expect(pfmeaSuz(liste, 'hepsi').map((x) => x.sira)).toEqual([1, 2, 3, 4]);
    expect(sayac(liste)).toEqual({ yuksek: 2, acik: 1, fason: 0, hepsi: 4 });
    expect(pfmeaSuz(liste, 'fason', new Set(['k1']))).toHaveLength(4);
    expect(pfmeaSuz(liste, 'fason', new Set(['k2']))).toEqual([]);
  });
  it('PFM-2 uyarılar: Yüksek ve aksiyonsuz; Yüksek ve sınıfsız balon (kritik değil); rotada olmayan operasyon', () => {
    const balonlar = [{ no: 1, nominal: 'Ø10', sinif: null, kritik: false }, { no: 2, nominal: 'Ø20', sinif: 'CC' as const, kritik: false }, { no: 3, nominal: 'Ø30', sinif: null, kritik: true }];
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', balonNo: 1 }), balonlar, [op])).toEqual(['aksiyonsuz-yuksek', 'sinifsiz-yuksek']);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', balonNo: 2, aksiyonlar: [aks('A')] }), balonlar, [op])).toEqual([]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', balonNo: 3, aksiyonlar: [aks('A')] }), balonlar, [op])).toEqual([]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'orta', balonNo: 1, operasyonId: 3, opNo: 30 }), balonlar, [op])).toEqual(['rotada-yok']);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'orta', balonNo: 1, operasyonId: null }), balonlar, [op]), 'aynı numarada operasyon olsa da belirsiz').toEqual(['belirsiz']);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', aksiyonlar: [aks('A', 'iptal')] }), balonlar, [op]), 'iptal aksiyon sayılmaz').toEqual(['aksiyonsuz-yuksek']);
  });
  it('PFM-3 liste: düzenlenen satır yerinde değişir, yeni sona eklenir, silinen çıkar; sira ve öncelik gönderilmez', () => {
    const iki = [satir(1), satir(2)];
    const yeni = { ...satir(9), hataTuru: 'Yeni' };
    const { sira: _s, oncelik: _o, sonraOncelik: _so, ...g } = yeni;
    expect(listeKur(iki, 2, g).map((x) => x.hataTuru)).toEqual(['Hata 1', 'Yeni']);
    expect(listeKur(iki, null, g).map((x) => x.hataTuru)).toEqual(['Hata 1', 'Hata 2', 'Yeni']);
    expect(listeKur(iki, 1, null).map((x) => x.hataTuru)).toEqual(['Hata 2']);
    expect(Object.keys(listeKur(iki, null, null)[0]!)).not.toContain('sira');
    expect(Object.keys(listeKur(iki, null, null)[0]!)).not.toContain('sonraOncelik');
  });
});

describe('PFMEA yayın kapısı ve kontrol planı adayları (3923-4)', () => {
  const p = (satirlar: PfmeaSatiri[]) => ({ satirlar });
  it('kapı: planlama, zincir, öncelik ve Yüksek için aksiyon ya da gerekçe; iptal aksiyon sayılmaz; gerekçe uyarıyı kaldırır', () => {
    const plan = { kapsam: 'ORN kapsam', ekip: [{ ad: 'ORN Proses', gorev: null }] };
    const tamam = (x: { satirlar: PfmeaSatiri[] }, pl: { kapsam: string | null; ekip: unknown[] } = plan) => yayinKapisi({ ...pl, ...x } as never).map((k) => k.tamam);
    expect(tamam(p([]))).toEqual([true, false, true, true]);
    expect(tamam(p([satir(1, { oncelik: 'dusuk' })]), { kapsam: 'ORN kapsam', ekip: [] })).toEqual([false, true, true, true]);
    expect(tamam(p([satir(1, { oncelik: 'dusuk' })]), { kapsam: null, ekip: plan.ekip })).toEqual([false, true, true, true]);
    expect(tamam(p([satir(1, { oncelik: null })]))).toEqual([true, true, false, true]);
    expect(tamam(p([satir(1, { oncelik: 'yuksek', aksiyonlar: [aks('ORN', 'iptal')] })]))).toEqual([true, true, true, false]);
    expect(tamam(p([satir(1, { oncelik: 'yuksek', gerekce: 'ORN gerekçe' })]))).toEqual([true, true, true, true]);
    expect(tamam(p([satir(1, { oncelik: 'yuksek', aksiyonlar: [aks('ORN')] })]))).toEqual([true, true, true, true]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', gerekce: 'ORN gerekçe' }), [], [op])).toEqual([]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek' }), [], [op])).toEqual(['aksiyonsuz-yuksek']);
  });
  it('aday: özel karakteristiğe bağlı ya da Yüksek öncelikli zincir, nedeniyle', () => {
    const balonlar = [{ no: 1, nominal: 'Ø42', sinif: 'CC' as const, kritik: false }, { no: 2, nominal: 'Ra', sinif: null, kritik: true }, { no: 3, nominal: 'L', sinif: null, kritik: false }];
    const a = kontrolPlaniAdaylari(p([satir(1, { balonNo: 1, oncelik: 'dusuk' }), satir(2, { balonNo: 2 }), satir(3, { balonNo: 3, oncelik: 'yuksek' }), satir(4, { balonNo: 3, oncelik: 'orta' })]), balonlar);
    expect(a.map((x) => [x.satir.sira, x.neden])).toEqual([[1, 'Karakteristik 1 CC'], [2, 'Karakteristik 2 kritik'], [3, 'Öncelik Yüksek']]);
  });
});

describe('PFMEA rehberli ekran yardımcıları (4182)', () => {
  type P = Parameters<typeof adimDurumlari>[0];
  const bos: P = {
    surum: 2, guncelleme: '2026-11-28T08:00:00.000Z', guncelleyen: 'ORN', satirlar: [], yayinlar: [], bosOperasyonlar: [], rotadanKalkanlar: [], kapsam: null, baslangic: null, hedefTarih: null, ekip: [],
    isOgeleri: [], islevler: [],
  };
  const adim = (opNo: number, kalkan = false): RotaAdimi => ({
    anahtar: `k${String(opNo / 10)}`, operasyonId: opNo / 10, opNo, ad: `OP ${String(opNo)}`, fason: false, tezgah: null, durum: kalkan ? 'kalkan' : 'rotada',
  });
  const eksik = (p: P, adimlar = [adim(10), adim(20)], ap = true) => adimDurumlari(p, adimlar, ap, '2026-12-10').map((d) => d.eksik);
  it('RH-1 boş PFMEA: her adım eksiğini söyler', () => {
    expect(eksik(bos)).toEqual(['Kapsam yok', '2 adımda 4M öğe yok', '2 adımda işlev yok', '2 adımda zincir yok', null, null, 'Yayın kapısında 2 eksik']);
    expect(eksik({ ...bos, kapsam: 'ORN' })[0]).toBe('Ekip yok');
    expect(eksik(bos, [], true)[3], 'rotasız PFMEA zincirsiz').toBe('Zincir yok');
    expect(eksik(bos, undefined, false)[4]).toBe('Öncelik tablosu boş');
  });
  it('RH-2 dolu PFMEA: rotadan kalkan adım sayılmaz; puan eksik zincir; yayınlanmamış ve yayında sürüm', () => {
    const dolu: P = {
      ...bos, kapsam: 'ORN', ekip: [{ ad: 'ORN', gorev: null }],
      isOgeleri: [{ sira: 1, operasyonId: 1, opNo: 10, tur: 'makine', ad: 'ORN-T01' }], islevler: [{ sira: 1, operasyonId: 1, opNo: 10, isOgesiSira: null, metin: 'ORN', balonNo: null }],
      satirlar: [satir(1, { oncelik: 'dusuk', siddet: 3, olasilik: 2, tespitPuani: 2 }), satir(2, { siddet: 5 })],
    };
    const a = [adim(10), adim(30, true)];
    expect(eksik(dolu, a)).toEqual([null, null, null, null, '1 zincirde puan eksik', null, 'Yayın kapısında 1 eksik']);
    const tam: P = { ...dolu, satirlar: [dolu.satirlar[0]!] };
    expect(eksik(tam, a)[6]).toBe('Yayınlanmadı');
    expect(eksik({ ...tam, yayinlar: [{ revizyon: 1, pfmeaSurum: 2 } as P['yayinlar'][number]] }, a)[6]).toBeNull();
    expect(eksik({ ...dolu, satirlar: [satir(1, { oncelik: 'yuksek', siddet: 9, olasilik: 5, tespitPuani: 5 })] }, a)[5]).toBe('1 Yüksek aksiyonsuz');
    expect(eksik({ ...tam, satirlar: [satir(1, { oncelik: 'dusuk', siddet: 3, olasilik: 2, tespitPuani: null })] }, a)[4], 'yalnız D boş').toBe('1 zincirde puan eksik');
    expect(eksik({ ...tam, yayinlar: [{ revizyon: 1, pfmeaSurum: 1 } as P['yayinlar'][number]] }, a)[6], 'son yayın eski sürümde').toBe('Yayınlanmadı');
  });
  it('son yayında gerekçesi yazılan operasyon 4. adımda eksik sayılmaz; gerekçesiz olan sayılır (4967 PR-1)', () => {
    const p: P = { ...bos, satirlar: [satir(1)], bosOperasyonlar: [{ operasyonId: 2, gerekce: 'ORN' }] };
    const a = [adim(10), adim(20), adim(30)];
    expect(eksik(p, a)[3]).toBe('1 adımda zincir yok');
    expect(bosOperasyonlar(a, p).map((o) => o.opNo), 'yayında ikisi de gerekçe ister').toEqual([20, 30]);
  });
  it('son yayın en yeni revizyondur: sunucu yayınları yeniden eskiye verir', () => {
    const yayin = (revizyon: number, pfmeaSurum: number) => ({ revizyon, pfmeaSurum }) as P['yayinlar'][number];
    const p: P = { ...bos, kapsam: 'ORN', ekip: [{ ad: 'ORN', gorev: null }], satirlar: [satir(1, { oncelik: 'dusuk', siddet: 3, olasilik: 2, tespitPuani: 2 })], yayinlar: [yayin(2, 2), yayin(1, 1)] };
    expect(sonYayin(p)?.revizyon).toBe(2);
    expect(eksik(p, [adim(10)])[6]).toBeNull();
  });
  it('RH-2b açık aksiyon 6. ve 7. adımı tamam göstermez, geciken ayrıca sayılır; bugün gecikme değildir; tamam ve iptal sayılmaz (4967)', () => {
    const yayinda = (aksiyonlar: PfmeaAksiyonKaydi[]): P => ({
      ...bos, kapsam: 'ORN', ekip: [{ ad: 'ORN', gorev: null }], yayinlar: [{ revizyon: 1, pfmeaSurum: 2 } as P['yayinlar'][number]],
      satirlar: [satir(1, { oncelik: 'yuksek', siddet: 9, olasilik: 5, tespitPuani: 5, aksiyonlar })],
    });
    const son = (l: PfmeaAksiyonKaydi[]) => eksik(yayinda(l), [adim(10)]).slice(5);
    const tarihli = (sonGun: string, durum: PfmeaAksiyonKaydi['durum'] = 'acik') => ({ ...aks('ORN', durum), sonGun });
    expect(son([aks('ORN', 'tamam')])).toEqual([null, null]);
    expect(son([aks('ORN'), tarihli('2026-12-10')])).toEqual(['2 açık aksiyon', '2 aksiyonun sonucu bekleniyor']);
    expect(son([tarihli('2026-12-09'), tarihli('2026-12-10'), tarihli('2026-12-01', 'iptal')])).toEqual(['2 açık aksiyon, 1 gecikti', '2 aksiyonun sonucu bekleniyor']);
    expect(aksiyonGecikti(tarihli('2026-12-09', 'tamam'), '2026-12-10')).toBe(false);
  });
  it('RH-3 ölçüt bandı sınırları; boş puan ölçütsüz', () => {
    expect(olcutBul('siddet', 9)?.metin).toBe('Güvenlik ya da yasal şart');
    expect(olcutBul('siddet', 8)?.metin).toBe('Parça işlevini yitirir, müşteri hattı durur');
    expect(olcutBul('siddet', 6)?.metin).toBe('Müşteride ayıklama ya da rötuş');
    expect(olcutBul('olasilik', 10)?.metin).toBe('Önleme yok');
    expect(olcutBul('olasilik', 7)?.metin).toBe('Önleme zayıf');
    expect(olcutBul('tespit', 5)?.metin).toBe('Ölçüm var, her parçada değil');
    expect(olcutBul('tespit', 4)?.metin).toBe('Her parçada ölçüm ya da otomatik');
    expect(olcutBul('tespit', null)).toBeNull();
    for (const t of ['siddet', 'olasilik', 'tespit'] as const) for (let p = 1; p <= 10; p++) expect(olcutBul(t, p), `${t} ${String(p)}`).not.toBeNull();
  });
  it('RH-4 sütun grubu: açık kapanır, kapalı açılır, son açık kapanmaz', () => {
    expect([...grupDegistir(new Set(['yapi', 'risk']), 'risk')]).toEqual(['yapi']);
    expect([...grupDegistir(new Set(['yapi']), 'risk')]).toEqual(['yapi', 'risk']);
    expect([...grupDegistir(new Set(['yapi']), 'yapi')]).toEqual(['yapi']);
  });
});

describe('Karakteristik sınıf tonu (4207 madde 2)', () => {
  it('CC, KK ve sınıfsız kritik hata; SC uyarı; IC bilgi; Kalite Merkezi de bunu kullanır', () => {
    expect(['CC', 'KK', 'SC', 'IC', 'Kritik'].map(sinifTonu)).toEqual(['hata', 'hata', 'uyari', 'bilgi', 'hata']);
  });
});
