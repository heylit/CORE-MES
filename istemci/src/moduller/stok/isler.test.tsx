import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatiri, IsKutusuCevabi, MalzemeIstegi, ParcaHazirlaCevabi, RafaYerlestirCevabi, UretimeVerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EYLEM, PENCERE_PARAMETRELERI, inceleHedefi, malzemeAltYazisi } from './Isler.tsx';
import { islerCevabi, isSatiri } from './isler-ornek.ts';
import { DEPOCU, OKUYUCU, ac, json, ornekGonderim, ornekTeslim, sunucuKur } from './test-ortak.tsx';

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
    expect(basliklar.filter((b) => b !== 'Tarih, kimden').slice(0, 3)).toEqual(['No', 'İş', 'Durum']);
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
  it('4699: fasona gidecek satır firma, sipariş ve adetle; Gönder pencereyi açar, araç planına bırakılınca liste yenilenir', async () => {
    const GIDER = isSatiri({ anahtar: 'fason:77', tur: 'fason', no: 'ORN-SA-108', ozet: 'Fasona gidecek', malzeme: 'ORN Flanş', miktar: '3', birim: 'adet', nereden: 'Depo', nereye: 'ORN Kaplama', durum: 'Gidecek',
      eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'kabul-et', kayitId: 108 }], birak: 'fason:77', emir: { id: 9, no: 'ORN-UE-9', urun: 'ORN Flanş', opNo: 30 } });
    const SIPARISSIZ = isSatiri({ anahtar: 'fasona:78', tur: 'fason', no: 'ORN-UE-10', malzeme: 'ORN Kapak', malzemeKod: 'ORN-K-2', miktar: '2', birim: 'adet', nereden: 'Depo', nereye: null, aciklama: 'Sipariş yok', durum: 'Firma seçilmedi', eylemler: [] });
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([GIDER, SIPARISSIZ])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim()), 'POST /stok/depo-gonderim': () => json(200, { kalemId: 5, hareketIdler: [] }) });
    ac('/stok');
    const satir = (await screen.findByText('ORN-SA-108')).closest('tr')!;
    expect(satir.querySelector('td[data-sutun="miktar"]')?.textContent).toBe('3 adet');
    expect(satir.querySelector('td[data-sutun="nereye"]')?.textContent).toBe('ORN Kaplama');
    // Nereye 1280'de ekran dışında kalır: firma malzemenin altında da yazar.
    expect(satir.querySelector('td[data-sutun="malzeme"] small')?.textContent).toBe('ORN Kaplama');
    const yok = screen.getByText('ORN-UE-10', { selector: 'td[data-sutun="no"]' }).closest('tr')!;
    expect(yok.querySelector('td[data-sutun="malzeme"] small')?.textContent).toBe('Firma seçilmedi · sipariş yok · ORN-K-2');
    expect(within(satir).getByRole('button', { name: 'Kabul et' }).textContent).toBe('');
    const once = istekler.filter((i) => i.yol === '/stok/isler').length;
    fireEvent.click(within(satir).getByRole('button', { name: 'Gönder' }));
    const p = await screen.findByRole('dialog', { name: 'Fasona gönder' });
    fireEvent.click(await within(p).findByRole('radio', { name: 'Bizim araç' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Araç planına bırak' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ birak: 'fason:77', gorulenIsId: null, tasima: 'biz', eylem: 'plana-birak' });
    expect(istekler.filter((i) => i.yol === '/stok/isler').length).toBeGreaterThan(once);
  });
  it('5812: bitmiş işin eksisi: malzemenin altında kimin olduğu, düğmenin altında nedeni; Gönder paneli işin yeri ve miktarıyla açar, Aç malzeme kartına gider', () => {
    const ek = { tur: 'uyari' as const, ozet: 'Bitmiş işin malzemesi verilmemiş', malzeme: 'ORN Çubuk', malzemeKod: 'ORN-K-1' };
    const iseGonder = { konumId: 11, konumKod: 'ORN-R1-04', malzemeId: 3, partiId: 31, uretimEmriId: 7, istasyonId: 4, miktar: '2' };
    const s = isSatiri({ ...ek, anahtar: 'kapali-eksi:7:3:21:0', iseGonder });
    expect(malzemeAltYazisi(s)?.metin).toBe('Bitmiş işin malzemesi verilmemiş · ORN-K-1');
    expect(EYLEM['ise-gonder'].hedef(s, 7)).toEqual({ panel: { sekme: 'et', teslim: { konumId: 11, malzemeId: 3, partiId: 31, statuId: null, is: { uretimEmriId: 7, istasyonId: 4, konumKod: 'ORN-R1-04', miktar: '2' } } } });
    expect(EYLEM['ise-gonder'].hedef(isSatiri({ ...ek, anahtar: 'kapali-eksi:7:3:21:0' }), 7)).toBeNull();
    expect([inceleHedefi(s, 3), inceleHedefi(s, null)]).toEqual([{ yol: '/stok/malzemeler/3' }, null]);
  });
  it('5415: bırakılan parçanın yeri ve eksik almanın nedeni düğmenin altında yazar; "Teslim al" o adımın penceresini açar', async () => {
    const S = isSatiri({ anahtar: 'fasona:70', tur: 'fason', no: 'ORN-SA-70', malzeme: 'ORN Flanş', miktar: '4', birim: 'adet', nereden: 'Çıkış alanı: ORN Torna (4)', nereye: 'ORN Kaplama', durum: 'Teslim alınacak',
      eylemler: [{ anahtar: 'fason-teslim-al', kayitId: 70 }], birakilan: { adet: 4, bilgi: '2/6 alındı: Yerinde eksik', yerler: [{ konumId: 4, adet: 4 }] } });
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([S])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/fason-adimlari/70/tasima': () => json(404, { hata: 'BULUNAMADI', mesaj: 'ORN yok' }) });
    ac('/stok');
    const satir = (await screen.findByText('ORN-SA-70')).closest('tr')!;
    expect(satir.querySelector('td[data-sutun="islem"] .tc-stok-neden')?.textContent).toBe('Çıkış alanı: ORN Torna (4) · 2/6 alındı: Yerinde eksik');
    expect(satir.querySelector('td[data-sutun="malzeme"] small')?.textContent).toBe('ORN Kaplama');
    fireEvent.click(within(satir).getByRole('button', { name: 'Teslim al' }));
    expect(await screen.findByRole('dialog', { name: 'Teslim al' })).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/fason-adimlari/70/tasima')).toBe(true);
  });
  it('4708: ?emir= yalnız o emrin işlerini gösterir (türle birlikte); düğme hepsine döner; işi kalmayan emir yazıyla söylenir', async () => {
    const F = (id: number, no: string) => isSatiri({ anahtar: `fasona:${String(id)}`, tur: 'fason', no, eylemler: [], emir: { id, no: `ORN-UE-${String(id)}`, urun: null, opNo: 20 } });
    const kur = () => sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([F(9, 'ORN-SA-9'), F(10, 'ORN-SA-10'), { ...ISTEK, emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: 10 } }])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    kur();
    ac('/stok?tur=fason&emir=9');
    expect(await screen.findByText('Yalnız ORN-UE-9 emrinin fason işleri gösteriliyor.')).toBeTruthy();
    expect(within(tablo()).getByText('ORN-SA-9')).toBeTruthy();
    expect(within(tablo()).queryByText('ORN-SA-10')).toBeNull();
    expect(within(tablo()).queryByText('MI-000005')).toBeNull();
    expect(screen.queryByLabelText('Depo işleri özeti'), 'bütün deponun sayıları tek emirde yanıltır').toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bütün işleri göster' }));
    expect(await within(tablo()).findByText('ORN-SA-10')).toBeTruthy();
    expect(screen.getByLabelText('Depo işleri özeti')).toBeTruthy();
    expect(within(tablo()).getByText('MI-000005')).toBeTruthy();
    cleanup();
    kur();
    ac('/stok?tur=fason&emir=11');
    expect(await screen.findByText('Bu emrin bekleyen depo işi yok.')).toBeTruthy();
  });
  it('4746: fasondan dönen parça: Malzeme hazırla penceresi yeri, adımı ve istasyonu yazar, adet gönderilir ve açılan teslim bildirilir', async () => {
    const PARCA = isSatiri({ anahtar: 'parca:21:9', tur: 'transfer', no: 'ORN-UE-11', malzeme: 'ORN Flanş', miktar: '4', birim: 'adet', nereden: 'Mal kabul', nereye: 'ORN Taşlama', durum: 'Hazırlanacak',
      eylemler: [{ anahtar: 'parca-hazirla', kayitId: 21 }, { anahtar: 'rafa-yerlestir', kayitId: 21 }] });
    const bilgi = { bakiyeId: 21, emirId: 9, emirNo: 'ORN-UE-11', malzemeAd: 'ORN Flanş', lotNo: null, yer: 'Mal kabul', kaliteDurumu: 'sartli', adet: '4', opNo: 30, adimAd: 'Taşlama', istasyonAd: 'ORN Taşlama', engel: null } satisfies ParcaHazirlaCevabi;
    const istekler = sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] }, { 'GET /stok/isler': () => json(200, islerCevabi([PARCA])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/parca-hazirla/21?emir=9': () => json(200, bilgi), 'POST /stok/parca-hazirla': () => json(200, { teslim: ornekTeslim({ id: 7, no: 'ORN-TS-7' }) }) });
    ac('/stok');
    const satir = (await screen.findByText('ORN-UE-11')).closest('tr')!;
    // Tek yazılı düğme sıradaki iştir; Rafa yerleştir yanında simgedir.
    expect(within(satir).getByRole('button', { name: 'Rafa yerleştir' }).textContent).toBe('');
    fireEvent.click(within(satir).getByRole('button', { name: 'Malzeme hazırla' }));
    const p = await screen.findByRole('dialog', { name: 'Malzeme hazırla: ORN-UE-11' });
    for (const m of ['Mal kabul', 'ORN Taşlama', 'OP 30 Taşlama', '4 adet', 'Parça şartlı kabul edildi']) expect(p.textContent).toContain(m);
    const adet = within(p).getByLabelText<HTMLInputElement>('Adet');
    expect(adet.value).toBe('4');
    fireEvent.change(adet, { target: { value: '3' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ bakiyeId: 21, emirId: 9, adet: '3', kaynakKimligi: expect.any(String) });
    expect(await screen.findByText(/ORN-TS-7/)).toBeTruthy();
  });
  it('4746: parçayı bu arada başkası verdiyse pencere nedenini yazar, düğme kapalı kalır', async () => {
    const mesaj = 'Bu parça artık bu yerde bu emrin sıradaki adımını beklemiyor; listeyi yenileyin.';
    sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] }, { 'GET /stok/isler': () => json(200, islerCevabi([])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/parca-hazirla/21?emir=9': () => json(409, { kod: 'CAKISMA', mesaj }) });
    ac('/stok?pencere=parca&bakiye=21&parcaEmri=9');
    const p = await screen.findByRole('dialog', { name: 'Malzeme hazırla' });
    expect(await within(p).findByText(mesaj)).toBeTruthy();
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: 'Etiket bas ve teslim et' }).disabled).toBe(true);
  });
  it('4746: parçanın istasyonu yoksa pencere nedenini yazar; düğme kapalıdır', async () => {
    const engel = 'Sıradaki adımın istasyonu seçilmemiş.';
    const bilgi = { bakiyeId: 21, emirId: 9, emirNo: 'ORN-UE-11', malzemeAd: 'ORN Flanş', lotNo: null, yer: 'Mal kabul', kaliteDurumu: 'serbest', adet: '4', opNo: 30, adimAd: 'Taşlama', istasyonAd: null, engel } satisfies ParcaHazirlaCevabi;
    sunucuKur({ ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.istek'] }, { 'GET /stok/isler': () => json(200, islerCevabi([])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/parca-hazirla/21?emir=9': () => json(200, bilgi) });
    ac('/stok?pencere=parca&bakiye=21&parcaEmri=9');
    const p = await screen.findByRole('dialog', { name: 'Malzeme hazırla: ORN-UE-11' });
    expect(within(p).getByRole('alert').textContent).toBe(engel);
    expect(within(p).getByRole<HTMLButtonElement>('button', { name: 'Etiket bas ve teslim et' }).disabled).toBe(true);
  });
  it('4746, 5416: biten ürün satırı yeriyle durur, Sevk et satırdaki anahtarla gider; düğmesiz satır neyi beklediğini yazar', async () => {
    const BIRAKILIR = isSatiri({ anahtar: 'urun-sevki:71', tur: 'sevk', no: 'ORN-UE-11', malzeme: 'ORN Flanş', miktar: '5', birim: 'adet', nereden: 'ORN-A-01 2 · ORN-IST-3 3', nereye: 'ORN Alıcı', durum: 'Bırakılacak',
      eylemler: [{ anahtar: 'sevkiyata-birak', kayitId: null }], birak: 'kalem:71' });
    const BEKLER = isSatiri({ anahtar: 'urun-sevki:72', tur: 'sevk', no: 'ORN-UE-12', malzeme: 'ORN Kapak', nereden: 'Yeri bilinmiyor', nereye: null, durum: 'Sevk bekliyor', neden: 'ORN neden. Beklenen: sevkiyat.', eylemler: [] });
    const ONAY_BEKLER = isSatiri({ ...BIRAKILIR, anahtar: 'urun-sevki:73', no: 'ORN-UE-13', birak: 'kalem:73', neden: 'ORN araç onayı. Beklenen: sevkiyat.' });
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([BIRAKILIR, BEKLER, ONAY_BEKLER])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/depo-gonderim': () => json(200, ornekGonderim()), 'POST /stok/depo-gonderim': () => json(200, { kalemId: 71, hareketIdler: [7] }) });
    ac('/stok');
    const satir = (await screen.findByText('ORN-UE-11')).closest('tr')!;
    expect(satir.querySelector('td[data-sutun="nereden"]')?.textContent).toBe('ORN-A-01 2 · ORN-IST-3 3');
    expect(within(screen.getByText('ORN-UE-12').closest('tr')!).queryByRole('button', { name: 'Sevk et' })).toBeNull();
    const bekler = screen.getByText('ORN-UE-12').closest('tr')!;
    // Neden hep görünen İşlem sütunundadır; ayrı sütun çizilmez, düğmesi olan satırda da düğmenin altında yazar.
    expect([bekler.querySelector('td[data-sutun="neden"]'), bekler.querySelector('td:last-child')?.textContent]).toEqual([null, 'ORN neden. Beklenen: sevkiyat.']);
    const onayBekler = screen.getByText('ORN-UE-13').closest('tr')!;
    expect(onayBekler.querySelector('td:last-child')?.textContent).toBe('Sevk etORN araç onayı. Beklenen: sevkiyat.');
    fireEvent.click(within(satir).getByRole('button', { name: 'Sevk et' }));
    const p = await screen.findByRole('dialog', { name: 'Sevk et' });
    expect([...p.querySelectorAll('dd')].map((x) => x.textContent)).toEqual(['—', 'ORN Flanş', 'ORN Alıcı']);
    fireEvent.click(await within(p).findByRole('radio', { name: 'Firma alır' }));
    fireEvent.click(within(p).getByRole('button', { name: 'Sevk et' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ birak: 'kalem:71', gorulenIsId: null, tasima: 'firma', eylem: 'gonder', adet: 5 });
  });
  it('4655 D5: emir satırı ve Üretim emri kartı yok; emre bağlı iş düz satırda kendi düğmesiyle', async () => {
    const ALT = { ...ISTEK, emir: { id: 9, no: 'ORN-UE-9', urun: 'ORN Flanş', opNo: 20 } };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ALT, KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN mil isteği');
    const alt = within(tablo()).getByText('ORN mil isteği').closest('tr')!;
    expect(alt.hasAttribute('data-alt-satir')).toBe(false);
    expect(alt.querySelector('td[data-sutun="emir"]')?.textContent).toBe('ORN-UE-9');
    expect(alt.querySelector('td[data-sutun="isEmri"]')?.textContent).toBe('ORN-UE-9-20');
    expect(within(alt).getByRole('button', { name: 'Teslim et' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Depo işleri özeti' })).queryByText('Üretim emri')).toBeNull();
  });
  it('4643: liste düz; emre bağlı iş aramayla ve iş emri numarasıyla bulunur', async () => {
    const ALT = { ...ISTEK, emir: { id: 9, no: 'ORN-UE-9', urun: null, opNo: 20 } };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ALT, KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN mil isteği');
    const kutu = screen.getByRole('searchbox');
    fireEvent.change(kutu, { target: { value: 'mil isteği' } });
    await waitFor(() => expect(within(tablo()).queryByText('ORN sac kabul')).toBeNull());
    expect(within(tablo()).getByText('ORN mil isteği')).toBeTruthy();
    fireEvent.change(kutu, { target: { value: 'ORN-UE-9-20' } });
    await waitFor(() => expect(within(tablo()).queryByText('ORN sac kabul')).toBeNull());
    expect(within(tablo()).getByText('ORN mil isteği')).toBeTruthy();
  });
  it('4690: iş malzeme koduyla ve Türkçe harf ayrılmadan bulunur; kod malzeme adının altında, ad zaten kodsa ya da işlenen malzeme yazılıysa yinelenmez', async () => {
    const DOLU = { ...KABUL, malzeme: 'ORN ALUMINYUM LEVHA', malzemeKod: 'ORN-HM-0412' };
    const ADSIZ = { ...KABUL, anahtar: 'siparis:8', no: 'SA-000008', ozet: 'ORN adsız', malzeme: 'ORN-HM-0500', malzemeKod: 'ORN-HM-0500' };
    const FASON = { ...KABUL, anahtar: 'siparis:9', no: 'SA-000009', ozet: 'ORN fason', malzeme: 'ORN kaplama', malzemeKod: 'ORN-HM-1', islenen: 'ORN-HM-1 · ORN mil' };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([DOLU, ADSIZ, FASON, ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const malzeme = (no: string) => within(tablo()).getByText(no).closest('tr')!.querySelector('td[data-sutun="malzeme"]')!;
    expect(malzeme('SA-000007').textContent).toBe('ORN ALUMINYUM LEVHAORN-HM-0412');
    expect(malzeme('SA-000007').querySelector('small')?.getAttribute('title')).toBe('Malzeme kodu: ORN-HM-0412');
    expect(malzeme('SA-000008').textContent).toBe('ORN-HM-0500');
    expect(malzeme('SA-000009').textContent).toBe('ORN kaplamaİşlenen: ORN-HM-1 · ORN mil');
    for (const aranan of ['hm-0412', 'aluminyum levha']) {
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: aranan } });
      await waitFor(() => expect(within(tablo()).queryByText('ORN mil isteği')).toBeNull());
      expect(within(tablo()).getAllByRole('row')).toHaveLength(2);
      expect(within(tablo()).getByText('ORN-HM-0412')).toBeTruthy();
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
      await waitFor(() => expect(within(tablo()).getByText('ORN mil isteği')).toBeTruthy());
    }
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
      ['No', 'Tarih, kimden', 'İş', 'Durum', 'Malzeme', 'Miktar', 'Konu', 'Nereden', 'Nereye', 'Bekleme', 'Açıklama', 'İşlem']);
    const satir = within(tablo()).getAllByRole('row')[1]!;
    expect(within(satir).getAllByRole('cell').map((h) => h.textContent)).toEqual(
      ['SA-000007', '14.12.2026 11:00', 'Mal kabul', 'Bekliyor', 'ORN sac', '12,5 kg', 'ORN sac kabul', 'ORN-SA-7', 'Kabul alanı', expect.any(String), 'Açıklama', 'Kabul et']);
    cleanup();
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    expect(within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual(['No', 'İş', 'Durum', 'Konu', 'Açıklama', 'İşlem']);
  });
  it('5249: miktar fazla sıfırsız, virgüllü ve binliği ayrılmış yazılır; birimsiz işte yalnız sayı', async () => {
    const miktarli = (n: number, miktar: string, birim: string | null) => isSatiri({ anahtar: `sayim-farki:${String(n)}`, tur: 'sayim', no: `ORN-A-0${String(n)}`, miktar, birim });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([miktarli(1, '51.000', 'adet'), miktarli(2, '-12.500', 'kg'), miktarli(3, '1250.000', 'adet'), miktarli(4, '0.125', null)])),
      'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    const oku = async (no: string) => (await within(tablo()).findByText(no, { selector: 'td[data-sutun="no"]' })).closest('tr')!.querySelector('td[data-sutun="miktar"]')?.textContent;
    await screen.findByText('ORN-A-01');
    expect([await oku('ORN-A-01'), await oku('ORN-A-02'), await oku('ORN-A-03'), await oku('ORN-A-04')]).toEqual(['51 adet', '-12,5 kg', '1.250 adet', '0,125']);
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
  it('5136: Tarih, kimden sütunu; liste son gelen üstte açılır, tarihsiz iş sonda', async () => {
    const is = (no: string, zaman: string | null, kimden: string | null) => isSatiri({ anahtar: `istek:${no}`, tur: 'istek', no, zaman, kimden });
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([is('ORN-ESKI', '2026-12-01T08:00:00Z', 'Deneme Operatör'), is('ORN-TARIHSIZ', null, null), is('ORN-YENI', '2026-12-14T08:05:00Z', 'ORN Torna')])),
      'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN-YENI');
    const satirlar = (): string[] => within(tablo()).getAllByRole('row').slice(1).map((r) => /ORN-[A-ZİI]+/.exec(r.textContent ?? '')?.[0] ?? '').filter(Boolean);
    expect(satirlar()).toEqual(['ORN-YENI', 'ORN-ESKI', 'ORN-TARIHSIZ']);
    expect(within(tablo()).getByRole('columnheader', { name: /^Tarih/ }).getAttribute('aria-sort')).toBe('descending');
    const yeni = within(tablo()).getByText('ORN-YENI').closest('tr')!;
    expect(within(yeni).getByText('14.12.2026 11:05')).toBeTruthy();
    expect(within(yeni).getByText('ORN Torna')).toBeTruthy();
    expect(screen.queryByText(/^Liste doldu/)).toBeNull();
  });
  it('5136: liste dolunca eksik türler söylenir; gerçek sayı bilinmiyorsa yalnız gösterilen yazılır', async () => {
    const c = islerCevabi([ISTEK, KABUL]);
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, { ...c, sayilar: { ...c.sayilar, istek: 230 }, sinirAsan: ['mal_kabul'] }), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    expect((await screen.findByText(/^Liste doldu/)).textContent).toBe(
      'Liste doldu, bütün işler görünmüyor: Mal kabul (1 iş gösteriliyor), Malzeme isteği (230 işin 1 tanesi gösteriliyor). Bekleyenler bitince ötekiler gelir.');
  });
  it('5136: sayım işinin tarihi sayım süresinin dolduğu gündür; hücrede yazar', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([isSatiri({ anahtar: 'sayim:3', tur: 'sayim', no: 'ORN-A-01', zaman: '2026-12-14T08:00:00Z' })])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('Sayım süresi doldu');
    expect(within(tablo()).getByText('14.12.2026 11:00')).toBeTruthy();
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
    // Tarih ile Bekleme kendi sütunundadır; zamansız (özet) satırın hücreleri boştur.
    expect(Array.from(tablo().querySelectorAll('tbody time'), (e) => e.textContent)).toEqual(['14.12.2026 11:00', '2 sa']);
    expect(within(tablo()).getByRole('button', { name: 'Aç' })).toBeTruthy();
  });
  it('4592: lotun "Rafa yerleştir" satırı pencereyi açar; göz önerisi seçili, kalite yazılı; Yerleştir bakiye satırıyla komutu yollar', async () => {
    const RAFA = isSatiri({ anahtar: 'rafa:21', tur: 'mal_kabul', no: 'ORN-LOT-1', ozet: 'Rafa yerleştir', malzeme: 'ORN Çubuk', miktar: '8', birim: 'kg', nereden: 'KABUL', nereye: 'ORN-A-01',
      durum: 'Şartlı', ton: 'uyari', eylemler: [{ anahtar: 'rafa-yerlestir', kayitId: 21 }] });
    const bilgi = { bakiyeId: 21, malzemeId: 3, malzemeAd: 'ORN Çubuk', birim: 'kg', lotNo: 'ORN-LOT-1', konumId: 1, konumKod: 'KABUL', kaliteDurumu: 'sartli', miktar: '8', oneri: { konumId: 12, kod: 'ORN-A-01' }, hedef: null, engel: null };
    const konumlar = { satirlar: [
      { id: 12, kod: 'ORN-A-01', ad: null, tur: 'raf_gozu' }, { id: 15, kod: 'ORN-A-02', ad: null, tur: 'raf_gozu' }, { id: 13, kod: 'ORN-KABUL2', ad: null, tur: 'kabul' }, { id: 14, kod: 'ORN-FASON', ad: null, tur: 'fason' },
    ], toplam: 4 };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/isler': () => json(200, islerCevabi([RAFA])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/rafa-yerlestir/21': () => json(200, bilgi), 'GET /stok/konumlar?metin=ORN&sayfaBoyu=200': () => json(200, konumlar),
      'POST /stok/rafa-yerlestir': () => json(200, { hareketIdler: [77], onayliEksi: false }),
    });
    ac('/stok');
    await screen.findByText('ORN-LOT-1');
    fireEvent.click(within(tablo()).getByRole('button', { name: 'Rafa yerleştir' }));
    const pencere = await screen.findByRole('dialog', { name: 'Rafa yerleştir: ORN Çubuk' });
    expect(await within(pencere).findByText('Şartlı; rafta da şartlı kalır')).toBeTruthy();
    const goz = within(pencere).getByRole('combobox', { name: /^Hedef göz/ }) as HTMLInputElement;
    await waitFor(() => expect(goz.value).toBe('ORN-A-01'));
    const yerlestir = within(pencere).getByRole('button', { name: 'Yerleştir' }) as HTMLButtonElement;
    // 4682: yazınca öneri düşer, seçilene kadar Yerleştir kapalı; kalıcı depo yeri olmayan hedef (kabul, fason) önerilmez.
    fireEvent.change(goz, { target: { value: 'ORN' } });
    expect(yerlestir.disabled).toBe(true);
    await waitFor(() => expect(within(pencere).getAllByRole('option').map((o) => o.querySelector('strong')?.textContent)).toEqual(['ORN-A-01', 'ORN-A-02']));
    fireEvent.click(within(pencere).getAllByRole('option')[1]!);
    expect(goz.value).toBe('ORN-A-02');
    fireEvent.click(yerlestir);
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ bakiyeId: 21, hedefKonumId: 15, miktar: '8' }));
  });
  it('4592: karar bekleyen lotta pencere nedeni yazar, Yerleştir kapalı', async () => {
    const RAFA = isSatiri({ anahtar: 'rafa:22', tur: 'mal_kabul', no: 'ORN-LOT-2', ozet: 'Rafa yerleştir', eylemler: [{ anahtar: 'rafa-yerlestir', kayitId: 22 }] });
    sunucuKur(DEPOCU, {
      'GET /stok/isler': () => json(200, islerCevabi([RAFA])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/rafa-yerlestir/22': () => json(200, { bakiyeId: 22, malzemeId: 3, malzemeAd: 'ORN Çubuk', birim: null, lotNo: 'ORN-LOT-2', konumId: 1, konumKod: 'KABUL',
        kaliteDurumu: 'karar_bekliyor', miktar: '2', oneri: null, hedef: null, engel: 'Lot kalite kararı bekliyor (GKK ya da karar); karardan sonra rafa yerleşir.' }),
    });
    ac('/stok?pencere=rafa&bakiye=22');
    const pencere = await screen.findByRole('dialog', { name: 'Rafa yerleştir: ORN Çubuk' });
    expect((await within(pencere).findByRole('alert')).textContent).toMatch(/kalite kararı bekliyor/);
    expect(within(pencere).getByText('Karar bekliyor')).toBeTruthy();
    expect(within(pencere).queryByText('Serbest')).toBeNull();
    expect((within(pencere).getByRole('button', { name: 'Yerleştir' }) as HTMLButtonElement).disabled).toBe(true);
  });
  // 4682 b: mal kabulde seçilen hedef raf önerinin yerine seçili gelir; depocu değiştirebilir. Kullanılamıyorsa öneriye dönülür.
  it.each([
    ['uygun', { uygun: true, baskaMalzemeVar: false, farkliHedefVar: false }, 'ORN-H-09', 19, [/hedef raf: ORN-H-09\. Başka göz de seçebilirsiniz/], [/Önerilen göz/, /başka malzeme var/, /iki mal kabulde/, /artık kullanılamıyor/]],
    ['uyarılı', { uygun: true, baskaMalzemeVar: true, farkliHedefVar: true }, 'ORN-H-09', 19, [/ORN-H-09 gözünde başka malzeme var/, /Bu lot iki mal kabulde farklı hedefle geldi/], [/Önerilen göz/]],
    ['uygun değil', { uygun: false, baskaMalzemeVar: true, farkliHedefVar: true }, 'ORN-A-01', 12, [/ORN-H-09 artık kullanılamıyor/, /Önerilen göz: ORN-A-01/], [/hedef raf: ORN-H-09/, /başka malzeme var/]],
  ] as const)('4682 b: hedef raf %s', async (_ad, durum, goz, id, gorunen, gorunmeyen) => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/isler': () => json(200, islerCevabi([])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/rafa-yerlestir/21': () => json(200, { bakiyeId: 21, malzemeId: 3, malzemeAd: 'ORN Çubuk', birim: 'kg', lotNo: 'ORN-LOT-1', konumId: 1, konumKod: 'KABUL', kaliteDurumu: 'serbest', miktar: '8',
        oneri: { konumId: 12, kod: 'ORN-A-01' }, hedef: { konumId: 19, kod: 'ORN-H-09', ...durum }, engel: null }),
      'POST /stok/rafa-yerlestir': () => json(200, { hareketIdler: [77], onayliEksi: false }),
    });
    ac('/stok?pencere=rafa&bakiye=21');
    const pencere = await screen.findByRole('dialog', { name: 'Rafa yerleştir: ORN Çubuk' });
    await waitFor(() => expect((within(pencere).getByRole('combobox', { name: /^Hedef göz/ }) as HTMLInputElement).value).toBe(goz));
    for (const m of gorunen) expect(pencere.textContent).toMatch(m);
    for (const m of gorunmeyen) expect(pencere.textContent).not.toMatch(m);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yerleştir' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ bakiyeId: 21, hedefKonumId: id, miktar: '8' }));
  });
  // 4682 (kullanıcı 22.12): GKK'dan geçen lot rafa konmadan üretime de verilir.
  const VERILIR = { bakiyeId: 21, malzemeId: 3, malzemeAd: 'ORN Çubuk', birim: 'kg', lotNo: 'ORN-LOT-1', konumId: 1, konumKod: 'KABUL', kaliteDurumu: 'serbest', miktar: '8', oneri: null, hedef: null, engel: null, uretimeVerilir: true } satisfies RafaYerlestirCevabi;
  const BEKLEYEN = { emirId: 9, emirNo: 'ORN-UE-9', urun: 'ORN Flanş', opNo: 10, istasyonAd: 'ORN Torna', teslim: '2099-03-04', eksik: '6', ayrilan: '4', verilebilecek: '6', istek: null, digerMalzeme: 1, engel: null } satisfies UretimeVerCevabi['emirler'][number];
  const uvCevabi = (ek: Partial<UretimeVerCevabi> = {}): UretimeVerCevabi => ({ bakiyeId: 21, malzemeId: 3, malzemeAd: 'ORN Çubuk', birim: 'kg', lotNo: 'ORN-LOT-1', konumKod: 'KABUL', miktar: '8', engel: null, emirler: [BEKLEYEN,
    { ...BEKLEYEN, emirId: 10, emirNo: 'ORN-UE-10', teslim: null, ayrilan: '0', verilebilecek: '3', istek: { id: 5, no: 'MI-000005' }, digerMalzeme: 0 },
    { ...BEKLEYEN, emirId: 11, emirNo: 'ORN-UE-11', ayrilan: '0', verilebilecek: '0', engel: 'Stok başka emirlere ayrılmış.' }], ...ek });
  const TESLIM_ISTEGI: MalzemeIstegi = { id: 5, no: 'MI-000005', kaynakKimligi: 'k', malzemeId: 3, malzemeAd: 'ORN Çubuk', miktar: '6.000', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN Torna', uretimEmriId: 9, aciklama: null, durum: 'hazirlaniyor',
    acilis: '2026-12-22T08:00:00Z', guncelleme: '2026-12-22T08:00:00Z', kisiAd: 'ORN Kişi', kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null, yoldaTeslim: null };
  const teslimLotu = (id: number, onerilen: string | null) => ({ bakiyeId: id, konumId: id, konumKod: `ORN-K-${String(id)}`, partiId: id, partiEtiketi: `ORN-LOT-B${String(id)}`, miktar: '8', ilkGiris: '2026-12-20T08:00:00Z', sonKullanma: null, onerilen });
  const uvKur = (uv: UretimeVerCevabi = uvCevabi(), islemler = [...DEPOCU.islemler, 'stok.istek'], ek: Parameters<typeof sunucuKur>[1] = {}) => sunucuKur({ ...DEPOCU, islemler } as typeof DEPOCU, {
    'GET /stok/isler': () => json(200, islerCevabi([isSatiri({ anahtar: 'rafa:21', tur: 'mal_kabul', no: 'ORN-LOT-1', ozet: 'Rafa yerleştir', eylemler: [{ anahtar: 'rafa-yerlestir', kayitId: 21 }, { anahtar: 'uretime-ver', kayitId: 21 }] })])),
    'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/uretime-ver/21': () => json(200, uv), 'GET /stok/rafa-yerlestir/21': () => json(200, VERILIR),
    'GET /stok/malzeme-istekleri/5': () => json(200, { istek: TESLIM_ISTEGI }),
    // Öneri (ilk giren) başka lottadır; seçilen lot 21'dir.
    'GET /stok/malzemeler/3/teslim-lotlari': () => json(200, { veriYetersiz: false, yeterli: true, mevcut: '16', lotlar: [teslimLotu(20, '6'), teslimLotu(21, null)] }),
    'GET /stok/malzemeler/3/ozet': () => json(200, { ozet: { id: 3, tur: 'hammadde', kod: 'ORN-HM-3', ad: 'ORN Çubuk', onayDurumu: 'aktif', kullanilabilir: true, birim: 'kg' } }), ...ek,
  });
  const secilenLotlar = async (): Promise<(string | undefined)[]> => within(await screen.findByRole('list', { name: 'Teslim önerisi' })).getAllByRole('listitem').map((x) => /ORN-LOT-B\d+/.exec(x.textContent ?? '')?.[0]);

  it('5459: müşterinin malını bekleyen iş yoksa neden yalnız o müşterinin işine verildiğini söyler; bizim malımızda söylemez', async () => {
    const pencereAc = async (mallar: { malzemeId: number; musteri: string | null }[]) => {
      uvKur(uvCevabi({ emirler: [] }), undefined, { 'GET /stok/musteri-mallari': () => json(200, { mallar, partiler: [] }) });
      ac('/stok');
      await screen.findByText('ORN-LOT-1');
      fireEvent.click(within(tablo()).getByRole('button', { name: 'Üretime ver' }));
      return screen.findByRole('dialog', { name: 'Üretime ver: ORN Çubuk' });
    };
    const p = await pencereAc([{ malzemeId: 3, musteri: 'ORN Müşteri' }]);
    expect(await within(p).findByText(/yalnız o müşterinin işine verilir/)).toBeTruthy();
    expect(within(p).getByText('Müşterinin malı: ORN Müşteri')).toBeTruthy();
    cleanup();
    const q = await pencereAc([]);
    expect(await within(q).findByText(/^Bu malzemeyi ilk adımında bekleyen açık emir yok/)).toBeTruthy();
    expect(within(q).queryByText(/Müşterinin/)).toBeNull();
  });

  it('4682: Üretime ver satırda ikinci düğmedir; pencere emirleri sırayla, nedenleriyle gösterir; açık isteği olan emir teslim penceresini o lotla açar', async () => {
    const istekler = uvKur();
    ac('/stok');
    await screen.findByText('ORN-LOT-1');
    expect(within(tablo()).getByRole('button', { name: 'Rafa yerleştir' })).toBeTruthy();
    fireEvent.click(within(tablo()).getByRole('button', { name: 'Üretime ver' }));
    const pencere = await screen.findByRole('dialog', { name: 'Üretime ver: ORN Çubuk' });
    const [a, b, c] = within(await within(pencere).findByRole('list', { name: 'Malzemeyi bekleyen emirler' })).getAllByRole('listitem');
    expect(a!.textContent).toContain('ORN-UE-9ORN Flanş · OP 10 · ORN Torna · termin 04.03.2099');
    expect(a!.textContent).toContain('Bekleyen 6 kg · bu emre ayrılan 4 kg');
    expect(a!.textContent).toContain('Adımın öbür 1 malzemesi için de istek açılır.');
    expect(b!.textContent).not.toMatch(/termin|ayrılan|öbür/);
    expect(within(c!).queryByRole('button')).toBeNull();
    expect(c!.textContent).toContain('Stok başka emirlere ayrılmış.');
    fireEvent.click(within(b!).getByRole('button', { name: 'ORN-UE-10 emrine 3 kg ver' }));
    expect(await secilenLotlar()).toEqual(['ORN-LOT-B21']);
    expect(screen.getByLabelText('Hazırlanan 3, istenen 6 kg')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });
  it.each(['/stok?pencere=uretime&bakiye=21', '/stok/uretim-emri-isleri?pencere=uretime&bakiye=21'])('4682: açık isteği olmayan emirde Malzeme hazırla koşar ve bu malzemenin isteği o lotla açılır (%s)', async (adres) => {
    const istekler = uvKur(undefined, undefined, { 'GET /stok/uretim-emri-isleri': () => json(200, { satirlar: [], toplam: 0, okunamayanlar: [] }),
      'POST /stok/uretim-emirleri/9/malzeme-hazirla': () => json(200, { istekler: [{ id: 4, no: 'MI-000004', malzemeId: 99 }, { id: 5, no: 'MI-000005', malzemeId: 3 }] }) });
    ac(adres);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-UE-9 emrine 6 kg ver' }));
    expect(await secilenLotlar()).toEqual(['ORN-LOT-B21']);
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, Object.keys(i.govde as object)])).toEqual([['/stok/uretim-emirleri/9/malzeme-hazirla', ['kaynakKimligi']]]);
  });
  it('4682: bekleyen emir yoksa ve lot verilemezse nedeni yazar; emir kapanmışsa sunucunun reddi görünür, teslim penceresi açılmaz', async () => {
    uvKur(uvCevabi({ emirler: [] }));
    ac('/stok?pencere=uretime&bakiye=21');
    expect(await screen.findByText(/bekleyen açık emir yok/)).toBeTruthy();
    cleanup();
    uvKur(uvCevabi({ emirler: [], engel: 'ORN lot verilemez.' }));
    ac('/stok?pencere=uretime&bakiye=21');
    expect((await screen.findByRole('alert')).textContent).toBe('ORN lot verilemez.');
    expect(screen.queryByText(/bekleyen açık emir yok/)).toBeNull();
    cleanup();
    uvKur(undefined, undefined, { 'POST /stok/uretim-emirleri/9/malzeme-hazirla': () => json(400, { kod: 'GECERSIZ', mesaj: 'Emir açık değil; malzeme hazırlanmaz.' }) });
    ac('/stok?pencere=uretime&bakiye=21');
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-UE-9 emrine 6 kg ver' }));
    expect(await screen.findByText(/Emir açık değil/)).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Üretime ver: ORN Çubuk' })).toBeTruthy();
  });
  it('4682: Rafa yerleştir penceresinden de Üretime ver açılır; lot verilemezse ya da kişi istek açamazsa düğme yoktur', async () => {
    uvKur();
    ac('/stok?pencere=rafa&bakiye=21');
    const rafa = await screen.findByRole('dialog', { name: 'Rafa yerleştir: ORN Çubuk' });
    fireEvent.click(within(rafa).getByRole('button', { name: 'Üretime ver' }));
    expect(await screen.findByRole('dialog', { name: 'Üretime ver: ORN Çubuk' })).toBeTruthy();
    for (const [islemler, verilir] of [[[...DEPOCU.islemler, 'stok.istek'], false], [DEPOCU.islemler, true]] as const) {
      cleanup();
      uvKur(undefined, [...islemler], { 'GET /stok/isler': () => json(200, islerCevabi([])), 'GET /stok/rafa-yerlestir/21': () => json(200, { ...VERILIR, uretimeVerilir: verilir }) });
      ac('/stok?pencere=rafa&bakiye=21');
      await screen.findByText('Göz önerisi için veri yetersiz; gözü elle seç.');
      expect(screen.queryByRole('button', { name: 'Üretime ver' })).toBeNull();
    }
  });
  it('yazma komutları stok anahtarlarını tazeler: iş listesi o anahtarın altındadır', () => {
    expect(anahtarlar.liste('isler', {}).slice(0, 1)).toEqual([...anahtarlar.hepsi]);
  });
  it('eylem hedefleri: satır eylemi var olan pencereye ya da kaydın sayfasına götürür', () => {
    const s = (anahtar: string) => isSatiri({ anahtar });
    expect(EYLEM['kabul-et'].hedef(s('siparis:7'), 7)).toEqual({ pencere: 'mal-kabul', ek: { kabulSatiri: '7' } });
    expect(EYLEM['kabul-et'].hedef(s('sevk:41'), null)).toEqual({ pencere: 'mal-kabul', ek: { sevkKalemi: '41' } });
    expect(EYLEM['sevk-et'].hedef(s('sevk:41'), null)).toEqual({ pencere: 'sevk' });
    // 4708: fason gidişi adet penceresini açar; kalemi bilinmeyen eski satır Depo sevk listesine düşer.
    const gidis = { ...s('fason:77'), tur: 'fason' as const };
    expect(EYLEM['sevk-et'].hedef(gidis, 55)).toMatchObject({ gonder: { kalemId: 55, birak: null } });
    expect(EYLEM['sevk-et'].hedef(gidis, null)).toEqual({ pencere: 'sevk' });
    expect(EYLEM['sevk-et'].hedef(s('sevk:41'), 41)).toEqual({ pencere: 'sevk' });
    // 4746: ürün çıkışı da adet penceresini açar, siparişsiz fason dönüşü mal kabulü fason işiyle; pencere kapanınca adresi temizlenir.
    const urunHedefi = EYLEM['sevk-et'].hedef({ ...s('sevk:41'), urunCikisi: true }, 41);
    expect(urunHedefi).toMatchObject({ gonder: { kalemId: 41, birak: null, urun: true } });
    expect((urunHedefi as { gonder: object }).gonder).not.toHaveProperty('siparis');
    expect(EYLEM['kabul-et'].hedef(s('fasonda:70'), null)).toEqual({ pencere: 'mal-kabul', ek: { fasonIsEmri: '70' } });
    expect(PENCERE_PARAMETRELERI).toContain('fasonIsEmri');
    expect(EYLEM['transfer-et'].hedef(s('toplama:3'), 3)).toEqual({ pencere: 'transfer' });
    expect(EYLEM['teslim-et'].hedef(s('istek:5'), 5)).toEqual({ pencere: 'teslim', ek: { istek: '5' } });
    expect(EYLEM['teslim-et'].hedef(s('istek:5'), null)).toBeNull();
    expect(EYLEM.say.hedef(s('sayim:2'), 2)).toEqual({ yol: '/stok/okut?kip=say' });
    expect(EYLEM['rafa-yerlestir'].hedef(s('rafa:21'), 21)).toEqual({ pencere: 'rafa', ek: { bakiye: '21' } });
    expect(EYLEM['rafa-yerlestir'].hedef(s('rafa:21'), null)).toBeNull();
    expect([EYLEM['uretime-ver'].hedef(s('rafa:21'), 21), EYLEM['uretime-ver'].hedef(s('rafa:21'), null)]).toEqual([{ pencere: 'uretime', ek: { bakiye: '21' } }, null]);
    expect([
      inceleHedefi(s('toplama:3'), 3), inceleHedefi(s('teslim:9'), 9), inceleHedefi(s('sayim-farki:1'), 1), inceleHedefi(s('defter:1'), 1),
      inceleHedefi(s('pano:eksi'), null), inceleHedefi(s('pano:logo-farki'), null), inceleHedefi(s('pano:logo-hatasi'), null), inceleHedefi(s('pano:fasonda-eksik'), null),
      inceleHedefi(s('siparis:7'), 7), inceleHedefi(s('fazla:siparis:12'), null), inceleHedefi(s('fazla:is:3'), null),
    ]).toEqual([
      { yol: '/stok/hazirlik/3' }, { panel: { sekme: 'al' } }, { pencere: 'sayim', ek: { sekme: 'onay' } }, { yol: '/stok/malzemeler?gorunum=defter' },
      { yol: '/stok/malzemeler?durum=eksi' }, { pencere: 'mal-kabul', ek: { sekme: 'yapilanlar', logoDurumu: 'fark_var' } }, { yol: '/stok?bolum=yapilanlar&pencere=belgeler&logoDurumu=hata' }, { yol: '/stok/depo?bolum=fason' },
      null, { pencere: 'fazla', ek: { fazlaSatiri: '12' } }, { pencere: 'fazla', ek: { fazlaIsi: '3' } },
    ]);
    expect(PENCERE_PARAMETRELERI).toEqual(expect.arrayContaining(['fazlaSatiri', 'fazlaIsi']));
  });
});
