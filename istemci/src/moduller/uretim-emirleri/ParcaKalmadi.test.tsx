import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { EmirAyrintiCevabi, IzlemeEmri, IzlemeListeCevabi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi, type EmirParcalari } from './EmirAyrintisi.tsx';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { durumMetni, seritTonu } from './gorunum.ts';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

// 5312: sıradaki adımına sağlam parça kalmayan emir listede ve sayfasında kırmızı "Parça kalmadı"dır; yalnız bir dalı kesilen emir asıl durumunu korur.
const IST = { id: 3, ad: 'Deneme Tezgah 1' };
const TEMEL = {
  parcaNo: 'ORN-001', parcaAd: 'Deneme mil', adet: 10, istasyon: IST, acan: { id: 7, ad: 'Deneme Planlamaci' }, malzemeNo: 5,
  acilma: '2026-10-06T08:00:00+00:00', baslama: '2026-10-06T09:00:00+00:00', bitis: null, iptal: null, saglamAdet: null, durum: 'basladi',
} as const;
const canli = (calisma: 'calisiyor' | 'durdu'): NonNullable<IzlemeEmri['canli']> => ({ calisma, saglam: 0, karar: 0, durusNedeni: null }) as unknown as NonNullable<IzlemeEmri['canli']>;
// Parçası kalmayan emrin çalışan adımı yoktur: canlı bilgisi boş gelir.
const HEPSI = { ...TEMEL, id: 1, emirNo: 'ORN-1', parcaKalmadi: 'hepsi' } satisfies IzlemeEmri;
const DAL = { ...TEMEL, id: 2, emirNo: 'ORN-2', parcaKalmadi: 'dal', canli: canli('calisiyor') } satisfies IzlemeEmri;
const DURDURULMUS = { ...TEMEL, id: 3, emirNo: 'ORN-3', parcaKalmadi: 'hepsi', canli: canli('durdu') } satisfies IzlemeEmri;
const SUREN = { ...TEMEL, id: 4, emirNo: 'ORN-4', parcaKalmadi: null, canli: canli('calisiyor') } satisfies IzlemeEmri;
const ESKI = { ...TEMEL, id: 5, emirNo: 'ORN-5' } satisfies IzlemeEmri;
const BEKLEYEN = { ...HEPSI, id: 6, emirNo: 'ORN-6', bekletme: { neden: 'musteri', not: null, kisi: { id: 7, ad: 'Deneme Planlamaci' }, zaman: '2026-10-06T09:30:00+00:00' } } satisfies IzlemeEmri;

const parcalar: EmirParcalari = { sar: (i) => i, islemler: () => null, adimlar: () => null, malzeme: () => null };
const AyrintiR = () => <EmirAyrintisi parcalar={parcalar} />;
const ekran = [{ yol: '/uretim-emirleri', ekran: UretimEmirleri }, { yol: '/uretim-emirleri/:id', ekran: AyrintiR }];
const rozetler = (no: string) => [...screen.getByText(no).closest('tr')!.querySelectorAll('td[data-baslik="Durum"] .tc-rozet')].map((x) => x.textContent);
const cipler = () => within(screen.getByRole('group', { name: 'Duruma göre süz' }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5312 parça kalmadı: liste', () => {
  it('rozet: hepsi tek kırmızı, dal işaretle birlikte asıl durum; elle durdurma ve Beklemede yanında kalır; alanı olmayan eski cevap bugünkü gibi', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [HEPSI, DAL, DURDURULMUS, SUREN, ESKI, BEKLEYEN] } satisfies IzlemeListeCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('ORN-1');
    expect(rozetler('ORN-1')).toEqual(['Parça kalmadı']);
    expect(rozetler('ORN-2')).toEqual(['Bir dalda parça kalmadı', 'Başladı · Çalışıyor']);
    expect(rozetler('ORN-3')).toEqual(['Parça kalmadı', 'Başladı · Durdu']);
    expect(rozetler('ORN-4')).toEqual(['Başladı · Çalışıyor']);
    expect(rozetler('ORN-5')).toEqual(['Başladı']);
    expect(rozetler('ORN-6')).toEqual(['Parça kalmadı', 'Beklemede']);
    // Süzgeç işaretli bütün emirleri sayar; operatörün durdurduğu iş kendi süzgecinde de sayılır.
    expect(cipler().getByRole('button', { name: 'Parça kalmadı 4' })).toBeTruthy();
    expect(cipler().getByRole('button', { name: 'Duran 1' })).toBeTruthy();
    fireEvent.click(cipler().getByRole('button', { name: 'Parça kalmadı 4' }));
    expect(screen.queryByText('ORN-4')).toBeNull();
    expect(screen.getByText('ORN-2')).toBeTruthy();
  });

  it('süzgeç böyle emir yokken görünmez; seçiliyken son emir düzelirse seçili kalır, kullanıcı görünmeyen süzgeçle boş listede kalmaz', async () => {
    let emirler: IzlemeEmri[] = [HEPSI, SUREN];
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler } satisfies IzlemeListeCevabi) });
    const istemci = ac(ekran, '/uretim-emirleri');
    await screen.findByText('ORN-1');
    fireEvent.click(cipler().getByRole('button', { name: 'Parça kalmadı 1' }));
    emirler = [{ ...HEPSI, parcaKalmadi: null }, SUREN];
    await istemci.invalidateQueries();
    const cip = await cipler().findByRole('button', { name: 'Parça kalmadı 0' });
    expect(cip.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(cipler().getByRole('button', { name: 'Tümü 2' }));
    expect(await screen.findByText('ORN-1')).toBeTruthy();
    expect(cipler().queryByRole('button', { name: /^Parça kalmadı/ })).toBeNull();
  });

  it('CSV, sıra ve telefon şeridi aynı bilgiyi taşır', () => {
    expect([HEPSI, DAL, DURDURULMUS, SUREN].map(durumMetni)).toEqual(['Parça kalmadı', 'Bir dalda parça kalmadı, Başladı · Çalışıyor', 'Parça kalmadı, Başladı · Durdu', 'Başladı · Çalışıyor']);
    expect([seritTonu(HEPSI), seritTonu(DAL)]).toEqual(['hata', 'bilgi']);
  });
});

describe('5312 parça kalmadı: emir sayfası', () => {
  const DURUM: TelafiDurumuCevabi = { hurda: 10, red: 0, fazla: 0, onceki: 0, onerilen: 10, teslim: null, engel: null, kaynak: { id: 1, emirNo: 'ORN-1' }, telafiKaynagi: null, telafiler: [] };
  const kur = (kisi: typeof YAZAR, emir: IzlemeEmri, telafi: TelafiDurumuCevabi = DURUM) => {
    sunucuKur(kisi, {
      [`GET /uretim-emirleri/${String(emir.id)}`]: () => json(200, { emir, kayitlar: [] } satisfies EmirAyrintiCevabi),
      [`GET /adimli-emirler/${String(emir.id)}/telafi`]: () => json(200, telafi),
    });
    ac(ekran, `/uretim-emirleri/${String(emir.id)}`);
  };
  const serit = () => screen.findByRole('status', { name: 'Emirde parça kalmadı' });

  it('kırmızı şerit nedeni yazar; "Telafi emri aç" var olan pencereyi açar', async () => {
    kur(YAZAR, HEPSI);
    const s = within(await serit());
    expect(s.getByText('Önceki adımlarda parçaların hepsi hurda ya da red oldu; sıradaki adıma parça kalmadı.')).toBeTruthy();
    fireEvent.click(await s.findByRole('button', { name: 'Telafi emri aç' }));
    expect(await screen.findByRole('dialog', { name: 'ORN-1 için telafi emri' })).toBeTruthy();
  });

  it('telafi açılamıyorsa düğme pasif ve nedenli; yetkisi olmayana düğme yok', async () => {
    kur(YAZAR, HEPSI, { ...DURUM, engel: 'Deneme engel iletisi.' });
    const d = await within(await serit()).findByRole('button', { name: 'Telafi emri aç' });
    expect([(d as HTMLButtonElement).disabled, d.title]).toEqual([true, 'Deneme engel iletisi.']);
    cleanup();
    kur(OKUYUCU, HEPSI);
    expect(within(await serit()).queryByRole('button')).toBeNull();
  });

  it('yalnız bir dalı kesilen emirde rozet var, şerit yok: öteki dal sürüyor', async () => {
    kur(YAZAR, DAL);
    expect(await screen.findByText('Bir dalda parça kalmadı')).toBeTruthy();
    expect(screen.getByText('Başladı · Çalışıyor')).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'Emirde parça kalmadı' })).toBeNull();
  });
});
