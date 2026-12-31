import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IsMalzemeleriCevabi, IstasyonSepetiSatiri, IstasyonSepetleriCevabi, OkutCozCevabi, RefakatPartisi, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { KartAdimi, KartEmri } from './kart-ekrani-kurallar.ts';
import { OkutmaSonucu } from './OkutmaSonucu.tsx';
import { bekleyenPanelIstegi } from './panel-olayi.ts';
import { json, kontrolKutusu, kontrolSatirlari, onayla, ornekTeslim, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4704 (karar a): kart okutulunca bu istasyonun adımı, sayıları ve duruma göre tek ana düğme; iş terminalde açılır, başlatılmaz.
const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'terminal.uret'] };
const F2 = { id: 4, kod: 'F2', ad: 'Freze 2' };
const KART: RefakatPartisi = {
  id: 12, qr: 'RP:12', etiket: 'UE-000030-P1', uretimEmriId: 30, emirNo: 'UE-000030', sira: 1, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme çubuk', birim: 'adet',
  partiId: 40, lotNo: 'LT-000040', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '20', adet: 20, durum: 'acik', surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
  ust: null, birlestigi: null, birlesmeZamani: null,
};
const adim = (isEmriId: number, opNo: number, ad: string, ek: Partial<KartAdimi> = {}): KartAdimi => ({
  isEmriId, opNo, ad, istasyon: { id: 4, ad: 'Freze 2' }, fason: false, durum: 'bekliyor', hedef: 20, biten: 0, hatali: 0, kalan: 20, baslatilabilir: true, calisma: null, ...ek,
});
const KESIM = adim(1, 10, 'Kesim', { istasyon: { id: 3, ad: 'Testere 1' }, durum: 'tamam', biten: 20, baslatilabilir: false });
const FREZE = adim(2, 20, 'Frezeleme');
const SON = adim(3, 30, 'Çapak alma', { istasyon: { id: 5, ad: 'Tesviye' }, baslatilabilir: false });
const emir = (ek: Partial<KartEmri> = {}): KartEmri => ({
  uretimEmriId: 30, parcaNo: 'ORN-1', parcaAd: 'Örnek mil', revizyon: 'B', adet: 60, durum: 'basladi', adimlar: [KESIM, FREZE, SON], kartAdedi: 20, hedefAdimlar: [2], engel: null, ...ek,
});
const uc = (konumId: number, ad: string, istasyonId: number) => ({ konumId, kod: `IST-${String(istasyonId)}`, ad, istasyonId });
const gelen = (id: number, miktar: string) => ornekTeslim({ id, no: `TS-${String(id)}`, miktar, statuId: 5, partiId: 40, uretimEmriId: 30, kaynak: uc(31, 'Testere 1', 3), hedef: uc(41, 'Freze 2', 4), surum: 7 });
type Kart = Extract<OkutCozCevabi, { tur: 'malzeme' }>;
const satir = (istasyonId: number, konumAd: string, miktar = '20') => ({
  konumId: 40 + istasyonId, konumKod: `IST-${String(istasyonId)}`, konumAd, konumTur: 'istasyon' as const, istasyonId, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme çubuk', birim: 'adet',
  partiId: 40, partiEtiketi: 'LT-000040', statuId: 5, kaliteDurumu: 'serbest' as const, miktar, yolda: '0', alinabilir: miktar,
});
const kart = (e: KartEmri, ek: Partial<Kart> = {}): Kart => ({
  tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme çubuk', birim: 'adet' }, parti: { id: 40, etiket: 'LT-000040', uretimEmriId: null },
  yerler: [], refakat: KART, gelenler: [], kartSatirlari: [satir(4, 'Freze 2')], anaEylem: 'isi-ac', kartEmri: e, ...ek,
});
const cikan = (ek: Partial<IstasyonSepetiSatiri> = {}): IstasyonSepetiSatiri => ({
  malzemeId: 902, kod: 'ORN-1', ad: 'Örnek mil', partiId: 40, partiEtiketi: 'LT-000040', statuId: 6, miktar: '8', yolda: '0', uretimEmriId: 30,
  getiren: null, gelis: null, koken: 'uretim', sonraki: { istasyonId: 5, kod: 'TSV', ad: 'Tesviye', opNo: 30 }, sonrakiYok: null, ...ek,
});
const sepetler = (ek: Partial<IstasyonSepetleriCevabi> = {}): IstasyonSepetleriCevabi => ({ istasyon: F2, gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [], ...ek });
const kutu = (depoKonumlari: TeslimKutusuCevabi['depoKonumlari'] = [], sonAdimYerleri: TeslimKutusuCevabi['sonAdimYerleri'] = []): TeslimKutusuCevabi => ({
  sonAdimYerleri,
  gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [F2], hedefIstasyonlar: [F2], depoKonumlari, araAlanlar: [], buradakiIstasyonId: 4, harita: null, zemin: null,
});
const girdi = (ek: Partial<IsMalzemeleriCevabi['isler'][number]['malzemeler'][number]> = {}): IsMalzemeleriCevabi['isler'][number]['malzemeler'][number] => ({
  malzemeId: 901, kod: 'HM-1', ad: 'Deneme çubuk', birim: 'adet', birAdet: '1', gereken: '20', istasyonda: '20', eksik: false, yerler: [], istek: null, tasinan: true, ...ek,
});
const isler = (malzemeler: IsMalzemeleriCevabi['isler'][number]['malzemeler']): IsMalzemeleriCevabi => ({
  isler: [{ uretimEmriId: 30, emirNo: 'UE-000030', opNo: 20, adimAd: 'Frezeleme', calisiyor: false, kalanAdet: 20, malzemeler }],
});

function Adres() { const l = useLocation(); return <p>Adres {l.pathname}{l.search}</p>; }
function ciz(c: OkutCozCevabi, yollar: Parameters<typeof sunucuKur>[1] = {}, kisi = OPERATOR) {
  const istekler = sunucuKur(kisi, {
    'GET /stok/teslim-kutusu': () => json(200, kutu()), 'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, sepetler()),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, isler([girdi()])), 'GET /stok/statuler': () => json(200, { statuler: [] }),
    'GET /stok/refakat-partileri/12/akis': () => json(200, { teslimler: [], ortakIdler: [], sinirda: false }), 'GET /stok/teslim-kutusu/kod-coz': () => json(200, c), ...yollar,
  });
  const kapat = vi.fn();
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><Routes>
      <Route path="/" element={<OkutmaSonucu okunan={{ kod: 'RP:12', cevap: c }} sec={() => undefined} kapat={kapat} />} />
      <Route path="/uretim-terminali" element={<Adres />} />
    </Routes></MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
  return { istekler, kapat };
}
const kartEkrani = () => screen.getByRole('article', { name: /^Malzeme kartı/ });
const birinciller = () => within(kartEkrani()).getAllByRole('button').filter((b) => b.classList.contains('tc-dugme-birincil') && b.closest('.tc-ke-eylem') !== null);
const yazilanlar = (yol: RegExp, istekler: { yontem: string; yol: string; govde: unknown }[]) => istekler.filter((i) => i.yontem === 'POST' && yol.test(i.yol));

describe('4704 kart okutma ekranı', () => {
  it('malzeme burada: düğme adımın adını yazar, terminal o iş emri ve kartla açılır; kartın adedi emirden azsa ikisi de yazar', async () => {
    ciz(kart(emir()));
    expect(within(kartEkrani()).getByRole('heading', { name: 'Örnek mil' })).toBeTruthy();
    expect(kartEkrani().textContent).toContain('kart 20 / emir 60 adet');
    const dugme = await screen.findByRole('button', { name: /OP 20 · Frezeleme işini aç/ });
    // Tek ana düğme: katlanmış işlemler kendi kutusundadır.
    expect(birinciller()).toHaveLength(1);
    fireEvent.click(dugme);
    expect(await screen.findByText('Adres /uretim-terminali?emir=30&is=2&kart=12')).toBeTruthy();
  });

  it('5253: kola ayrılan hatalı "kaldı" sayısından iki kez düşmez, çubukta taşmaz', async () => {
    ciz(kart(emir({ adimlar: [KESIM, { ...FREZE, durum: 'calisiyor', hedef: 38, biten: 30, hatali: 2, kalan: 8 }, SON] })), {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, sepetler({ edilen: [], cikan: [] })),
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, isler([girdi({ istasyonda: '8' })])),
    });
    const bolge = screen.getByRole('region', { name: 'Bu istasyondaki adım' });
    expect(bolge.textContent).toContain('8 kaldı');
    await waitFor(() => expect(within(bolge).getByText('Giren').nextSibling?.textContent).toBe('40'));
    expect([...bolge.querySelectorAll('rect[data-ton]')].map((x) => x.getAttribute('width'))).toEqual(['75%', '5%']);
  });

  it('sayılar: Giren, Biten, Hatalı, Çıkan; bilinmeyen sayı "—" yazılır, sıfır uydurulmaz', async () => {
    ciz(kart(emir({ adimlar: [KESIM, { ...FREZE, durum: 'calisiyor', biten: 11, hatali: 1, kalan: 8, calisma: { durum: 'durdu', an: new Date(Date.now() - 3_725_000).toISOString() } }, SON] })), { // saat-serbest: yalnız geçen süre ölçülür
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, sepetler({ edilen: [{ malzemeId: 902, kod: 'ORN-1', miktar: '5' }], cikan: [cikan({ miktar: '6' })] })),
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, isler([girdi({ istasyonda: '8' }), girdi({ malzemeId: 933, kod: 'HM-9', ad: 'Vida', gereken: '16', birAdet: '2', istasyonda: '4', eksik: true, tasinan: false })])),
    });
    const sayi = (ad: string) => within(screen.getByRole('region', { name: 'Bu istasyondaki adım' })).getByText(ad).nextSibling?.textContent;
    expect([sayi('Giren'), sayi('Biten'), sayi('Hatalı'), sayi('Çıkan')]).toEqual(['—', '11', '1', '—']);
    await waitFor(() => expect([sayi('Giren'), sayi('Çıkan')]).toEqual(['20', '5']));
    expect(kartEkrani().textContent).toContain('8 kaldı');
    expect(kartEkrani().textContent).toContain('6 biten teslim bekliyor');
    expect(kartEkrani().textContent).toMatch(/Duruş 01:02:0\d/);
  });

  it('iki teslim yolda: hepsi sırayla alınır, sonra iş açılır', async () => {
    const { istekler } = ciz(kart(emir(), { gelenler: [gelen(501, '12'), gelen(502, '8')], anaEylem: 'teslim-al', kartSatirlari: [] }), {
      'POST /stok/teslimler/501/teslim-al': () => json(200, { teslim: gelen(501, '12') }), 'POST /stok/teslimler/502/teslim-al': () => json(200, { teslim: gelen(502, '8') }),
    });
    const ana = await screen.findByRole('button', { name: /OP 20 · Frezeleme işini aç/ });
    expect(ana.textContent).toContain('Önce 20 adet teslim alınır');
    fireEvent.click(ana);
    const kutu = await kontrolKutusu();
    expect(kontrolSatirlari(kutu).map((x) => x[2])).toEqual(['12 adet', '8 adet']);
    expect(yazilanlar(/teslim-al$/, istekler)).toHaveLength(0);
    await onayla('Teslim al ve işi aç (2)');
    expect(await screen.findByText('Adres /uretim-terminali?emir=30&is=2&kart=12')).toBeTruthy();
    expect(yazilanlar(/teslim-al$/, istekler).map((i) => [i.yol, i.govde])).toEqual([
      ['/stok/teslimler/501/teslim-al', { surum: 7, alinan: '12' }], ['/stok/teslimler/502/teslim-al', { surum: 7, alinan: '8' }],
    ]);
  });

  it('ikinci teslim onay isterse iş açılmaz; onaylanınca yalnız kalan alınır ve iş açılır', async () => {
    let ikinci = 0;
    const { istekler } = ciz(kart(emir(), { gelenler: [gelen(501, '12'), gelen(502, '8')], anaEylem: 'teslim-al', kartSatirlari: [] }), {
      'POST /stok/teslimler/501/teslim-al': () => json(200, { teslim: gelen(501, '12') }),
      'POST /stok/teslimler/502/teslim-al': () => (++ikinci === 1 ? json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok', ayrinti: { mevcut: '3' } }) : json(200, { teslim: gelen(502, '8') })),
    });
    fireEvent.click(await screen.findByRole('button', { name: /OP 20 · Frezeleme işini aç/ }));
    await onayla();
    const onay = await screen.findByRole('button', { name: 'Yine de yaz' });
    expect(screen.queryByText(/^Adres/)).toBeNull();
    fireEvent.click(onay);
    expect(await screen.findByText(/^Adres \/uretim-terminali\?emir=30&is=2/)).toBeTruthy();
    expect(yazilanlar(/teslim-al$/, istekler).map((i) => i.yol.match(/\d+/)![0])).toEqual(['501', '502', '502']);
    expect(yazilanlar(/502\/teslim-al$/, istekler)[1]!.govde).toMatchObject({ eksiOnay: true });
  });

  it('teslim alınamazsa iş açılmaz', async () => {
    ciz(kart(emir(), { gelenler: [gelen(501, '12')], anaEylem: 'teslim-al', kartSatirlari: [] }), { 'POST /stok/teslimler/501/teslim-al': () => json(409, { kod: 'CAKISMA', mesaj: 'Teslim geri çekildi.' }) });
    fireEvent.click(await screen.findByRole('button', { name: /OP 20 · Frezeleme işini aç/ }));
    await onayla();
    expect(await screen.findByText(/Teslim geri çekildi\./)).toBeTruthy();
    expect(screen.queryByText(/^Adres/)).toBeNull();
  });

  it('yalnız teslim al: iş açılmaz, ekran yeni durumla kalır', async () => {
    let alindi = false;
    ciz(kart(emir(), { gelenler: [gelen(501, '20')], anaEylem: 'teslim-al', kartSatirlari: [] }), {
      'POST /stok/teslimler/501/teslim-al': () => { alindi = true; return json(200, { teslim: gelen(501, '20') }); },
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, alindi ? kart(emir()) : kart(emir(), { gelenler: [gelen(501, '20')] })),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Yalnız teslim al' }));
    await onayla();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Yalnız teslim al' })).toBeNull());
    expect(screen.getByRole('button', { name: /OP 20 · Frezeleme işini aç/ }).textContent).toContain('Terminalde açılır');
    expect(screen.queryByText(/^Adres/)).toBeNull();
  });

  it('adım bitti: "Teslim et: 8 adet" sonraki istasyona gönderir; iş aç düğmesi yoktur', async () => {
    const { istekler, kapat } = ciz(kart(emir({ adimlar: [KESIM, { ...FREZE, durum: 'tamam', biten: 20 }, SON] })), {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, sepetler({ cikan: [cikan({ partiId: 99 }), cikan()] })), 'POST /stok/teslimler/gonder': () => json(200, { teslim: gelen(700, '8') }),
    });
    const dugme = await screen.findByRole('button', { name: /Teslim et: 8 adet/ });
    expect(dugme.textContent).toContain('Tesviye · sırada OP 30');
    expect(within(kartEkrani()).queryByRole('button', { name: /işini aç|işine geç/ })).toBeNull();
    fireEvent.click(dugme);
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([[emir().parcaAd, emir().parcaAd, '8 adet', 'Freze 2 → Tesviye']]);
    fireEvent.click(within(await kontrolKutusu()).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    expect(yazilanlar(/gonder$/, istekler)).toHaveLength(0);
    fireEvent.click(dugme);
    await onayla('Etiket bas ve teslim et');
    await waitFor(() => expect(yazilanlar(/gonder$/, istekler)).toHaveLength(1));
    // Başka lotun satırı (99) kartla gönderilmez.
    expect(yazilanlar(/gonder$/, istekler)[0]!.govde).toMatchObject({ malzemeId: 902, miktar: '8', partiId: 40, statuId: 6, kaynak: { istasyonId: 4 }, hedef: { istasyonId: 5 }, uretimEmriId: 30 });
    expect(kapat).not.toHaveBeenCalled();
  });

  it('son adım bitti: yer seçilir, seçilen yere bırakılır', async () => {
    const { istekler } = ciz(kart(emir({ adimlar: [KESIM, { ...FREZE, durum: 'tamam', biten: 20 }] })), {
      'GET /stok/teslim-kutusu': () => json(200, kutu([], [{ konumId: 90, tur: 'sevkiyat', kod: 'ORN-SVK', ad: 'Sevkiyat alanı', yer: 'ORN-B1 L2-M3' }, { konumId: 5, tur: 'raf', kod: 'KABUL', ad: 'Mal kabul alanı', yer: null }])),
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, sepetler({ cikan: [cikan({ sonraki: null, sonrakiYok: 'son-adim' })] })), 'POST /stok/teslimler/gonder': () => json(200, { teslim: gelen(700, '8') }),
    });
    fireEvent.change(await screen.findByLabelText('Teslim yeri'), { target: { value: 'k:5' } });
    fireEvent.click(screen.getByRole('button', { name: /Teslim et: 8 adet/ }));
    await onayla();
    await waitFor(() => expect(yazilanlar(/gonder$/, istekler)[0]?.govde).toMatchObject({ hedef: { konumId: 5 }, birak: true }));
  });

  it('aynı istasyonda iki açılabilir adım: iki düğme; ikincisi kendi iş emrini açar', async () => {
    ciz(kart(emir({ adimlar: [KESIM, FREZE, adim(8, 25, 'Delik'), SON], hedefAdimlar: [2, 8] })));
    await screen.findByRole('button', { name: /OP 20 · Frezeleme işini aç/ });
    expect(birinciller().map((b) => b.textContent)).toEqual([expect.stringContaining('OP 20 · Frezeleme'), expect.stringContaining('OP 25 · Delik')]);
    fireEvent.click(screen.getByRole('button', { name: /OP 25 · Delik işini aç/ }));
    expect(await screen.findByText('Adres /uretim-terminali?emir=30&is=8&kart=12')).toBeTruthy();
  });

  it('eksik malzeme düğmeyi kapatmaz: uyarı yazar, İste paneli eksik adetle açar; istenmişse "istendi"', async () => {
    const eksik = girdi({ malzemeId: 950, kod: 'HM-9', ad: 'Deneme pim', birAdet: '2', gereken: '40', istasyonda: '10', tasinan: false });
    ciz(kart(emir()), { 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, isler([girdi(), eksik, { ...eksik, malzemeId: 951, ad: 'Deneme conta', istek: { id: 1, no: 'ML-000001', durum: 'acik' } }])) });
    expect(await screen.findByText('2 malzeme eksik')).toBeTruthy();
    const liste = within(screen.getByRole('region', { name: 'Malzemeler' })).getAllByRole('listitem').map((l) => l.textContent);
    expect(liste).toEqual([expect.stringContaining('Hepsi burada'), expect.stringContaining('30 adet eksik'), expect.stringContaining('30 adet eksik · istendi')]);
    expect(screen.queryByRole('button', { name: 'İste: Deneme conta' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'İste: Deneme pim' }));
    expect(bekleyenPanelIstegi()).toEqual({ sekme: 'iste', iste: { malzemeId: 950, kod: 'HM-9', istasyonId: 4, birAdet: '2', birim: 'adet', adet: 15, etiket: 'OP 20' } });
    expect((screen.getByRole('button', { name: /OP 20 · Frezeleme işini aç/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('parça önceki istasyonda hazır: "Teslim al: 20 adet" oradan çeker', async () => {
    const { istekler } = ciz(kart(emir({ adimlar: [KESIM, { ...FREZE, baslatilabilir: false }, SON] }), { kartSatirlari: [satir(3, 'Testere 1')] }), {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, sepetler({ gelen: { bekleyen: [{ ...cikan({ miktar: '20' }), kaynak: { id: 3, kod: 'TST', ad: 'Testere 1' } }], yolda: [] } })),
      'POST /stok/teslim-kutusu/sepet/cek': () => json(200, { teslim: gelen(700, '20') }),
    });
    const dugme = await screen.findByRole('button', { name: /^Teslim al: 20 adet/ });
    expect(dugme.textContent).toContain('Testere 1 yerinde hazır');
    fireEvent.click(dugme);
    await onayla();
    await waitFor(() => expect(yazilanlar(/cek$/, istekler)[0]?.govde).toMatchObject({ istasyonId: 4, kaynakIstasyonId: 3, miktar: '20', uretimEmriId: 30 }));
    // Rotada parçanın yeri: önceki istasyonun adımında.
    const rota = within(screen.getByRole('region', { name: 'Rota ve parça nerede' })).getAllByRole('listitem').map((l) => l.textContent);
    expect(rota[0]).toContain('20 adet burada');
    expect(rota[1]).not.toContain('20 adet');
  });

  it('parça sana yoldayken rota da "yolda" der; önceki adımda "burada" yazmaz', async () => {
    ciz(kart(emir({ adimlar: [KESIM, FREZE, SON] }), { gelenler: [gelen(700, '20')], anaEylem: 'teslim-al', kartSatirlari: [{ ...satir(3, 'Testere 1'), yolda: '20' }] }));
    await screen.findByRole('button', { name: 'Yalnız teslim al' });
    const rota = within(screen.getByRole('region', { name: 'Rota ve parça nerede' })).getAllByRole('listitem').map((l) => l.textContent);
    expect(rota[0]).toContain('20 adet yolda');
    expect(rota.join()).not.toContain('burada');
  });

  it('iptal kart: iş açma düğmesi yok, kartın iptal olduğu yazar', () => {
    const { kartEmri: _, ...iptal } = kart(emir(), { refakat: { ...KART, durum: 'iptal' }, anaEylem: 'teslim-et' });
    ciz(iptal);
    expect(screen.queryByRole('article', { name: /^Malzeme kartı/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /işini aç|İşi aç|işine geç|İşe git/ })).toBeNull();
    expect(screen.getByText(/kart iptal/)).toBeTruthy();
  });

  it('üretim yetkisi olmayan: iş açma düğmesi yok, nedeni yazar', async () => {
    ciz(kart(emir()), {}, { ...OPERATOR, islemler: ['stok.istek'] });
    await screen.findByText('Teslim geçmişi');
    expect(within(kartEkrani()).getByText('İşi açmak üretim yetkisi ister.')).toBeTruthy();
    expect(within(kartEkrani()).queryByRole('button', { name: /işini aç/ })).toBeNull();
  });

  it('malzeme etiketi (TS) aynı ekranı açar; adres kart taşımaz, gönderince ekran kapanır', async () => {
    const ts = (ek: Partial<KartEmri>): OkutCozCevabi => ({ tur: 'teslim', kod: 'TS:501', teslim: { ...gelen(501, '20'), durum: 'teslim', alinan: '20' }, eylem: 'ise-git', guncel: null, adim: { opNo: 20, isEmriId: 2 }, kartEmri: emir(ek) });
    const c = ts({ adimlar: [KESIM, { ...FREZE, durum: 'calisiyor', biten: 8, calisma: { durum: 'calisiyor', an: null } }, SON] });
    const { kapat } = ciz(c, { 'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, sepetler({ cikan: [cikan()] })), 'POST /stok/teslimler/gonder': () => json(200, { teslim: gelen(700, '8') }) });
    fireEvent.click(await screen.findByRole('button', { name: /Teslim et: 8 adet/ }));
    await onayla();
    await waitFor(() => expect(kapat).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /OP 20 · Frezeleme işine geç/ }));
    expect(await screen.findByText('Adres /uretim-terminali?emir=30&is=2')).toBeTruthy();
  });

  it('hiçbir işlem kalkmaz: kartın satırları, lot seçenekleri, mal kabul, sevk, refakat kartı ve lot izi katlanmış durur', async () => {
    const depocu: Kullanici = { ...OPERATOR, islemler: ['stok.istek', 'terminal.uret', 'stok.giris', 'stok.cikis', 'stok.transfer', 'sayfa.stok'] };
    ciz(kart(emir(), { digerIstasyonlar: [{ istasyonId: 7, kod: 'T7', ad: 'Torna 7', miktar: '3' }], lotSecenekleri: { isEmri: { acik: true, metin: 'İşi aç' }, teslimEt: { acik: false, metin: 'Lotun stoğu yok.' }, teslimAl: { acik: false, metin: 'Bu yere yolda değil.' }, onerilen: 'is-emri' } }), {}, depocu);
    await screen.findByText('Teslim geçmişi');
    const kat = screen.getByText('Kart, lot ve diğer işlemler').closest('details')!;
    expect(kat.open).toBe(false);
    for (const ad of ['Mal kabul', 'Sevk', 'Kendim alıyorum', 'Refakat kartı', 'Lot izi']) await waitFor(() => expect(within(kat).getByRole('button', { name: ad, hidden: true }), ad).toBeTruthy());
    expect(kat.textContent).toContain('Lotun stoğu yok.');
    expect(kat.textContent).toContain('Torna 7');
    expect(within(kat).getByRole('region', { name: 'Kartın satırları', hidden: true })).toBeTruthy();
  });

  it('yenileme düşerse eski durum sessizce gösterilmez: uyarı ve Yenile çıkar', async () => {
    ciz(kart(emir(), { gelenler: [gelen(501, '20')], anaEylem: 'teslim-al', kartSatirlari: [] }), {
      'POST /stok/teslimler/501/teslim-al': () => json(200, { teslim: gelen(501, '20') }), 'GET /stok/teslim-kutusu/kod-coz': () => json(500, { kod: 'HATA', mesaj: 'Olmadı' }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Yalnız teslim al' }));
    await onayla();
    expect(await screen.findByText(/Son durum okunamadı/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yenile' })).toBeTruthy();
  });

  it('kalite engeli: iş açılmaz, nedeni ekranda yazar', async () => {
    ciz(kart(emir({ engel: 'Kalite kararı bekliyor.' })));
    expect((await within(kartEkrani()).findByRole('status')).textContent).toBe('Kalite kararı bekliyor.');
    expect(within(kartEkrani()).queryByRole('button', { name: /işini aç/ })).toBeNull();
  });
});
