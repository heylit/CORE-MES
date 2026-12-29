import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimliEmirCevabi, EmirAyrintiCevabi, IzlemeEmri, IzlemeListeCevabi, TelafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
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
  const DURUM: TelafiDurumuCevabi = { hurda: 10, red: 0, fazla: 0, onceki: 0, onerilen: 10, kuruldaki: 0, teslim: null, engel: null, kaynak: { id: 1, emirNo: 'ORN-1' }, telafiKaynagi: null, telafiler: [] };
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

  // 5326: emri kapatma. Koşulu sunucu denetler; pencere ne kaybedileceğini adlarıyla sayar.
  describe('5326 emri kapat', () => {
    const adim = (opNo: number, ad: string, durum: string, saglamAdet: number | null) => ({ id: opNo, opNo, ad, durum, saglamAdet });
    const ADIMLI = {
      emir: {
        id: 1, emirNo: 'ORN-1', adet: 10, surum: 7, durum: 'planli', birlesmeBekleyen: [],
        isEmirleri: [adim(10, 'Tornalama', 'tamam', 0), adim(20, 'Yağ kanalı', 'bekliyor', null), adim(30, 'Taşlama', 'bekliyor', null)],
      },
    } as unknown as AdimliEmirCevabi;
    const PLANLAMACI = { ...YAZAR, islemler: YAZAR.islemler.filter((i) => i !== 'uretim-emirleri.emir-ac') };
    const TELAFICI = { ...YAZAR, islemler: YAZAR.islemler.filter((i) => i !== 'uretim-emirleri.iptal') };
    const kurAdimli = (kisi: typeof YAZAR, { adimli = ADIMLI, telafi = DURUM, cevap = () => json(200, adimli) }: { adimli?: AdimliEmirCevabi; telafi?: TelafiDurumuCevabi; cevap?: () => Response } = {}) => {
      const istekler = sunucuKur(kisi, {
        'GET /uretim-emirleri/1': () => json(200, { emir: HEPSI, kayitlar: [] } satisfies EmirAyrintiCevabi),
        'GET /adimli-emirler/1/telafi': () => json(200, telafi),
        'GET /adimli-emirler/1': () => json(200, adimli),
        'POST /adimli-emirler/1/kapat': cevap,
      });
      ac(ekran, '/uretim-emirleri/1');
      return istekler;
    };
    const pencere = async () => {
      fireEvent.click(await within(await serit()).findByRole('button', { name: 'Emri kapat' }));
      return screen.findByRole('dialog', { name: 'ORN-1 kapatılsın mı?' });
    };

    it('pencere sonucu, yapılmayacak adımları ve açılmamış telafiyi yazar; onay sürümle gider', async () => {
      const istekler = kurAdimli(YAZAR);
      const p = await pencere();
      expect(p.textContent).toContain('Emir 10 adet yerine 0 sağlam parçayla biter ve kapanış onayına düşer.');
      expect(p.textContent).toContain('Kapatılan emir yeniden üretime açılmaz.');
      expect(p.textContent).toContain('Kalan adımlar yapılmadan kapanır: OP 20 Yağ kanalı, OP 30 Taşlama.');
      expect(p.textContent).toContain("10 adet için telafi emri açılmadı. Kapattıktan sonra İşlemler'den açabilirsiniz.");
      expect(p.textContent).not.toContain('yarı mamul');
      expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
      fireEvent.click(within(p).getByRole('button', { name: 'Emri kapat' }));
      await waitFor(() => { expect(istekler.find((i) => i.yol === '/adimli-emirler/1/kapat')?.govde).toEqual({ surum: 7 }); });
      expect(await screen.findByText('ORN-1 sağlamsız bitti; kapanış onayı bekliyor.')).toBeTruthy();
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    });

    it('telafiyi açamayan kişiye yol söylenmez; telafisi açılmışsa eksik yazılmaz; öteki dalın yarı mamulü yazılır (T2, T8, T9)', async () => {
      kurAdimli(PLANLAMACI);
      expect((await pencere()).textContent).toMatch(/10 adet için telafi emri açılmadı\.(?! Kapattıktan)/);
      expect(within(await serit()).queryByRole('button', { name: 'Telafi emri aç' })).toBeNull();
      cleanup();
      kurAdimli(YAZAR, { telafi: { ...DURUM, onceki: 10, onerilen: 0 }, adimli: { emir: { ...ADIMLI.emir, birlesmeBekleyen: [{ opNo: 40, ad: 'Frezeleme', adet: 4 }] } } });
      const p = await pencere();
      expect(p.textContent).not.toContain('telafi emri açılmadı');
      expect(p.textContent).toContain('Öteki dalda çıkan yarı mamul stokta kalır: OP 40 Frezeleme 4 adet.');
    });

    it('iptal yetkisi olmayanda düğme yok; sunucunun reddi pencerede yazar ve pencere açık kalır', async () => {
      kurAdimli(TELAFICI);
      const s = within(await serit());
      await s.findByRole('button', { name: 'Telafi emri aç' });
      expect(s.queryByRole('button', { name: 'Emri kapat' })).toBeNull();
      cleanup();
      kurAdimli(YAZAR, { cevap: () => json(409, { kod: 'CAKISMA', mesaj: 'Deneme ret iletisi.' }) });
      const p = await pencere();
      fireEvent.click(within(p).getByRole('button', { name: 'Emri kapat' }));
      expect(await within(p).findByRole('alert')).toHaveProperty('textContent', 'Deneme ret iletisi.');
    });
  });
});
