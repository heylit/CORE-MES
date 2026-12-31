import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { EmirDetayiCevabi, EmirYoluSatiri, IsSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bekleyenPanelIstegi } from './panel-olayi.ts';
import { ornekParca, ornekTakip } from './takip-ornek.ts';
import { DEPOCU, OKUYUCU, ac, json, ornekGonderim, sunucuKur } from './test-ortak.tsx';

// 4655 T8: Üretim emri işleri ekranı (sürüm 3 a): emir satırı + açılan ayrıntısı, çipler, arama, eylem. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const op = (x: Partial<EmirYoluSatiri['operasyonlar'][number]> & { opNo: number }): EmirYoluSatiri['operasyonlar'][number] => ({
  isEmriId: x.opNo * 10, ad: `ORN adım ${x.opNo}`, fason: false, yer: 'ORN-IST-1', durum: 'Bekliyor', ton: 'pasif', hazir: null, hurda: null, konumlar: [], malzeme: null, isler: [], siparisler: x.fason ? [] : null, durumMetni: x.durum ?? 'Bekliyor', ...x,
});
const satir = (x: Partial<EmirYoluSatiri> & { emirId: number }): EmirYoluSatiri => ({
  emirNo: `ORN-UE-${x.emirId}`, urun: 'ORN Flanş', firma: null, adet: 10, uretilen: null,
  asama: { tur: 'uretim', metin: 'Üretimde', ton: 'bilgi' }, siradaki: null, konumlar: [], malzeme: null, sevk: null, operasyonlar: [], isler: [], ...x,
});
const MALZEMELI = satir({
  emirId: 101, firma: 'ORN Müşteri', asama: { tur: 'malzeme', metin: 'Malzeme bekliyor', ton: 'bilgi' }, siradaki: { anahtar: 'malzeme-hazirla', kayitId: 101 },
  malzeme: { opNo: 10, istasyon: 'ORN-IST-1', durum: 'Malzeme bekliyor', ton: 'bilgi', kalemler: [{ ad: 'ORN çubuk', birim: 'kg', ihtiyac: '12.5', verilen: '0', rezerve: '0' }],
    rezerveFisNo: null, istek: null, siparis: { no: 'ORN-SA-7', durum: 'Sipariş verildi', termin: '2099-02-01' } },
  operasyonlar: [op({ opNo: 10, malzeme: 'ORN çubuk' }), op({ opNo: 20, hurda: 2, hazir: 3, konumlar: [{ yer: 'ORN-IST-2', adet: 3 }] })],
  konumlar: [{ yer: 'ORN-IST-2', adet: 3 }],
});
const FASONLU = satir({
  emirId: 102, asama: { tur: 'fason', metin: 'Fason: Fasonda', ton: 'uyari' }, uretilen: 4,
  operasyonlar: [op({ opNo: 10, durum: 'Bitti', ton: 'tamam', hazir: 10 }), op({ opNo: 20, fason: true, yer: 'ORN Kaplama', durum: 'Fasonda', ton: 'uyari', hazir: 4, hurda: 1 })],
});
// 4655 D2: Depo işleri satırları (aynı sözleşme, aynı eylem tanımı) OP ve emir satırında.
const isSatiri = (x: Partial<IsSatiri> & { anahtar: string; tur: IsSatiri['tur']; eylemler: IsSatiri['eylemler'] }): IsSatiri => ({
  no: 'ORN-DS-1', ozet: 'ORN', malzeme: null, miktar: '4', birim: null, nereden: 'Depo', nereye: 'ORN Kaplama', aciklama: 'ORN', durum: 'Gidecek', ton: 'bilgi',
  zaman: null, emir: { id: 103, no: 'ORN-UE-103', urun: 'ORN Flanş', opNo: 20 }, ust: null, ...x,
});
const GIDECEK = satir({
  emirId: 103, asama: { tur: 'fason', metin: 'Fason: Gidecek', ton: 'uyari' },
  operasyonlar: [
    op({ opNo: 10, durum: 'Bitti', ton: 'tamam', hazir: 10 }),
    op({ opNo: 20, fason: true, yer: 'ORN Kaplama', durum: 'Gidecek', ton: 'uyari', isler: [isSatiri({ anahtar: 'fason:200', tur: 'fason', eylemler: [{ anahtar: 'sevk-et', kayitId: 9201 }] })] }),
    op({ opNo: 30, fason: true, yer: 'ORN Isıl', durum: 'Fasonda', ton: 'uyari', isler: [isSatiri({ anahtar: 'siparis:9301', tur: 'fason', durum: 'Bekliyor', eylemler: [{ anahtar: 'kabul-et', kayitId: 9301 }] })] }),
  ],
});
const SEVKLI = satir({
  emirId: 104, asama: { tur: 'sevk', metin: 'Sevk: Sevk bekliyor', ton: 'bilgi' },
  isler: [isSatiri({ anahtar: 'sevk:9202', tur: 'sevk', durum: 'Bekliyor', emir: { id: 104, no: 'ORN-UE-104', urun: 'ORN Flanş', opNo: null }, eylemler: [{ anahtar: 'sevk-et', kayitId: 9202 }] })],
});
const cevap = (satirlar: EmirYoluSatiri[], okunamayanlar: UretimEmriIsleriCevabi['okunamayanlar'] = []): UretimEmriIsleriCevabi => ({ satirlar, okunamayanlar });
// Açılan satırın ayrıntısı; işler listedeki satırın kendisidir (sunucu da aynı okumadan verir).
const detay = (s: EmirYoluSatiri, x: Partial<EmirDetayiCevabi> = {}): Record<string, () => Response> => ({
  [`GET /stok/uretim-emri-isleri/${String(s.emirId)}`]: () => json(200, {
    emirId: s.emirId, adimlar: s.operasyonlar.map((o) => ({ isEmriId: o.isEmriId, isler: o.isler, malzemeler: [], yapilamayan: [] })),
    sevk: { durum: s.sevk?.durum ?? 'Bekliyor', ton: 'pasif', isler: s.isler, yapilamayan: [] }, malzemeler: [], siparisler: [], okunamayanlar: [], ...x,
  } satisfies EmirDetayiCevabi),
});
const adimKutusu = async (metin: string) => (await screen.findByText(metin)).closest('li')!;
const tablo = () => screen.getByRole('table', { name: 'Üretim emri işleri' });
const hucre = (tr: Element, ad: string) => tr.querySelector(`td[data-sutun="${ad}"]`)?.textContent ?? '';

describe('4655 Üretim emri işleri ekranı', () => {
  it('T8: emir satırı (aşama, firma, hazır/adet, hurda toplamı, malzeme); açılınca adımlar hazır, hurda, firma ve siparişsiz fasonla', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI, FASONLU])), ...detay(FASONLU) });
    ac('/stok/uretim-emri-isleri');
    const ana = (await within(await screen.findByRole('table', { name: 'Üretim emri işleri' })).findByText('ORN-UE-101')).closest('tr')!;
    expect(hucre(ana, 'durum')).toBe('Malzeme bekliyor');
    expect(hucre(ana, 'yer')).toBe('ORN Müşteri');
    expect(hucre(ana, 'hazir')).toBe('— / 10');
    expect(hucre(ana, 'hurda')).toBe('2');
    expect(hucre(ana, 'malzeme')).toBe('ORN çubuk · Malzeme bekliyor');
    expect(hucre(ana, 'verilen')).toBe('0 / 12,5 kg');
    expect(hucre(ana, 'siparis')).toBe('ORN-SA-7 · Sipariş verildi · 2099-02-01');
    expect(hucre(ana, 'konum')).toBe('ORN-IST-2 3');
    const fason = within(tablo()).getByText('ORN-UE-102').closest('tr')!;
    fireEvent.click(within(fason).getByRole('button', { name: /^Aç: / }));
    expect((await adimKutusu('OP 10 · ORN adım 10')).textContent).toContain('ORN-IST-1 · Hazır 10 / 10');
    expect((await adimKutusu('OP 20 · ORN adım 20')).textContent).toContain('Fason · ORN Kaplama · Hazır 4 / 10 · Hurda 1 · Sipariş yok');
  });
  it('5768: isteğin yolu ve kimde olduğu yazar; okuyanın takibinde olmayan istekte numarası ve durumu; isteği olmayan kişide takip okunmaz', async () => {
    const istekli = (emirId: number, no: string) => satir({ emirId, malzeme: { ...MALZEMELI.malzeme!, istek: { id: emirId, no, durum: 'Açık' } } });
    const liste = { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([istekli(101, 'MI-1'), istekli(102, 'MI-2')])) };
    const takip = { 'GET /stok/teslim-kutusu/takip': () => json(200, { satirlar: [{ ...ornekTakip({ no: 'MI-1', bekleyen: '0', parcalar: [ornekParca()] }), istasyonuma: false }], sinirda: false }) };
    const istek = (no: string) => within(tablo()).getByText(no).closest('tr')!.querySelector<HTMLElement>('td[data-sutun="istek"]')!;
    sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] }, { ...liste, ...takip });
    ac('/stok/uretim-emri-isleri');
    await waitFor(() => expect(within(istek('ORN-UE-101')).getByRole('list', { name: 'Nerede' })).toBeTruthy());
    expect(istek('ORN-UE-101').textContent).toContain('ORN Depocu');
    expect(istek('ORN-UE-102').textContent).toBe('MI-2 · Açık');
    cleanup();
    const istekler = sunucuKur(DEPOCU, { ...liste, ...takip });
    ac('/stok/uretim-emri-isleri');
    await screen.findByRole('table', { name: 'Üretim emri işleri' });
    expect(istek('ORN-UE-101').textContent).toBe('MI-1 · Açık');
    expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/takip')).toBe(false);
  });
  it('5695: açılan satırda şimdi yapılamayan fason düğmesi soluk durur, neden düğmenin adıyla yazar', async () => {
    const IPTAL = 'Emir iptal, parça gönderilmedi; siparişi satın alma kapatır.';
    const s = satir({ emirId: 105, operasyonlar: [
      op({ opNo: 10, fason: true, isler: [isSatiri({ anahtar: 'fason:100', tur: 'fason', birak: 'fason:100', eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }], pasifEylemler: [{ anahtar: 'kabul-et', neden: 'Önce gönderilir.' }] })] }),
      op({ opNo: 20, fason: true, isler: [isSatiri({ anahtar: 'siparis:9401', tur: 'fason', eylemler: [], pasifEylemler: [{ anahtar: 'fasona-gonder', neden: IPTAL }, { anahtar: 'kabul-et', neden: IPTAL }] })] }),
    ] });
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([s])), ...detay(s) });
    ac('/stok/uretim-emri-isleri');
    fireEvent.click(within((await within(await screen.findByRole('table', { name: 'Üretim emri işleri' })).findByText('ORN-UE-105')).closest('tr')!).getByRole('button', { name: /^Aç: / }));
    const adim = async (ad: string) => { const k = (await adimKutusu(ad)); return [...within(k).getAllByRole<HTMLButtonElement>('button', { name: /^(Gönder|Kabul et)$/ }).map((d) => `${d.textContent ?? ''}${d.disabled ? ' soluk' : ''}`), k.querySelector('.tc-stok-emir-neden')?.textContent]; };
    expect(await adim('OP 10 · ORN adım 10')).toEqual(['Gönder', 'Kabul et soluk', 'Kabul et: önce gönderilir.']);
    expect(await adim('OP 20 · ORN adım 20')).toEqual(['Gönder soluk', 'Kabul et soluk', IPTAL]);
  });
  it('4746: açılan satırda malzeme malzeme istenir; yalnız tablodaki sıradaki iş birincil, yapılamayan iş nedeniyle kapalı', async () => {
    const m = { malzemeId: 3, ad: 'ORN çubuk', birim: 'kg', ihtiyac: '12.5', verilen: '2', rezerve: '4', durum: 'Rezerve var', ton: 'bilgi', istek: null, eylem: 'malzeme-hazirla', neden: null } as const;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI])),
      ...detay(MALZEMELI, {
        adimlar: [
          { isEmriId: 100, isler: [], yapilamayan: [], malzemeler: [m, { ...m, malzemeId: 4, ad: 'ORN pim', rezerve: '0', durum: 'Malzeme bekliyor' }] },
          { isEmriId: 200, isler: [], yapilamayan: [{ eylem: 'parca-hazirla', neden: 'OP 10 henüz parça bitirmedi.' }],
            malzemeler: [{ ...m, malzemeId: 5, ad: 'ORN burç', eylem: null, neden: 'Depoda yok. Sipariş ORN-SA-7 bekleniyor.' }, { ...m, malzemeId: 6, ad: 'ORN conta', eylem: 'teslim-et', istek: { id: 61, no: 'ORN-MI-61' }, durum: 'Hazırlanıyor' }] },
        ],
        sevk: { durum: 'Bekliyor', ton: 'pasif', isler: [], yapilamayan: [{ eylem: 'sevk-et', neden: 'Biten ürün yok.' }] },
      }),
      'POST /stok/uretim-emirleri/101/malzeme-hazirla': () => json(200, { istekler: [{ id: 41, no: 'ORN-MI-41', malzemeId: 4 }] }),
    });
    ac('/stok/uretim-emri-isleri');
    fireEvent.click(within((await screen.findByText('ORN-UE-101')).closest('tr')!).getByRole('button', { name: /^Aç: / }));
    const op10 = await adimKutusu('OP 10 · ORN adım 10');
    expect(op10.textContent).toContain('Verilen 2 / 12,5 kg · rezerve 4 kg · Rezerve var');
    const cubuk = within(op10).getByRole('button', { name: 'Malzeme hazırla: ORN çubuk' });
    const pim = within(op10).getByRole('button', { name: 'Malzeme hazırla: ORN pim' });
    expect([cubuk, pim].map((b) => b.className.includes('tc-dugme-birincil'))).toEqual([true, false]);
    const op20 = await adimKutusu('OP 20 · ORN adım 20');
    expect(op20.textContent).toContain('Depoda yok. Sipariş ORN-SA-7 bekleniyor.');
    expect(op20.textContent).toContain('OP 10 henüz parça bitirmedi.');
    expect(within(op20).getAllByRole('button').map((b) => [b.textContent, (b as HTMLButtonElement).disabled])).toEqual([['Malzeme hazırla', true], ['Malzeme teslim et', false], ['Malzeme hazırla', true]]);
    expect(within(op20).getByRole('button', { name: 'Malzeme teslim et: ORN conta' }).className).not.toContain('tc-dugme-birincil');
    const sevk = screen.getByText('Biten ürün yok.').closest('li')!;
    expect((within(sevk).getByRole('button') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(pim);
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/uretim-emirleri/101/malzeme-hazirla')?.govde).toMatchObject({ opNo: 10, malzemeId: 4 }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'GET' && i.yol === '/stok/malzeme-istekleri/41')).toBe(true));
  });
  it('4746: malzeme nerede ve siparişler: yer, miktar, yolda, kalite; miktar, giden/gelen, kalan, termin; bilinmeyen boş; okunamayan kaynak yazar', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([FASONLU])), ...detay(FASONLU, {
      malzemeler: [
        { anahtar: 'emir:1', ad: 'ORN Flanş', hal: 'OP 10 bitti', yer: 'ORN Kaplama', lotNo: 'ORN-L1', miktar: '6', birim: 'adet', kalite: 'serbest', yolda: '2', verildi: true },
        { anahtar: 'depo:2', ad: 'ORN çubuk', hal: 'Hammadde', yer: 'ORN-A-1', lotNo: null, miktar: '7.5', birim: 'kg', kalite: 'karar_bekliyor', yolda: null, verildi: false },
      ],
      siparisler: [
        { anahtar: 'satis:1', tur: 'satis', no: 'ORN-SS-1', firma: 'ORN Müşteri', kalem: 'ORN Flanş', birim: 'adet', miktar: '10', gelen: '4', kalan: '6', termin: '2099-03-04', durum: 'Kısmi gitti', ton: 'uyari' },
        { anahtar: 'alim:2', tur: 'fason', no: null, firma: 'ORN Kaplama', kalem: 'OP 20 · Kaplama', birim: 'adet', miktar: '10', gelen: null, kalan: null, termin: null, durum: 'Bekleniyor', ton: 'bilgi' },
      ],
      okunamayanlar: ['konum'],
    }) });
    ac('/stok/uretim-emri-isleri');
    fireEvent.click(within((await screen.findByText('ORN-UE-102')).closest('tr')!).getByRole('button', { name: /^Aç: / }));
    const satirlar = (ad: string) => within(screen.getByRole('table', { name: ad })).getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('td')].map((h) => h.textContent));
    await screen.findByRole('table', { name: 'ORN-UE-102 siparişleri' });
    expect(satirlar('ORN-UE-102 malzemesinin yeri')).toEqual([
      ['ORN FlanşOP 10 bitti · ORN-L1', 'ORN Kaplama', '6 adet (2 yolda)', 'Serbest'], ['ORN çubukHammadde · emre verilmedi', 'ORN-A-1', '7,5 kg', 'Karantina'],
    ]);
    expect(satirlar('ORN-UE-102 siparişleri')).toEqual([
      ['ORN-SS-1Müşteri siparişi · ORN Müşteri · ORN Flanş', '10 adet · giden 4 · kalan 6', '04.03.2099', 'Kısmi gitti'],
      ['Nosu yokFason · ORN Kaplama · OP 20 · Kaplama', '10 adet · gelen — · kalan —', '—', 'Bekleniyor'],
    ]);
    expect(screen.getByRole('alert').textContent).toBe('Okunamadı: malzemenin yeri.');
  });
  it('T8: çip sayıları ve süzme; arama firma ile bulur; boş liste metni', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI, FASONLU])) });
    ac('/stok/uretim-emri-isleri');
    await screen.findByText('ORN-UE-101');
    const cipler = screen.getByRole('group', { name: 'Üretim emri işleri süzgeci' });
    expect(within(cipler).getAllByRole('button').map((b) => b.textContent)).toEqual(['Hepsi (2)', 'Malzeme bekleyen (1)', 'Fason (1)', 'Sevk bekleyen (0)']);
    fireEvent.click(within(cipler).getByRole('button', { name: 'Fason (1)' }));
    await waitFor(() => expect(within(tablo()).queryByText('ORN-UE-101')).toBeNull());
    expect(within(tablo()).getByText('ORN-UE-102')).toBeTruthy();
    fireEvent.click(within(cipler).getByRole('button', { name: 'Sevk bekleyen (0)' }));
    expect(await screen.findByText('Aramaya ya da süzgece uyan emir yok.')).toBeTruthy();
    fireEvent.click(within(cipler).getByRole('button', { name: 'Hepsi (2)' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ORN Müşteri' } });
    await waitFor(() => expect(within(tablo()).queryByText('ORN-UE-102')).toBeNull());
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([])) });
    ac('/stok/uretim-emri-isleri');
    expect(await screen.findByText('Açık üretim emri yok.')).toBeTruthy();
  });
  it('T5: Malzeme hazırla komutu kimlikle gider, açılan isteğin teslim penceresi gelir; okuyucuda düğme yok', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI])),
      'POST /stok/uretim-emirleri/101/malzeme-hazirla': () => json(200, { istekler: [{ id: 41, no: 'ORN-MI-41', malzemeId: 3 }] }),
    });
    ac('/stok/uretim-emri-isleri');
    const ana = (await screen.findByText('ORN-UE-101')).closest('tr')!;
    fireEvent.click(within(ana).getByRole('button', { name: 'Malzeme hazırla' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/uretim-emirleri/101/malzeme-hazirla')).toBe(true));
    expect((istekler.find((i) => i.yol === '/stok/uretim-emirleri/101/malzeme-hazirla')!.govde as { kaynakKimligi: string }).kaynakKimligi.length).toBeGreaterThan(8);
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'GET' && i.yol === '/stok/malzeme-istekleri/41')).toBe(true));
    cleanup();
    sunucuKur(OKUYUCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI])) });
    ac('/stok/uretim-emri-isleri');
    const satir = (await screen.findByText('ORN-UE-101')).closest('tr')!;
    expect(within(satir).queryByRole('button', { name: 'Malzeme hazırla' })).toBeNull();
  });
  it('V6: okunamayan kaynak uyarısı, emirler yine listelenir', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([FASONLU], ['sevk', 'konum'])) });
    ac('/stok/uretim-emri-isleri');
    expect((await screen.findByRole('alert')).textContent).toBe('Okunamadı: sevk, adetlerin yeri. Emirler aşağıda.');
    expect(screen.getByText('ORN-UE-102')).toBeTruthy();
  });
  it('D2: fason ve ürün sevki eylemleri: emir satırında yalnız sıradaki iş, açılınca her adımın işi, birincil yalnız sıradaki; Gönder adet penceresini açar', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([GIDECEK, SEVKLI])), ...detay(GIDECEK) });
    ac('/stok/uretim-emri-isleri');
    const ana = (await within(await screen.findByRole('table', { name: 'Üretim emri işleri' })).findByText('ORN-UE-103')).closest('tr')!;
    // Sıradaki iş OP sırasıyla ilk adım işi: OP 20'nin Gönder'i yazılı düğme; OP 30'un Kabul et'i yalnız açılan ayrıntıda.
    expect(within(ana).getAllByRole('button').map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Gönder']));
    expect(within(ana).queryByRole('button', { name: 'Kabul et' })).toBeNull();
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    const [op20, op30] = [await adimKutusu('OP 20 · ORN adım 20'), await adimKutusu('OP 30 · ORN adım 30')];
    expect(within(op20).getByRole('button', { name: 'Gönder' }).className).toContain('tc-dugme-birincil');
    expect(within(op30).getByRole('button', { name: 'Kabul et' }).className).not.toContain('tc-dugme-birincil');
    // Ürün sevki emir satırında (Sevk et).
    const sevkli = within(tablo()).getByText('ORN-UE-104').closest('tr')!;
    expect(within(sevkli).getByRole('button', { name: 'Sevk et' })).toBeTruthy();
    // Sevk et düğmesi olan emir Sevk bekleyen çipinde sayılır (D2 Arayüz).
    expect(screen.getByRole('button', { name: 'Sevk bekleyen (1)' })).toBeTruthy();
    fireEvent.click(within(ana).getByRole('button', { name: 'Gönder' }));
    expect((within(await screen.findByRole('dialog', { name: 'Fasona gönder' })).getByRole('textbox', { name: /Gidecek adet/ }) as HTMLInputElement).value).toBe('4');
    // Ürün sevki Depo sevk listesinden çıkar.
    fireEvent.click(within(sevkli).getByRole('button', { name: 'Sevk et' }));
    expect(await screen.findByRole('dialog', { name: 'Depo sevk' })).toBeTruthy();
  });
  it('D2: Kabul et mal kabul penceresini sipariş satırıyla açar; okunamayan Depo işleri uyarısı', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([GIDECEK], ['depo'])), ...detay(GIDECEK) });
    ac('/stok/uretim-emri-isleri');
    expect((await screen.findByRole('alert')).textContent).toBe('Okunamadı: fason ve sevk işleri. Emirler aşağıda.');
    const ana = (await screen.findByText('ORN-UE-103')).closest('tr')!;
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    fireEvent.click(within(await adimKutusu('OP 30 · ORN adım 30')).getByRole('button', { name: 'Kabul et' }));
    expect(await screen.findByRole('dialog', { name: 'Mal kabul' })).toBeTruthy();
  });
  it('4699: Gönder emir satırında sıradaki iş; firma ve sipariş nosu satırda; taşıma seçilir, firma alırsa yazılan adet aynı hamlede çıkar', async () => {
    const GIDER = satir({ emirId: 106, asama: { tur: 'fason', metin: 'Fason: Gidecek 5', ton: 'bilgi' },
      operasyonlar: [op({ opNo: 10, durum: 'Çalışıyor' }), op({ opNo: 20, fason: true, yer: 'ORN Kaplama', durum: 'Gidecek', durumMetni: 'Gidecek 5', ton: 'bilgi',
        siparisler: [{ no: 'ORN-SA-1', firma: 'ORN Kaplama', miktar: '6', birim: 'adet' }, { no: 'ORN-SA-2', firma: 'ORN Isıl', miktar: '4', birim: null }],
        isler: [isSatiri({ anahtar: 'fason:1062', tur: 'fason', malzeme: 'ORN Flanş', miktar: '5', birim: 'adet', birak: 'fason:1062', eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }],
          emir: { id: 106, no: 'ORN-UE-106', urun: null, opNo: 20 } })] }), op({ opNo: 30, fason: true, durum: 'Bekliyor' })] });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap([GIDER])), ...detay(GIDER),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim()), 'POST /stok/depo-gonderim': () => json(200, { kalemId: 77, hareketIdler: [] }),
    });
    ac('/stok/uretim-emri-isleri');
    const ana = (await screen.findByText('ORN-UE-106')).closest('tr')!;
    expect(ana.querySelector('td[data-sutun="ad"] small')?.textContent, 'satır kapalıyken firma ve sipariş').toBe('ORN Kaplama · ORN-SA-1, ORN-SA-2');
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    expect((await adimKutusu('OP 20 · ORN adım 20')).textContent).toContain('Gidecek 5');
    expect((await adimKutusu('OP 30 · ORN adım 30')).textContent).toContain('Sipariş yok');
    fireEvent.click(within(ana).getByRole('button', { name: 'Gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Fasona gönder' });
    expect(p.textContent).toContain('ORN-UE-106-20');
    fireEvent.click(await within(p).findByRole('radio', { name: 'Firma alır' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ birak: 'fason:1062', gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 5 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('D4: Sevk et: hazır ürün kalemi; gönderince pencere kapanır, son çıkış listesi açılmaz', async () => {
    const BIRAKILACAK = satir({ emirId: 107, urun: 'ORN Flanş', isler: [isSatiri({
      anahtar: 'urun-sevki:71', tur: 'sevk', no: 'ORN-UE-107', malzeme: 'ORN Flanş', nereden: 'ORN-IST-2 10', birak: 'kalem:71', eylemler: [{ anahtar: 'sevkiyata-birak', kayitId: null }],
    })] });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap([BIRAKILACAK])),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim()), 'POST /stok/depo-gonderim': () => json(200, { kalemId: 71, hareketIdler: [] }),
    });
    ac('/stok/uretim-emri-isleri');
    const ana = (await screen.findByText('ORN-UE-107')).closest('tr')!;
    fireEvent.click(within(ana).getByRole('button', { name: 'Sevk et' }));
    const p = await screen.findByRole('dialog', { name: 'Sevk et' });
    expect(p.textContent).toContain('ORN Flanş');
    fireEvent.click(await within(p).findByRole('radio', { name: 'Firma alır' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Sevk et' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sevk et' })).toBeNull());
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toMatchObject({ birak: 'kalem:71', tasima: 'firma', eylem: 'gonder' });
    expect(screen.queryByRole('dialog', { name: 'Depo sevk' })).toBeNull();
  });
});

describe('4711 Hazırlık listesinden gelen emir (?emir=)', () => {
  const kur = (kisi: typeof DEPOCU, emir: number, l = [MALZEMELI, FASONLU]) => {
    const istekler = sunucuKur(kisi, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap(l)),
      'POST /stok/uretim-emirleri/101/malzeme-hazirla': () => json(200, { istekler: [{ id: 77, no: 'ORN-MI-77', malzemeId: 901 }] }),
    });
    ac(`/stok/uretim-emri-isleri?emir=${String(emir)}`);
    return istekler;
  };

  it('yalnız o emir gelir, açılış yazmaz; hazırlama düğmesi satırdadır; Bütün emirleri göster listeye döner', async () => {
    const istekler = kur(DEPOCU, 101);
    expect(await screen.findByText('Yalnız ORN-UE-101 gösteriliyor.')).toBeTruthy();
    expect(within(tablo()).queryByText('ORN-UE-102')).toBeNull();
    expect(within(tablo()).getByRole('button', { name: 'Malzeme hazırla' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Depodan iste' })).toBeNull();
    expect(istekler.filter((i) => i.yontem !== 'GET')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Bütün emirleri göster' }));
    expect(await within(tablo()).findByText('ORN-UE-102')).toBeTruthy();
    expect(screen.queryByText('Yalnız ORN-UE-101 gösteriliyor.')).toBeNull();
  });

  it('hazırlama penceresi açılıp kapanınca liste o emirde kalır', async () => {
    kur(DEPOCU, 101);
    fireEvent.click(await screen.findByRole('button', { name: 'Malzeme hazırla' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' })[0]!);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.getByText('Yalnız ORN-UE-101 gösteriliyor.')).toBeTruthy();
  });

  it('depoya giremeyen kişi malzeme bekleyen emirde Okut panelinden ister; malzemesi verilmiş emirde düğme yok', async () => {
    kur({ ...OKUYUCU, islemler: ['sayfa.stok', 'stok.istek'] }, 101);
    fireEvent.click(await screen.findByRole('button', { name: 'Depodan iste' }));
    expect(bekleyenPanelIstegi()).toEqual({ sekme: 'iste' });
    cleanup();
    kur({ ...OKUYUCU, islemler: ['sayfa.stok', 'stok.istek'] }, 102);
    expect(await screen.findByText('Yalnız ORN-UE-102 gösteriliyor.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Depodan iste' })).toBeNull();
  });

  it('kapanmış emir söylenir, başka emrin satırı gösterilmez', async () => {
    kur(DEPOCU, 999);
    expect(await screen.findByText('Emir açık değil ya da listede yok.')).toBeTruthy();
    expect(screen.queryByText('ORN-UE-101')).toBeNull();
  });
});
