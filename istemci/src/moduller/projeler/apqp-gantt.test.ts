import { describe, expect, it } from 'vitest';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { ganttVerisi, gorevCubugu, gorevFazi, haftaBaslari, konum, kritikZincir } from './apqp-gantt.ts';

type Gorev = ProjeYonetimiCevabi['gorevler'][number];
type Tas = ProjeYonetimiCevabi['kilometreTaslari'][number];

const gorev = (id: number, ad: string, asama: string | null, planBaslangic: string, planBitis: string, ek: Partial<Gorev> = {}): Gorev => ({
  id, ad, asama, planBaslangic, planBitis, gercekBaslangic: null, gercekBitis: null, ilerleme: 0, durum: 'yapilacak', aciklama: null,
  kilometreTasiId: null, sorumluKisiId: null, sorumluAd: 'ORN- Kalite', oncekiGorevId: null, yapanRolId: null, yapanRolAd: null,
  kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: null, kontrolRolAd: null, yedekKontrolKisiId: null, yedekKontrolKisiAd: null,
  yedekKontrolRolId: null, yedekKontrolRolAd: null, ...ek,
} as Gorev);

const apqp = (ek: Partial<ApqpCevabi> = {}): ApqpCevabi => ({
  apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 1, acanAd: null, acilis: '2026-11-09T08:00:00Z', sopTarihi: null, ppapSunumTarihi: null, ekip: [], surum: 1 },
  kapilar: [], ogeler: [], parcalar: [], teslimatlar: [], acikKapiTaslari: [], ...ek,
});

const BUGUN = '2026-11-30';

describe('APQP Gantt verisi (3976)', () => {
  it('faz aşama adının başındaki "Faz N"den, yoksa "Kapı N" adından okunur; okunamayan null', () => {
    expect(gorevFazi({ asama: 'Faz 3 · Proses', ad: 'PFMEA' })).toBe(3);
    expect(gorevFazi({ asama: null, ad: 'Kapı 2 · Resim' })).toBe(2);
    expect(gorevFazi({ asama: 'Mühendislik', ad: 'Rota' })).toBeNull();
    expect(gorevFazi({ asama: 'Faz 9', ad: 'x' })).toBeNull();
  });

  it('çubuk gerçekleşenden çizilir; süren görev bugüne uzar, başlamamış plandadır', () => {
    expect(gorevCubugu(gorev(1, 'a', null, '2026-11-10', '2026-11-12', { gercekBaslangic: '2026-11-11', gercekBitis: '2026-11-14' }), BUGUN))
      .toEqual({ bas: '2026-11-11', bit: '2026-11-14' });
    expect(gorevCubugu(gorev(1, 'a', null, '2026-11-20', '2026-11-25', { gercekBaslangic: '2026-11-22' }), BUGUN))
      .toEqual({ bas: '2026-11-22', bit: BUGUN });
    expect(gorevCubugu(gorev(1, 'a', null, '2026-12-02', '2026-12-04'), BUGUN)).toEqual({ bas: '2026-12-02', bit: '2026-12-04' });
    // Ters girilmiş gerçek tarih çubuğu ters çizmez: bitiş başlangıca kırpılır.
    expect(gorevCubugu(gorev(1, 'a', null, '2026-11-10', '2026-11-12', { gercekBaslangic: '2026-11-14', gercekBitis: '2026-11-11' }), BUGUN))
      .toEqual({ bas: '2026-11-14', bit: '2026-11-14' });
  });

  it('fazlara gruplar; iptal görev çizilmez, gecikme yalnız bitmemiş görevde; kapı kararı ve şart son günü elmasa gelir', () => {
    const gorevler = [
      gorev(1, 'Müşteri istekleri', 'Faz 1 · Planlama', '2026-11-09', '2026-11-10', { durum: 'bitti', gercekBaslangic: '2026-11-09', gercekBitis: '2026-11-12' }),
      gorev(2, 'Kapı 1 · Planlama gözden geçirme', 'Faz 1 · Planlama', '2026-11-13', '2026-11-13'),
      gorev(3, 'GRR', 'Faz 3 · Proses', '2026-11-22', '2026-11-24', { gercekBaslangic: '2026-11-25', ilerleme: 60 }),
      gorev(4, 'İptal edilen', 'Faz 3 · Proses', '2026-11-22', '2026-11-24', { durum: 'iptal' }),
      gorev(5, 'Serbest görev', null, '2026-12-01', '2026-12-03'),
    ];
    const v = ganttVerisi(apqp({
      kapilar: [{
        id: 1, faz: 1, karar: 'sartli', aciklama: 'x', kararVerenAd: null, kararAn: '2026-11-14T10:00:00Z',
        sartlar: [{ sira: 1, metin: 'ORN- şart', sorumluKisiId: 1, sorumluAd: null, sonGun: '2026-12-04', durum: 'acik', kapatanAd: null, kapanisAn: null, kapanisAciklama: null }],
        acikSartlaGecildi: false, yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
      }],
    }), gorevler, [], BUGUN);
    expect(v.fazlar.map((f) => f.faz)).toEqual([1, 2, 3, 4, 5, null]);
    const f1 = v.fazlar[0];
    expect(f1?.kapi).toEqual({ gun: '2026-11-14', karar: 'sartli', sartlar: [{ gun: '2026-12-04', durum: 'acik', metin: 'ORN- şart' }] });
    expect(f1?.gorevler.find((g) => g.id === 2)?.kapi).toEqual(f1?.kapi);
    expect(f1?.gorevler.find((g) => g.id === 1)?.gecikmeGun).toBeNull();
    const f3 = v.fazlar[2];
    expect(f3?.gorevler.map((g) => g.id)).toEqual([3]);
    expect(f3?.gorevler[0]?.gecikmeGun).toBe(6);
    expect(f3?.geciken).toBe(1);
    expect(v.fazlar[1]?.gorevler).toEqual([]);
    expect(v.fazlar[1]?.ilerleme).toBeNull();
    expect(v.geciken).toBe(1); // Kapı 1 görevi işaretsiz ama kararı var: gecikmiş sayılmaz
    expect(v.planBitis).toBe('2026-12-03');
    expect(f1?.gorevler.find((g) => g.id === 2)?.bitti).toBe(true);
    expect(v.tahminiBitis).toBe('2026-12-09');
    expect(v.aralik).toEqual({ bas: '2026-11-09', bit: '2026-12-04' });
    expect(v.siradakiFaz).toBe(2);
  });

  it('kararsız fazın kapısı kapı görevinden, görev yoksa "Kapı N" kilometre taşından tarih alır', () => {
    const tas = { id: 1, ad: 'Kapı 4', sira: 1, tabanTarih: '2026-12-10', gercekTarih: null, etkin: true, tabanGecmisi: [], surum: 1 } as Tas;
    const v = ganttVerisi(apqp(), [gorev(1, 'Deneme', 'Faz 4 · Doğrulama', '2026-12-01', '2026-12-05')], [tas], BUGUN);
    expect(v.fazlar[3]?.kapi).toEqual({ gun: '2026-12-10', karar: null, sartlar: [] });
    expect(v.fazlar[0]?.kapi).toBeNull();
  });

  it('görev yoksa aralık ve plan bitişi null (sıfır uydurulmaz)', () => {
    const v = ganttVerisi(apqp(), [], [], BUGUN);
    expect(v.aralik).toBeNull();
    expect(v.planBitis).toBeNull();
    expect(v.tahminiBitis).toBeNull();
    expect(v.fazlar).toHaveLength(5);
  });

  it('konum yüzde; bitiş günü dahil; hafta başları pazartesi', () => {
    const a = { bas: '2026-11-01', bit: '2026-11-10' };
    expect(konum(a, '2026-11-01', '2026-11-10')).toEqual({ sol: 0, en: 100 });
    expect(konum(a, '2026-11-06')).toEqual({ sol: 50, en: 10 });
    expect(haftaBaslari({ bas: '2026-11-04', bit: '2026-11-30' })).toEqual(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    expect(haftaBaslari({ bas: '2026-11-09', bit: '2026-11-15' })).toEqual(['2026-11-09']);
  });
});

describe('APQP Gantt sınırları (3976, Test2 N2-N3)', () => {
  const kapi = (faz: number, karar: 'gec' | 'sartli' | 'dur', sonGun: string | null = null) => ({
    id: faz, faz, karar, aciklama: null, kararVerenAd: null, kararAn: '2026-11-14T10:00:00Z',
    sartlar: sonGun === null ? [] : [{ sira: 1, metin: 'ORN- şart', sorumluKisiId: 1, sorumluAd: null, sonGun, durum: 'acik' as const, kapatanAd: null, kapanisAn: null, kapanisAciklama: null }],
    acikSartlaGecildi: false, yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
  });

  it('faz ilerlemesi plan gününe göre ağırlıklı; son kapı geçilince sıradaki faz 5 kalır', () => {
    const v = ganttVerisi(apqp({ apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 5, acanAd: null, acilis: '2026-11-09T08:00:00Z', sopTarihi: null, ppapSunumTarihi: null, ekip: [], surum: 1 } }), [
      gorev(1, 'Uzun', 'Faz 1 · Planlama', '2026-11-01', '2026-11-09', { ilerleme: 50 }), // 9 gün
      gorev(2, 'Kısa', 'Faz 1 · Planlama', '2026-11-01', '2026-11-01', { durum: 'bitti' }), // 1 gün
    ], [], BUGUN);
    expect(v.fazlar[0]?.ilerleme).toBe(55);
    expect(v.siradakiFaz).toBe(5);
  });

  it('plan bitişi bugün olan görev gecikmiş değildir; ertesi gün 1 gün gecikir', () => {
    const g = gorev(1, 'a', 'Faz 2 · Resim', '2026-11-28', BUGUN);
    expect(ganttVerisi(apqp(), [g], [], BUGUN).fazlar[1]?.gorevler[0]?.gecikmeGun).toBeNull();
    expect(ganttVerisi(apqp(), [g], [], '2026-12-01').fazlar[1]?.gorevler[0]?.gecikmeGun).toBe(1);
  });

  it('etkin olmayan taş kapı tarihi vermez; "Kapi" (i) yazımı da kapı sayılır', () => {
    const tas = { id: 1, ad: 'Kapi 4', sira: 1, tabanTarih: '2026-12-10', gercekTarih: null, etkin: false, tabanGecmisi: [], surum: 1 } as Tas;
    expect(ganttVerisi(apqp(), [], [tas], BUGUN).fazlar[3]?.kapi).toBeNull();
    expect(gorevFazi({ asama: null, ad: 'Kapi 3 · Proses' })).toBe(3);
  });

  it('şart günleri yalnız şartlı kararda; dur kararında boş', () => {
    const sartli = ganttVerisi(apqp({ kapilar: [kapi(1, 'sartli', '2026-12-04')] }), [], [], BUGUN).fazlar[0]?.kapi;
    const dur = ganttVerisi(apqp({ kapilar: [kapi(1, 'dur', '2026-12-04')] }), [], [], BUGUN).fazlar[0]?.kapi;
    expect(sartli?.sartlar).toEqual([{ gun: '2026-12-04', durum: 'acik', metin: 'ORN- şart' }]);
    expect(dur?.sartlar).toEqual([]);
    expect(dur?.karar).toBe('dur');
  });
});

describe('APQP Gantt görevsiz kapı ve şart çizimi (4025 B)', () => {
  const sart = (sira: number, sonGun: string, durum: 'acik' | 'tamam' = 'acik') => ({
    sira, metin: `ORN- şart ${String(sira)}`, sorumluKisiId: 1, sorumluAd: null, sonGun, durum,
    kapatanAd: durum === 'tamam' ? 'ORN- Kalite' : null, kapanisAn: durum === 'tamam' ? '2026-11-20T10:00:00Z' : null, kapanisAciklama: null,
  });
  const kapi = (faz: number, karar: 'gec' | 'sartli', kararAn: string, sartlar: ReturnType<typeof sart>[] = []) => ({
    id: faz, faz, karar, aciklama: karar === 'sartli' ? 'x' : null, kararVerenAd: null, kararAn, sartlar, acikSartlaGecildi: false,
    yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
  });

  it('görevlerin tümü iptal, iki kapısı şartlı projede eksen kapı ve şart günleriyle bugünden kurulur; şart durumu doğru', () => {
    const v = ganttVerisi(apqp({
      kapilar: [
        kapi(1, 'sartli', '2026-11-05T09:00:00Z', [sart(1, '2026-11-20', 'tamam'), sart(2, '2026-11-25')]),
        kapi(2, 'sartli', '2026-11-12T09:00:00Z', [sart(1, '2026-12-10'), sart(2, BUGUN)]),
      ],
    }), [gorev(1, 'İptal', 'Mühendislik', '2026-11-01', '2026-11-03', { durum: 'iptal' })], [], BUGUN);
    expect(v.aralik).toEqual({ bas: '2026-11-05', bit: '2026-12-10' });
    expect(v.fazlar[0]?.kapi?.sartlar.map((s) => [s.gun, s.durum])).toEqual([['2026-11-20', 'tamam'], ['2026-11-25', 'gecikti']]);
    // Son gün bugünse henüz gecikmemiştir.
    expect(v.fazlar[1]?.kapi?.sartlar.map((s) => [s.gun, s.durum])).toEqual([['2026-12-10', 'acik'], [BUGUN, 'acik']]);
    expect(v.gorevSayisi).toBe(1);
    expect(v.iptalSayisi).toBe(1);
  });

  it('yalnız kapı kararı (şartsız) olan projede de eksen kurulur; hiç tarih yoksa aralık null kalır', () => {
    expect(ganttVerisi(apqp({ kapilar: [kapi(1, 'gec', '2026-11-20T09:00:00Z')] }), [], [], BUGUN).aralik).toEqual({ bas: '2026-11-20', bit: BUGUN });
    const bos = ganttVerisi(apqp(), [gorev(1, 'a', null, '2026-11-01', '2026-11-02', { durum: 'iptal' }), gorev(2, 'b', null, '2026-11-01', '2026-11-02', { durum: 'iptal' })], [], BUGUN);
    expect(bos.aralik).toBeNull();
    expect([bos.gorevSayisi, bos.iptalSayisi]).toEqual([2, 2]);
  });

  it('4131: plan çubuğu gerçekleşenden ayrı kalır; geç başlayan görev planını kaybetmez', () => {
    const v = ganttVerisi(apqp(), [
      gorev(1, 'Özel karakteristikler', 'Faz 2 · Resim', '2026-11-01', '2026-11-19', { gercekBaslangic: '2026-11-03', ilerleme: 60 }),
      gorev(2, 'Ön kontrol planı', 'Faz 3 · Proses', '2026-12-06', '2026-12-26'),
    ], [], BUGUN);
    const [a, b] = v.fazlar.flatMap((f) => f.gorevler);
    expect(a).toMatchObject({ plan: { bas: '2026-11-01', bit: '2026-11-19' }, cubuk: { bas: '2026-11-03', bit: BUGUN }, gecikmeGun: 11, baslamadi: false });
    expect(b).toMatchObject({ plan: { bas: '2026-12-06', bit: '2026-12-26' }, baslamadi: true, gecikmeGun: null });
    // Eksen planı da kapsar: gerçekleşenden önce başlayan plan çizelgenin dışında kalmaz.
    expect(v.aralik?.bas).toBe('2026-11-01');
  });

  it('4131: kritik zincir en çok geciken açık görevden ardıllarına uzar; bitmiş ardıl ve ilgisiz görev girmez', () => {
    const v = ganttVerisi(apqp(), [
      gorev(1, 'Az geciken', 'Faz 2 · Resim', '2026-11-01', '2026-11-28', { gercekBaslangic: '2026-11-02' }),
      gorev(2, 'Çok geciken', 'Faz 2 · Resim', '2026-11-01', '2026-11-19', { gercekBaslangic: '2026-11-02' }),
      gorev(3, 'Ardıl', 'Faz 3 · Proses', '2026-12-06', '2026-12-26', { oncekiGorevId: 2 }),
      gorev(4, 'Ardılın ardılı', 'Faz 4 · Doğrulama', '2026-12-28', '2027-01-10', { oncekiGorevId: 3 }),
      gorev(5, 'Bitmiş ardıl', 'Faz 3 · Proses', '2026-11-20', '2026-11-22', { oncekiGorevId: 2, durum: 'bitti', gercekBaslangic: '2026-11-20', gercekBitis: '2026-11-22' }),
      gorev(6, 'İlgisiz', 'Faz 3 · Proses', '2026-12-06', '2026-12-26', { oncekiGorevId: 1 }),
    ], [], BUGUN);
    const kritik = v.fazlar.flatMap((f) => f.gorevler).filter((g) => g.kritik).map((g) => g.id).sort();
    expect(kritik).toEqual([2, 3, 4]);
    expect(v.kritikSayisi).toBe(3);
  });

  it('4131: gecikme yoksa kritik zincir boştur; döngülü bağ sonsuz dönmez', () => {
    expect(kritikZincir([{ id: 1, gecikmeGun: null, onceki: null, bitti: false }]).size).toBe(0);
    const z = kritikZincir([
      { id: 1, gecikmeGun: 3, onceki: 2, bitti: false },
      { id: 2, gecikmeGun: null, onceki: 1, bitti: false },
    ]);
    expect([...z].sort()).toEqual([1, 2]);
  });
});
