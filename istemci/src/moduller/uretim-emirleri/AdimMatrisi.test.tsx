import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimMatrisiCevabi, SonDurumGovdesi, StatuTopluCevabi, StatuTopluGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AdimDurumuSekmesi } from './AdimDurumu.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';

type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
type Madde = Adim['maddeler'][number];
const madde = (m: Madde['madde'], hal: Madde['hal'], ham: Madde['ham'] = hal, elle: Madde['elle'] = null): Madde => ({ madde: m, hal, ham, elle });
const adim = (isEmriId: number, opNo: number, sistemStatusu: Adim['sistemStatusu'], elle: Adim['elle'] = null, maddeler: Adim['maddeler'] = []): Adim =>
  ({ isEmriId, opNo, ad: opNo === 10 ? 'Kesim' : opNo === 20 ? 'Tornalama' : 'Frezeleme', durum: 'bekliyor', hedef: 40, yapilan: sistemStatusu === 'bitti' ? 40 : 0, yuzde: 0, sistemStatusu, elle, sablondanFark: 0, maddeler });
const emir = (emirId: number, emirNo: string, adimlar: Adim[], durum: Emir['durum'] = 'basladi'): Emir =>
  ({ emirId, emirNo, urun: { kod: `ORN-${emirNo}`, ad: `Deneme ürün ${emirNo}` }, durum, teslim: '2026-12-05', adimlar });
const ELLE = { statu: 'malzeme', not: 'Gelmedi', kisiAdi: 'ORN-Kişi', zaman: '2026-11-23T08:00:00.000Z' } as const;
const ELLE_ONAY = { tur: 'hazir', gerekce: 'Program elde denendi', kisiAdi: 'ORN-Kişi', zaman: '2026-11-23T08:00:00.000Z' } as const;
// UE-1 OP 20: CNC (durduran) eksik, malzeme (uyaran) eksik, çizim tamam, rota gerekmez, takım ömrü elle onaylı: 3/5 tamam... (muaf sayılır).
const OP20_MADDELERI: Adim['maddeler'] = [
  madde('cnc', 'eksik'), madde('cizim', 'tamam'), madde('rota', 'gerekmez'), madde('malzeme', 'eksik'), madde('takim-omru', 'muaf', 'eksik', ELLE_ONAY),
];
const VERI = (yazabilir = true): AdimMatrisiCevabi => ({
  yazabilir,
  emirler: [
    emir(1, 'UE-1', [adim(11, 10, 'bitti'), adim(12, 20, 'baslayabilir', null, OP20_MADDELERI), adim(13, 30, 'onceki', ELLE)]),
    emir(2, 'UE-2', [adim(21, 10, 'uretimde'), adim(22, 20, 'beklemede')], 'planli'),
    emir(3, 'UE-3', [adim(31, 20, 'beklemede'), adim(32, 30, 'beklemede')], 'planli'),
  ],
});
const OKU = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const] };
const ekran = [{ yol: '/adim-durumu', ekran: AdimDurumuSekmesi }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const YAZAR = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.adim-durumu' as const, 'uretim-emirleri.adim-durumu-yaz' as const] };
function kur(veri: AdimMatrisiCevabi = VERI(), yaz?: (g: StatuTopluGovdesi) => StatuTopluCevabi, adres = '/adim-durumu') {
  const istekler = sunucuKur(OKU, {
    'GET /adimli-emirler/adim-matrisi': () => json(200, veri),
    'POST /adimli-emirler/statu-toplu': (g) => {
      const govde = g as StatuTopluGovdesi;
      return json(200, yaz?.(govde) ?? { kalemler: govde.kalemler.map((k) => ({ emirId: k.emirId, isEmriId: k.isEmriId, sonuc: k.statu === null ? 'kaldirildi' : 'yazildi', neden: null })) });
    },
  });
  ac(ekran, adres);
  return istekler;
}
const posts = (istekler: ReturnType<typeof sunucuKur>) => istekler.filter((i) => i.yontem === 'POST');

describe('Matris araması (5237)', () => {
  it('kendi adıyla adreste durur: adresle gelir, öteki sekmenin aramasını almaz, öteki süzgeçle birlikte çalışır', async () => {
    kur(VERI(), undefined, '/adim-durumu?ara=UE-1&adim-ara=UE-2');
    const kutu = await screen.findByRole('searchbox', { name: 'Ara' });
    expect((kutu as HTMLInputElement).value).toBe('UE-2');
    await screen.findByRole('table');
    const satirlar = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((s) => /UE-\d/.exec(s.textContent ?? '')?.[0]);
    expect(satirlar()).toEqual(['UE-2']);
    fireEvent.change(kutu, { target: { value: '' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Yalnız elle yazılanlar' }));
    expect(satirlar()).toEqual(['UE-1']);
  });
});

describe('Adım Durumu matrisi (3604)', () => {
  it('Adımlar tek matristir: satır emir, sütun OP; elle yazılan "E" ile işaretli', async () => {
    kur();
    const tablo = await screen.findByRole('table');
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Emir', 'Adet', 'Rev.', 'Son güncelleme', 'Son durum', 'OP 10Kesim', 'OP 20Tornalama', 'OP 30Frezeleme']);
    expect(within(tablo).getByRole('button', { name: /UE-1, OP 30 Frezeleme: Malzeme bekliyor, elle yazıldı/ })).toBeTruthy();
    expect(within(tablo).getByRole('button', { name: /UE-1, OP 10 Kesim: Bitti, elle yazılmadı/ })).toBeTruthy();
    expect(screen.getByText('Elle statü, sistem statüsü değişince düşer.')).toBeTruthy();
    expect(screen.getAllByRole('status').length).toBe(2);
  });

  it('hücre seçilir, şerit statüyü taşır; yazmadan önce sayım gösterilir; onayla yazılır; kalıcı şeritte Geri al', async () => {
    const istekler = kur();
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    expect(await screen.findByText('1 seçili')).toBeTruthy();
    expect(screen.getByText('Operatör terminalde yalnız statüyü görür; not ve kişi terminale gitmez.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Elle statü'), { target: { value: 'cizim' } });
    fireEvent.change(screen.getByLabelText('Not'), { target: { value: 'Revizyon bekleniyor' } });
    fireEvent.click(screen.getByRole('button', { name: '1 adıma Çizim revizyonu bekleniyor yaz' }));
    const onay = await screen.findByRole('region', { name: 'Yazma onayı' });
    expect(within(onay).getByText('1 seçili: 1 yazılır')).toBeTruthy();
    expect(posts(istekler)).toHaveLength(0);
    fireEvent.click(within(onay).getByRole('button', { name: '1 adıma yaz' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]?.yol).toBe('/adimli-emirler/statu-toplu');
    // 3700: tekrar korumalı komut istek kimliğiyle gider; geri alma yeni komuttur.
    expect(posts(istekler)[0]?.kimlik).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(posts(istekler)[0]?.govde).toEqual({
      kalemler: [{ emirId: 1, isEmriId: 12, statu: 'cizim', not: 'Revizyon bekleniyor', sistemStatusu: 'baslayabilir' }], calisanOnay: false,
    });
    const son = await screen.findByText('Son yazım: 1 adım yazıldı.');
    expect(son.closest('[role="status"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(2); });
    expect(posts(istekler)[1]?.kimlik).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(posts(istekler)[1]?.kimlik).not.toBe(posts(istekler)[0]?.kimlik);
    expect(posts(istekler)[1]?.govde).toEqual({
      kalemler: [{ emirId: 1, isEmriId: 12, statu: null, not: null, sistemStatusu: 'baslayabilir' }], calisanOnay: true,
    });
    expect(await screen.findByText('Son yazım geri alındı.')).toBeTruthy();
  });

  it('satır seçimi: bekleyen yazılır; beklemedeki emir, biten adım ve çalışan adım atlanır ve nedeni sayımda yazar', async () => {
    kur();
    // 4293: emrin bütün adımlarını satırdan seçmek yalnız Çoklu seç açıkken.
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Çoklu seç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'UE-1: bu emrin adımlarını seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'UE-2: bu emrin adımlarını seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'UE-3: bu emrin adımlarını seç' }));
    expect(screen.getByText('7 seçili')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Elle statü'), { target: { value: 'talep' } });
    fireEvent.click(screen.getByRole('button', { name: /7 adıma Talep bekliyor yaz/ }));
    const onay = await screen.findByRole('region', { name: 'Yazma onayı' });
    expect(within(onay).getByText('7 seçili: 2 yazılır, 5 atlanır (3 emir beklemede, 1 adım bitti, 1 adım şu an çalışıyor)')).toBeTruthy();
    expect(within(onay).getByRole('list', { name: 'Atlanacak adımlar' })).toBeTruthy();
    // Vazgeç: hiçbir şey yazılmaz, seçim durur.
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByText('7 seçili')).toBeTruthy();
  });

  it('50 adımdan çok yazımda ek onay istenir', async () => {
    const emirler = Array.from({ length: 20 }, (_, i) => emir(100 + i, `UE-${String(100 + i)}`, [adim(1000 + i * 10 + 1, 10, 'baslayabilir'), adim(1000 + i * 10 + 2, 20, 'onceki'), adim(1000 + i * 10 + 3, 30, 'onceki')]));
    kur({ yazabilir: true, emirler });
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Tümünü seç' }));
    fireEvent.change(screen.getByLabelText('Elle statü'), { target: { value: 'siparis' } });
    fireEvent.click(screen.getByRole('button', { name: /60 adıma Sipariş bekliyor yaz/ }));
    const onay = await screen.findByRole('region', { name: 'Yazma onayı' });
    const yaz = within(onay).getByRole('button', { name: '60 adıma yaz' }) as HTMLButtonElement;
    expect(yaz.disabled).toBe(true);
    fireEvent.click(within(onay).getByLabelText(/bu 50 adımdan çok/));
    expect(yaz.disabled).toBe(false);
  });

  it('bayat kalem: şerit "durum değişti" der, kalem seçili kalır; Yeniden dene onaya döner', async () => {
    const istekler = kur(VERI(), (g) => ({ kalemler: g.kalemler.map((k) => ({ emirId: k.emirId, isEmriId: k.isEmriId, sonuc: 'eski' as const, neden: 'Adımın durumu bu arada değişti.' })) }));
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    fireEvent.change(screen.getByLabelText('Elle statü'), { target: { value: 'makine' } });
    fireEvent.click(screen.getByRole('button', { name: /1 adıma Makine hazır değil yaz/ }));
    fireEvent.click(await screen.findByRole('button', { name: '1 adıma yaz' }));
    expect(await screen.findByText(/1 durum değişti \(yeniden deneyin\)/)).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Yazılamayan adımlar' })).toBeTruthy();
    expect(screen.getByText('1 seçili')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByRole('region', { name: 'Yazma onayı' })).toBeTruthy();
    expect(posts(istekler)).toHaveLength(1);
  });

  it('Otomatiğe dön toplu: elle statüsü olmayan atlanır', async () => {
    const istekler = kur();
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Çoklu seç' }));
    fireEvent.click(await screen.findByRole('button', { name: 'UE-1: bu emrin adımlarını seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Otomatiğe dön' }));
    const onay = await screen.findByRole('region', { name: 'Yazma onayı' });
    expect(within(onay).getByText('3 seçili: 1 yazılır, 2 atlanır (2 elle statü yok)')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: '1 adımı otomatiğe döndür' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]?.govde).toEqual({ kalemler: [{ emirId: 1, isEmriId: 13, statu: null, not: null, sistemStatusu: 'onceki' }], calisanOnay: false });
  });

  it('salt okunur rol: seçim kapalı, nedeni görünür; ayrıntı yine açılır', async () => {
    kur(VERI(false));
    expect(await screen.findByText('Statü yazma yetkiniz yok. Yalnız okuyabilirsiniz.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Tümünü seç' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    expect(screen.queryByText('1 seçili')).toBeNull();
    expect(await screen.findByRole('complementary', { name: 'Adım ayrıntısı' })).toBeTruthy();
  });

  it('ayrıntı paneli sistem statüsünü, elle yazanı ve Emri aç bağlantısını gösterir', async () => {
    kur();
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 30 Frezeleme/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    expect(within(panel).getByText(/ORN-Kişi/)).toBeTruthy();
    expect(within(panel).getByText('Önceki adımı bekliyor', { selector: 'dd' })).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'Emri aç' }).getAttribute('href')).toBe('/uretim-emirleri?gorunum=adim-durumu&emir=1');
    fireEvent.click(within(panel).getByRole('button', { name: 'Ayrıntıyı kapat' }));
    expect(screen.queryByRole('complementary', { name: 'Adım ayrıntısı' })).toBeNull();
  });

  it('süzgeç: yalnız elle yazılanlar satırı daraltır; biten emir yalnız "Biteni göster" ile istenir', async () => {
    const istekler = kur();
    await screen.findByRole('table');
    fireEvent.click(screen.getByLabelText('Yalnız elle yazılanlar'));
    expect(screen.getByText('1 emir, 3 adım, 1 elle')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'UE-2: bu emrin adımlarını seç' })).toBeNull();
    fireEvent.click(screen.getByLabelText('Biteni göster'));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/adimli-emirler/adim-matrisi?biten=1')).toBe(true); });
  });

  it('telefon (360): aynı matris yana kayar (kart yok); hücre paneli alttan katlanır; ikinci hücre Çoklu seç ile seçime eklenir', async () => {
    vi.stubGlobal('matchMedia', (s: string) => ({ matches: s === '(max-width: 767px)' || s === '(max-width: 1023px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    kur();
    const tablo = await screen.findByRole('table');
    expect(screen.queryByRole('list', { name: 'Emirler' })).toBeNull();
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Emir', 'Adet', 'Rev.', 'Son güncelleme', 'Son durum', 'OP 10Kesim', 'OP 20Tornalama', 'OP 30Frezeleme']);
    fireEvent.click(within(tablo).getByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    expect(within(within(panel).getByRole('region', { name: 'Hazırlık maddeleri' })).getAllByRole('listitem')).toHaveLength(5);
    // Çoklu seç kapalıyken ikinci hücre ilkinin yerine geçer; açıkken seçime eklenir.
    fireEvent.click(within(tablo).getByRole('button', { name: /UE-1, OP 30 Frezeleme/ }));
    // Telefonda tek dokunuş yalnız paneli açar: toplu şerit yok.
    expect(screen.queryByText('1 seçili')).toBeNull();
    // Çoklu seç açılınca panel kapanır, toplu şerit gelir.
    fireEvent.click(screen.getByRole('button', { name: 'Çoklu seç' }));
    expect(screen.queryByRole('complementary', { name: 'Adım ayrıntısı' })).toBeNull();
    expect(screen.getByText('1 seçili')).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    expect(screen.getByText('2 seçili')).toBeTruthy();
  });

  it('telefon (360): süzgeç Filtre düğmesiyle katlanır; açılınca statü ve işaret kutuları görünür, adım sayısı düğmede yazar', async () => {
    vi.stubGlobal('matchMedia', (s: string) => ({ matches: s === '(max-width: 767px)' || s === '(max-width: 1023px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    kur();
    await screen.findByRole('table');
    expect(screen.getByLabelText('Ara')).toBeTruthy();
    expect(screen.getByLabelText('Statü').closest('[hidden]')).not.toBeNull();
    const dugme = screen.getByRole('button', { name: 'Filtre' });
    expect(dugme.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(dugme);
    expect(screen.getByLabelText('Statü').closest('[hidden]')).toBeNull();
    fireEvent.click(screen.getByLabelText('Yalnız elle yazılanlar'));
    expect(screen.getByRole('button', { name: 'Filtre (1)' })).toBeTruthy();
  });

  it('mercek: Durum statüyü, Hazırlık hücrede hazırlık özetini gösterir; adreste durur', async () => {
    kur(VERI(), undefined, '/adim-durumu?mercek=hazirlik');
    const tablo = await screen.findByRole('table');
    expect(screen.getByRole('button', { name: 'Hazırlık' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Durum' }).getAttribute('aria-pressed')).toBe('false');
    // OP 20: eksik CNC ve malzeme, tamam çizim, muaf takım ömrü (elle onay); gerekmeyen rota sayılmaz.
    const hucre = within(tablo).getByRole('button', { name: 'UE-1, OP 20 Tornalama: hazırlık 2/4, 2 eksik, 1 elle' });
    expect(hucre.textContent).toContain('2/4');
    expect(within(tablo).queryByText('Başlayabilir')).toBeNull();
    expect(screen.getByRole('list', { name: 'Hazırlık kareleri' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Durum' }));
    expect(await within(tablo).findByRole('button', { name: /UE-1, OP 20 Tornalama: Başlayabilir/ })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Statü simgeleri' })).toBeTruthy();
  });

  it('hazırlık süzgeci: eksik hazırlığı olmayan emirler satırdan düşer', async () => {
    kur(VERI(), undefined, '/adim-durumu?mercek=hazirlik');
    await screen.findByRole('table');
    fireEvent.click(screen.getByLabelText('Yalnız hazırlığı eksik olanlar'));
    expect(screen.getByText('1 emir, 3 adım, 1 elle')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'UE-2: bu emrin adımlarını seç' })).toBeNull();
  });

  it('panel hazırlık maddeleri: durum, durduran işareti, kaynak ve elle değer okunur', async () => {
    kur();
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    const liste = within(panel).getByRole('region', { name: 'Hazırlık maddeleri' });
    const satirlar = within(liste).getAllByRole('listitem');
    // 4076-1: gerekmeyen madde gerekli maddelerin altında, katlı ayrı listededir.
    expect(satirlar.map((x) => x.querySelector('b')?.textContent)).toEqual(['NC program', 'Çizim revizyonu', 'Malzeme (girdi stoğu)', 'Takım ömrü', 'Rota yürürlükte']);
    expect(within(liste).getByText('Hazırlık maddeleri · 4 gerekli')).toBeTruthy();
    const katli = within(liste).getByText('Gerekmeyen 1 madde').closest('details');
    expect(katli?.open).toBe(false);
    expect(within(katli as HTMLElement).getByText('Rota yürürlükte')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('durduran')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('Sistem: eksik')).toBeTruthy();
    expect(within(satirlar[4]!).getByText('Bu OP\'de gerekmiyor')).toBeTruthy();
    expect(within(satirlar[2]!).queryByText('durduran')).toBeNull();
    expect(within(satirlar[3]!).getByText(/Elle hazır: ORN-Kişi .* Program elde denendi/)).toBeTruthy();
    // Gerekmeyen maddede hiçbir işlem yok; hazır maddeye onay, elle değersize geri al yok.
    const dugme = (i: number, ad: RegExp) => within(satirlar[i]!).getByRole('button', { name: ad }) as HTMLButtonElement;
    expect([dugme(4, /onayla/).disabled, dugme(4, /eksik işaretle/).disabled, dugme(4, /geri al/).disabled]).toEqual([true, true, true]);
    expect([dugme(1, /onayla/).disabled, dugme(1, /eksik işaretle/).disabled, dugme(1, /geri al/).disabled]).toEqual([true, false, true]);
    expect(dugme(3, /geri al/).disabled).toBe(false);
  });

  it('okuyucu ya da yazma yetkisiz: maddelerin işlem düğmeleri kapalı', async () => {
    kur(VERI(false));
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    for (const d of within(panel).getAllByRole('button', { name: /: (onayla|eksik işaretle|elle değeri geri al)$/ })) expect((d as HTMLButtonElement).disabled).toBe(true);
    expect(within(panel).queryByLabelText('Statü değiştir')).toBeNull();
    expect(within(panel).getByText('Yazma yetkiniz yok.')).toBeTruthy();
  });

  it('durduran maddeyi onaylamak gerekçe ister (en az 5 karakter); istek gördüğü hâli ve kimliği taşır; matris yenilenir', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /adimli-emirler/adim-matrisi': () => json(200, VERI()),
      'POST /adimli-emirler/1/is-emirleri/12/hazirlik-onayla': () => json(200, {}),
    });
    ac(ekran, '/adim-durumu');
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    fireEvent.click(within(panel).getByRole('button', { name: 'NC program: onayla' }));
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(0);
    const kutu = await within(panel).findByRole('group', { name: 'NC program: gerekçe' });
    const kaydet = within(kutu).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(kutu).getByLabelText('Gerekçe'), { target: { value: 'dört' } });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(kutu).getByLabelText('Gerekçe'), { target: { value: 'Program elde denendi' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1); });
    const post = istekler.filter((i) => i.yontem === 'POST')[0];
    expect(post?.govde).toEqual({ madde: 'cnc', gerekce: 'Program elde denendi', sistemHali: 'eksik' });
    expect(post?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => { expect(istekler.filter((i) => i.yol.startsWith('/adimli-emirler/adim-matrisi')).length).toBeGreaterThan(1); });
  });

  it('uyaran maddede gerekçe istenmez: tek dokunuşla elle onay ve elle eksik yazılır', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /adimli-emirler/adim-matrisi': () => json(200, VERI()),
      'POST /adimli-emirler/1/is-emirleri/12/hazirlik-onayla': () => json(200, {}),
      'POST /adimli-emirler/1/is-emirleri/12/hazirlik-elle-eksik': () => json(200, {}),
    });
    ac(ekran, '/adim-durumu');
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Malzeme (girdi stoğu): onayla' }));
    await waitFor(() => { expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1); });
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ madde: 'malzeme', gerekce: null, sistemHali: 'eksik' });
    // Çizim sistemce tamam: elle eksik durduran madde olduğundan gerekçe ister.
    fireEvent.click(within(panel).getByRole('button', { name: 'Çizim revizyonu: eksik işaretle' }));
    expect(await within(panel).findByRole('group', { name: 'Çizim revizyonu: gerekçe' })).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
    fireEvent.click(within(panel).getByRole('button', { name: 'Vazgeç' }));
    expect(within(panel).queryByRole('group', { name: 'Çizim revizyonu: gerekçe' })).toBeNull();
  });

  it('elle değeri geri al: onay kaldırılır, bildirimdeki Geri al önceki onayı gerekçesiyle yeniden yazar', async () => {
    const istekler = sunucuKur(YAZAR, {
      'GET /adimli-emirler/adim-matrisi': () => json(200, VERI()),
      'POST /adimli-emirler/1/is-emirleri/12/hazirlik-onay-kaldir': () => json(200, {}),
      'POST /adimli-emirler/1/is-emirleri/12/hazirlik-onayla': () => json(200, {}),
    });
    ac(ekran, '/adim-durumu');
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 20 Tornalama/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Takım ömrü: elle değeri geri al' }));
    await waitFor(() => { expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1); });
    expect(istekler.find((i) => i.yontem === 'POST')?.yol).toBe('/adimli-emirler/1/is-emirleri/12/hazirlik-onay-kaldir');
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ madde: 'takim-omru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2); });
    expect(istekler.filter((i) => i.yontem === 'POST')[1]?.govde).toEqual({ madde: 'takim-omru', gerekce: 'Program elde denendi', sistemHali: 'eksik' });
  });

  it('hücre paneli statü seçimi: çalışan adıma yazımda uyarı ve onay gelir, canlı durum yerine elle statü görüneceği söylenir', async () => {
    const istekler = kur(VERI(), undefined, '/adim-durumu');
    fireEvent.click(await screen.findByRole('button', { name: /UE-2, OP 10 Kesim/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    fireEvent.change(within(panel).getByLabelText('Statü değiştir'), { target: { value: 'makine' } });
    const onay = await screen.findByRole('region', { name: 'Yazma onayı' });
    expect(within(onay).getByRole('alert').textContent).toContain('operatör terminalde');
    expect(posts(istekler)).toHaveLength(0);
    fireEvent.click(within(onay).getByRole('button', { name: '1 adıma yaz' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect((posts(istekler)[0]?.govde as StatuTopluGovdesi).calisanOnay).toBe(true);
  });

  it('hücre paneli: bekleyen adıma statü hemen yazılır; Otomatiğe dön elle statüyü kaldırır', async () => {
    const istekler = kur();
    fireEvent.click(await screen.findByRole('button', { name: /UE-1, OP 30 Frezeleme/ }));
    const panel = await screen.findByRole('complementary', { name: 'Adım ayrıntısı' });
    expect((within(panel).getByLabelText('Statü değiştir') as HTMLSelectElement).value).toBe('malzeme');
    fireEvent.click(within(panel).getByRole('button', { name: 'Otomatiğe dön' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]?.govde).toEqual({ kalemler: [{ emirId: 1, isEmriId: 13, statu: null, not: null, sistemStatusu: 'onceki' }], calisanOnay: true });
  });
});

// 4293: emir başına son durum notu ve emir sütunları.
describe('Adım Durumu son durum notu (4293)', () => {
  const NOT = { id: 7, metin: 'Malzeme pazartesi', etiket: 'malzeme', kisiAdi: 'ORN-Kişi', zaman: '2026-12-08T08:00:00.000Z' } as const;
  const notluVeri = (yazabilir = true): AdimMatrisiCevabi => {
    const v = VERI(yazabilir);
    const [ilk, ...kalan] = v.emirler;
    if (ilk === undefined) throw new Error('veri yok');
    return { ...v, emirler: [{ ...ilk, adet: 40, revizyon: 'C', sonGuncelleme: '2026-12-08T08:00:00.000Z', sonDurum: NOT }, ...kalan] };
  };
  function notKur(veri: AdimMatrisiCevabi, cevap: (g: SonDurumGovdesi) => Response = () => json(200, { kayitlar: [] })) {
    const istekler = sunucuKur(veri.yazabilir ? YAZAR : OKU, {
      'GET /adimli-emirler/adim-matrisi': () => json(200, veri),
      'GET /uretim-emirleri/1/son-durum': () => json(200, { kayitlar: [NOT, { ...NOT, id: 6, metin: null, etiket: null }] }),
      'GET /uretim-emirleri/2/son-durum': () => json(200, { kayitlar: [] }),
      'POST /uretim-emirleri/1/son-durum': (g) => cevap(g as SonDurumGovdesi),
      'POST /uretim-emirleri/2/son-durum': (g) => cevap(g as SonDurumGovdesi),
    });
    ac(ekran, '/adim-durumu');
    return istekler;
  }
  const matrisOkumasi = (istekler: ReturnType<typeof sunucuKur>) => istekler.filter((i) => i.yol.startsWith('/adimli-emirler/adim-matrisi')).length;

  it('emir sütunları: adet, revizyon, son güncelleme ve son not (neden, kişi); notsuz emirde yazana "Son durum yaz", okuyucuya "-"', async () => {
    notKur(notluVeri());
    const tablo = await screen.findByRole('table');
    const satir = within(tablo).getAllByRole('row')[1];
    if (satir === undefined) throw new Error('satır yok');
    const hucreler = within(satir).getAllByRole('cell').map((h) => h.textContent);
    expect(hucreler.slice(0, 2)).toEqual(['40', 'C']);
    expect(hucreler[2]).toBe(zamanMetni('2026-12-08T08:00:00.000Z'));
    expect(hucreler[3]).toContain('Malzeme pazartesi');
    expect(hucreler[3]).toContain('Malzeme bekliyor');
    expect(hucreler[3]).toContain('ORN-Kişi');
    expect(within(tablo).getAllByText('Son durum yaz')).toHaveLength(2);
    cleanup();
    notKur(notluVeri(false));
    const okuyucu = await screen.findByRole('table');
    expect(within(okuyucu).queryByText('Son durum yaz')).toBeNull();
  });

  it('satır düğmesi Çoklu seç kapalıyken not penceresini açar, adım seçmez; kaydet gördüğü son kaydı taşır, statü yazmaz, matris yenilenir', async () => {
    const istekler = notKur(notluVeri());
    await screen.findByRole('table');
    fireEvent.click(screen.getAllByRole('button', { name: 'UE-1: son durum notu' })[0] as HTMLElement);
    const pencere = await screen.findByRole('dialog', { name: 'UE-1 · Son durum' });
    expect(screen.queryByText(/seçili/)).toBeNull();
    expect(within(pencere).getByText('Emrin geneli için not. Adımların statüsü değişmez.')).toBeTruthy();
    expect(await within(pencere).findByText('Temizlendi')).toBeTruthy();
    const okumaOnce = matrisOkumasi(istekler);
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: '  Çizim revizyonu geldi  ' } });
    fireEvent.change(within(pencere).getByLabelText('Neden bekliyor (isteğe bağlı)'), { target: { value: '' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]?.yol).toBe('/uretim-emirleri/1/son-durum');
    expect(posts(istekler)[0]?.govde).toEqual({ metin: 'Çizim revizyonu geldi', etiket: null, oncekiId: 7 });
    expect(posts(istekler)[0]?.kimlik).toBeTruthy();
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    await waitFor(() => { expect(matrisOkumasi(istekler)).toBeGreaterThan(okumaOnce); });
    expect(istekler.some((i) => i.yol === '/adimli-emirler/statu-toplu')).toBe(false);
  });

  it('Temizle metinsiz kayıt gönderir; notsuz emirde Temizle kapalı ve ilk not önceki kayıtsız gider', async () => {
    const istekler = notKur(notluVeri());
    await screen.findByRole('table');
    fireEvent.click(screen.getAllByRole('button', { name: 'UE-1: son durum notu' })[1] as HTMLElement);
    const pencere = await screen.findByRole('dialog', { name: 'UE-1 · Son durum' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Temizle' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(1); });
    expect(posts(istekler)[0]?.govde).toEqual({ metin: null, etiket: null, oncekiId: 7 });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    fireEvent.click(screen.getAllByRole('button', { name: 'UE-2: son durum notu' })[1] as HTMLElement);
    const ikinci = await screen.findByRole('dialog', { name: 'UE-2 · Son durum' });
    expect((within(ikinci).getByRole('button', { name: 'Temizle' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(ikinci).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(await within(ikinci).findByText('Henüz not yazılmadı.')).toBeTruthy();
    fireEvent.change(within(ikinci).getByLabelText('Not'), { target: { value: 'Fasona gitti' } });
    fireEvent.change(within(ikinci).getByLabelText('Neden bekliyor (isteğe bağlı)'), { target: { value: 'fasonda' } });
    fireEvent.click(within(ikinci).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(posts(istekler)).toHaveLength(2); });
    expect(posts(istekler)[1]?.govde).toEqual({ metin: 'Fasona gitti', etiket: 'fasonda', oncekiId: null });
  });

  it('başkası araya yazdıysa (409) pencere açık kalır ve nedeni yazar', async () => {
    notKur(notluVeri(), () => json(409, { kod: 'CAKISMA', mesaj: 'Bu sırada başka biri son durumu değiştirdi; güncel notu görüp yeniden yazın.' }));
    await screen.findByRole('table');
    fireEvent.click(screen.getAllByRole('button', { name: 'UE-1: son durum notu' })[0] as HTMLElement);
    const pencere = await screen.findByRole('dialog', { name: 'UE-1 · Son durum' });
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: 'Yeni' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('başka biri son durumu değiştirdi');
    expect(screen.getByRole('dialog', { name: 'UE-1 · Son durum' })).toBeTruthy();
  });

  it('temizlenmiş not satırda not gibi görünmez; okuyucu da satırdan (Çoklu seç kapalı) pencereyi açar', async () => {
    const v = notluVeri();
    const [ilk, ...kalan] = v.emirler;
    if (ilk === undefined) throw new Error('veri yok');
    notKur({ ...v, emirler: [{ ...ilk, sonDurum: { ...NOT, metin: null, etiket: null } }, ...kalan] });
    const tablo = await screen.findByRole('table');
    expect(within(tablo).queryByText('Malzeme pazartesi')).toBeNull();
    expect(within(tablo).getAllByText('Son durum yaz')).toHaveLength(3);
    cleanup();
    notKur(notluVeri(false));
    await screen.findByRole('table');
    fireEvent.click(screen.getAllByRole('button', { name: 'UE-1: son durum notu' })[0] as HTMLElement);
    expect(await screen.findByRole('dialog', { name: 'UE-1 · Son durum' })).toBeTruthy();
  });

  it('okuyucu: pencere notu ve geçmişi gösterir, yazma alanı ve düğmeler yok', async () => {
    notKur(notluVeri(false));
    await screen.findByRole('table');
    fireEvent.click(screen.getAllByRole('button', { name: 'UE-1: son durum notu' })[1] as HTMLElement);
    const pencere = await screen.findByRole('dialog', { name: 'UE-1 · Son durum' });
    expect(within(pencere).queryByLabelText('Not')).toBeNull();
    expect(within(pencere).queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(within(pencere).getByText("Son durumu yalnız Adım Durumu'na yazabilenler değiştirir.")).toBeTruthy();
    expect(await within(pencere).findByText('Malzeme pazartesi')).toBeTruthy();
  });
});
