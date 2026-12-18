import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcilisOturumu, AcilisSatiri } from '#paylasilan/sozlesme/stok.ts';
import { DEPOCU, ac, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 4596 B: açılış sayımı tek ekranı. Kaynak kimliği yalnız başarıda yenilenir (Risk R-2 istemci yarısı): hata sonrası yineleme aynı
// paleti döndürür, ikinci palet açılmaz. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OTURUM: AcilisOturumu = {
  id: 3, depoId: 1, depoKod: 'ORN-D', depoAd: 'ORN Ana depo', durum: 'acik', belgeId: null, belgeNo: null, acilis: '2026-12-17T09:00:00Z', acanAd: 'Deneme Depocu',
  kapsamTur: 'raf', rafId: null, haritaRafId: 4, rafKod: 'A', konumId: null, konumKod: null, yer: 'Raf A · ORN-D',
  bitis: null, bitirenAd: null, iptalZamani: null, iptalEdenAd: null, goruntuSatiri: 0, sayilar: { satir: 3, yazildi: 1, bekliyor: 1, iptal: 1, malzeme: 2, konum: 1, tekrar: 0 },
};
const satir = (ek: Partial<AcilisSatiri>): AcilisSatiri => ({
  id: 1, konumId: 5, konumKod: 'ORN-A01', malzemeId: 7, malzemeKod: 'ORN-0001', malzemeAd: 'ORN mil', birim: 'kg', lotNo: 'LT-000001', paletNo: 1, miktar: '120.000',
  tedarikciPartiNo: 'ORN-L-1', dokumNo: null, sertifikaNo: null, sonKullanma: null, durum: 'yazildi', beklemeNedeni: null, kisiAd: 'Deneme Depocu', zaman: '2026-12-17T09:12:00Z', tekrar: null, basildi: false, ...ek,
});
const SATIRLAR = [
  satir({}),
  satir({ id: 2, lotNo: 'LT-000002', malzemeId: 8, malzemeKod: 'ORN-0102', malzemeAd: 'ORN levha', birim: 'adet', durum: 'bekliyor', beklemeNedeni: 'Kart onayı bekliyor; kart onaylanınca stoğa girer.' }),
  satir({ id: 3, lotNo: 'LT-000003', paletNo: 2, durum: 'iptal' }),
  satir({ id: 4, lotNo: 'LT-000004', paletNo: 3, durum: 'bekliyor', beklemeNedeni: 'ORN adet birimi tam sayı olmalı.' }),
];

function kur(yaz: (govde: unknown) => Response) {
  return sunucuKur(DEPOCU, {
    'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
    'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: SATIRLAR, baskiKipi: 'hemen' }),
    'GET /stok/acilis-sayimlari/3/konumlar': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 5, kod: 'ORN-A01', ad: null, satirSayisi: 0 }] }),
    'GET /stok/acilis-kartlari': () => json(200, { kartlar: [{ id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg', tur: 'hammadde', onayBekliyor: false }] }),
    'POST /stok/acilis-sayimlari/3/satirlar': yaz,
  });
}
async function sec(etiket: string, yaz: string, secenek: string) {
  fireEvent.change(screen.getByRole('combobox', { name: new RegExp(etiket) }), { target: { value: yaz } });
  fireEvent.click(await within(await screen.findByRole('listbox', { name: new RegExp(`^${etiket}.* için bulunanlar`) })).findByRole('option', { name: new RegExp(secenek) }));
}
const ONAYLAYAN: typeof DEPOCU = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.sayim-onayla'] };
const yazimlar = (istekler: Istek[]) => istekler.filter((i) => i.yol === '/stok/acilis-sayimlari/3/satirlar').map((i) => i.govde as { kaynakKimligi: string; miktar: string });

describe('açılış sayımı ekranı (4596 B)', () => {
  it('paletler durumuyla görünür: stokta, onay bekliyor ve nedeni, iptal; iptal satırında işlem yok', async () => {
    kur(() => json(500, {}));
    ac('/stok/acilis-sayimi');
    expect(await screen.findByText('LT-000002')).toBeTruthy();
    expect(screen.getAllByText('Stokta').length).toBeGreaterThan(0);
    expect(screen.getByText('Kart onayı bekliyor')).toBeTruthy();
    expect(screen.getByText('Bekliyor')).toBeTruthy();
    expect(screen.getByText('ORN adet birimi tam sayı olmalı.')).toBeTruthy();
    expect(screen.getByText('İptal')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Bas' })).toHaveLength(3);
  });

  it('yazıcısı olmayan cihazda satırdaki Bas Etiket Merkezi\'ni o paletle açar (palet Basılacaklar\'a düşmez)', async () => {
    kur(() => json(500, {}));
    ac('/stok/acilis-sayimi');
    await screen.findByText('LT-000002');
    fireEvent.click(screen.getAllByRole('button', { name: 'Bas' })[0]!);
    // Test yönlendiricisi yalnız stok sayfalarını taşır: Etiket Merkezi adresine geçince sayım ekranı kalkar.
    await waitFor(() => expect(screen.queryByText('LT-000002')).toBeNull());
  });

  it('hatadan sonra yineleme aynı kaynak kimliğiyle gider; başarıda yeni kimlik gelir, göz ve malzeme kalır, miktar boşalır, etiket istenir', async () => {
    let n = 0;
    const istekler = kur((g) => (n++ === 0 ? json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme hatası.' }) : json(200, { oturum: OTURUM, satir: satir({ id: 9, lotNo: 'LT-000009', ...(g as object) }) })));
    ac('/stok/acilis-sayimi');
    await screen.findByText('LT-000002');
    await sec('Raf gözü', 'A01', 'ORN-A01');
    await sec('Malzeme \\(CORE', 'mil', 'ORN mil');
    const miktar = screen.getByRole('textbox', { name: /Miktar/ });
    fireEvent.change(miktar, { target: { value: '85' } });
    const kaydet = screen.getByRole('button', { name: 'Kaydet ve bas' });
    fireEvent.click(kaydet);
    expect(await screen.findByText('Deneme hatası.')).toBeTruthy();
    fireEvent.click(kaydet);
    await waitFor(() => expect(yazimlar(istekler)).toHaveLength(2));
    const [ilk, ikinci] = yazimlar(istekler);
    expect(ikinci!.kaynakKimligi).toBe(ilk!.kaynakKimligi);
    expect(await screen.findByText(/Bu cihazda yazıcı yok; LT-000009 etiketi satırdaki Bas ile/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('textbox', { name: /Miktar/ }) as HTMLInputElement).value).toBe(''));
    expect((screen.getByRole('combobox', { name: /Raf gözü/ }) as HTMLInputElement).value).toBe('ORN-A01');
    expect((screen.getByRole('combobox', { name: /Malzeme \(CORE/ }) as HTMLInputElement).value).toBe('ORN mil · ORN-0001');
    fireEvent.change(screen.getByRole('textbox', { name: /Miktar/ }), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve bas' }));
    await waitFor(() => expect(yazimlar(istekler)).toHaveLength(3));
    expect(yazimlar(istekler)[2]!.kaynakKimligi).not.toBe(ilk!.kaynakKimligi);
    expect(yazimlar(istekler)[2]!.miktar).toBe('40');
  });

  it('M9 kör sayım: sayan Logo farkı sekmesini görmez, onaylayan görür; fark satırları durumuyla ve işaretiyle, Logo\'ya yazılmaz notuyla gelir', async () => {
    kur(() => json(500, {}));
    ac('/stok/acilis-sayimi');
    await screen.findByText('LT-000002');
    expect(screen.queryByRole('tab', { name: /Logo farkı/ })).toBeNull();
    cleanup();
    const istekler = sunucuKur(ONAYLAYAN, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: SATIRLAR, baskiKipi: 'hemen' }),
      'GET /stok/acilis-sayimlari/3/logo-farki': () => json(200, {
        durum: 'hazir', ambarNo: 4, okumaAcik: false, sonOkuma: '2026-12-17T08:00:00Z', kapsamTur: 'depo', yer: 'ORN Ana depo', gizlenenSayilmadi: 0, ambarMiras: false, satirlar: [
          { malzemeId: null, kod: 'ORN-L-9', ad: 'ORN Logo pul', birim: 'adet', logo: '30', sayilan: null, fark: '-30', durum: 'sayilmadi' },
          { malzemeId: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg', logo: '100', sayilan: '120', fark: '20', durum: 'fark' },
          { malzemeId: 8, kod: 'ORN-0102', ad: 'ORN levha', birim: 'adet', logo: null, sayilan: '5', fark: null, durum: 'logoda-yok' },
        ],
      }),
    });
    ac('/stok/acilis-sayimi');
    fireEvent.click(await screen.findByRole('tab', { name: /Logo farkı/ }));
    expect(await screen.findByText('ORN Logo pul')).toBeTruthy();
    expect(screen.getByText(/\+20/)).toBeTruthy();
    expect(screen.getByText(/Logo stok okuması kapalı/)).toBeTruthy();
    expect(screen.getByText(/Logo'ya hiçbir şey yazılmaz/)).toBeTruthy();
    expect(screen.getByText("Logo'da var, sayılmadı")).toBeTruthy();
    expect(screen.getAllByText('Sayılmadı').length).toBeGreaterThan(0);
    expect(istekler.some((i) => i.yol === '/stok/acilis-sayimlari/3/logo-farki')).toBe(true);
  });

  it('deponun Logo ambarı yoksa fark yerine eşleme uyarısı çıkar', async () => {
    sunucuKur(ONAYLAYAN, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3/logo-farki': () => json(200, { durum: 'eslesme-yok', ambarNo: null, okumaAcik: false, sonOkuma: null, kapsamTur: 'raf', yer: 'Raf A · ORN-D', gizlenenSayilmadi: 0, ambarMiras: false, satirlar: [] }),
    });
    ac('/stok/acilis-sayimi?bolum=fark');
    expect(await screen.findByText('Depo Logo ambarıyla eşli değil')).toBeTruthy();
  });

  it('4614 D3: raf sayımında Logo farkı "ambar bütün depo" notuyla; sayılmadı kartı yok, gizlenen sayı notta', async () => {
    sunucuKur(ONAYLAYAN, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3/logo-farki': () => json(200, {
        durum: 'hazir', ambarNo: 4, okumaAcik: true, sonOkuma: '2026-12-17T08:00:00Z', kapsamTur: 'raf', yer: 'Raf A · ORN-D', gizlenenSayilmadi: 12, ambarMiras: false, satirlar: [
          { malzemeId: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg', logo: '100', sayilan: '120', fark: '20', durum: 'fark' },
        ],
      }),
    });
    ac('/stok/acilis-sayimi?bolum=fark');
    expect(await screen.findByText(/Logo ambarı bütün depodur: Raf A · ORN-D sayımında yalnız burada sayılan/)).toBeTruthy();
    expect(screen.getByText(/burada sayılmayan 12 malzeme listelenmez/)).toBeTruthy();
    expect(screen.queryByText("Logo'da var, sayılmadı")).toBeNull();
  });

  it('D5: Sayımı bitir yalnız onaylayana; özet sıfırlanacak ve engelli satırları, bekleyen paleti gösterir; onayla bitir gider', async () => {
    kur(() => json(500, {}));
    ac('/stok/acilis-sayimi');
    await screen.findByText('LT-000002');
    expect(screen.queryByRole('button', { name: 'Sayımı bitir' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sayım: diğer işlemler' })).toBeNull();
    cleanup();
    const istekler = sunucuKur(ONAYLAYAN, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: SATIRLAR, baskiKipi: 'hemen' }),
      'GET /stok/acilis-sayimlari/3/bitir-ozeti': () => json(200, {
        oturum: OTURUM, sifirlanacakSatir: 1, engelliSatir: 1, kesildi: false, basilmamisEtiket: 3,
        goruntuDisi: [{ malzemeId: 7, malzemeKod: 'ORN-0001', malzemeAd: 'ORN mil', birim: 'kg', konumKod: 'ORN-A03', lotNo: 'LT-TASINAN', miktar: '4' }], satirlar: [
          { malzemeId: 7, malzemeKod: 'ORN-0001', malzemeAd: 'ORN mil', birim: 'kg', konumKod: 'ORN-A01', lotNo: 'LT-ESKI-1', acilis: '7', simdiki: '12', sifirlanacak: '7', engel: null },
          { malzemeId: 8, malzemeKod: 'ORN-0102', malzemeAd: 'ORN levha', birim: 'adet', konumKod: 'ORN-A02', lotNo: null, acilis: '5', simdiki: '5', sifirlanacak: '5', engel: 'kalite' },
        ],
      }),
      'POST /stok/acilis-sayimlari/3/bitir': () => json(200, { oturum: { ...OTURUM, durum: 'bitti' }, sifirlanan: 1, atlanan: 1 }),
    });
    ac('/stok/acilis-sayimi');
    fireEvent.click(await screen.findByRole('button', { name: 'Sayımı bitir' }));
    const pencere = await screen.findByRole('dialog');
    expect(await within(pencere).findByText('LT-ESKI-1')).toBeTruthy();
    expect(within(pencere).getByText('Kalitede · kalır')).toBeTruthy();
    expect(within(pencere).getByText(/Kalanlar sıfırlanmaz/)).toBeTruthy();
    expect(within(pencere).getByText(/1 palet kart onayı bekliyor/)).toBeTruthy();
    expect(within(pencere).getByText(/3 paletin etiketi hiç basılmadı; bitirmeyi durdurmaz/)).toBeTruthy();
    // 4614 (Risk not 5): sonradan yere taşınan eski lot uyarıdır, bitirmeyi durdurmaz.
    expect(within(pencere).getByText(/1 eski lot sayım başladıktan sonra buraya taşındı/)).toBeTruthy();
    expect(within(pencere).getByText(/LT-TASINAN/)).toBeTruthy();
    expect(within(pencere).getByText(/Raf A · ORN-D içinde olup sayılmayan/)).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/acilis-sayimlari/3/bitir')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bitir ve eski stoğu sıfırla' }));
    expect(await screen.findByText(/Raf A · ORN-D açılış sayımı bitti; 1 eski stok satırı sıfırlandı, 1 satır engelli kaldı/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/acilis-sayimlari/3/bitir')).toHaveLength(1);
  });
  it('4614: Sayımı iptal et menüde, yalnız onaylayana; engel varken iptal düğmesi kapalı ve paletler listelenir; engelsiz iptal tek istek gider', async () => {
    const engel = { satirId: 1, malzemeId: 7, malzemeKod: 'ORN-0001', malzemeAd: 'ORN mil', birim: 'kg', lotNo: 'LT-000001', paletNo: 1, konumKod: 'ORN-A01', miktar: '120.000', simdiki: '80.000', neden: 'Lot gözde azaldı' };
    let engeller = [engel];
    const istekler = sunucuKur(ONAYLAYAN, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: SATIRLAR, baskiKipi: 'hemen' }),
      'GET /stok/acilis-sayimlari/3/iptal-ozeti': () => json(200, { oturum: OTURUM, geriAlinacak: 1, kapanacak: 2, tekrar: 0, engeller, lotsuzPalet: 0 }),
      'POST /stok/acilis-sayimlari/3/iptal': () => json(200, { oturum: { ...OTURUM, durum: 'iptal', iptalZamani: '2026-12-18T10:00:00Z', iptalEdenAd: 'Deneme' }, geriAlinan: 1, kapanan: 2, tekrar: 0 }),
    });
    ac('/stok/acilis-sayimi');
    fireEvent.click(await screen.findByRole('button', { name: 'Sayım: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Sayımı iptal et/ }));
    let pencere = await screen.findByRole('dialog');
    expect(await within(pencere).findByText(/1 paletin lotu sayımdan sonra taşındı/)).toBeTruthy();
    expect(within(pencere).getByText(/LT-000001 · palet 1/)).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: 'Sayımı iptal et' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    engeller = [];
    fireEvent.click(await screen.findByRole('button', { name: 'Sayım: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Sayımı iptal et/ }));
    pencere = await screen.findByRole('dialog');
    expect(await within(pencere).findByText(/Bu işlem geri alınmaz/)).toBeTruthy();
    await waitFor(() => expect((within(pencere).getByRole('button', { name: 'Sayımı iptal et' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sayımı iptal et' }));
    expect(await screen.findByText(/Raf A · ORN-D açılış sayımı iptal edildi; 1 palet stoktan geri alındı, 2 bekleyen palet kapandı/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/acilis-sayimlari/3/iptal')).toHaveLength(1);
  });

  it('M10 göz bitince toplu bas: kayıt basmaz; gözün basılmamış paletleri (iptal ve basılmış hariç) Gözü bitir ile tek seferde basılır', async () => {
    const satirlar = SATIRLAR.map((x) => (x.id === 1 ? { ...x, basildi: true } : x));
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar, baskiKipi: 'goz' }),
      'GET /stok/acilis-sayimlari/3/konumlar': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 5, kod: 'ORN-A01', ad: null, satirSayisi: 0 }] }),
      'GET /stok/acilis-kartlari': () => json(200, { kartlar: [{ id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'kg', tur: 'hammadde', onayBekliyor: false }] }),
      'POST /stok/acilis-sayimlari/3/satirlar': (g) => json(200, { oturum: OTURUM, satir: satir({ id: 9, lotNo: 'LT-000009', ...(g as object) }) }),
    });
    ac('/stok/acilis-sayimi');
    await screen.findByText('LT-000002');
    expect(screen.queryByRole('button', { name: /Gözü bitir/ })).toBeNull();
    await sec('Raf gözü', 'A01', 'ORN-A01');
    await sec('Malzeme \\(CORE', 'mil', 'ORN mil');
    fireEvent.change(screen.getByRole('textbox', { name: /Miktar/ }), { target: { value: '12' } });
    expect(screen.queryByRole('button', { name: 'Kaydet ve bas' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazimlar(istekler)).toHaveLength(1));
    expect(screen.queryByText(/Bu cihazda yazıcı yok/)).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/etiket-merkezi'))).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Gözü bitir: 2 etiket bas' }));
    // Yazıcısız cihaz Etiket Merkezi'ni gözün basılmamış paletleriyle açar; test yönlendiricisi yalnız stok sayfalarını taşır.
    await waitFor(() => expect(screen.queryByText('LT-000002')).toBeNull());
  });
  it('M7: onay bekleyen kartlar yalnız kart onaylayana; birleştirmede yalnız aktif başka kart seçilir, seçilmeden gitmez', async () => {
    kur(() => json(500, {}));
    ac('/stok/acilis-sayimi');
    await screen.findByText('LT-000002');
    expect(screen.queryByRole('tab', { name: /Onay bekleyen kartlar/ })).toBeNull();
    cleanup();
    const KART_ONAYLAYAN: typeof DEPOCU = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'malzemeler.onayla'] };
    const istekler = sunucuKur(KART_ONAYLAYAN, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-taslak-kartlari': () => json(200, { kesildi: false, kartlar: [
        { malzemeId: 8, kimlik: 'orn-k-8', kod: 'ORN-0102', ad: 'ORN levha', birim: 'adet', tur: 'hammadde', onayDurumu: 'taslak', palet: 2, miktar: '12', logoda: false },
        { malzemeId: 9, kimlik: 'orn-k-9', kod: 'ORN-L-9', ad: 'ORN Logo pul', birim: 'adet', tur: 'sarf', onayDurumu: 'onayda', palet: 1, miktar: '30', logoda: true },
      ] }),
      'GET /stok/acilis-kartlari': () => json(200, { kartlar: [
        { id: 7, kod: 'ORN-0001', ad: 'ORN mil', birim: 'adet', tur: 'hammadde', onayBekliyor: false },
        { id: 10, kod: 'ORN-0110', ad: 'ORN mil taslak', birim: 'adet', tur: 'hammadde', onayBekliyor: true },
      ] }),
      'POST /stok/acilis-taslak-kartlari/8/birlestir': () => json(200, { tasinan: 2, yazilan: 2, bekleyen: 0, hedefKod: 'ORN-0001' }),
    });
    ac('/stok/acilis-sayimi');
    fireEvent.click(await screen.findByRole('tab', { name: /Onay bekleyen kartlar/ }));
    expect(await screen.findByText('ORN levha')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ORN-0102 kartını aç' }).getAttribute('href')).toBe('/malzemeler?kart=orn-k-8');
    expect(screen.getByText(/Logo kartı: Malzemeler'de onaylanır/)).toBeTruthy();
    // Logo'dan gelen kart birleştirilmez (Logo kaydı pasife alınmak zorunda kalırdı).
    expect(screen.getAllByRole('button', { name: 'Birleştir' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Birleştir' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Birleştir' }));
    expect(within(pencere).getByText('Birleştirilecek kartı seçin.')).toBeTruthy();
    fireEvent.change(within(pencere).getByRole('combobox', { name: /Var olan kart/ }), { target: { value: 'ORN mil' } });
    const liste = await within(pencere).findByRole('listbox', { name: /Var olan kart.* için bulunanlar/ });
    expect(within(liste).queryByRole('option', { name: /ORN mil taslak/ })).toBeNull();
    fireEvent.click(within(liste).getByRole('option', { name: /ORN-0001/ }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Birleştir' }));
    expect(await screen.findByText(/2 palet ORN-0001 kartına geçti \(2 stoğa girdi\)/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/acilis-taslak-kartlari/8/birlestir').map((i) => i.govde)).toEqual([{ hedefMalzemeId: 7 }]);
  });
  it('M8: sayan tekrar sayılacak paleti kayıtlı miktarı görmeden sayar; onaylayan iki sayıyı görüp seçer ve paleti tekrar saydırır', async () => {
    const TEKRAR = { id: 31, satirId: 1, lotNo: 'LT-000001', paletNo: 1, konumKod: 'ORN-A01', malzemeId: 7, malzemeKod: 'ORN-0001', malzemeAd: 'ORN mil', birim: 'kg' };
    const sayanIstekleri = sunucuKur(DEPOCU, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: [satir({ miktar: null, tekrar: 'bekliyor' })] }),
      'GET /stok/acilis-sayimlari/3/tekrarlar': () => json(200, { tekrarlar: [{ ...TEKRAR, durum: 'bekliyor', ilk: null, ikinci: null, ilkSayanAd: null, sayanAd: null }] }),
      'POST /stok/acilis-tekrarlari/31/say': () => json(200, { tekrarlar: [], esit: false, farkHareketi: null }),
    });
    ac('/stok/acilis-sayimi');
    expect(await screen.findByText('Tekrar sayılacak paletler')).toBeTruthy();
    expect(screen.getByText('Tekrar sayımda')).toBeTruthy();
    expect(screen.queryByText(/120/)).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Tekrar saydır' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Say' }));
    const p1 = await screen.findByRole('dialog');
    fireEvent.change(within(p1).getByRole('textbox', { name: /Sayılan miktar/ }), { target: { value: '12,5' } });
    fireEvent.click(within(p1).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/sayınız kaydedildi; onaylayan karar verecek/)).toBeTruthy();
    expect(sayanIstekleri.filter((i) => i.yol === '/stok/acilis-tekrarlari/31/say').map((i) => i.govde)).toEqual([{ miktar: '12.5' }]);
    cleanup();
    const istekler = sunucuKur(ONAYLAYAN, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: [OTURUM] }),
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: [satir({ tekrar: 'karar' }), satir({ id: 5, lotNo: 'LT-000005', paletNo: 4 })] }),
      'GET /stok/acilis-sayimlari/3/tekrarlar': () => json(200, { tekrarlar: [{ ...TEKRAR, durum: 'karar', ilk: '120', ikinci: '12.5', ilkSayanAd: 'Deneme Depocu', sayanAd: 'Deneme Müdür' }] }),
      'POST /stok/acilis-tekrarlari/31/karar': () => json(200, { tekrarlar: [], esit: null, farkHareketi: true }),
      'POST /stok/acilis-sayimi-satirlari/5/tekrar-say': () => json(200, { tekrarlar: [], esit: null, farkHareketi: null }),
    });
    ac('/stok/acilis-sayimi');
    expect(await screen.findByText('Tekrar sayım')).toBeTruthy();
    expect(screen.getByText(/120 kg · 12,5 kg/)).toBeTruthy();
    expect(screen.getByText('Tekrar sayıldı, karar bekliyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Karar ver' }));
    const p2 = await screen.findByRole('dialog');
    fireEvent.click(within(p2).getByRole('button', { name: 'Kaydet' }));
    expect(within(p2).getByText('Doğru sayıyı seçin.')).toBeTruthy();
    fireEvent.change(within(p2).getByRole('combobox', { name: /Doğru sayı/ }), { target: { value: 'ikinci' } });
    fireEvent.click(within(p2).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/LT-000001: miktar 12,5 kg oldu; fark stoğa yazıldı/)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/acilis-tekrarlari/31/karar').map((i) => i.govde)).toEqual([{ secim: 'ikinci' }]);
    // Tekrar sayımı açık palette menüde "Tekrar saydır" yok; öteki palette var.
    fireEvent.click(screen.getByRole('button', { name: 'LT-000005: diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Tekrar saydır' }));
    expect(await screen.findByText(/LT-000005 tekrar sayılacak/)).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/acilis-sayimi-satirlari/5/tekrar-say')).toBe(true);
  });

  it('4614: sayım yeri araması rafı önce getirir; raf seçilince rafla başlar; süren sayım yeriyle görünür; göz kutusu sayımın yerinden arar', async () => {
    const BITMIS = { ...OTURUM, id: 9, durum: 'bitti' as const };
    let acildi = false;
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/acilis-sayimlari': () => json(200, { oturumlar: acildi ? [OTURUM, { ...OTURUM, id: 4, kapsamTur: 'goz', rafId: null, haritaRafId: null, rafKod: null, konumId: 6, konumKod: 'ORN-Z1', yer: 'Göz ORN-Z1 · ORN-D' }] : [BITMIS] }),
      'GET /stok/acilis-yerleri': () => json(200, { yerler: [
        { tur: 'raf', id: 4, haritaRafi: true, kod: 'A', ad: null, depoId: 1, depoKod: 'ORN-D', gozSayisi: 12, acikSayimId: null },
        { tur: 'goz', id: 6, haritaRafi: false, kod: 'ORN-Z1', ad: 'Zemin', depoId: 1, depoKod: 'ORN-D', gozSayisi: 1, acikSayimId: null },
        { tur: 'depo', id: 2, haritaRafi: false, kod: 'ORN-B', ad: 'ORN Bölüm', depoId: 2, depoKod: 'ORN-B', gozSayisi: 30, acikSayimId: null },
      ] }),
      'POST /stok/acilis-sayimlari': () => { acildi = true; return json(200, { oturum: OTURUM, satirlar: [], baskiKipi: 'hemen' }); },
      'GET /stok/acilis-sayimlari/3': () => json(200, { oturum: OTURUM, satirlar: [], baskiKipi: 'hemen' }),
      'GET /stok/acilis-sayimlari/3/konumlar': () => json(200, { sonuclar: [{ tur: 'konum', konumId: 5, kod: 'ORN-A01', ad: null, satirSayisi: 0 }] }),
    });
    ac('/stok/acilis-sayimi');
    const baslat = await screen.findByRole('button', { name: 'Sayımı başlat' });
    expect(baslat.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: /Sayım yeri/ }), { target: { value: 'A' } });
    const liste = await screen.findByRole('listbox', { name: /^Sayım yeri.* için bulunanlar/ });
    const secenekler = within(liste).getAllByRole('option');
    expect(secenekler[0]!.textContent).toMatch(/Raf A/);
    expect(secenekler[0]!.textContent).toMatch(/12 göz/);
    expect(secenekler[2]!.textContent).toMatch(/Depo ORN Bölüm/);
    fireEvent.click(secenekler[0]!);
    expect(await screen.findByText(/12 göz; gözler arasında serbest geçilir/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sayımı başlat' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/acilis-sayimlari')?.govde).toEqual({ haritaRafId: 4 }));
    expect(await screen.findByText(/Raf A · ORN-D · başladı/)).toBeTruthy();
    await screen.findByRole('combobox', { name: /Raf gözü/ });
    await sec('Raf gözü', 'A01', 'ORN-A01');
    expect(istekler.some((i) => i.yol.startsWith('/stok/acilis-sayimlari/3/konumlar?q='))).toBe(true);
    expect(istekler.some((i) => i.yol.startsWith('/stok/ara'))).toBe(false);
  });
});
