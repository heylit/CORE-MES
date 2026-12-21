import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatiri, IsKutusuCevabi, MalzemeIstegi } from '#paylasilan/sozlesme/stok.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EYLEM, inceleHedefi } from './Isler.tsx';
import { islerCevabi, isSatiri } from './isler-ornek.ts';
import { DEPOCU, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const KABUL = isSatiri({ anahtar: 'siparis:7', tur: 'mal_kabul', no: 'SA-000007', ozet: 'ORN sac kabul', eylemler: [{ anahtar: 'kabul-et', kayitId: 7 }] });
const ISTEK = isSatiri({ anahtar: 'istek:5', tur: 'istek', no: 'MI-000005', ozet: 'ORN mil isteği', eylemler: [{ anahtar: 'teslim-et', kayitId: 5 }, { anahtar: 'incele', kayitId: 5 }] });
const tablo = () => screen.getByRole('table', { name: 'Bekleyen depo işleri' });

describe('Depo işleri tablosu (4470 D3, T9)', () => {
  it('4638 D1, 4643: emirli işte Üretim emri sütunu no, İş emri sütunu no-OP, ipucunda ürün; emirsiz işte boş; fason satırında sevk eylemi Gönder', async () => {
    const EMIRLI = { ...KABUL, emir: { id: 9, no: 'ORN-UE-9', urun: 'ORN Flanş', opNo: null } };
    const FASON = isSatiri({ anahtar: 'fason:77', tur: 'fason', no: 'SA-000108', ozet: 'ORN kaplama gidecek', eylemler: [{ anahtar: 'sevk-et', kayitId: 55 }],
      emir: { id: 9, no: 'ORN-UE-9', urun: 'ORN Flanş', opNo: 30 } });
    const BOS = isSatiri({ anahtar: 'siparis:8', tur: 'mal_kabul', no: 'SA-000008', ozet: 'ORN eldiven', eylemler: [] });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([EMIRLI, FASON, BOS])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const basliklar = within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    // 4643 Arayüz: emir sütunları Malzeme/Kalite/Ölçü/Miktar'dan sonra; 768'de İş ve Durum, 1280'de malzeme bilgisi ilk ekranda.
    expect(basliklar.slice(0, 3)).toEqual(['No', 'İş', 'Durum']);
    expect(basliklar.indexOf('Üretim emri')).toBeGreaterThan(basliklar.indexOf('Malzeme'));
    expect(basliklar[basliklar.indexOf('Üretim emri') + 1]).toBe('İş emri');
    const sutun = (no: string, ad: string) => within(tablo()).getByText(no).closest('tr')!.querySelector(`td[data-sutun="${ad}"]`)!;
    const hucre = (no: string) => sutun(no, 'emir');
    expect(hucre('SA-000007').textContent).toBe('ORN-UE-9');
    expect(hucre('SA-000007').querySelector('[title]')?.getAttribute('title')).toBe('ORN Flanş');
    expect(hucre('SA-000108').textContent).toBe('ORN-UE-9');
    expect(sutun('SA-000108', 'isEmri').textContent).toBe('ORN-UE-9-30');
    expect(sutun('SA-000007', 'isEmri').textContent).toContain('—');
    expect(hucre('SA-000008').textContent).not.toContain('ORN-UE');
    const fason = within(tablo()).getByText('SA-000108').closest('tr')!;
    expect(within(fason).getByRole('button', { name: 'Gönder' })).toBeTruthy();
  });
  it('4638 D3: emir satırı Malzeme hazırla ile; emrin işleri açılınca altında (emir hücresinde yalnız OP); Malzeme hazırla komutu kimlikle gider', async () => {
    const E = { id: 9, no: 'ORN-UE-9', urun: 'ORN Flanş', opNo: 10 };
    const EMIR = isSatiri({ anahtar: 'emir:9', tur: 'uretim', no: 'ORN-UE-9', ozet: 'İlk HM adımı OP 10', malzeme: 'ORN çubuk', miktar: '10', birim: 'kg',
      durum: 'Malzeme bekliyor', eylemler: [{ anahtar: 'malzeme-hazirla', kayitId: 9 }], emir: E, ust: null });
    const ALT = { ...ISTEK, emir: { ...E, opNo: 20 }, ust: 'emir:9' };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/isler': () => json(200, islerCevabi([EMIR, ALT, KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'POST /stok/uretim-emirleri/9/malzeme-hazirla': () => json(200, { istekler: [{ id: 41, no: 'ORN-MI-41', malzemeId: 3 }] }),
    });
    ac('/stok');
    const ana = (await screen.findByText('İlk HM adımı OP 10')).closest('tr')!;
    expect(within(ana).getByText('Emir')).toBeTruthy();
    // 4643: emir satırında da Üretim emri ve İş emri dolu (kullanıcı: "üretim emrinde bir şey yazmıyor").
    expect(ana.querySelector('td[data-sutun="emir"]')?.textContent).toBe('ORN-UE-9');
    expect(ana.querySelector('td[data-sutun="isEmri"]')?.textContent).toBe('ORN-UE-9-10');
    // 4643: açılır satır yok; emre bağlı iş emir satırının hemen ardında, düz satır.
    expect(within(ana).queryByRole('button', { name: /^Aç: / })).toBeNull();
    const alt = within(tablo()).getByText('ORN mil isteği').closest('tr')!;
    expect(alt.hasAttribute('data-alt-satir')).toBe(false);
    expect(ana.nextElementSibling).toBe(alt);
    expect(alt.querySelector('td[data-sutun="isEmri"]')?.textContent).toBe('ORN-UE-9-20');
    fireEvent.click(within(ana).getByRole('button', { name: 'Malzeme hazırla' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST' && i.yol === '/stok/uretim-emirleri/9/malzeme-hazirla')).toBe(true));
    const g = istekler.find((i) => i.yol === '/stok/uretim-emirleri/9/malzeme-hazirla')!.govde as { kaynakKimligi: string };
    expect(g.kaynakKimligi.length).toBeGreaterThan(8);
    // 4643 D2: hazırla ara adımı açar: açılan isteğin hazırlık (teslim) penceresi hemen gelir (raf, lot, refakat kartı orada).
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'GET' && i.yol === '/stok/malzeme-istekleri/41')).toBe(true));
  });
  it('4638 D3: emir satırında istek teslimi Malzeme teslim et; tür süzgecinde liste düz', async () => {
    const EMIR = isSatiri({ anahtar: 'emir:9', tur: 'uretim', no: 'ORN-UE-9', ozet: 'İlk HM adımı OP 10', durum: 'Hazırlandı',
      eylemler: [{ anahtar: 'teslim-et', kayitId: 31 }], emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: 10 }, ust: null });
    const ALT = { ...ISTEK, emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: null }, ust: 'emir:9' };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([EMIR, ALT])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    const ana = (await screen.findByText('İlk HM adımı OP 10')).closest('tr')!;
    expect(within(ana).getByRole('button', { name: 'Malzeme teslim et' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Depo işleri özeti' })).getAllByRole('button')[0]!);
    const satir = (await within(tablo()).findByText('ORN mil isteği')).closest('tr')!;
    expect(satir.hasAttribute('data-alt-satir')).toBe(false);
  });
  it('4643: liste düz; emre bağlı iş aramayla ve iş emri numarasıyla bulunur', async () => {
    const EMIR = isSatiri({ anahtar: 'emir:9', tur: 'uretim', no: 'ORN-UE-9', ozet: 'İlk HM adımı OP 10', durum: 'Malzeme bekliyor',
      eylemler: [{ anahtar: 'malzeme-hazirla', kayitId: 9 }], emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: 10 }, ust: null });
    const ALT = { ...ISTEK, emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: 20 }, ust: 'emir:9' };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ALT, KABUL, EMIR])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('İlk HM adımı OP 10');
    // Emre bağlı iş, sunucu sırası ne olursa olsun emir satırının ardında.
    const govde = within(tablo()).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
    expect(govde.findIndex((t) => t.includes('ORN mil isteği'))).toBe(govde.findIndex((t) => t.includes('İlk HM adımı OP 10')) + 1);
    const kutu = screen.getByRole('searchbox');
    fireEvent.change(kutu, { target: { value: 'mil isteği' } });
    await waitFor(() => expect(within(tablo()).queryByText('ORN sac kabul')).toBeNull());
    expect(within(tablo()).getByText('ORN mil isteği')).toBeTruthy();
    fireEvent.change(kutu, { target: { value: 'ORN-UE-9-20' } });
    await waitFor(() => expect(within(tablo()).queryByText('İlk HM adımı OP 10')).toBeNull());
    expect(within(tablo()).getByText('ORN mil isteği')).toBeTruthy();
  });
  it('4643: Kalite, Ölçü ve Lot kalitesi sütunları malzemenin yanında; hiçbir işte yoksa çizilmez', async () => {
    const DOLU = { ...KABUL, malzeme: 'ORN çubuk', kalite: 'S235 deneme', olcu: 'Ø50×3000 mm', lotKalite: 'karar_bekliyor' as const };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([DOLU, ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const basliklar = within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(basliklar.slice(basliklar.indexOf('Malzeme'), basliklar.indexOf('Malzeme') + 4)).toEqual(['Malzeme', 'Kalite', 'Ölçü', 'Lot kalitesi']);
    const satir = within(tablo()).getByText('ORN sac kabul').closest('tr')!;
    expect(satir.querySelector('td[data-sutun="kalite"]')?.textContent).toBe('S235 deneme');
    expect(satir.querySelector('td[data-sutun="olcu"]')?.textContent).toBe('Ø50×3000 mm');
    // 4643 b: karar bekleyen lot kullanıcı dilinde Karantina; lotu olmayan işte boş.
    expect(satir.querySelector('td[data-sutun="lotKalite"]')?.textContent).toBe('Karantina');
    expect(within(tablo()).getByText('ORN mil isteği').closest('tr')!.querySelector('td[data-sutun="lotKalite"]')?.textContent).not.toContain('Karantina');
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    expect(within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim())).not.toContain('Kalite');
    expect(within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim())).not.toContain('Lot kalitesi');
  });
  it('4661 D3: fason dönüş satırında Malzeme hücresinin altında işlenen malzeme; işlenen yoksa ikinci satır yok', async () => {
    const DONUS = { ...KABUL, anahtar: 'siparis:9', no: 'SA-000009', ozet: 'ORN ısıl işlem dönüş', malzeme: 'Deneme ısıl işlem', islenen: 'ORN-HM-1 · Deneme hammadde' };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([DONUS, { ...KABUL, malzeme: 'ORN çubuk' }])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN ısıl işlem dönüş');
    const hucre = within(tablo()).getByText('ORN ısıl işlem dönüş').closest('tr')!.querySelector('td[data-sutun="malzeme"]')!;
    expect(hucre.textContent).toBe('Deneme ısıl işlemİşlenen: ORN-HM-1 · Deneme hammadde');
    expect(hucre.querySelector('small')?.getAttribute('title')).toBe('İşlenen malzeme: ORN-HM-1 · Deneme hammadde');
    const duz = within(tablo()).getByText('ORN sac kabul').closest('tr')!.querySelector('td[data-sutun="malzeme"]')!;
    expect(duz.textContent).toBe('ORN çubuk');
    expect(duz.querySelector('small')).toBeNull();
  });
  it('4643: depodan yapılacak adımı olmayan işte İşlem hücresi boş değil çizgi', async () => {
    const BEKLER = { ...ISTEK, eylemler: [] };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([BEKLER, KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const islem = within(tablo()).getByText(BEKLER.no).closest('tr')!.querySelector('td[data-sutun="islem"]')!;
    expect(islem.textContent).toBe('—');
    expect(islem.querySelector('[title]')?.getAttribute('title')).toBe('Bu işte depodan yapılacak adım yok');
  });
  it('4548: bilgi panosu tablonun üstünde; kart tür süzgecidir, yeniden basınca kalkar; ilk dört tür her zaman, öteki yalnız işi varken', async () => {
    const UYARI = isSatiri({ anahtar: 'pano:eksi', tur: 'uyari', no: '2', ozet: '2 malzeme eksi bakiyede', ton: 'hata' });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL, ISTEK, UYARI])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const pano = screen.getByRole('group', { name: 'Depo işleri özeti' });
    expect(pano.compareDocumentPosition(tablo()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const kartlar = within(pano).getAllByRole('button');
    expect(kartlar.map((b) => b.querySelector('.tc-sayi-baslik')?.textContent)).toEqual(['Malzeme isteği', 'Mal kabul', 'Sevk', 'Transfer', 'Uyarı']);
    expect(kartlar.map((b) => b.querySelector('.tc-sayi-deger')?.textContent)).toEqual(['1', '1', '0', '0', '1']);
    // Eski tür çipleri ve iş kutusunun panoları bu sayfada yok.
    expect(screen.queryByRole('group', { name: 'İş türü' })).toBeNull();
    fireEvent.click(kartlar[0]!);
    await waitFor(() => expect(within(tablo()).queryByText('ORN sac kabul')).toBeNull());
    expect(within(tablo()).getByText('ORN mil isteği')).toBeTruthy();
    expect(kartlar[0]!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(kartlar[0]!);
    expect(await within(tablo()).findByText('ORN sac kabul')).toBeTruthy();
  });
  it('4548: her bilgi kendi sütununda; boş sütun çizilmez, miktar birimle tek hücrede', async () => {
    const DOLU = { ...KABUL, malzeme: 'ORN sac', miktar: '12.5', birim: 'kg', nereden: 'ORN-SA-7', nereye: 'Kabul alanı', zaman: '2026-12-14T08:00:00Z' };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([DOLU])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    expect(within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual(
      ['No', 'İş', 'Durum', 'Malzeme', 'Miktar', 'Konu', 'Nereden', 'Nereye', 'Bekleme', 'Açıklama', 'İşlem']);
    const satir = within(tablo()).getAllByRole('row')[1]!;
    expect(within(satir).getAllByRole('cell').map((h) => h.textContent)).toEqual(
      ['SA-000007', 'Mal kabul', 'Bekliyor', 'ORN sac', '12,5 kg', 'ORN sac kabul', 'ORN-SA-7', 'Kabul alanı', expect.any(String), 'Açıklama', 'Kabul et']);
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    expect(within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual(['No', 'İş', 'Durum', 'Konu', 'Açıklama', 'İşlem']);
  });
  it('4548: işlem sütununda yazılı düğme satırın birincil eylemidir, önce gelse de öteki eylem yalnız simge ve adıyla durur', async () => {
    const TERS = isSatiri({ anahtar: 'toplama:6', tur: 'transfer', no: 'TL-000006', ozet: 'ORN ters sıra', eylemler: [{ anahtar: 'incele', kayitId: 6 }, { anahtar: 'transfer-et', kayitId: 6 }] });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([TERS])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN ters sıra');
    const dugmeler = Array.from(tablo().querySelectorAll('tbody button'));
    expect(dugmeler.map((b) => b.textContent)).toEqual(['', 'Taşı']);
    expect(dugmeler[0]!.getAttribute('aria-label')).toBe('Aç');
    expect(dugmeler[1]!.className).toContain('birincil');
  });
  it('eylem düğmesi metinlidir; satırda sunucunun verdiği eylemler durur, hedefi olmayan eylem düğme çizmez', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL, ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const t = tablo();
    expect(Array.from(t.querySelectorAll('tbody button'), (b) => b.textContent)).toEqual(['Kabul et', 'Teslim et']);
  });
  it('Kabul et mal kabul penceresini bu sayfada açar; kapatınca pencere gider ve liste tazelenir (409 sonrası bayat kalmaz)', async () => {
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Kabul et' }));
    const p = await screen.findByRole('dialog', { name: 'Mal kabul' });
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mal kabul' })).toBeNull());
    expect(screen.getByText('ORN sac kabul')).toBeTruthy();
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/isler')).toHaveLength(2));
  });
  it('S13: pencere kapanınca satırın seçimi adreste kalmaz; üstteki Mal kabul boş açılır', async () => {
    const SATIR7: AcikSiparisSatiri = { id: 7, siparisNo: 'ORN-SA-7', talepNo: 'ORN-ST-7', tedarikciAdi: 'Deneme Tedarik', malzemeId: 901, malzemeTur: null, kalemAdi: 'Deneme kalem 7',
      miktar: '10', kalanMiktar: '10', birim: 'adet', beklenenTeslim: null, uretimEmriId: null, emirNo: null, projeId: null, projeAdi: null, isEmriId: null };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [SATIR7] }) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Kabul et' }));
    const p = await screen.findByRole('dialog', { name: 'Mal kabul' });
    // Sipariş satırına bağlı kalem kaldırılabilir; boş mal kabulde kalem yoktur (4601).
    expect(await within(p).findByRole('button', { name: 'Kalem 1: kaldır' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mal kabul' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /^Mal kabul$/ }));
    const bos = await screen.findByRole('dialog', { name: 'Mal kabul' });
    // Açık sipariş satırları yüklendikten sonra (boş pencere de listeler) bağlı kalem çıkmamalı.
    await within(bos).findAllByText(/ORN-SA-7/);
    expect(within(bos).queryByRole('button', { name: 'Kalem 1: kaldır' })).toBeNull();
  });
  it('S20: istasyonsuz (kişiye) istekte Teslim et kişiye teslim penceresini açar', async () => {
    const KISIYE: MalzemeIstegi = { id: 5, no: 'MI-000005', kaynakKimligi: 'k', malzemeId: 901, malzemeAd: 'Deneme sac', miktar: '3.000', karsilanan: null, istasyonId: null, istasyonAd: null,
      uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-10-14T08:00:00+03:00', guncelleme: '2026-10-14T08:00:00+03:00', kisiAd: 'Deneme Operatör', kapatanKisiAd: null, surum: 2,
      toplamaId: null, toplamaNo: null };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/malzeme-istekleri/5': () => json(200, { istek: KISIYE }) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByRole('dialog', { name: 'MI-000005 · kişiye teslim' })).toBeTruthy();
  });
  it('Teslim et isteği okuyup teslim penceresini açar', async () => {
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/malzeme-istekleri/5': () => json(404, { kod: 'BULUNAMADI', mesaj: 'İstek bulunamadı.' }) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByRole('dialog', { name: 'Malzeme isteği' })).toBeTruthy();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/malzeme-istekleri/5')).toBe(true));
  });
  it('bir kaynak okunamazsa söylenir, kalan işler gösterilir; hiç iş yoksa boş durum', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/isler': () => json(200, islerCevabi([], ['sevk'])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    expect((await screen.findByRole('alert')).textContent).toContain('Okunamadı: Sevk');
    expect(screen.getByText('Bekleyen depo işi yok.')).toBeTruthy();
    // Okunamayan türün panodaki sayısı sıfır uydurulmaz.
    const sevk = within(screen.getByRole('group', { name: 'Depo işleri özeti' })).getByText('Sevk').closest('button')!;
    expect(within(sevk).getByText('Veri yok')).toBeTruthy();
  });
  it('özet satırında sayı belge no gibi yazılmaz, zamansız satırda "bekliyor" yok', async () => {
    const ozet = isSatiri({ anahtar: 'pano:kritik', tur: 'uyari', no: '4', ozet: '4 malzeme kritik seviyede', zaman: null, eylemler: [{ anahtar: 'incele', kayitId: null }] });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
    const zamanli = { ...ISTEK, zaman: '2026-12-14T08:00:00Z' };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([zamanli, ozet])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('4 malzeme kritik seviyede');
    expect(within(tablo()).queryByText('4', { exact: true })).toBeNull();
    expect(within(tablo()).getByText('MI-000005')).toBeTruthy();
    // Bekleme kendi sütunundadır; zamansız (özet) satırın hücresi boştur.
    expect(Array.from(tablo().querySelectorAll('tbody time'), (e) => e.textContent)).toEqual(['2 sa']);
    expect(within(tablo()).getByRole('button', { name: 'Aç' })).toBeTruthy();
  });
  it('4592: lotun "Rafa yerleştir" satırı pencereyi açar; göz önerisi seçili, kalite yazılı; Yerleştir bakiye satırıyla komutu yollar', async () => {
    const RAFA = isSatiri({ anahtar: 'rafa:21', tur: 'mal_kabul', no: 'ORN-LOT-1', ozet: 'Rafa yerleştir', malzeme: 'ORN Çubuk', miktar: '8', birim: 'kg', nereden: 'KABUL', nereye: 'ORN-A-01',
      durum: 'Şartlı', ton: 'uyari', eylemler: [{ anahtar: 'rafa-yerlestir', kayitId: 21 }] });
    const bilgi = { bakiyeId: 21, malzemeId: 3, malzemeAd: 'ORN Çubuk', birim: 'kg', lotNo: 'ORN-LOT-1', konumId: 1, konumKod: 'KABUL', kaliteDurumu: 'sartli', miktar: '8', oneri: { konumId: 12, kod: 'ORN-A-01' }, engel: null };
    const konumlar = { satirlar: [
      { id: 12, kod: 'ORN-A-01', ad: null, tur: 'raf_gozu' }, { id: 13, kod: 'ORN-KABUL2', ad: null, tur: 'kabul' }, { id: 14, kod: 'ORN-FASON', ad: null, tur: 'fason' },
    ], toplam: 3 };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/isler': () => json(200, islerCevabi([RAFA])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/rafa-yerlestir/21': () => json(200, bilgi), 'GET /stok/konumlar?sayfaBoyu=200': () => json(200, konumlar),
      'POST /stok/rafa-yerlestir': () => json(200, { hareketIdler: [77], onayliEksi: false }),
    });
    ac('/stok');
    await screen.findByText('ORN-LOT-1');
    fireEvent.click(within(tablo()).getByRole('button', { name: 'Rafa yerleştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Rafa yerleştir: ORN Çubuk' });
    expect(await within(pencere).findByText('Şartlı; rafta da şartlı kalır')).toBeTruthy();
    const goz = within(pencere).getByLabelText('Hedef göz') as HTMLSelectElement;
    await waitFor(() => expect(goz.value).toBe('12'));
    // Kalıcı depo yeri olmayan hedef (kabul, fason) seçenekte yok.
    expect(Array.from(goz.options, (o) => o.textContent)).toEqual(['Seçin', 'ORN-A-01']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yerleştir' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ bakiyeId: 21, hedefKonumId: 12, miktar: '8' }));
  });
  it('4592: karar bekleyen lotta pencere nedeni yazar, Yerleştir kapalı', async () => {
    const RAFA = isSatiri({ anahtar: 'rafa:22', tur: 'mal_kabul', no: 'ORN-LOT-2', ozet: 'Rafa yerleştir', eylemler: [{ anahtar: 'rafa-yerlestir', kayitId: 22 }] });
    sunucuKur(DEPOCU, {
      'GET /stok/isler': () => json(200, islerCevabi([RAFA])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/konumlar?sayfaBoyu=200': () => json(200, { satirlar: [], toplam: 0 }),
      'GET /stok/rafa-yerlestir/22': () => json(200, { bakiyeId: 22, malzemeId: 3, malzemeAd: 'ORN Çubuk', birim: null, lotNo: 'ORN-LOT-2', konumId: 1, konumKod: 'KABUL',
        kaliteDurumu: 'karar_bekliyor', miktar: '2', oneri: null, engel: 'Lot kalite kararı bekliyor (GKK ya da karar); karardan sonra rafa yerleşir.' }),
    });
    ac('/stok?pencere=rafa&bakiye=22');
    const pencere = await screen.findByRole('dialog', { name: 'Rafa yerleştir: ORN Çubuk' });
    expect((await within(pencere).findByRole('alert')).textContent).toMatch(/kalite kararı bekliyor/);
    expect(within(pencere).getByText('Karar bekliyor')).toBeTruthy();
    expect(within(pencere).queryByText('Serbest')).toBeNull();
    expect((within(pencere).getByRole('button', { name: 'Yerleştir' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('yazma komutları stok anahtarlarını tazeler: iş listesi o anahtarın altındadır', () => {
    expect(anahtarlar.liste('isler', {}).slice(0, 1)).toEqual([...anahtarlar.hepsi]);
  });
  it('eylem hedefleri: satır eylemi var olan pencereye ya da kaydın sayfasına götürür', () => {
    const s = (anahtar: string) => isSatiri({ anahtar });
    expect(EYLEM['kabul-et'].hedef(s('siparis:7'), 7)).toEqual({ pencere: 'mal-kabul', ek: { kabulSatiri: '7' } });
    expect(EYLEM['kabul-et'].hedef(s('sevk:41'), null)).toEqual({ pencere: 'mal-kabul', ek: { sevkKalemi: '41' } });
    expect(EYLEM['sevk-et'].hedef(s('sevk:41'), null)).toEqual({ pencere: 'sevk' });
    expect(EYLEM['transfer-et'].hedef(s('toplama:3'), 3)).toEqual({ pencere: 'transfer' });
    expect(EYLEM['teslim-et'].hedef(s('istek:5'), 5)).toEqual({ pencere: 'teslim', ek: { istek: '5' } });
    expect(EYLEM['teslim-et'].hedef(s('istek:5'), null)).toBeNull();
    expect(EYLEM.say.hedef(s('sayim:2'), 2)).toEqual({ yol: '/stok/okut?kip=say' });
    expect(EYLEM['rafa-yerlestir'].hedef(s('rafa:21'), 21)).toEqual({ pencere: 'rafa', ek: { bakiye: '21' } });
    expect(EYLEM['rafa-yerlestir'].hedef(s('rafa:21'), null)).toBeNull();
    expect([
      inceleHedefi(s('toplama:3'), 3), inceleHedefi(s('teslim:9'), 9), inceleHedefi(s('sayim-farki:1'), 1), inceleHedefi(s('defter:1'), 1),
      inceleHedefi(s('pano:eksi'), null), inceleHedefi(s('pano:logo-farki'), null), inceleHedefi(s('pano:logo-hatasi'), null), inceleHedefi(s('pano:fasonda-eksik'), null),
      inceleHedefi(s('siparis:7'), 7),
    ]).toEqual([
      { yol: '/stok/hazirlik/3' }, { panel: { sekme: 'al' } }, { pencere: 'sayim', ek: { sekme: 'onay' } }, { yol: '/stok/malzemeler?gorunum=defter' },
      { yol: '/stok/malzemeler?durum=eksi' }, { pencere: 'mal-kabul', ek: { sekme: 'yapilanlar', logoDurumu: 'fark_var' } }, { yol: '/stok?bolum=yapilanlar&pencere=belgeler&logoDurumu=hata' }, { yol: '/stok/depo?bolum=fason' },
      null,
    ]);
  });
});
