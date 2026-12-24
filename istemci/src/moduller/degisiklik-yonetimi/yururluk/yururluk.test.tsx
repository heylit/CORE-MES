import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { YURURLUK_TURLERI, yururlukTuruMetni } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { YururlukKaydiCevabi, YururlukKaydiSatiri, YururlukKayitlariCevabi, YururlukUyarisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { revizyonGecisi } from './YururlukKutusu.tsx';
import { OKUR, YONETICI, ac, adres, json, kurul, sunucuKur } from '../test-ortak.tsx';
import { useYururlukOnayi, yururlukEngeli } from '../../../ortak/yururluk/YururlukUyarisi.tsx';

const ZAMAN = '2026-10-20T07:30:00Z';
const PARCA = { malzemeId: 11, kod: 'ORN-11', ad: 'Deneme flanş', yururlukte: true };
const satir = (ek: Partial<YururlukKaydiSatiri> = {}): YururlukKaydiSatiri => ({
  id: 5, tur: 'teknik-resim', hal: 'bekliyor', kip: 'uyar', eskiRevizyon: '00', revizyon: '01', malzemeler: [PARCA],
  alan: { kisiId: 3, kisiAdi: 'Deneme Tasarımcı', zaman: ZAMAN }, onaySayisi: 1, musteriOnayi: [], ...ek,
});
const kayit = (ek: Partial<YururlukKaydiCevabi> = {}): YururlukKaydiCevabi => ({
  ...satir(), degisenler: { toplam: 1, satirlar: [{ yer: 'OP20', alan: 'Süre', eski: '4 dk', yeni: '5 dk' }] }, kurul: kurul(), emir: null, kabul: null,
  kabulEdebilir: false, kabulEngeli: null, ...ek,
});
const liste = (satirlar: YururlukKaydiSatiri[], ek: Partial<YururlukKayitlariCevabi> = {}): YururlukKayitlariCevabi => ({
  satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 10, acikSayisi: 0, enEskiAcik: null, ...ek,
});
const GOREVLER = { gorevler: [], benimSayisi: 0, ekipSayisi: 0, hat: [], kapanan90Gun: 0, bekletilenEmir: 0, bekleyenIlkParca: 0, sonKayitlar: [] };
const KUTU = 'Değişiklik emri olmadan yürürlüğe girenler';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4952 Bugün sayfasında emirsiz yürürlük kutusu', () => {
  const kur = (govde: YururlukKayitlariCevabi) => sunucuKur(OKUR, (yol) => {
    if (yol.startsWith('/degisiklik-yonetimi/gorevlerim')) return json(200, GOREVLER);
    if (yol.startsWith('/degisiklik-yonetimi/yururluk-kayitlari?')) return json(200, govde);
    if (yol === '/degisiklik-yonetimi/yururluk-kayitlari/5') return json(200, kayit());
    return undefined;
  });

  it('kayıt yoksa kutu hiç çıkmaz', async () => {
    const cagrilar = kur(liste([]));
    ac('/degisiklik-yonetimi');
    await screen.findByText(/^Sizi bekleyen iş yok\. Ekibin/);
    await waitFor(() => { expect(cagrilar.some((c) => c.yol.startsWith('/degisiklik-yonetimi/yururluk-kayitlari?'))).toBe(true); });
    expect(screen.queryByText(KUTU)).toBeNull();
  });

  it('açık iş sayısını, imza sayısını ve müşteri onayını gösterir; satır kaydı açar', async () => {
    kur(liste([
      satir({ musteriOnayi: [{ id: 7, no: 'ECR-0007' }] }),
      satir({ id: 6, tur: 'rota-sure', hal: 'onay_istenmedi', kip: 'gec', eskiRevizyon: null, revizyon: 'A', onaySayisi: null }),
    ], { acikSayisi: 1, enEskiAcik: ZAMAN }));
    ac('/degisiklik-yonetimi');
    const tablo = await screen.findByRole('table', { name: KUTU });
    expect(screen.getByText(/^1 iş açık, en eskisi /)).toBeTruthy();
    const [, ilk, ikinci] = within(tablo).getAllByRole('row');
    expect(within(ilk!).getByText('00 → 01')).toBeTruthy();
    expect(within(ilk!).getByText('1/4')).toBeTruthy();
    expect(within(ilk!).getByText('Müşteri onayı bekliyor')).toBeTruthy();
    expect(within(ikinci!).getByText('Onay istenmedi')).toBeTruthy();
    expect(within(ikinci!).getByText('Rota: süre ya da açıklama değişti')).toBeTruthy();
    expect(within(ikinci!).queryByText(/\/4$/)).toBeNull();
    fireEvent.click(ilk!);
    await waitFor(() => { expect(adres()).toBe('/degisiklik-yonetimi/degisiklikler/emirsiz/5'); });
  });
});

describe('4952 revizyon geçişi', () => {
  it.each([
    ['00', '01', '00 → 01'], [null, 'Rev 1', 'Rev 1'],
    ['ORN-1.H sürüm 2', 'ORN-1.H sürüm 4', 'ORN-1.H sürüm 2 → sürüm 4'],
    ['ORN-1.H sürüm 2', 'ORN-2.H sürüm 4', 'ORN-1.H sürüm 2 → ORN-2.H sürüm 4'],
    ['OP 10 sürüm 2', 'OP 20 sürüm 3', 'OP 10 sürüm 2 → OP 20 sürüm 3'],
  ])('%s ve %s', (eskiRevizyon, revizyon, beklenen) => { expect(revizyonGecisi({ eskiRevizyon, revizyon })).toBe(beklenen); });
});

describe('4952 emirsiz yürürlük kaydı', () => {
  const YOL = '/degisiklik-yonetimi/degisiklikler/emirsiz/5';
  const kur = (govde: () => YururlukKaydiCevabi, kisi = YONETICI) => sunucuKur(kisi, (yol, yontem) => {
    if (yontem === 'GET' && yol === '/degisiklik-yonetimi/yururluk-kayitlari/5') return json(200, govde());
    if (yontem === 'POST' && yol.startsWith('/degisiklik-yonetimi/yururluk-kayitlari/5/')) return json(200, govde());
    return undefined;
  });

  it('hiçbir satırda yer yoksa Yer sütunu çıkmaz', async () => {
    kur(() => kayit({ degisenler: { toplam: 1, satirlar: [{ yer: null, alan: 'Çevrim süresi', eski: '14.2', yeni: '11.7' }] } }));
    ac(YOL);
    const tablo = await screen.findByRole('table', { name: 'Ne değişti' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Alan', 'Eski', 'Yeni']);
  });

  it('bekleyen kayıtta üretimin beklemediği yazar; birim kendi satırını kayıt ucuna imzalar', async () => {
    const cagrilar = kur(() => kayit({ kurul: kurul({ kalite: { hakkim: 'kendi' } }) }));
    ac(YOL);
    expect(await screen.findByText('Yürürlükte, dört birimin onayı bekleniyor')).toBeTruthy();
    expect(screen.getByText('Üretim bu onayı beklemez.')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Ne değişti' })).getByText('5 dk')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Onayla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'İmzala ve onayla' }));
    await waitFor(() => {
      expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({
        yol: '/degisiklik-yonetimi/yururluk-kayitlari/5/imza', govde: { birim: 'kalite', karar: 'onay' },
      });
    });
  });

  it('ret penceresi revizyonun yürürlükte kalacağını söyler', async () => {
    kur(() => kayit({ kurul: kurul({ uretim: { hakkim: 'kendi' } }) }));
    ac(YOL);
    fireEvent.click(await screen.findByRole('button', { name: 'Reddet' }));
    expect(await screen.findByText(/^Revizyon yürürlükte kalır; düzeltmek ya da gerekçeyle kabul etmek/)).toBeTruthy();
  });

  it('reddedilen kaydı yetkili gerekçeyle kabul eder; boş gerekçe gitmez', async () => {
    const reddeden = { kisiId: 4, kisiAdi: 'Deneme Kalite', zaman: ZAMAN, aciklama: 'Ölçü yanlış.', yerine: false };
    const cagrilar = kur(() => kayit({ hal: 'reddedildi', kabulEdebilir: true, kurul: kurul({ kalite: { hal: 'reddetti', imza: reddeden as never } }) }));
    ac(YOL);
    expect(await screen.findByText('Kalite ve Süreç reddetti, revizyon yürürlükte')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gerekçeyle kabul et' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kabul et' }));
    expect(await screen.findByText('Kabul gerekçesini yazın.')).toBeTruthy();
    expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(false);
    fireEvent.change(screen.getByRole('textbox', { name: /^Gerekçe/ }), { target: { value: 'Deneme gerekçesi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => {
      expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/degisiklik-yonetimi/yururluk-kayitlari/5/kabul', govde: { gerekce: 'Deneme gerekçesi' } });
    });
  });

  it('kabul edemeyen kişide düğme yok, nedeni yazar; parçaların bir kısmı değiştiyse ayrı gösterilir', async () => {
    kur(() => kayit({
      hal: 'reddedildi', kabulEngeli: 'Kendi aldığınız revizyonu kabul edemezsiniz.',
      malzemeler: [PARCA, { malzemeId: 12, kod: 'ORN-12', ad: null, yururlukte: false }], musteriOnayi: [{ id: 7, no: 'ECR-0007' }, { id: 8, no: 'ECR-0008' }],
    }));
    ac(YOL);
    expect(await screen.findByText(/Kendi aldığınız revizyonu kabul edemezsiniz\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gerekçeyle kabul et' })).toBeNull();
    expect(screen.getByText('Yerine yenisi giren parça')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ECR-0008' }).getAttribute('href')).toBe('/degisiklik-yonetimi/degisiklikler/talepler/8');
  });

  it('yetkisi olmayan okur reddedilen kayıtta işin kimde olduğunu görür', async () => {
    kur(() => kayit({ hal: 'reddedildi' }), OKUR);
    ac(YOL);
    expect(await screen.findByText(/Düzeltmek ya da gerekçeyle kabul etmek Planlama Müdürü'ne düşer\./)).toBeTruthy();
    expect(screen.queryByText(/gerekçe yazarak kabul edin/)).toBeNull();
  });

  it('Geçer kaydında kurul kutusu yoktur; kesilen farkın toplamı yazar', async () => {
    kur(() => kayit({ hal: 'onay_istenmedi', kip: 'gec', kurul: null, degisenler: { toplam: 63, satirlar: kayit().degisenler.satirlar } }), OKUR);
    ac(YOL);
    expect(await screen.findByText('Yürürlükte, onay istenmedi')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Kurul imzaları' })).toBeNull();
    expect(screen.getByText('63 değişikliğin ilk 1 tanesi.')).toBeTruthy();
  });
});

describe('4952 emirsiz yürürlük sorusu', () => {
  const UYARI: YururlukUyarisi = { neden: 'emirsiz-yururluk', kip: 'uyar', tur: 'teknik-resim', malzemeler: [{ malzemeId: 11, kod: 'ORN-11', ad: null }], musteriOnayi: [{ id: 7, no: 'ECR-0007' }] };
  class Red extends Error { readonly govde: { kod: string; ayrinti?: unknown }; constructor(ayrinti: unknown) { super('red'); this.govde = { kod: 'ONAY_GEREKLI', ayrinti }; } }
  function kur(cevaplar: (() => string)[]) {
    const gonderilen: boolean[] = [];
    const sonuclar: (string | null)[] = [];
    function Deneme() {
      const y = useYururlukOnayi((h) => (h instanceof Red ? h.govde : null));
      const bas = () => {
        void y.sor((onay) => { gonderilen.push(onay); return new Promise<string>((coz) => { coz(cevaplar[gonderilen.length - 1]!()); }); })
          .then((s) => { sonuclar.push(s); }, (h: unknown) => { sonuclar.push(`hata: ${(h as Error).message}`); });
      };
      return <MemoryRouter><button onClick={bas}>Gönder</button><button onClick={() => { y.onaylandiAmaDurdu({ ...UYARI, kip: 'durdur' }); }}>Dur</button>{y.pencere}</MemoryRouter>;
    }
    render(<Deneme />);
    return { gonderilen, sonuclar };
  }
  const reddet = (ayrinti: unknown) => () => { throw new Red(ayrinti); };

  it('Uyarır: soru müşteri onayını da yazar, sürdürülünce komut onayla yinelenir', async () => {
    const { gonderilen, sonuclar } = kur([reddet(UYARI), () => 'yazıldı']);
    fireEvent.click(screen.getByText('Gönder'));
    expect(await screen.findByText('Müşteri onayı bekliyor: ECR-0007')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yürürlüğe al' }));
    await waitFor(() => { expect(sonuclar).toEqual(['yazıldı']); });
    expect(gonderilen).toEqual([false, true]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tür cümle içinde küçük harfle başlar, kısaltma olduğu gibi kalır', async () => {
    expect(YURURLUK_TURLERI.map(yururlukTuruMetni)).toEqual(['teknik resim', 'rota: operasyon değişti', 'rota: süre ya da açıklama değişti', 'NC programı', 'PFMEA', 'kontrol planı', 'markalama tanımı']);
    kur([reddet({ ...UYARI, tur: 'pfmea' })]);
    fireEvent.click(screen.getByText('Gönder'));
    expect((await screen.findByText('ORN-11')).closest('p')?.textContent).toBe('ORN-11: PFMEA');
  });

  it('Uyarır: vazgeçilince komut yinelenmez', async () => {
    const { gonderilen, sonuclar } = kur([reddet(UYARI)]);
    fireEvent.click(screen.getByText('Gönder'));
    fireEvent.click(await screen.findByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(sonuclar).toEqual([null]); });
    expect(gonderilen).toEqual([false]);
  });

  it('Durdurur: sürdürme düğmesi yoktur, değişiklik emrine yol gösterir', async () => {
    const { gonderilen, sonuclar } = kur([reddet({ ...UYARI, kip: 'durdur' })]);
    fireEvent.click(screen.getByText('Gönder'));
    expect(await screen.findByRole('dialog', { name: 'Yürürlüğe girmedi: değişiklik emri gerekiyor' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yürürlüğe al' })).toBeNull();
    expect(screen.getByText(/Revizyon olduğu gibi duruyor/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await waitFor(() => { expect(sonuclar).toEqual([null]); });
    expect(gonderilen).toEqual([false]);
  });

  it('soru açıkken ayar Durdurur olduysa ikinci cevap da gösterilir', async () => {
    const { gonderilen, sonuclar } = kur([reddet(UYARI), reddet({ ...UYARI, kip: 'durdur' })]);
    fireEvent.click(screen.getByText('Gönder'));
    fireEvent.click(await screen.findByRole('button', { name: 'Yürürlüğe al' }));
    expect(await screen.findByRole('dialog', { name: 'Yürürlüğe girmedi: değişiklik emri gerekiyor' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await waitFor(() => { expect(sonuclar).toEqual([null]); });
    expect(gonderilen).toEqual([false, true]);
  });

  it('başka hata sorulmadan çağırana döner; onaylanıp duran rotada onayın yazıldığı söylenir', async () => {
    const { sonuclar } = kur([reddet({ neden: 'baska' })]);
    fireEvent.click(screen.getByText('Gönder'));
    await waitFor(() => { expect(sonuclar).toEqual(['hata: red']); });
    fireEvent.click(screen.getByText('Dur'));
    expect(await screen.findByText(/Onayınız kaydedildi; revizyon onaylı bekliyor\./)).toBeTruthy();
    expect(yururlukEngeli({ yururlukEngeli: UYARI })).toEqual(UYARI);
    expect(yururlukEngeli({ id: 1 })).toBeNull();
    expect(yururlukEngeli(null)).toBeNull();
  });
});
