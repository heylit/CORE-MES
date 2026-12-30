import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IsKutusuCevabi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { ekranOlsun, kisaKayitFarki } from '../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { satirinGonderimi } from './Isler.tsx';
import { islerCevabi, isSatiri } from './isler-ornek.ts';
import { DEPOCU, ac, json, ornekGonderim, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const emir = { id: 9, no: 'ORN-UE-9', urun: 'ORN Flanş', opNo: 30 };
const GONDER = { anahtar: 'fasona-gonder', kayitId: null } as const, KABUL = { anahtar: 'kabul-et', kayitId: 108 } as const;
const fason = (n: number, ek: Partial<IsSatiri>) => isSatiri({ anahtar: `fason:${String(n)}`, tur: 'fason', no: `ORN-SA-${String(n)}`, malzeme: `ORN Flanş ${String(n)}`, miktar: '4', birim: 'adet', nereye: 'ORN Kaplama', aciklama: '', durum: 'Gidecek', birak: `fason:${String(n)}`, emir, ...ek });
const adet = (hazir: number | null, giden: number | null, donen: number | null, firmada: number | null, ek: Partial<NonNullable<IsSatiri['adetler']>> = {}) => ({ hazir, giden, donen, hurda: donen === null ? null : 0, firmada, ...ek });
// İlk gidiş, yarısı dönmüş, ikisi de yapılan, emri iptal, ürün sevki, adedi olmayan iş.
const ILK = fason(1, { adetler: adet(4, 0, 0, 0), eylemler: [GONDER, { anahtar: 'alana-al', kayitId: 1 }], pasifEylemler: [{ anahtar: 'kabul-et', neden: 'Önce gönderilir.' }], neden: 'Önce gönderilir.' });
const DONEN = fason(2, { adetler: adet(0, 4, 1, 2, { hurda: 1, isinToplami: true }), eylemler: [KABUL], pasifEylemler: [{ anahtar: 'fasona-gonder', neden: 'Hazır parça kalmadı.' }] });
const IKISI = fason(3, { adetler: adet(6, 4, 1, 3), eylemler: [GONDER, KABUL] });
const IPTAL_NEDENI = 'Emir iptal, parça gönderilmedi; siparişi satın alma kapatır.';
const IPTAL = fason(4, { adetler: adet(0, 0, 0, 0), emirIptal: true, eylemler: [], pasifEylemler: [{ anahtar: 'fasona-gonder', neden: IPTAL_NEDENI }, { anahtar: 'kabul-et', neden: IPTAL_NEDENI }] });
const BITMIS = fason(5, { anahtar: 'siparis:5', adetler: adet(0, 7, 7, 0), aciklama: 'Siparişte 4 kalan, firmada 0.', eylemler: [],
  pasifEylemler: [{ anahtar: 'fasona-gonder', neden: 'Hazır parça kalmadı.' }, { anahtar: 'kabul-et', neden: 'Firmada parça kalmadı.' }] });
const SEVK = isSatiri({ anahtar: 'urun:6', tur: 'sevk', no: 'ORN-UE-6', malzeme: 'ORN Mil', miktar: '10', birim: 'adet', urunCikisi: true, birak: 'urun:6', adetler: adet(7, 3, null, null), enCokGonderilir: 7, eylemler: [{ anahtar: 'sevkiyata-birak', kayitId: null }] });
const MALZEME = isSatiri({ anahtar: 'siparis:7', no: 'ORN-SA-7', malzeme: 'ORN Sac', miktar: '5', birim: 'kg', eylemler: [{ anahtar: 'kabul-et', kayitId: 7 }] });
const HEPSI = [ILK, DONEN, IKISI, IPTAL, BITMIS, SEVK, MALZEME];

const sayfa = async (satirlar: IsSatiri[] = HEPSI, uclar: Parameters<typeof sunucuKur>[1] = {}) => {
  const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi(satirlar)), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/depo-gonderim': () => json(200, ornekGonderim()), ...uclar });
  ac('/stok');
  await screen.findByRole('table', { name: 'Bekleyen depo işleri' });
  return istekler;
};
const satir = (s: IsSatiri) => document.querySelector<HTMLElement>(`tr[data-satir="${s.anahtar}"]`)!;
const hucre = (s: IsSatiri, k: string) => satir(s).querySelector<HTMLElement>(`td[data-sutun="${k}"]`)!;
const SUTUNLAR = ['hazir', 'giden', 'donen', 'firmada'];
const adetleri = (s: IsSatiri) => SUTUNLAR.map((k) => hucre(s, k).textContent);
// İşlem hücresinin düğmeleri: ad, yazılı mı, birincil mi, pasif mi.
const dugmeler = (s: IsSatiri) => within(hucre(s, 'islem')).getAllByRole('button').map((d) => [
  d.getAttribute('aria-label') ?? d.textContent, d.textContent === '' ? 'simge' : 'yazılı', ...(d.classList.contains('tc-dugme-birincil') ? ['birincil'] : []), ...(d.getAttribute('aria-disabled') === 'true' ? ['pasif'] : []),
].join(' '));

describe('Depo işlerinde adetler ve iki düğme (5695)', () => {
  it('dört sütun miktarın yanında; sıfır yazar, bilinmeyen boş kalır, dönen sağlam ile hurdanın toplamıdır', async () => {
    await sayfa();
    const basliklar = [...satir(ILK).querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
    expect(basliklar.slice(basliklar.indexOf('miktar'), basliklar.indexOf('miktar') + 5)).toEqual(['miktar', ...SUTUNLAR]);
    const BOS = '—Girilmemiş';
    expect([ILK, DONEN, SEVK, MALZEME].map(adetleri)).toEqual([['4', '0', '0', '0'], ['0', '4', '2', '2'], ['7', '3', BOS, BOS], [BOS, BOS, BOS, BOS]]);
    const ipucu = (s: IsSatiri, k: string) => hucre(s, k).querySelector('span')?.getAttribute('title') ?? null;
    expect([ipucu(DONEN, 'donen'), ipucu(DONEN, 'giden'), ipucu(DONEN, 'hazir'), ipucu(ILK, 'giden')]).toEqual(['Sağlam 1, hurda 1. İşin toplamı', 'İşin toplamı', null, null]);
    expect([hucre(BITMIS, 'miktar').querySelector('span')?.title, hucre(BITMIS, 'aciklama').textContent]).toEqual(['Siparişin kalanı', 'Siparişte 4 kalan, firmada 0.']);
  });
  it('hiçbir işte adet yoksa sütunlar çizilmez', async () => {
    await sayfa([MALZEME]);
    expect(satir(MALZEME).querySelectorAll(SUTUNLAR.map((k) => `td[data-sutun="${k}"]`).join(',')).length).toBe(0);
    expect(dugmeler(MALZEME)).toEqual(['Kabul et yazılı birincil']);
  });
  it('fason işinde Gönder ve Kabul et hep yazılı ve aynı sırada; yapılamayan pasif, birincil en çok bir', async () => {
    await sayfa();
    expect(HEPSI.map(dugmeler)).toEqual([
      ['Gönder yazılı birincil', 'Kabul et yazılı pasif', 'Sevkiyat alanına al simge'], ['Gönder yazılı pasif', 'Kabul et yazılı birincil'], ['Gönder yazılı', 'Kabul et yazılı birincil'],
      ['Gönder yazılı pasif', 'Kabul et yazılı pasif'], ['Gönder yazılı pasif', 'Kabul et yazılı pasif'], ['Sevk et yazılı birincil'], ['Kabul et yazılı birincil'],
    ]);
    expect([hucre(IPTAL, 'durum').textContent, hucre(ILK, 'durum').textContent]).toEqual(['Emri iptal', 'Gidecek']);
    // Sayılar sütunlarda ekran dışında kalabilir; düğmelerin altında hep yazar. Neden düğmesinin adıyla, ikisi birse bir kez.
    expect([ILK, DONEN, IKISI, IPTAL, BITMIS, SEVK, MALZEME].map((s) => [...hucre(s, 'islem').querySelectorAll('.tc-stok-neden')].map((x) => x.textContent))).toEqual([
      ['Hazır 4 · Firmada 0', 'Kabul et: önce gönderilir.'], ['Hazır 0 · Firmada 2', 'Gönder: hazır parça kalmadı.'], ['Hazır 6 · Firmada 3'], ['Hazır 0 · Firmada 0', IPTAL_NEDENI],
      ['Hazır 0 · Firmada 0', 'Gönder: hazır parça kalmadı. Kabul et: firmada parça kalmadı.'], ['Hazır 7'], [],
    ]);
  });
  it('teslim alınacak parçada "Teslim al" önde ve tek birincil; iki düğme yerinde kalır', async () => {
    const s = { ...IKISI, eylemler: [{ anahtar: 'fason-teslim-al' as const, kayitId: 3 }, ...IKISI.eylemler] };
    await sayfa([s]);
    expect(dugmeler(s)).toEqual(['Teslim al yazılı birincil', 'Gönder yazılı', 'Kabul et yazılı']);
  });
  it('pasif düğme odak alır, nedenini ekran okuyucuya söyler, basılınca iş açmaz', async () => {
    const istekler = await sayfa();
    const d = within(satir(ILK)).getByRole('button', { name: 'Kabul et', description: 'Önce gönderilir.' });
    d.focus();
    expect(document.activeElement).toBe(d);
    fireEvent.click(d);
    fireEvent.click(within(satir(DONEN)).getByRole('button', { name: 'Gönder' }));
    expect([screen.queryByRole('dialog'), istekler.filter((i) => i.yol.startsWith('/stok/depo-gonderim')).length]).toEqual([null, 0]);
    expect(within(satir(BITMIS)).getByRole('button', { name: 'Kabul et' }).title).toBe("Firmada parça kalmadı. Yine de parça geldiyse Mal kabul'de fason kutusu ve giden malzemeyle alınır.");
  });
  it('pencere satırın Hazır adediyle açılır', async () => {
    await sayfa();
    fireEvent.click(within(satir(SEVK)).getByRole('button', { name: 'Sevk et' }));
    const p = await screen.findByRole('dialog', { name: 'Sevk et' });
    expect(within(p).getByRole<HTMLInputElement>('textbox', { name: /Gidecek adet/ }).value).toBe('7');
    // Araçla toplu gönderim de aynı adedi alır; yapılamayan gönderim seçilmez.
    expect([satirinGonderimi(SEVK)?.adet, satirinGonderimi(IKISI)?.adet, satirinGonderimi(DONEN), satirinGonderimi(IPTAL)]).toEqual([7, 4, null, null]);
  });
  it('hazır adet bu arada azaldıysa pencere sunucunun adedini yazar, liste de yenilenir', async () => {
    const istekler = await sayfa(HEPSI, { 'POST /stok/depo-gonderim': () => json(409, { kod: 'CAKISMA', mesaj: 'Gönderilemedi: 5 adet gönderilebilir.', ayrinti: { hazirAdet: 5 } }) });
    fireEvent.click(within(satir(IKISI)).getByRole('button', { name: 'Gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Fasona gönder' }), once = istekler.filter((i) => i.yol === '/stok/isler').length;
    fireEvent.click(await within(p).findByRole('radio', { name: 'Firma alır' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(within(p).getByRole<HTMLInputElement>('textbox', { name: /Gidecek adet/ }).value).toBe('5'));
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/isler').length).toBeGreaterThan(once));
  });
  it('sütunlar sayıyla sıralanır; adedi olmayan iş sonda kalır', async () => {
    await sayfa([ILK, SEVK, { ...IKISI, adetler: adet(12, 4, 1, 3) }, MALZEME]);
    const sirala = () => { fireEvent.click(within(document.querySelector<HTMLElement>('th[data-sutun="hazir"]')!).getAllByRole('button')[0]!); };
    const sira = () => [...document.querySelectorAll('td[data-sutun="hazir"]')].map((h) => h.textContent);
    sirala();
    await waitFor(() => expect(sira()).toEqual(['4', '7', '12', '—Girilmemiş']));
    sirala();
    await waitFor(() => expect(sira()).toEqual(['12', '7', '4', '—Girilmemiş']));
  });
  it('telefonda adetler tek satır, iki düğme kapalı kayıtta; masaüstünde yazan her şey "Ayrıntı"da da var', async () => {
    expect(await kisaKayitFarki(async () => { await sayfa(); })).toEqual({ yazmayan: [], gizliUyari: [], eksikEylem: [], kaybolan: [] });
    cleanup();
    ekranOlsun(true);
    await sayfa();
    const satirMetni = (s: IsSatiri) => [...satir(s).querySelectorAll('.tc-kisa-satir')].map((x) => x.textContent?.replace(/\u00a0/g, ' '));
    expect([satirMetni(ILK), satirMetni(SEVK)]).toEqual([expect.arrayContaining(['Hazır 4 · Giden 0 · Dönen 0 · Firmada 0']), expect.arrayContaining(['Hazır 7 · Giden 3'])]);
    expect(within(satir(IPTAL)).getAllByRole('button', { name: /^(Gönder|Kabul et)$/ }).map((d) => d.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    // Tam genişlikteki düğme yalnız simge kalmaz.
    expect(within(satir(ILK)).getByRole('button', { name: 'Sevkiyat alanına al' }).textContent).toBe('Alana al');
  });
});
