import { useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimDurumuCevabi, AdimliListeCevabi, HazirlikCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AdimDurumu, AdimDurumuSekmesi } from './AdimDurumu.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const EMIR = {
  id: 5, emirNo: 'UE-0005', urun: { id: 1, kod: 'M-1', ad: 'Deneme flanş' }, adet: 40, oncelik: 2, baslangic: null, teslim: null, durum: 'basladi', arsiv: false,
} as unknown as AdimliListeCevabi['emirler'][number];
const HAZIRLIK: HazirlikCevabi = { maddeler: [], muafiyetler: [], isEmirleri: [] };
const ADIM = {
  isEmriId: 51, opNo: 10, ad: 'Testere kesim', durum: 'tamam', calisma: null, bagimlilik: 'bekleyen', fason: false, hedef: 40, yapilan: 40, yuzde: 100,
  sistemStatusu: 'bitti', nedenler: [], maddeler: [{ madde: 'cnc', hal: 'gerekmez', ham: 'gerekmez' }, { madde: 'malzeme', hal: 'tamam', ham: 'tamam' }], elle: null, onaylar: [], elleEksikler: [], gecmis: [], tedarik: [], liste: [], sablon: null, sablonFarklari: [],
} satisfies AdimDurumuCevabi['adimlar'][number];
const CEVAP = {
  emirId: 5, emirNo: 'UE-0005', urun: { kod: 'M-1', ad: 'Deneme flanş' }, adet: 40, teslim: null, durum: 'basladi', rotaYuzde: 45, hazirlik: HAZIRLIK, yetki: { sablon: false },
  adimlar: [
    ADIM,
    {
      ...ADIM, isEmriId: 52, opNo: 20, ad: 'CNC freze', durum: 'bekliyor', yapilan: 0, yuzde: 0, sistemStatusu: 'program', nedenler: ['NC program eksik'],
      maddeler: [{ madde: 'cnc', hal: 'eksik', ham: 'eksik' }, { madde: 'malzeme', hal: 'muaf', ham: 'eksik' }],
      tedarik: [
        { asama: 'siparis', fason: false, talepNo: 'ST-2099-002', siparisNo: 'SP-2099-001', termin: '2099-03-01' },
        { asama: 'siparis', fason: false, talepNo: 'ST-2099-005', siparisNo: 'SP-2099-002', termin: '2020-01-02' },
      ],
      elle: { statu: 'siparis', not: 'Tedarikçi bekleniyor', kisiAdi: 'Deneme Müdür', zaman: '2026-11-11T07:00:00.000Z' },
      onaylar: [{ madde: 'malzeme', gerekce: null, sistemHali: 'eksik', kisiAdi: 'Deneme Müdür', zaman: '2026-11-11T07:00:00.000Z' }],
      gecmis: [{ olay: 'statu', deger: 'siparis', not: 'Tedarikçi bekleniyor', kisiAdi: 'Deneme Müdür', zaman: '2026-11-11T07:00:00.000Z' }],
    },
  ],
} satisfies AdimDurumuCevabi;
const yollar = {
  'GET /adimli-emirler': () => json(200, { emirler: [EMIR] }),
  'GET /adimli-emirler/5/adim-durumu': () => json(200, CEVAP),
};
const ekran = [{ yol: '/adim-durumu', ekran: AdimDurumuSekmesi }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YAZAR = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const, 'uretim-emirleri.adim-durumu-yaz' as const] };
const OKU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] };

describe('Adım Durumu (2893, 3581): tek tablo', () => {
  it('4626: sekme tek matristir (kendi sekmesi yok); eski /adim-durumu adresi Üretim Emirleri\'nin Adım durumu sekmesine gider, şablon eski yerinde', async () => {
    sunucuKur({ ...OKU }, { ...yollar, 'GET /adimli-emirler/adim-matrisi': () => json(200, { yazabilir: false, emirler: [] }) });
    ac(ekran, '/adim-durumu');
    expect(await screen.findByText('Açık emir yok.')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByRole('list', { name: 'Açık emirler' })).toBeNull();
    cleanup();
    const Adres = () => { const k = useLocation(); return <p>{`${k.pathname}${k.search}`}</p>; };
    sunucuKur({ ...OKU }, yollar);
    ac([{ yol: '/adim-durumu', ekran: AdimDurumu }, { yol: '/uretim-emirleri', ekran: Adres }], '/adim-durumu?emir=5&mercek=hazirlik');
    expect(await screen.findByText('/uretim-emirleri?emir=5&mercek=hazirlik&gorunum=adim-durumu')).toBeTruthy();
  });

  it('4627: eski ?gorunum=sablon adresi Hazırlık listesi sayfasının Şablon sekmesine gider', async () => {
    sunucuKur({ ...OKU }, yollar);
    ac([{ yol: '/adim-durumu', ekran: AdimDurumu }, { yol: '/uretim-emirleri/hazirlik-listesi', ekran: () => <p>{`Hazırlık sayfası ${new URLSearchParams(useLocation().search).get('sekme') ?? ''}`}</p> }], '/adim-durumu?gorunum=sablon');
    expect(await screen.findByText('Hazırlık sayfası sablon')).toBeTruthy();
  });

  it('eski ?gorunum=emir adresi Adımlar\'a düşer; ?emir= tek emrin ayrıntısını açar, Matris geri götürür', async () => {
    sunucuKur({ ...OKU }, { ...yollar, 'GET /adimli-emirler/adim-matrisi': () => json(200, { yazabilir: false, emirler: [] }) });
    ac(ekran, '/adim-durumu?gorunum=emir&emir=5');
    expect(await screen.findByRole('table')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Matris' }));
    expect(await screen.findByText('Açık emir yok.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('seçilen emrin adımları tek tabloda: durum, hazırlık sayısı ve eksik çipi, sayaçlar', async () => {
    sunucuKur({ ...OKU }, yollar);
    ac(ekran, '/adim-durumu?emir=5');
    const tablo = await screen.findByRole('table');
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar).toHaveLength(2);
    expect(within(satirlar[0]!).getByText('Testere kesim')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('Bitti')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('Sipariş bekliyor')).toBeTruthy();
    // 4285: yalnız gereken maddeler sayılır (cnc eksik, malzeme elle hazır); eksik madde adıyla çiptir.
    expect(within(satirlar[1]!).getByText('1/2 hazır')).toBeTruthy();
    const cipler = within(satirlar[1]!).getByRole('group', { name: 'OP 20 eksik hazırlık' });
    expect(within(cipler).getAllByRole('button')).toHaveLength(1);
    expect(within(cipler).getByRole('button', { name: /^OP 20 NC program.*Eksik/ }).textContent).toBe('NC');
    const ozet = screen.getByRole('list', { name: 'Adım özeti' });
    expect(within(ozet).getByText('Bitti').closest('li')?.textContent).toContain('1');
  });

  it('4285: eksik çipine basınca ayrıntı paneli o maddeye odaklı açılır; Matris sırası satırı yok', async () => {
    sunucuKur({ ...OKU }, yollar);
    ac(ekran, '/adim-durumu?emir=5');
    const cip = await screen.findByRole('button', { name: /^OP 20 NC program.*Eksik/ });
    expect(cip.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(cip);
    expect(cip.getAttribute('aria-expanded')).toBe('true');
    const bolge = await screen.findByRole('region', { name: /OP 20 .* ayrıntısı/ });
    // Panel açılınca odak panele geçer (dar ekranda panel satırın altında kalır).
    await waitFor(() => { expect(document.activeElement).toBe(bolge); });
    expect(screen.queryByText(/Matris sırası/)).toBeNull();
  });

  it('çipe basınca alt satır açılır: kaynak, neden, tedarik; okuyucu yazma düğmesi görmez', async () => {
    sunucuKur({ ...OKU }, yollar);
    ac(ekran, '/adim-durumu?emir=5');
    const cip = await screen.findByRole('button', { name: /OP 20 NC program.*Ayrıntıyı aç/ });
    expect(cip.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(cip);
    expect(cip.getAttribute('aria-expanded')).toBe('true');
    const bolge = await screen.findByRole('region', { name: /OP 20 CNC freze ayrıntısı/ });
    expect(within(bolge).getByText(/NC program.*eksik/)).toBeTruthy();
    expect(within(bolge).getByText(/Sipariş SP-2099-001 bekleniyor/)).toBeTruthy();
    expect(within(bolge).queryByRole('button', { name: /^Elle değiştir…/ })).toBeNull();
    expect(within(bolge).queryByRole('button', { name: 'Yaz' })).toBeNull();
  });

  it('elle hazır yapmak gerekçe ister; istek gördüğü hâli ve kimliği taşır', async () => {
    const istekler = sunucuKur(YAZAR, { ...yollar, 'POST /adimli-emirler/5/is-emirleri/52/hazirlik-onayla': () => json(200, CEVAP) });
    ac(ekran, '/adim-durumu?emir=5');
    fireEvent.click(await screen.findByRole('button', { name: /OP 20 NC program.*Ayrıntıyı aç/ }));
    const bolge = await screen.findByRole('region', { name: /OP 20 CNC freze ayrıntısı/ });
    fireEvent.click(within(bolge).getAllByRole('button', { name: /^Elle değiştir…/ })[0]!);
    const kutu = await within(bolge).findByRole('group', { name: /elle değiştir/ });
    const dugme = within(kutu).getByRole('button', { name: 'Elle hazır yap' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(kutu).getByLabelText('Gerekçe'), { target: { value: 'Program elde denendi' } });
    fireEvent.click(dugme);
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    const post = istekler.filter((i) => i.yontem === 'POST');
    expect(post).toHaveLength(1);
    expect(post[0]?.govde).toEqual({ madde: 'cnc', gerekce: 'Program elde denendi', sistemHali: 'eksik' });
    expect(post[0]?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('elle hazır maddeyi karşı hâle çevirmek elle değeri kaldırır; Geri al onayı yeniden yazar', async () => {
    const istekler = sunucuKur(YAZAR, {
      ...yollar,
      'POST /adimli-emirler/5/is-emirleri/52/hazirlik-onay-kaldir': () => json(200, CEVAP),
      'POST /adimli-emirler/5/is-emirleri/52/hazirlik-onayla': () => json(200, CEVAP),
    });
    ac(ekran, '/adim-durumu?emir=5');
    // 4285: elle hazır madde satırda çip değildir; ayrıntı satırın düğmesiyle açılır, madde orada elle değeriyle üsttedir.
    fireEvent.click(await screen.findByRole('button', { name: 'OP 20 CNC freze ayrıntısı' }));
    const bolge = await screen.findByRole('region', { name: /OP 20 CNC freze ayrıntısı/ });
    fireEvent.click(within(bolge).getByRole('button', { name: 'Elle değiştir… Malzeme (girdi stoğu)' }));
    const kutu = await within(bolge).findByRole('group', { name: /elle değiştir/ });
    fireEvent.click(within(kutu).getByRole('button', { name: 'Otomatiğe dön' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1));
    const ilk = istekler.find((i) => i.yontem === 'POST');
    expect(ilk?.yol.endsWith('/is-emirleri/52/hazirlik-onay-kaldir')).toBe(true);
    expect(ilk?.govde).toEqual({ madde: 'malzeme' });
    fireEvent.click(await screen.findByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    const geri = istekler.filter((i) => i.yontem === 'POST')[1];
    expect(geri?.yol.endsWith('/hazirlik-onayla')).toBe(true);
    expect(geri?.govde).toEqual({ madde: 'malzeme', gerekce: null, sistemHali: 'eksik' });
  });

  it('elle değiştir: düğme adı maddeyi söyler ve kutuyu bağlar; açılınca gerekçeye odaklanır, Vazgeç düğmeye döner', async () => {
    sunucuKur(YAZAR, yollar);
    ac(ekran, '/adim-durumu?emir=5');
    fireEvent.click(await screen.findByRole('button', { name: /OP 20 NC program.*Ayrıntıyı aç/ }));
    const bolge = await screen.findByRole('region', { name: /OP 20 CNC freze ayrıntısı/ });
    const dugme = within(bolge).getAllByRole('button', { name: /^Elle değiştir… .+/ })[0]!;
    fireEvent.click(dugme);
    const kutu = await within(bolge).findByRole('group', { name: /elle değiştir$/ });
    expect(dugme.getAttribute('aria-controls')).toBe(kutu.id);
    await waitFor(() => expect(document.activeElement).toBe(within(kutu).getByLabelText('Gerekçe')));
    fireEvent.click(within(kutu).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(document.activeElement).toBe(dugme));
  });

  it('statüyü elle yazma ve otomatiğe dönme alt satırdadır', async () => {
    const istekler = sunucuKur(YAZAR, {
      ...yollar,
      'POST /adimli-emirler/5/is-emirleri/52/statu-yaz': () => json(200, CEVAP),
      'POST /adimli-emirler/5/is-emirleri/52/statu-kaldir': () => json(200, CEVAP),
    });
    ac(ekran, '/adim-durumu?emir=5');
    fireEvent.click(await screen.findByRole('button', { name: /OP 20 CNC freze ayrıntısı/ }));
    const durum = await screen.findByRole('region', { name: 'OP 20 durum' });
    fireEvent.click(within(durum).getByRole('button', { name: 'Otomatiğe dön' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1));
    expect(istekler.find((i) => i.yontem === 'POST')?.yol.endsWith('/statu-kaldir')).toBe(true);
    fireEvent.click(within(durum).getByRole('button', { name: 'Statüyü elle yaz' }));
    fireEvent.change(within(durum).getByLabelText('Statüyü elle yaz'), { target: { value: 'program' } });
    fireEvent.click(within(durum).getByRole('button', { name: 'Yaz' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    expect(istekler.filter((i) => i.yontem === 'POST')[1]?.govde).toMatchObject({ statu: 'program', sistemStatusu: 'program' });
  });

  it('süzgeç sayacı satırları süzer, "Süzgeci kaldır" geri getirir', async () => {
    sunucuKur({ ...OKU }, yollar);
    ac(ekran, '/adim-durumu?emir=5');
    const tablo = await screen.findByRole('table');
    const ozet = screen.getByRole('list', { name: 'Adım özeti' });
    fireEvent.click(within(ozet).getByText('Bitti').closest('button')!);
    expect(within(tablo).getAllByRole('row').slice(1)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci kaldır' }));
    expect(within(tablo).getAllByRole('row').slice(1)).toHaveLength(2);
  });

  it('adım durumu okunamazsa hata kutusu; emir listesi yüklenirken durum kutusu', async () => {
    sunucuKur({ ...OKU }, { ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(500, { hata: 'x' }) });
    ac(ekran, '/adim-durumu?emir=5');
    expect(await screen.findByText(/Adım durumu alınamadı|x/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

// 4285: satırda yalnız o adımda gereken maddeler; bitmiş adım sorun saymaz; durumdaki eksik çipte yinelenmez.
type AdimSatiri = AdimDurumuCevabi['adimlar'][number];
const KISI = { gerekce: 'Aparat yok', sistemHali: 'tamam' as const, kisiAdi: 'Deneme Müdür', zaman: '2026-11-11T07:00:00.000Z' };
const adim = (opNo: number, ad: string, sistemStatusu: AdimSatiri['sistemStatusu'], maddeler: AdimSatiri['maddeler'], ek: Partial<AdimSatiri> = {}): AdimSatiri => ({
  ...ADIM, isEmriId: 60 + opNo, opNo, ad, durum: sistemStatusu === 'bitti' ? 'tamam' : 'bekliyor', sistemStatusu, maddeler, ...ek,
});
const gerekmez = (madde: AdimSatiri['maddeler'][number]['madde']) => ({ madde, hal: 'gerekmez' as const, ham: 'gerekmez' as const });
const SADE = {
  ...CEVAP,
  adimlar: [
    adim(10, 'Kesim', 'bitti', [{ madde: 'yayin', hal: 'eksik', ham: 'eksik' }, { madde: 'ayna', hal: 'eksik', ham: 'eksik' }, gerekmez('cnc')]),
    adim(20, 'Tornalama', 'yayin', [
      { madde: 'yayin', hal: 'eksik', ham: 'eksik' }, { madde: 'ayna', hal: 'eksik', ham: 'eksik' }, { madde: 'malzeme', hal: 'tamam', ham: 'tamam' },
      gerekmez('cnc'), gerekmez('wps'), gerekmez('banyo'),
    ]),
    adim(30, 'Frezeleme', 'baslayabilir', [{ madde: 'malzeme', hal: 'tamam', ham: 'tamam' }, { madde: 'makine', hal: 'tamam', ham: 'tamam' }, gerekmez('wps')]),
    adim(40, 'Kaynak', 'onceki', [gerekmez('wps'), gerekmez('cnc')], { elleEksikler: [{ madde: 'wps', ...KISI }] }),
    adim(50, 'Paketleme', 'onceki', [gerekmez('cnc'), gerekmez('wps')]),
    adim(60, 'Taşlama', 'onceki', [{ madde: 'makine', hal: 'tamam', ham: 'tamam' }, gerekmez('cnc')], { elleEksikler: [{ madde: 'makine', ...KISI }] }),
  ],
} satisfies AdimDurumuCevabi;
const sadeYollar = { ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(200, SADE) };
const satir = async (op: number) => {
  const tablo = await screen.findByRole('table');
  const s = within(tablo).getAllByRole('row').find((r) => within(r).queryByRole('rowheader', { name: String(op) }) !== null);
  if (s === undefined) throw new Error(`OP ${String(op)} satırı yok`);
  return s;
};

describe('4285: Adımlar ve hazırlık satırı sade', () => {
  it('gerekmez madde sayılmaz ve çizilmez; eksikler adıyla çip, durum "Terminale gönderilmedi" iken Terminal çipi yok', async () => {
    sunucuKur({ ...OKU }, sadeYollar);
    ac(ekran, '/adim-durumu?emir=5');
    const s = await satir(20);
    expect(within(s).getByText('1/3 hazır').closest('.tc-at-hz-sayi')?.getAttribute('data-ton')).toBe('hata');
    const cipler = within(s).getByRole('group', { name: 'OP 20 eksik hazırlık' });
    expect(within(cipler).getAllByRole('button').map((b) => b.textContent)).toEqual(['Bağlama']);
    expect(within(s).queryByRole('button', { name: /OP 20 NC program/ })).toBeNull();
  });

  it('bitmiş adım "Adım bitti" der, eksik çipi ve sorun sayısı yok', async () => {
    sunucuKur({ ...OKU }, sadeYollar);
    ac(ekran, '/adim-durumu?emir=5');
    const s = await satir(10);
    expect(within(s).getByText('Adım bitti')).toBeTruthy();
    expect(within(s).queryByRole('group', { name: /eksik hazırlık/ })).toBeNull();
    expect(within(s).queryByText(/hazır$/)).toBeNull();
  });

  it('4479 D3: iptal edilen adım "İptal" der ve İptal öbeğinde sayılır; eksik çipi yok, Bekliyor sayılmaz', async () => {
    const iptalli = { ...SADE, adimlar: SADE.adimlar.map((x) => (x.opNo === 20 ? { ...x, durum: 'iptal' as const, sistemStatusu: 'iptal' as const } : x)) };
    sunucuKur({ ...OKU }, { ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(200, iptalli) });
    ac(ekran, '/adim-durumu?emir=5');
    const s = await satir(20);
    expect(within(s).getByText('İptal')).toBeTruthy();
    expect(within(s).getByText('Adım iptal edildi')).toBeTruthy();
    expect(within(s).queryByRole('group', { name: /eksik hazırlık/ })).toBeNull();
    expect(s.getAttribute('data-obek')).toBe('iptal');
  });

  it('hepsi hazır adımda yalnız sayı; gereken maddesi olmayan adımda "Bu adımda madde yok"', async () => {
    sunucuKur({ ...OKU }, sadeYollar);
    ac(ekran, '/adim-durumu?emir=5');
    const s30 = await satir(30);
    expect(within(s30).getByText('2/2 hazır').closest('.tc-at-hz-sayi')?.getAttribute('data-ton')).toBe('tamam');
    expect(within(s30).queryByRole('group', { name: /eksik hazırlık/ })).toBeNull();
    expect(within(await satir(50)).getByText('Bu adımda madde yok')).toBeTruthy();
  });

  it('gerekmez madde elle "hazır değil" yazılmışsa sayıya girer ve çip olur', async () => {
    sunucuKur({ ...OKU }, sadeYollar);
    ac(ekran, '/adim-durumu?emir=5');
    const s = await satir(40);
    expect(within(s).getByText('0/1 hazır')).toBeTruthy();
    expect(within(s).getByRole('button', { name: /^OP 40 Kaynak talimatı \(WPS\) geçerli: Hazır değil, elle/ }).textContent).toContain('WPS');
  });

  it('elle değer kaldırılınca çip kaybolur, sayı güncellenir', async () => {
    const sonra = { ...SADE, adimlar: SADE.adimlar.map((a) => (a.opNo === 60 ? { ...a, elleEksikler: [] } : a)) };
    sunucuKur(YAZAR, { ...sadeYollar, 'POST /adimli-emirler/5/is-emirleri/120/hazirlik-onay-kaldir': () => json(200, sonra) });
    ac(ekran, '/adim-durumu?emir=5');
    const s = await satir(60);
    expect(within(s).getByText('0/1 hazır')).toBeTruthy();
    fireEvent.click(within(s).getByRole('button', { name: /^OP 60 Makine durumu: Hazır değil/ }));
    const bolge = await screen.findByRole('region', { name: /OP 60 Taşlama ayrıntısı/ });
    fireEvent.click(within(bolge).getByRole('button', { name: 'Elle değiştir… Makine durumu' }));
    fireEvent.click(within(await within(bolge).findByRole('group', { name: /elle değiştir/ })).getByRole('button', { name: 'Otomatiğe dön' }));
    await waitFor(() => { expect(within(s).getByText('1/1 hazır')).toBeTruthy(); });
    expect(within(s).queryByRole('group', { name: /eksik hazırlık/ })).toBeNull();
  });

  it('sayacı sıfır olan öbek görünmez; seçili öbek sıfıra düşse de kalır, "Süzgeci kaldır" çalışır', async () => {
    const once = { ...SADE, adimlar: SADE.adimlar.map((a) => (a.opNo === 30 ? { ...a, elleEksikler: [{ madde: 'makine' as const, ...KISI }] } : a)) };
    const sonra = { ...SADE, adimlar: SADE.adimlar.map((a) => (a.opNo === 30 ? { ...a, sistemStatusu: 'uretimde' as const } : a)) };
    sunucuKur(YAZAR, {
      ...yollar, 'GET /adimli-emirler/5/adim-durumu': () => json(200, once),
      'POST /adimli-emirler/5/is-emirleri/90/hazirlik-onay-kaldir': () => json(200, sonra),
    });
    ac(ekran, '/adim-durumu?emir=5');
    await screen.findByRole('table');
    const ozet = screen.getByRole('list', { name: 'Adım özeti' });
    expect(within(ozet).queryByText('Üretimde')).toBeNull();
    expect(within(ozet).queryByText('Durdu')).toBeNull();
    fireEvent.click(within(ozet).getByText('Başlayabilir').closest('button')!);
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1)).toHaveLength(1);
    fireEvent.click(within(await satir(30)).getByRole('button', { name: /^OP 30 Makine durumu: Hazır değil/ }));
    const bolge = await screen.findByRole('region', { name: /OP 30 Frezeleme ayrıntısı/ });
    fireEvent.click(within(bolge).getByRole('button', { name: 'Elle değiştir… Makine durumu' }));
    fireEvent.click(within(await within(bolge).findByRole('group', { name: /elle değiştir/ })).getByRole('button', { name: 'Otomatiğe dön' }));
    // Adım üretime geçti: Başlayabilir sıfıra düştü ama seçili olduğu için sayaçta kalır; tablo boş süzgeci söyler.
    expect(await screen.findByText('Bu süzgece uyan adım yok.')).toBeTruthy();
    expect(within(ozet).getByText('Başlayabilir').closest('li')?.textContent).toContain('0');
    expect(within(ozet).getByText('Üretimde')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci kaldır' }));
    expect(within(screen.getByRole('table')).getAllByRole('rowheader')).toHaveLength(6);
    expect(within(ozet).queryByText('Başlayabilir')).toBeNull();
  });
});
