import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { EmirYoluSatiri, IsSatiri, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { useIslem } from './ortak.tsx';
import { bekleyenPanelIstegi } from './panel-olayi.ts';
import { useSevkiyataBirak } from './SevkiyataBirak.tsx';
import { DEPOCU, OKUYUCU, ac, acEkran, json, sunucuKur } from './test-ortak.tsx';

// 4655 T8: Üretim emri işleri ekranı (sürüm 3 a): emir satırı + operasyon alt satırları, çipler, arama, eylem. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const op = (x: Partial<EmirYoluSatiri['operasyonlar'][number]> & { opNo: number }): EmirYoluSatiri['operasyonlar'][number] => ({
  isEmriId: x.opNo * 10, ad: `ORN adım ${x.opNo}`, fason: false, yer: 'ORN-IST-1', durum: 'Bekliyor', ton: 'pasif', hazir: null, hurda: null, konumlar: [], malzeme: null, isler: [], siparisler: x.fason ? [] : null, durumMetni: x.durum ?? 'Bekliyor', ...x,
});
const satir = (x: Partial<EmirYoluSatiri> & { emirId: number }): EmirYoluSatiri => ({
  emirNo: `ORN-UE-${x.emirId}`, urun: 'ORN Flanş', firma: null, adet: 10, uretilen: null,
  asama: { tur: 'uretim', metin: 'Üretimde', ton: 'bilgi' }, siradaki: null, konumlar: [], malzeme: null, sevk: null, operasyonlar: [], isler: [], birak: null, ...x,
});
const MALZEMELI = satir({
  emirId: 101, firma: 'ORN Müşteri', asama: { tur: 'malzeme', metin: 'Malzeme: Malzeme bekliyor', ton: 'bilgi' }, siradaki: { anahtar: 'malzeme-hazirla', kayitId: 101 },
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
const tablo = () => screen.getByRole('table', { name: 'Üretim emri işleri' });
const hucre = (tr: Element, ad: string) => tr.querySelector(`td[data-sutun="${ad}"]`)?.textContent ?? '';

describe('4655 Üretim emri işleri ekranı', () => {
  it('T8: emir satırı (aşama, firma, hazır/adet, hurda toplamı, malzeme), açınca operasyon satırları; OP satırında düğme yok', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([MALZEMELI, FASONLU])) });
    ac('/stok/uretim-emri-isleri');
    const ana = (await within(await screen.findByRole('table', { name: 'Üretim emri işleri' })).findByText('ORN-UE-101')).closest('tr')!;
    expect(hucre(ana, 'durum')).toBe('Malzeme: Malzeme bekliyor');
    expect(hucre(ana, 'yer')).toBe('ORN Müşteri');
    expect(hucre(ana, 'hazir')).toBe('— / 10');
    expect(hucre(ana, 'hurda')).toBe('2');
    expect(hucre(ana, 'malzeme')).toBe('ORN çubuk · Malzeme bekliyor');
    expect(hucre(ana, 'verilen')).toBe('0 / 12,5 kg');
    expect(hucre(ana, 'siparis')).toBe('ORN-SA-7 · Sipariş verildi · 2099-02-01');
    expect(hucre(ana, 'konum')).toBe('ORN-IST-2 3');
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    const op20 = (await within(tablo()).findByText('OP 20 · ORN adım 20')).closest('tr')!;
    expect(hucre(op20, 'hazir')).toBe('3 / 10');
    expect(hucre(op20, 'konum')).toBe('ORN-IST-2 3');
    expect(within(op20).queryByRole('button', { name: 'Malzeme hazırla' })).toBeNull();
    // Malzeme bilgisi yalnız ilk HM adımının satırında (tekrar yok).
    const op10 = within(tablo()).getByText('OP 10 · ORN adım 10').closest('tr')!;
    expect(hucre(op10, 'verilen')).toBe('0 / 12,5 kg');
    expect(hucre(op20, 'verilen')).toBe('');
    const fason = within(tablo()).getByText('ORN-UE-102').closest('tr')!;
    fireEvent.click(within(fason).getByRole('button', { name: /^Aç: / }));
    expect(hucre((await within(tablo()).findAllByText('OP 20 · ORN adım 20'))[1]!.closest('tr')!, 'yer')).toBe('Fason · ORN Kaplama');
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
  it('D2: fason ve ürün sevki eylemleri: emir satırında sıradaki iş, OP satırında kendi işi, tekrar yok; Gönder Depo sevk penceresini açar', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([GIDECEK, SEVKLI])) });
    ac('/stok/uretim-emri-isleri');
    const ana = (await within(await screen.findByRole('table', { name: 'Üretim emri işleri' })).findByText('ORN-UE-103')).closest('tr')!;
    // Sıradaki iş OP sırasıyla ilk adım işi: OP 20'nin Gönder'i yazılı düğme; OP 30'un Kabul et'i yalnız kendi satırında.
    expect(within(ana).getAllByRole('button').map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Gönder']));
    expect(within(ana).queryByRole('button', { name: 'Kabul et' })).toBeNull();
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    const op20 = (await within(tablo()).findByText('OP 20 · ORN adım 20')).closest('tr')!;
    const op30 = within(tablo()).getByText('OP 30 · ORN adım 30').closest('tr')!;
    expect(within(op20).queryByRole('button', { name: 'Gönder' })).toBeNull();
    expect(within(op30).getByRole('button', { name: 'Kabul et' })).toBeTruthy();
    // Ürün sevki emir satırında (Sevk et).
    const sevkli = within(tablo()).getByText('ORN-UE-104').closest('tr')!;
    expect(within(sevkli).getByRole('button', { name: 'Sevk et' })).toBeTruthy();
    // Sevk et düğmesi olan emir Sevk bekleyen çipinde sayılır (D2 Arayüz).
    expect(screen.getByRole('button', { name: 'Sevk bekleyen (1)' })).toBeTruthy();
    fireEvent.click(within(ana).getByRole('button', { name: 'Gönder' }));
    expect(await screen.findByRole('dialog', { name: 'Depo sevk' })).toBeTruthy();
  });
  it('D2: Kabul et mal kabul penceresini sipariş satırıyla açar; okunamayan Depo işleri uyarısı', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/uretim-emri-isleri': () => json(200, cevap([GIDECEK], ['depo'])) });
    ac('/stok/uretim-emri-isleri');
    expect((await screen.findByRole('alert')).textContent).toBe('Okunamadı: fason ve sevk işleri. Emirler aşağıda.');
    const ana = (await screen.findByText('ORN-UE-103')).closest('tr')!;
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    const op30 = (await within(tablo()).findByText('OP 30 · ORN adım 30')).closest('tr')!;
    fireEvent.click(within(op30).getByRole('button', { name: 'Kabul et' }));
    expect(await screen.findByRole('dialog', { name: 'Mal kabul' })).toBeTruthy();
  });
  it('4699: Fasona gönder emir satırında sıradaki iş; adet, sipariş ve firma OP satırında; taşıma seçilir, firma alırsa son çıkış listesi açılır', async () => {
    const GIDER = satir({ emirId: 106, asama: { tur: 'fason', metin: 'Fason: Gidecek 5', ton: 'bilgi' },
      operasyonlar: [op({ opNo: 10, durum: 'Çalışıyor' }), op({ opNo: 20, fason: true, yer: 'ORN Kaplama', durum: 'Gidecek', durumMetni: 'Gidecek 5', ton: 'bilgi',
        siparisler: [{ no: 'ORN-SA-1', firma: 'ORN Kaplama', miktar: '6', birim: 'adet' }, { no: 'ORN-SA-2', firma: 'ORN Isıl', miktar: '4', birim: null }],
        isler: [isSatiri({ anahtar: 'fason:1062', tur: 'fason', malzeme: 'ORN Flanş', miktar: '5', birim: 'adet', birak: 'fason:1062', eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }],
          emir: { id: 106, no: 'ORN-UE-106', urun: null, opNo: 20 } })] }), op({ opNo: 30, fason: true, durum: 'Bekliyor' })] });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap([GIDER])),
      'GET /stok/depo-sevk': () => json(200, { satirlar: [] }),
      'POST /sevkiyat/tum-isler/serbest-birak': () => json(200, { kalemIdleri: [77] }),
    });
    ac('/stok/uretim-emri-isleri');
    const ana = (await screen.findByText('ORN-UE-106')).closest('tr')!;
    expect(ana.querySelector('td[data-sutun="ad"] small')?.textContent, 'OP satırı kapalıyken firma ve sipariş').toBe('ORN Kaplama · ORN-SA-1, ORN-SA-2');
    fireEvent.click(within(ana).getByRole('button', { name: /^Aç: / }));
    const op20 = (await within(tablo()).findByText('OP 20 · ORN adım 20')).closest('tr')!;
    expect(op20.querySelector('td[data-sutun="durum"]')?.textContent).toBe('Gidecek 5');
    expect(op20.querySelector('td[data-sutun="siparis"]')?.textContent).toBe('ORN-SA-1 · ORN Kaplama · 6 adet; ORN-SA-2 · ORN Isıl · 4 adet');
    expect(within(tablo()).getByText('OP 30 · ORN adım 30').closest('tr')!.querySelector('td[data-sutun="siparis"]')?.textContent).toBe('Sipariş yok');
    fireEvent.click(within(ana).getByRole('button', { name: 'Fasona gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Fasona gönder' });
    expect(p.textContent).toContain('ORN-UE-106-20 · ORN Flanş · 5 adet · ORN Kaplama');
    // Taşımanın varsayılanı yok: iki seçenek eşit ağırlıkta (Arayüz D4).
    const secenekler = ['Biz götürürüz', 'Firma alır'].map((ad) => within(p).getByRole('button', { name: ad }).className);
    expect(secenekler[0]).toBe(secenekler[1]);
    expect(secenekler[0]).not.toContain('tc-dugme-birincil');
    fireEvent.click(within(p).getByRole('button', { name: 'Firma alır' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/sevkiyat/tum-isler/serbest-birak')).toBe(true));
    expect(istekler.find((i) => i.yol === '/sevkiyat/tum-isler/serbest-birak')!.govde).toEqual({ anahtarlar: ['fason:1062'], tasima: 'firma' });
    expect(await screen.findByRole('dialog', { name: 'Depo sevk' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Fasona gönder' })).toBeNull();
  });
  it('4699: bırakınca son çıkış listesi yalnız fasonu firma alırsa ve çıkış yetkisi varsa açılır', async () => {
    const cikissiz = { ...DEPOCU, islemler: DEPOCU.islemler.filter((i) => i !== 'stok.cikis') };
    for (const [kisi, fason, dugme, acilir] of [
      [DEPOCU, true, 'Firma alır', 1], [DEPOCU, true, 'Biz götürürüz', 0], [DEPOCU, false, 'Firma alır', 0], [cikissiz, true, 'Firma alır', 0],
    ] as const) {
      sunucuKur(kisi, { 'POST /sevkiyat/tum-isler/serbest-birak': () => json(200, { kalemIdleri: [78] }) });
      const firmaAlinca = vi.fn();
      const Ekran = () => {
        const s = useSevkiyataBirak(firmaAlinca);
        // Oturum okunmadan yetki yoktur; düğme okununca çizilir.
        return <>{useIslem('sayfa.stok') && <button onClick={() => s.ac({ anahtar: 'fason:1082', baslik: 'ORN', fason })}>Aç</button>}{s.pencere}</>;
      };
      acEkran(<Ekran />);
      fireEvent.click(await screen.findByRole('button', { name: 'Aç' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: dugme }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(firmaAlinca, `${dugme} ${String(fason)} ${String(kisi === DEPOCU)}`).toHaveBeenCalledTimes(acilir);
      cleanup();
    }
  });
  it('D4: Sevkiyata bırak: hazır ürün kalemi; bırakınca pencere kapanır, son çıkış listesi açılmaz', async () => {
    const BIRAKILACAK = satir({ emirId: 107, urun: 'ORN Flanş', birak: 'kalem:71' });
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/uretim-emri-isleri': () => json(200, cevap([BIRAKILACAK])),
      'POST /sevkiyat/tum-isler/serbest-birak': () => json(200, { kalemIdleri: [71] }),
    });
    ac('/stok/uretim-emri-isleri');
    const ana = (await screen.findByText('ORN-UE-107')).closest('tr')!;
    fireEvent.click(within(ana).getByRole('button', { name: 'Sevkiyata bırak' }));
    const p = await screen.findByRole('dialog', { name: 'Sevkiyata bırak' });
    expect(p.textContent).toContain('ORN-UE-107 · ORN Flanş');
    fireEvent.click(within(p).getByRole('button', { name: 'Firma alır' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Sevkiyata bırak' })).toBeNull());
    expect(istekler.find((i) => i.yol === '/sevkiyat/tum-isler/serbest-birak')!.govde).toEqual({ anahtarlar: ['kalem:71'], tasima: 'firma' });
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
