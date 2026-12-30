import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { EmirAyrintiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { URETIM_AKISI_ASAMALARI } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { KayitlarSayfasi } from './KayitlarSayfasi.tsx';
import { OKUYUCU, TERMINALCI, ac, json, sunucuKur, type Istek } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const IST = { id: 3, ad: 'ORN Torna 1' };
const EMIR = {
  id: 5, emirNo: 'ORN-UE-5', parcaNo: 'ORN-P-5', parcaAd: 'ORN Flanş', adet: 10, istasyon: IST, durum: 'basladi', acan: { id: 7, ad: 'ORN Planlamacı' }, acilma: '2026-12-07T05:00:00.000Z',
  baslama: '2026-12-07T06:00:00.000Z', bitis: null, iptal: null, saglamAdet: null, canli: { calisma: 'calisiyor', saglam: 4, hurda: 1, durusNedeni: null, durusBaslangic: null }, bitenUrun: { adet: 4, opNo: 20 },
} satisfies EmirAyrintiCevabi['emir'];
const AYRINTI: EmirAyrintiCevabi = {
  emir: EMIR, kayitlar: [], ilerleme: { esas: 'sure', rota: 50, adimlar: [
    { id: 11, opNo: 10, ad: 'ORN Torna', dal: null, durum: 'tamam', hedef: 10, yapilan: 9, yuzde: 100 }, { id: 12, opNo: 20, ad: 'ORN Freze', dal: null, durum: 'calisiyor', hedef: 9, yapilan: 4, yuzde: 40 },
    { id: 13, opNo: 30, ad: 'ORN Çapak', dal: null, durum: 'bekliyor', hedef: 9, yapilan: 0, yuzde: 0 },
  ] },
};
const satir = (id: string, zaman: string, islem: string, ek: Partial<UretimAkisiSatiri> = {}): UretimAkisiSatiri => ({
  id, zaman, asama: 'uretim', islem, emir: { id: 5, no: 'ORN-UE-5' }, parca: { no: 'ORN-P-5', ad: 'ORN Flanş' }, adim: null, makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null,
  saglam: null, hurda: null, kaynak: null, sonuc: 'yazildi', sahip: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null, ...ek,
});
const OP10 = { id: 11, opNo: 10, ad: 'ORN Torna' };
const OP20 = { id: 12, opNo: 20, ad: 'ORN Freze' };
const SATIRLAR = [
  satir('5', '2026-12-08T06:00:00.000Z', 'Başlatıldı', { adim: OP20, baslangic: '2026-12-08T06:00:00.000Z', makine: { id: 2, ad: 'ORN Freze 2' } }),
  satir('4', '2026-12-07T08:00:00.000Z', 'Çalışma', { adim: OP10, istasyon: IST, baslangic: '2026-12-07T06:00:00.000Z', bitis: '2026-12-07T08:00:00.000Z', sureDk: 120, sureTuru: 'calisma', ureten: { id: 2, ad: 'ORN Operatör' } }),
  satir('3', '2026-12-07T07:30:00.000Z', 'Hurda', { adim: OP10, istasyon: IST, hurda: 1, kart: { id: 4, no: 'ORN-RK-4' } }),
  satir('2', '2026-12-07T06:00:00.000Z', 'Başlatıldı', { adim: OP10, istasyon: IST, baslangic: '2026-12-07T06:00:00.000Z' }),
  satir('1', '2026-12-07T05:00:00.000Z', 'Emir açıldı', { asama: 'emir' }),
];
const OLCU = { dk: null, acik: false };
const adimOlcusu = (isEmriId: number, opNo: number, ek: object) => ({
  isEmriId, opNo, istasyon: null, fason: false, beklemeDk: null, hazirlikDk: null, islemeDk: null, duraklamaDk: null, durusDk: null, fasonDk: null, saglamAdet: 0, cevrimBirimDk: null, standartBirimDk: null,
  standartHazirlikDk: null, terminGun: null, ...ek,
});
const AKIS = {
  olculer: { uctanUca: { dk: 7620, acik: true }, hammaddeBekleme: OLCU, uretimAkis: OLCU, sevkBekleme: OLCU, islemeToplamDk: null, akisVerimi: null },
  adimlar: [adimOlcusu(11, 10, { hazirlikDk: 15, islemeDk: 95, durusDk: 10 }), adimOlcusu(12, 20, { beklemeDk: 1320, islemeDk: 30 })],
  toplam: { hammadde: null, bekleme: 1320, hazirlik: 15, isleme: 125, duraklama: 5, durus: 10, fason: null, sevk: null },
} as unknown as EmirAkisiCevabi;

const AKISLI = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.akis' as const] };
const Adres = () => <output data-testid="adres">{useLocation().search}</output>;
let istekler: Istek[] = [];
function kur(kisi: typeof OKUYUCU, adres: string, yollar: Parameters<typeof sunucuKur>[1] = {}) {
  istekler = sunucuKur(kisi, {
    'GET /uretim-emirleri/5': () => json(200, AYRINTI),
    'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] }),
    'GET /akis/uretim-akisi': () => json(200, { satirlar: SATIRLAR, toplam: 5, sayfa: 1, sayfaBoyu: 50, asamalar: Object.fromEntries(URETIM_AKISI_ASAMALARI.map((a) => [a, { toplam: 0, sorunlu: 0 }])) }),
    'GET /akis/uretim-akisi/csv': () => json(200, { satirlar: SATIRLAR }),
    'GET /akis/emirler/5': () => json(200, AKIS),
    ...yollar,
  });
  ac([{ yol: '/uretim-emirleri/kayitlar', ekran: () => <><KayitlarSayfasi /><Adres /></> }, { yol: '/uretim-emirleri/:id', ekran: EmirAyrintisi }], adres);
}
const tablo = () => screen.findByRole('table', { name: 'Operasyon operasyon' });
const hucre = (t: HTMLElement, kod: string, baslik: string) => within(t).getByText(kod).closest('tr')!.querySelector(`td[data-baslik="${baslik}"]`)?.textContent;
const kutu = (ad: string) => screen.getByText(ad, { selector: 'dt' }).parentElement!.querySelector('dd')?.textContent;

describe('Refakat görünümü (5425, karar b)', () => {
  it('operasyon başına tek satır; süreler ve kutular Akış Süresi cevabından, hareketler açılınca eskiden yeniye', async () => {
    kur(AKISLI, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat');
    const t = await tablo();
    await waitFor(() => { expect(kutu('Baştan sona')).toBe('5 g 7 sa'); });
    expect(['Bekleme', 'Ayar', 'Üretim', 'Duruş', 'Fasonda'].map(kutu)).toEqual(['22 sa 00 dk', '15 dk', '2 sa 05 dk', '15 dk', '—']);
    expect(screen.getByText('sürüyor · 4 biten, 1 hurda')).toBeTruthy();
    expect([...t.querySelectorAll('tbody tr[data-satir]')].map((r) => r.querySelector('.mono')?.textContent)).toEqual(['BAŞ', 'OP10', 'OP20', 'OP30']);
    expect(['Ayar', 'Üretim', 'Duruş', 'Sağlam', 'Hurda'].map((b) => hucre(t, 'OP10', b))).toEqual(['15 dk', '1 sa 35 dk', '10 dk', '9', '1']);
    expect(hucre(t, 'OP10', 'Aşama')).toBe('OP10 ORN Torna3 hareket');
    expect(hucre(t, 'OP30', 'Ayar'), 'ölçülmeyen süre boş hücredir').toContain('Girilmemiş');
    expect(hucre(t, 'OP20', 'Önünde bekledi')).toBe('22 sa 00 dk');
    expect(hucre(t, 'OP20', 'Bitti')).toBe('sürüyor');
    expect(within(t).queryByRole('button', { name: /OP30/ }), 'hareketi olmayan operasyon açılmaz').toBeNull();
    expect(within(t).queryByRole('list')).toBeNull();
    fireEvent.click(within(t).getByRole('button', { name: /^Aç: OP10/ }));
    const l = within(t).getByRole('list', { name: 'OP10 hareketleri' });
    expect(within(l).getAllByRole('listitem').map((o) => o.querySelector('.tc-kr-an-ad')?.textContent)).toEqual(['Başlatıldı', 'Hurda', 'Çalışma']);
    expect(within(l).getByText('ORN-RK-4')).toBeTruthy();
    expect(within(l).getByText(/başlangıçtan bitişe/).textContent).toContain('2 sa 00 dk');
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini aç' }));
    expect(within(t).getAllByRole('list')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini kapat' }));
    expect(within(t).queryByRole('list')).toBeNull();
    expect(istekler.find((i) => i.yol.startsWith('/akis/uretim-akisi/csv'))?.yol).toBe('/akis/uretim-akisi/csv?emirId=5&aralik=tumu');
  });

  it('geri alınan kaydın adı ve adedi üstü çizilidir, toplama girmez; yeri bilinmeyen aşamanın Yer hücresi boş sayılır', async () => {
    const geri = satir('9', '2026-12-07T07:00:00.000Z', 'Sağlam sayım', { adim: OP10, istasyon: IST, saglam: 40, hurda: 3, sonuc: 'geri_alindi' });
    const ters = satir('10', '2026-12-07T07:30:00.000Z', 'Sayım düzeltmesi', { adim: OP10, istasyon: IST, saglam: -40, hurda: -3 });
    kur(AKISLI, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat', { 'GET /akis/uretim-akisi/csv': () => json(200, { satirlar: [...SATIRLAR, geri, ters] }) });
    const t = await tablo();
    expect([hucre(t, 'OP10', 'Sağlam'), hucre(t, 'OP10', 'Hurda')]).toEqual(['9', '1']);
    expect(hucre(t, 'BAŞ', 'Yer')).toContain('Girilmemiş');
    fireEvent.click(within(t).getByRole('button', { name: /^Aç: OP10/ }));
    const o = within(within(t).getByRole('list', { name: 'OP10 hareketleri' })).getByText('Sağlam sayım').closest('li')!;
    expect([...o.querySelectorAll('s')].map((x) => x.textContent)).toEqual(['Sağlam sayım', '40', '3']);
    expect(within(o).getByText('Geri alındı')).toBeTruthy();
  });

  it('karar bekleyen adet hücrede ayrı yazar; durduran satır bekleme, devam ettiren çalışma renginde; bölünme satırı öteki emre bağlanır', async () => {
    const ekler = [
      satir('6', '2026-12-08T06:10:00.000Z', 'Karar bekliyor', { adim: OP20, sonuc: 'bekliyor', bekleyenAdet: 4, neden: '4 adet' }),
      satir('7', '2026-12-08T06:20:00.000Z', 'Duraklatıldı', { adim: OP20 }),
      satir('8', '2026-12-08T06:30:00.000Z', 'Devam edildi', { adim: OP20, sureDk: 10, sureTuru: 'duraklama' }),
      satir('9', '2026-12-08T06:40:00.000Z', 'Emir bölündü', { asama: 'emir', bagliEmir: { id: 8, no: 'ORN-UE-5.1' } }),
    ];
    kur(AKISLI, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat', { 'GET /akis/uretim-akisi/csv': () => json(200, { satirlar: [...SATIRLAR, ...ekler] }) });
    const t = await tablo();
    expect(['Sağlam', 'Hurda', 'Bekleyen'].map((b) => hucre(t, 'OP20', b))).toEqual(['4', '0', '4']);
    fireEvent.click(within(t).getByRole('button', { name: /^Aç: OP20/ }));
    const l = within(within(t).getByRole('list', { name: 'OP20 hareketleri' }));
    const renk = (ad: string) => l.getByText(ad).closest('li')!.dataset.ton;
    expect(['Karar bekliyor', 'Duraklatıldı', 'Devam edildi'].map(renk)).toEqual(['bekle', 'bekle', 'run']);
    expect(l.getByRole('link', { name: 'ORN-UE-5.1' }).getAttribute('href')).toBe('/uretim-emirleri/8?sekme=kayitlar');
  });

  it('Akış Süresi yetkisi yoksa süre ucu çağrılmaz; adet ve hareketler görünür, süre sütunları yoktur (yetkisiz)', async () => {
    kur(OKUYUCU, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat');
    const t = await tablo();
    expect(screen.getByText(/Süre toplamı Akış Süresi yetkisiyle görünür/).textContent).toContain('4 biten, 1 hurda');
    const basliklar = within(t).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.some((b) => b.startsWith('Sağlam'))).toBe(true);
    expect(basliklar.filter((b) => /^(Önünde bekledi|Ayar|Üretim|Duruş)/.test(b))).toEqual([]);
    expect(istekler.some((i) => i.yol.startsWith('/akis/emirler'))).toBe(false);
  });

  it('kayıt tek seferde okunamıyorsa yarım liste değil ileti gösterilir', async () => {
    kur(OKUYUCU, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat', { 'GET /akis/uretim-akisi/csv': () => json(413, { kod: 'COK_BUYUK', mesaj: 'daraltın' }) });
    expect(await screen.findByText(/Tablo görünümünde sayfa sayfa bakın/)).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Operasyon operasyon' })).toBeNull();
  });

  it('Kayıtlar sayfasında önce emir seçilir; emir adrese yazılır, öteki görünüme dönünce silinir', async () => {
    kur(OKUYUCU, '/uretim-emirleri/kayitlar');
    fireEvent.click(await screen.findByRole('button', { name: 'Refakat' }));
    expect(await screen.findByText('Refakat görünümü tek emrindir; emri seçin.')).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/akis/uretim-akisi/csv'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Emir' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN-UE-5/ }));
    await tablo();
    expect(screen.getByTestId('adres').textContent).toBe('?gorunum=refakat&emir=5');
    fireEvent.click(screen.getByRole('button', { name: 'Emre göre' }));
    await screen.findByRole('table', { name: 'Üretim kayıtları' });
    expect(screen.getByTestId('adres').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Refakat' }));
    await tablo();
    expect(screen.getByTestId('adres').textContent, 'son seçilen emir hatırlanır').toBe('?gorunum=refakat&emir=5');
  });

  it('son operasyonu bitmiş emirde bekleyen hatalı parça kutuda, sonradan biten parça operasyonun adedinde yazar (5439)', async () => {
    const [op10, ...kalan] = AYRINTI.ilerleme!.adimlar;
    kur(AKISLI, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat', {
      'GET /uretim-emirleri/5': () => json(200, {
        ...AYRINTI, emir: { ...AYRINTI.emir, durum: 'bitti', bekleyenHatali: { bitti: 8, karar: 2, islenen: 0 } }, ilerleme: { ...AYRINTI.ilerleme!, adimlar: [{ ...op10!, sonradan: 2 }, ...kalan] },
      }),
    });
    const t = await tablo();
    expect(await screen.findByText(/8 bitti, 2 karar bekliyor, 1 hurda/)).toBeTruthy();
    expect([hucre(t, 'OP10', 'Sonradan'), hucre(t, 'OP10', 'Hurda')]).toEqual(['2', '1']);
    expect(hucre(t, 'OP20', 'Sonradan')).toContain('Girilmemiş');
  });

  it('biten emir yazdıkça sunucudan aranır', async () => {
    kur(OKUYUCU, '/uretim-emirleri/kayitlar?gorunum=refakat', {
      'GET /uretim-emirleri/bitenler': () => json(200, { satirlar: [{ ...EMIR, id: 9, emirNo: 'ORN-UE-9', durum: 'bitti' }], toplam: 1, sayfa: 1, sayfaBoyu: 50 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Emir' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Emir ara' }), { target: { value: 'UE-9' } });
    expect(await screen.findByRole('option', { name: /ORN-UE-9/ })).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/uretim-emirleri/bitenler?istasyonsuz=1&sayfa=1&ara=UE-9')).toBe(true);
  });
});

// 5658: üç görünüm aynı araç satırını taşır. Süzmeyi sunucu yapar; sahte uç, sorguya göre uyan satırları döner.
describe('Refakat: ortak arama, Filtre, sıralama ve sütunlar (5658)', () => {
  const uyanlar = (sec: (q: URLSearchParams) => string[] | null) => ({
    'GET /akis/uretim-akisi/csv': (_: unknown, q: URLSearchParams) => {
      const kimlikler = sec(q);
      return json(200, { satirlar: kimlikler === null ? SATIRLAR : SATIRLAR.filter((s) => kimlikler.includes(s.id)) });
    },
  });
  const kodlar = (t: HTMLElement) => [...t.querySelectorAll('tbody tr[data-satir]')].map((r) => r.querySelector('.mono')?.textContent);
  const ara = (metin: string) => { fireEvent.change(screen.getByRole('searchbox', { name: 'Kayıtlarda ara' }), { target: { value: metin } }); };
  const hareketler = (t: HTMLElement) => within(t).queryAllByRole('listitem').map((o) => o.querySelector('.tc-kr-an-ad')?.textContent);

  it('arama uyan hareketi olan operasyonu bırakır ve yalnız uyan hareketleriyle açar; süre, adet ve kutular değişmez; arama silinince liste kapalı döner', async () => {
    kur(AKISLI, '/uretim-emirleri/kayitlar?gorunum=refakat&emir=5', uyanlar((q) => (q.get('ara') === 'hurda' ? ['3'] : null)));
    const t = await tablo();
    await waitFor(() => { expect(hucre(t, 'OP10', 'Ayar')).toBe('15 dk'); });
    const once = ['Ayar', 'Üretim', 'Sağlam', 'Hurda'].map((b) => hucre(t, 'OP10', b));
    ara('hurda');
    await waitFor(() => { expect(kodlar(t)).toEqual(['OP10']); });
    expect(istekler.some((i) => i.yol === '/akis/uretim-akisi/csv?emirId=5&aralik=tumu&ara=hurda')).toBe(true);
    expect(hareketler(t)).toEqual(['Hurda']);
    expect(hucre(t, 'OP10', 'Aşama')).toBe('OP10 ORN Torna1 / 3 hareket');
    expect(['Ayar', 'Üretim', 'Sağlam', 'Hurda'].map((b) => hucre(t, 'OP10', b))).toEqual(once);
    expect(kutu('Baştan sona')).toBe('5 g 7 sa');
    expect(screen.getByText('Süre ve adetler bütün kayıtlardandır; süzgeç yalnız hareketleri seçer.')).toBeTruthy();
    // Aradaki süre gösterilen değil gerçek bir önceki hareketten: Başlatıldı 06.00, Hurda 07.30.
    expect(within(t).getByTitle('Önceki hareketten sonra').textContent).toBe('+1 sa 30 dk');
    ara('');
    await waitFor(() => { expect(kodlar(t)).toEqual(['BAŞ', 'OP10', 'OP20', 'OP30']); });
    expect(hareketler(t)).toEqual([]);
  });

  it('kaydı olmayan operasyon adıyla bulunur; uyan yoksa ileti ve "Süzgeci temizle" çıkar', async () => {
    kur(OKUYUCU, '/uretim-emirleri/kayitlar?gorunum=refakat&emir=5', uyanlar((q) => (q.has('ara') ? [] : null)));
    const t = await tablo();
    ara('capak');
    await waitFor(() => { expect(kodlar(t)).toEqual(['OP30']); });
    ara('yok böyle');
    expect(await screen.findByText('Süzgece uyan kayıt yok')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    await waitFor(() => { expect(kodlar(screen.getByRole('table', { name: 'Operasyon operasyon' }))).toHaveLength(4); });
  });

  it('Filtre ve arama üç görünümde kalır; Aşama sayıları emrin kayıtlarındandır', async () => {
    kur(OKUYUCU, '/uretim-emirleri/kayitlar?gorunum=refakat&emir=5', uyanlar((q) => (q.get('asama') === 'emir' ? ['1'] : null)));
    const t = await tablo();
    fireEvent.click(screen.getByRole('button', { name: 'Filtre' }));
    const panel = within(screen.getByRole('group', { name: 'Filtre' }));
    expect(panel.getByRole('button', { name: 'Üretim 4' })).toBeTruthy();
    fireEvent.click(panel.getByRole('button', { name: 'Emir 1' }));
    await waitFor(() => { expect(kodlar(t)).toEqual(['BAŞ']); });
    ara('ORN');
    fireEvent.click(screen.getByRole('button', { name: 'Saat sırası' }));
    await screen.findByRole('table', { name: 'Üretim kayıtları' });
    await waitFor(() => { expect(istekler.some((i) => i.yol.startsWith('/akis/uretim-akisi?') && i.yol.includes('asama=emir') && i.yol.includes('ara=ORN'))).toBe(true); });
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Kayıtlarda ara' }).value).toBe('ORN');
    fireEvent.click(screen.getByRole('button', { name: 'Aşama: Emir süzgecini kaldır' }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe(''); });
  });

  it('sütun başlığından sıralanır ve süzülür; hareketli bir süre sütunu dakikayla dizilir', async () => {
    kur(AKISLI, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat');
    const t = await tablo();
    await waitFor(() => { expect(hucre(t, 'OP10', 'Üretim')).toBe('1 sa 35 dk'); });
    fireEvent.click(within(t).getByRole('button', { name: /^Üretim(?! sütunu)/ }));
    expect(kodlar(t).slice(0, 2)).toEqual(['OP20', 'OP10']);
    // Süren operasyonun bitişi yoktur; azalan sırada da sona kalır.
    fireEvent.click(within(t).getByRole('button', { name: /^Bitti(?! sütunu)/ }));
    fireEvent.click(within(t).getByRole('button', { name: /^Bitti(?! sütunu)/ }));
    expect(within(t).getByRole('columnheader', { name: /^Bitti/ }).getAttribute('aria-sort')).toBe('descending');
    expect(kodlar(t).filter((k) => k === 'OP10' || k === 'OP20')).toEqual(['OP10', 'OP20']);
    fireEvent.click(within(t).getByRole('button', { name: 'Yer sütunu' }));
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Yer süzgeci' }), { target: { value: 'freze' } });
    expect(kodlar(t)).toEqual(['OP20']);
  });

  it('"Süzgeci temizle" aramayla birlikte sütun süzgecini de kaldırır', async () => {
    kur(OKUYUCU, '/uretim-emirleri/kayitlar?gorunum=refakat&emir=5', uyanlar((q) => (q.has('ara') ? [] : null)));
    const t = await tablo();
    fireEvent.click(within(t).getByRole('button', { name: 'Yer sütunu' }));
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Yer süzgeci' }), { target: { value: 'freze' } });
    await waitFor(() => { expect(kodlar(t)).toEqual(['OP20']); });
    ara('yok böyle');
    fireEvent.click(await screen.findByRole('button', { name: 'Süzgeci temizle' }));
    await waitFor(() => { expect(kodlar(screen.getByRole('table', { name: 'Operasyon operasyon' }))).toEqual(['BAŞ', 'OP10', 'OP20', 'OP30']); });
  });

  it('kayıtlar okunamazsa görünüm düğmeleri ve Filtre yerinde kalır', async () => {
    kur(OKUYUCU, '/uretim-emirleri/kayitlar?gorunum=refakat&emir=5', { 'GET /akis/uretim-akisi/csv': () => json(413, { kod: 'COK_BUYUK', mesaj: 'daraltın' }) });
    await screen.findByText(/Tablo görünümünde sayfa sayfa bakın/);
    expect(screen.getByRole('button', { name: 'Filtre' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Saat sırası' }));
    expect(await screen.findByRole('table', { name: 'Üretim kayıtları' })).toBeTruthy();
  });
});

describe('Emrin Kayıtlar sekmesi (5425)', () => {
  it('aynı listeyi o emre süzülü gösterir; Emir ve Parça sütunu yoktur, Parçayı izle ve Geçmiş kalır', async () => {
    kur(OKUYUCU, '/uretim-emirleri/5?sekme=kayitlar');
    const t = await screen.findByRole('table', { name: 'Üretim kayıtları' });
    expect(istekler.find((i) => i.yol.startsWith('/akis/uretim-akisi?'))?.yol).toContain('emirId=5');
    const basliklar = within(t).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(basliklar.some((b) => b.startsWith('Emir') || b.startsWith('Parça'))).toBe(false);
    expect(basliklar.some((b) => b.startsWith('Refakat kartı'))).toBe(true);
    expect(within(t).getByText('başlangıçtan bitişe')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Parçayı izle' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Görünüm' })).getAllByRole('button').map((d) => d.textContent)).toEqual(['Tablo', 'Refakat']);
    expect(screen.queryByRole('table', { name: 'Kayıt defteri' })).toBeNull();
  });

  it('yalnız terminal yetkisi olan kişi dar defteri görür, liste uçları çağrılmaz (yetkisiz)', async () => {
    kur(TERMINALCI, '/uretim-emirleri/5?sekme=kayitlar&gorunum=refakat', {
      'GET /uretim-emirleri/5': () => json(200, { ...AYRINTI, kayitlar: [{ id: 1, emirId: 5, kisi: { id: 2, ad: 'ORN Operatör' }, istasyon: IST, olay: 'baslat', saglamAdet: null, zaman: EMIR.baslama }] }),
    });
    expect(await screen.findByRole('table', { name: 'Kayıt defteri' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refakat' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/akis'))).toBe(false);
  });

  it('"Üretim ekle" yalnız girişe açık emirde çıkar ve formu o emirle açar', async () => {
    const yazar = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.uretim-ekle' as const] };
    const adim = { id: 12, opNo: 20, ad: 'ORN Freze', makineId: null, makineler: [], operatorIdleri: [2], giren: 9, girilen: 4, tur: 'uretim', fason: null, fasonFirma: null };
    const secenekler = (id: number) => ({ 'GET /adimli-emirler/elle-hareket/secenekler': () => json(200, { emirler: [{ id, no: 'ORN-UE-5', parca: 'ORN Flanş', adet: 10, siparis: null, adimlar: [adim] }], operatorler: [{ id: 2, ad: 'ORN Operatör' }], hurdaNedenleri: [] }) });
    kur(yazar, '/uretim-emirleri/5?sekme=kayitlar', secenekler(5));
    fireEvent.click(await screen.findByRole('button', { name: 'Üretim ekle' }));
    const form = within(await screen.findByRole('dialog', { name: 'Üretim ekle' }));
    expect(form.getByRole('button', { name: 'Emir' }).textContent).toContain('ORN-UE-5');
    cleanup(); vi.unstubAllGlobals();
    kur(yazar, '/uretim-emirleri/5?sekme=kayitlar', secenekler(6));
    await screen.findByRole('table', { name: 'Üretim kayıtları' });
    await waitFor(() => { expect(istekler.some((i) => i.yol.endsWith('/secenekler'))).toBe(true); });
    expect(screen.queryByRole('button', { name: 'Üretim ekle' })).toBeNull();
  });
});
