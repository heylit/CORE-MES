import { describe, expect, it } from 'vitest';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { ganttVerisi, gorevCubugu, gorevFazi, haftaBaslari, konum } from './apqp-gantt.ts';

type Gorev = ProjeYonetimiCevabi['gorevler'][number];
type Tas = ProjeYonetimiCevabi['kilometreTaslari'][number];

const gorev = (id: number, ad: string, asama: string | null, planBaslangic: string, planBitis: string, ek: Partial<Gorev> = {}): Gorev => ({
  id, ad, asama, planBaslangic, planBitis, gercekBaslangic: null, gercekBitis: null, ilerleme: 0, durum: 'yapilacak', aciklama: null,
  kilometreTasiId: null, sorumluKisiId: null, sorumluAd: 'ORN- Kalite', oncekiGorevId: null, yapanRolId: null, yapanRolAd: null,
  kontrolKisiId: null, kontrolKisiAd: null, kontrolRolId: null, kontrolRolAd: null, yedekKontrolKisiId: null, yedekKontrolKisiAd: null,
  yedekKontrolRolId: null, yedekKontrolRolAd: null, ...ek,
} as Gorev);

const apqp = (ek: Partial<ApqpCevabi> = {}): ApqpCevabi => ({
  apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 1, acanAd: null, acilis: '2026-11-09T08:00:00Z', surum: 1 },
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
        sartlar: [{ sira: 1, metin: 'ORN- şart', sorumluKisiId: 1, sorumluAd: null, sonGun: '2026-12-04' }],
        yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
      }],
    }), gorevler, [], BUGUN);
    expect(v.fazlar.map((f) => f.faz)).toEqual([1, 2, 3, 4, 5, null]);
    const f1 = v.fazlar[0];
    expect(f1?.kapi).toEqual({ gun: '2026-11-14', karar: 'sartli', sartSonGunleri: ['2026-12-04'] });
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
    expect(v.fazlar[3]?.kapi).toEqual({ gun: '2026-12-10', karar: null, sartSonGunleri: [] });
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
    sartlar: sonGun === null ? [] : [{ sira: 1, metin: 'ORN- şart', sorumluKisiId: 1, sorumluAd: null, sonGun }],
    yenidenAcanAd: null, yenidenAcmaGerekcesi: null, yenidenAcmaAn: null,
  });

  it('faz ilerlemesi plan gününe göre ağırlıklı; son kapı geçilince sıradaki faz 5 kalır', () => {
    const v = ganttVerisi(apqp({ apqp: { seviye: 3, durdu: false, pswDurumu: null, gecilenFaz: 5, acanAd: null, acilis: '2026-11-09T08:00:00Z', surum: 1 } }), [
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
    expect(sartli?.sartSonGunleri).toEqual(['2026-12-04']);
    expect(dur?.sartSonGunleri).toEqual([]);
    expect(dur?.karar).toBe('dur');
  });
});
