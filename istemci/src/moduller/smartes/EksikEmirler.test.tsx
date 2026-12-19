import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { EksikEmirAlCevabi, EksikEmirlerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { SmartesEksikTablosu } from './EksikEmirler.tsx';

// 4556: "SmartES'te eksik" tablosu. Sunucu cevapları sahte (ORN-); yetkisi olmayan düğmeyi görmez, nedeni görür.
const ACAN: Kullanici = { id: 1, ad: 'Deneme Planlamaci', islemler: ['sayfa.uretim-emirleri', 'uretim-emirleri.emir-ac'] };
const OKUYUCU: Kullanici = { id: 2, ad: 'Deneme Okuyucu', islemler: ['sayfa.uretim-emirleri'] };
type Grup = EksikEmirlerCevabi['gruplar'][number];
const BILGISIZ = {
  yokSayildi: null, alinanEmir: null, takipNo: null, istasyonlar: [], makineler: [], uretilen: null, ilerleme: null, tahminiBitis: null, isEmriTarihi: null, ilkGorulme: null, sonGuncelleme: null, smartesProje: null, coreProje: null, projeBilgisi: null, acikEmirler: [],
} satisfies Partial<Grup>;
const satir = (smartesId: number, operasyon: string, opNo: number | null, eksikler: string[]): Grup['satirlar'][number] => ({
  smartesId, no: `ORN-IE-${String(smartesId)}`, operasyon, istasyon: 'ORN-IST', makine: 'ORN-M01', adet: 10, uretilen: 0, bitti: false, opNo, eksikler,
});
const KARTSIZ: Grup = {
  ...BILGISIZ, istasyonlar: ['ORN-IST'], makineler: ['ORN-M01', 'ORN-M02'], uretilen: 6, ilerleme: 41.7, tahminiBitis: '2026-12-19T12:00:00Z',
  isEmriTarihi: '2026-12-14T06:00:00Z', ilkGorulme: '2026-12-14T07:00:00Z', sonGuncelleme: '2026-12-17T08:00:00Z',
  grup: 'ORN-IE-1', takipNo: 'ORN-TK-1', stok: 'ORN-STK-1', stokAdi: 'ORN mil', kart: null, adet: 10, termin: null, eksikler: ['kart-yok'], rota: null,
  satirlar: [satir(1, 'ORN-TRN10', null, ['kart-yok'])],
};
const ADIMSIZ: Grup = {
  ...BILGISIZ, grup: 'ORN-IE-2', stok: 'ORN-STK-2', stokAdi: 'ORN flans', kart: { id: 5, kod: 'ORN-K-2', ad: 'ORN flans' }, adet: 4, termin: null, eksikler: ['rota-adimi'],
  rota: [
    { opNo: 10, ad: 'Tornalama', sira: 1, sayimsiz: false, smartesKodu: 'TRN10' }, { opNo: 20, ad: 'Fason kaplama', sira: 2, sayimsiz: true, smartesKodu: 'KAP10' },
    { opNo: 30, ad: 'Frezeleme', sira: 3, sayimsiz: false, smartesKodu: null },
  ],
  satirlar: [satir(2, 'ORN-TRN10', 10, []), satir(3, 'ORN-XYZ', null, ['rota-adimi'])],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yol: string; yontem: string; govde: unknown; kimlik: string | undefined }

const SIRADA: Grup = {
  ...BILGISIZ, grup: 'ORN-IE-4', stok: 'ORN-STK-3', stokAdi: null, kart: { id: 6, kod: 'ORN-K-3', ad: null }, adet: 2, termin: null, eksikler: [], rota: null,
  satirlar: [satir(4, 'ORN-FRZ10', 10, [])],
};

type ListeCevabi = (q: URLSearchParams) => EksikEmirlerCevabi;
// Sahte sunucu süzgeci sunucunun kuralıyla aynı biçimde yapar (küme ilk eksikten; yok sayılan yalnız kendi kümesinde; arama makinede de).
const KUME: Record<string, string> = {
  'kart-yok': 'kart', 'stok-yok': 'kart', 'kart-ad': 'kart', 'kart-farkli': 'kart', 'rota-adimi': 'rota', 'rota-yok': 'rota', 'operasyon-tipi': 'rota', 'emir-acik': 'core',
};
const kume = (g: Grup) => (g.yokSayildi !== null ? 'yok-say' : g.eksikler.length === 0 ? 'sirada' : (KUME[g.eksikler[0]!.split(':')[0]!] ?? 'diger'));
const sabitListe = (gruplar: Grup[]): ListeCevabi => (q) => {
  const ara = (q.get('ara') ?? '').toLocaleLowerCase('tr-TR');
  const bulunan = gruplar.filter((g) => [g.grup, ...g.makineler].some((x) => x.toLocaleLowerCase('tr-TR').includes(ara)));
  const eksik = q.get('eksik') ?? '';
  const secilen = bulunan.filter((g) => (eksik === '' ? g.yokSayildi === null : kume(g) === eksik));
  return {
    durum: 'acik', toplam: secilen.length, yokSayilan: bulunan.filter((g) => g.yokSayildi !== null).length, sayfa: 1, sayfaBoyu: 100, gruplar: secilen,
    kumeler: [{ deger: '', sayi: bulunan.filter((g) => g.yokSayildi === null).length }, ...['sirada', 'kart', 'rota', 'core', 'diger', 'yok-say'].map((k) => ({ deger: k, sayi: bulunan.filter((g) => kume(g) === k).length }))],
  };
};
const sayac = () => document.querySelector('.tc-emir-sayac')?.textContent;
function ciz(kullanici: Kullanici, al: EksikEmirAlCevabi = { tur: 'bekle', eksikler: ['kart-yok'] }, gruplar: Grup[] = [KARTSIZ, ADIMSIZ], cevap: ListeCevabi = sabitListe(gruplar)) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yol, yontem, govde: secenek?.body ? JSON.parse(String(secenek.body)) : undefined, kimlik: (secenek?.headers as Record<string, string> | undefined)?.['istek-kimligi'] });
    if (yol === '/oturum') return json(200, { kullanici } satisfies OturumCevabi);
    if (yol.startsWith('/smartes/eksik-emirler?')) return json(200, cevap(new URLSearchParams(yol.split('?')[1])));
    if (yol === '/smartes/eksik-emirler/proje-secenekleri') return json(200, { projeler: [{ id: 7, kod: 'ORN.P7', ad: 'ORN proje' }] });
    if (yontem === 'POST' && yol.endsWith('/al')) return json(200, al);
    if (yontem === 'POST' && /\/(yok-say|geri-al)$/.test(yol)) return json(200, { tur: yol.endsWith('/yok-say') ? 'yok-say' : 'geri-al' });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><SmartesEksikTablosu /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const satiri = (metin: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(metin) !== null)!;

describe("SmartES'te eksik (4556)", () => {
  it('okuyucu düğme görmez; ne eksik ve yetki nedeni yazılır', async () => {
    ciz(OKUYUCU);
    await screen.findByText('ORN-IE-1');
    expect(screen.queryByRole('button', { name: 'CORE’a al' })).toBeNull();
    expect(within(satiri('ORN-IE-1')).getByText('Kart bağlı değil')).toBeTruthy();
    expect(within(satiri('ORN-IE-1')).getByText(/Karta bağla \(malzeme kartı yazma yetkisi gerekir\)/)).toBeTruthy();
    expect(within(satiri('ORN-IE-2')).getByText(/Elle bağla \(üretim emri açma yetkisi gerekir\)/)).toBeTruthy();
  });

  it('CORE’a al tekrar korumalı komutu gönderir; eksik sürerse nedeni bildirir', async () => {
    const istekler = ciz(ACAN);
    await screen.findByText('ORN-IE-1');
    fireEvent.click(within(satiri('ORN-IE-1')).getByRole('button', { name: 'CORE’a al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    const post = istekler.find((i) => i.yontem === 'POST')!;
    expect(post.yol).toBe('/smartes/eksik-emirler/ORN-IE-1/al');
    expect(post.govde).toEqual({ elle: [], malzemeId: null });
    expect(post.kimlik).toBeTruthy();
    expect(await screen.findByText(/Açılmadı: Kart bağlı değil/)).toBeTruthy();
  });

  it('elle bağ: sayılmayan adım seçilemez, seçilen adım gövdeye girer', async () => {
    const istekler = ciz(ACAN, { tur: 'acildi', emir: { id: 9, no: 'ORN-UE-9' }, uyarilar: [] });
    await screen.findByText('ORN-IE-2');
    fireEvent.click(within(satiri('ORN-IE-2')).getByRole('button', { name: 'Elle bağla' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-2/ });
    const secim = within(pencere).getByRole('combobox', { name: 'ORN-XYZ için rota adımı' });
    expect(within(secim).queryByRole('option', { name: /Fason/ })).toBeNull();
    fireEvent.change(secim, { target: { value: '30' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Elle bağla ve CORE’a al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ elle: [{ smartesId: 3, opNo: 30 }], malzemeId: null });
    expect(await screen.findByText(/CORE emri açıldı: ORN-UE-9/)).toBeTruthy();
  });

  // 4608: rota adımı etiketinde SmartES kodu (tür içi sıra); kodsuz adımda parantez yok.
  it('4608: elle bağ seçeneklerinde ve kuralla bağlı satırda SmartES kodu', async () => {
    ciz(ACAN);
    await screen.findByText('ORN-IE-2');
    fireEvent.click(within(satiri('ORN-IE-2')).getByRole('button', { name: 'Elle bağla' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-2/ });
    const secim = within(pencere).getByRole('combobox', { name: 'ORN-XYZ için rota adımı' });
    expect(within(secim).getByRole('option', { name: 'OP 10 Tornalama (TRN10)' })).toBeTruthy();
    expect(within(secim).getByRole('option', { name: 'OP 30 Frezeleme' })).toBeTruthy();
  });

  // 4607 md2: kuralla bağlı satır da seçilir (seçili değer kuralın adımı).
  it('4607: kuralla bağlı satırda seçim kuralın adımında; kuraldan farklı seçilen elle gider', async () => {
    const istekler = ciz(ACAN, { tur: 'acildi', emir: { id: 9, no: 'ORN-UE-9' }, uyarilar: [] });
    await screen.findByText('ORN-IE-2');
    fireEvent.click(within(satiri('ORN-IE-2')).getByRole('button', { name: 'Elle bağla' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-2/ });
    const kurallaBagli = within(pencere).getByRole('combobox', { name: 'ORN-TRN10 için rota adımı' }) as HTMLSelectElement;
    expect(kurallaBagli.value).toBe('10');
    expect(within(kurallaBagli).getByRole('option', { name: 'Kuralla' })).toBeTruthy();
    expect(within(kurallaBagli).getByRole('option', { name: 'OP 10 Tornalama (TRN10)' })).toBeTruthy();
    expect(within(kurallaBagli).getByRole('option', { name: 'OP 30 Frezeleme' })).toBeTruthy();
    expect(within(pencere).queryByText('Elle')).toBeNull();
    fireEvent.change(kurallaBagli, { target: { value: '30' } });
    expect(within(pencere).getByText('Elle')).toBeTruthy();
    fireEvent.change(within(pencere).getByRole('combobox', { name: 'ORN-XYZ için rota adımı' }), { target: { value: '10' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Elle bağla ve CORE’a al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ elle: [{ smartesId: 2, opNo: 30 }, { smartesId: 3, opNo: 10 }], malzemeId: null });
  });

  it('4607: kuralın adımı yeniden seçilirse elle bağ kalkar (Kuralla ile aynı); yetkisiz kişi düz metin görür', async () => {
    const istekler = ciz(ACAN, { tur: 'acildi', emir: { id: 9, no: 'ORN-UE-9' }, uyarilar: [] });
    await screen.findByText('ORN-IE-2');
    fireEvent.click(within(satiri('ORN-IE-2')).getByRole('button', { name: 'Elle bağla' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-2/ });
    const kurallaBagli = within(pencere).getByRole('combobox', { name: 'ORN-TRN10 için rota adımı' }) as HTMLSelectElement;
    fireEvent.change(kurallaBagli, { target: { value: '30' } });
    fireEvent.change(kurallaBagli, { target: { value: '10' } });
    expect(kurallaBagli.value).toBe('10');
    fireEvent.change(within(pencere).getByRole('combobox', { name: 'ORN-XYZ için rota adımı' }), { target: { value: '30' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Elle bağla ve CORE’a al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ elle: [{ smartesId: 3, opNo: 30 }], malzemeId: null });
    cleanup();
    ciz(OKUYUCU);
    await screen.findByText('ORN-IE-2');
    fireEvent.click(satiri('ORN-IE-2'));
    const okunan = await screen.findByRole('dialog', { name: /ORN-IE-2/ });
    expect(within(okunan).queryByRole('combobox', { name: /için rota adımı/ })).toBeNull();
    expect(within(okunan).getByText('OP 10 Tornalama (TRN10)')).toBeTruthy();
  });

  // 4583: ortak tablo düzeni ve SmartES'ten okunan sütunlar.
  it('SmartES bilgileri sütunlarda: istasyon, makine, ilerleme, tarihler, CORE kartı', async () => {
    const istekler = ciz(OKUYUCU);
    await screen.findByText('ORN-IE-1');
    expect(istekler.find((i) => i.yol.startsWith('/smartes/eksik-emirler?'))!.yol).toContain('sayfaBoyu=100');
    const basliklar = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    for (const b of ['CORE kartı', 'İstasyon', 'Makine', 'Üretilen', 'İlerleme', 'İş emri tarihi', 'Tahmini bitiş', 'İlk görülme', 'SmartES güncelleme']) {
      expect(basliklar.some((x) => x.includes(b)), b).toBe(true);
    }
    const r = satiri('ORN-IE-1');
    expect(within(r).getByText('ORN-M01, ORN-M02')).toBeTruthy();
    expect(within(r).getByText('%42')).toBeTruthy();
    expect(within(satiri('ORN-IE-2')).getByText('ORN-K-2')).toBeTruthy();
  });

  // 4584: grup SmartES iş emri numarasıdır; takip no yalnız bilgi sütunu; stok kodu ve adı ayrı sütun.
  it('4584: kartı eksik grupta pencere yalnız bu alım için kart seçtirir, yeni malzeme bağlantısı var; kartlı grupta yok', async () => {
    ciz(ACAN);
    await screen.findByText('ORN-IE-1');
    fireEvent.click(satiri('ORN-IE-1'));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-1/ });
    expect(within(pencere).getByRole('button', { name: 'Yalnız bu alım için kart' })).toBeTruthy();
    expect(within(pencere).getByRole('link', { name: 'Yeni malzeme aç' })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: /Kapat/ }));
    fireEvent.click(satiri('ORN-IE-2'));
    const ikinci = await screen.findByRole('dialog', { name: /ORN-IE-2/ });
    expect(within(ikinci).queryByRole('button', { name: 'Yalnız bu alım için kart' })).toBeNull();
  });

  it('4584 md4: SmartES ve CORE projesi sütunda; pencerede proje varsayılan eşleşen, elle seçilen ya da projesiz gövdeye girer', async () => {
    const PROJELI: Grup = { ...SIRADA, grup: 'ORN-IE-6', smartesProje: 'ORN.P1', coreProje: { id: 1, kod: 'ORN.P1', ad: 'ORN bir' }, satirlar: [satir(6, 'ORN-TRN10', 10, [])] };
    const ESLESMEYEN: Grup = { ...SIRADA, grup: 'ORN-IE-7', smartesProje: 'ORN.YOK', projeBilgisi: "SmartES projesi ORN.YOK CORE'da yok; projesiz açılır.", satirlar: [satir(7, 'ORN-TRN10', 10, [])] };
    const istekler = ciz(ACAN, { tur: 'acildi', emir: { id: 1, no: 'ORN-E1' }, uyarilar: [] }, [PROJELI, ESLESMEYEN]);
    await screen.findByText('ORN-IE-6');
    expect(within(satiri('ORN-IE-6')).getAllByText('ORN.P1').length).toBe(2);
    expect(within(satiri('ORN-IE-7')).getByText('Eşleşmedi')).toBeTruthy();
    fireEvent.click(satiri('ORN-IE-6'));
    let pencere = await screen.findByRole('dialog', { name: /ORN-IE-6/ });
    const secim = within(pencere).getByLabelText('Emrin projesi') as HTMLSelectElement;
    expect(secim.options[0]?.text).toBe('SmartES projesiyle: ORN.P1');
    fireEvent.click(within(pencere).getByRole('button', { name: 'CORE’a al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/smartes/eksik-emirler/ORN-IE-6/al')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/smartes/eksik-emirler/ORN-IE-6/al')?.govde).toEqual({ elle: [], malzemeId: null });
    fireEvent.click(satiri('ORN-IE-7'));
    pencere = await screen.findByRole('dialog', { name: /ORN-IE-7/ });
    expect(within(pencere).getByText("SmartES projesi ORN.YOK CORE'da yok; projesiz açılır.")).toBeTruthy();
    const ikinci = within(pencere).getByLabelText('Emrin projesi') as HTMLSelectElement;
    await waitFor(() => { expect(ikinci.options.length).toBe(3); });
    fireEvent.change(ikinci, { target: { value: '7' } });
    expect(within(pencere).getByText('Elle seçilen: ORN.P7 - ORN proje')).toBeTruthy();
    expect(within(pencere).queryByText("SmartES projesi ORN.YOK CORE'da yok; projesiz açılır.")).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'CORE’a al' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/smartes/eksik-emirler/ORN-IE-7/al')?.govde).toEqual({ elle: [], malzemeId: null, projeId: 7 }); });
  });

  it('4584: Yok say gerekçe ister ve gövdeye girer; yok sayılan grup yalnız kendi süzgecinde, Geri al gönderir', async () => {
    const YOK_SAYILAN: Grup = { ...SIRADA, grup: 'ORN-IE-5', yokSayildi: { gerekce: 'ORN aparat', kisi: 'ORN kişi', zaman: '2026-12-17T09:00:00Z' }, satirlar: [satir(5, 'ORN-TRN10', 10, [])] };
    const istekler = ciz(ACAN, undefined, [KARTSIZ, YOK_SAYILAN]);
    await screen.findByText('ORN-IE-1');
    expect(screen.queryByText('ORN-IE-5')).toBeNull();
    const cipler = screen.getByRole('group', { name: 'Eksiğe göre süz' });
    fireEvent.click(within(cipler).getByRole('button', { name: 'Yok sayılan 1' }));
    await screen.findByText('ORN-IE-5');
    expect(within(satiri('ORN-IE-5')).getByText('Yok sayıldı: ORN aparat')).toBeTruthy();
    fireEvent.click(within(satiri('ORN-IE-5')).getByRole('button', { name: 'Geri al' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-5/ });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/smartes/eksik-emirler/ORN-IE-5/geri-al')).toBe(true); });
    fireEvent.click(within(cipler).getByRole('button', { name: /Hepsi/ }));
    await screen.findByText('ORN-IE-1');
    fireEvent.click(satiri('ORN-IE-1'));
    const ikinci = await screen.findByRole('dialog', { name: /ORN-IE-1/ });
    const dugme = within(ikinci).getByRole('button', { name: 'Yok say' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(ikinci).getByRole('textbox', { name: /Yok sayma gerekçesi/ }), { target: { value: ' ORN genel stok ' } });
    fireEvent.click(dugme);
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/smartes/eksik-emirler/ORN-IE-1/yok-say')?.govde).toEqual({ gerekce: 'ORN genel stok' }); });
  });

  // 4619 (karar a): alınmış emirde kalan sayım farkı eksik olarak görünür; alma, kart ve yok say yoktur, emre gidilir.
  it('4619: alınmış emirde sayım farkı satırda; CORE’a al ve Yok say yok, Emri aç emre götürür', async () => {
    const fark = 'Sayım farkı: 6 adet (SmartES 6, CORE 0)';
    const ALINAN: Grup = { ...SIRADA, grup: 'ORN-IE-7', alinanEmir: { id: 42 }, eksikler: [`gecmis-sayim: ${fark}`], satirlar: [satir(7, 'ORN-TRN10', 10, [`gecmis-sayim: ${fark}`])] };
    ciz(ACAN, undefined, [KARTSIZ, ALINAN]);
    await screen.findByText('ORN-IE-7');
    const s = satiri('ORN-IE-7');
    expect(within(s).getByText(fark)).toBeTruthy();
    expect(within(s).queryByRole('button', { name: 'CORE’a al' })).toBeNull();
    // Ne yapılmalı ve İşlem (kartta da görünen) sütunlarında emre bağlantı.
    expect(within(s).getAllByRole('link', { name: 'Emri aç' }).map((l) => l.getAttribute('href'))).toEqual(['/uretim-emirleri/42', '/uretim-emirleri/42']);
    expect(within(satiri('ORN-IE-1')).getByRole('button', { name: 'CORE’a al' })).toBeTruthy();
    fireEvent.click(s);
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-7/ });
    expect(within(pencere).getByText(/fark kendiliğinden yazılmaz; emirde elle geçmiş girişle kapatın/)).toBeTruthy();
    expect(within(pencere).getByRole('link', { name: 'Emri aç' }).getAttribute('href')).toBe('/uretim-emirleri/42');
    expect(within(pencere).queryByRole('button', { name: /CORE’a al/ })).toBeNull();
    expect(within(pencere).queryByRole('button', { name: 'Yok say' })).toBeNull();
    expect(within(pencere).queryByRole('combobox', { name: 'Emrin projesi' })).toBeNull();
    // Kartlı ama rotasız görünen alınmış grupta da kart seçimi ve rota bağlantısı yok (emir zaten açık).
    expect(within(pencere).queryByRole('link', { name: 'Rotayı aç' })).toBeNull();
    expect(within(pencere).queryByText('Yalnız bu alım için kart')).toBeNull();
  });

  it('stok kodu ve stok adı ayrı sütunda, takip no ayrı bilgi sütununda', async () => {
    ciz(OKUYUCU);
    await screen.findByText('ORN-IE-1');
    const basliklar = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    for (const b of ['Stok kodu', 'Stok adı', 'Takip no']) expect(basliklar.some((x) => x.includes(b)), b).toBe(true);
    const r = satiri('ORN-IE-1');
    expect(within(r).getByText('ORN-STK-1')).toBeTruthy();
    expect(within(r).getByText('ORN mil')).toBeTruthy();
    expect(within(r).getByText('ORN-TK-1')).toBeTruthy();
    expect(within(r).queryByText('ORN-STK-1 - ORN mil')).toBeNull();
  });

  it('eksik çipleri sayıyla; seçilen çip yalnız o eksikteki grupları bırakır, sayaç süzüleni yazar', async () => {
    ciz(OKUYUCU, undefined, [KARTSIZ, ADIMSIZ, SIRADA]);
    await screen.findByText('ORN-IE-1');
    const cipler = screen.getByRole('group', { name: 'Eksiğe göre süz' });
    expect(within(cipler).getAllByRole('button').map((b) => b.textContent)).toEqual(['Hepsi 3', 'Sırada 1', 'Kart 1', 'Rota ve operasyon 1']);
    fireEvent.click(within(cipler).getByRole('button', { name: 'Kart 1' }));
    // 4597: çip sunucuya gider; sayaç süzülmüş toplamdır.
    await waitFor(() => { expect(screen.queryByText('ORN-IE-2')).toBeNull(); });
    expect(screen.queryByText('ORN-IE-4')).toBeNull();
    expect(screen.getByText('ORN-IE-1')).toBeTruthy();
    expect(sayac()).toBe('1 SmartES emri');
    fireEvent.click(within(cipler).getByRole('button', { name: 'Sırada 1' }));
    expect(await screen.findByText('ORN-IE-4')).toBeTruthy();
    expect(screen.queryByText('ORN-IE-1')).toBeNull();
  });

  it('arama sunucuya gider ve sunucunun bulduğu kalır (makine)', async () => {
    const istekler = ciz(OKUYUCU, undefined, [KARTSIZ, ADIMSIZ, SIRADA]);
    await screen.findByText('ORN-IE-1');
    fireEvent.change(screen.getByRole('searchbox', { name: 'SmartES emirlerinde ara' }), { target: { value: 'orn-m02' } });
    await waitFor(() => { expect(screen.queryByText('ORN-IE-2')).toBeNull(); });
    expect(screen.getByText('ORN-IE-1')).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('ara=orn-m02'))).toBe(true);
  });

  it('4598: açık CORE emri eksiği emir numarasıyla yazılır; pencerede engelleyen emirler bağlantılı, "Bu ayrı bir iş" gerekçesiz gönderilmez, gerekçeyle gövdeye girer', async () => {
    const ACIK: Grup = {
      ...SIRADA, grup: 'ORN-IE-8', eksikler: ["core-acik-emir: ORN-UE-16 (SmartES'e gitmedi)"], satirlar: [satir(8, 'ORN-TRN10', 10, ["core-acik-emir: ORN-UE-16 (SmartES'e gitmedi)"])],
      acikEmirler: [{ id: 85, no: 'ORN-UE-16', adet: 10, durum: 'planli', teslim: null }],
    };
    const istekler = ciz(ACAN, { tur: 'acildi', emir: { id: 90, no: 'ORN-UE-90' }, uyarilar: [] }, [ACIK]);
    await screen.findByText('ORN-IE-8');
    expect(within(satiri('ORN-IE-8')).getByText("Aynı parçanın CORE emri açık: ORN-UE-16 (SmartES'e gitmedi); çift sayım olmasın")).toBeTruthy();
    fireEvent.click(within(satiri('ORN-IE-8')).getByRole('button', { name: 'Engelleyen emri gör' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-8/ });
    expect(within(pencere).getByRole('link', { name: 'ORN-UE-16' }).getAttribute('href')).toBe('/uretim-emirleri/85');
    const al = within(pencere).getByRole('button', { name: 'CORE’a al' }) as HTMLButtonElement;
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'Bu ayrı bir iş; yine de aç' }));
    expect(al.disabled).toBe(true);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Neden ayrı iş/ }), { target: { value: 'kısa' } });
    expect(al.disabled).toBe(true);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Neden ayrı iş/ }), { target: { value: '  ORN ikinci parti siparişi ' } });
    expect(al.disabled).toBe(false);
    fireEvent.click(al);
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/smartes/eksik-emirler/ORN-IE-8/al')?.govde).toEqual({ elle: [], malzemeId: null, ayriIs: { gerekce: 'ORN ikinci parti siparişi' } }); });
  });

  it('4598: işaret kaldırılınca ayrı iş gövdeye girmez; açık emir eksiği olmayan grupta kutu yok', async () => {
    const ACIK: Grup = {
      ...SIRADA, grup: 'ORN-IE-9', eksikler: ["core-acik-emir: ORN-UE-16 (SmartES'e gitmedi)"], satirlar: [satir(9, 'ORN-TRN10', 10, [])],
      acikEmirler: [{ id: 85, no: 'ORN-UE-16', adet: 10, durum: 'planli', teslim: null }],
    };
    const istekler = ciz(ACAN, undefined, [ACIK, KARTSIZ]);
    await screen.findByText('ORN-IE-9');
    fireEvent.click(satiri('ORN-IE-9'));
    const pencere = await screen.findByRole('dialog', { name: /ORN-IE-9/ });
    const kutu = within(pencere).getByRole('checkbox', { name: 'Bu ayrı bir iş; yine de aç' });
    fireEvent.click(kutu);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Neden ayrı iş/ }), { target: { value: 'ORN ikinci parti siparişi' } });
    fireEvent.click(kutu);
    fireEvent.click(within(pencere).getByRole('button', { name: 'CORE’a al' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/smartes/eksik-emirler/ORN-IE-9/al')?.govde).toEqual({ elle: [], malzemeId: null }); });
    fireEvent.click(within(pencere).getByRole('button', { name: /Kapat/ }));
    fireEvent.click(satiri('ORN-IE-1'));
    const ikinci = await screen.findByRole('dialog', { name: /ORN-IE-1/ });
    expect(within(ikinci).queryByRole('checkbox', { name: 'Bu ayrı bir iş; yine de aç' })).toBeNull();
  });
});

// 4597: arama, eksik çipi ve CSV bütün listede (sunucu). 4616: sütun süzgeci de bütün listede; yalnız sıralama açık sayfada kalır.
describe("SmartES'te eksik: sunucuda arama (4597)", () => {
  const cok = (n: number): Grup[] => Array.from({ length: n }, (_x, i) => ({ ...KARTSIZ, grup: `ORN-IE-${String(1000 + i)}`, satirlar: [satir(1000 + i, 'ORN-TRN10', null, ['kart-yok'])] }));
  const tumu = cok(150);
  const sunucu: ListeCevabi = (q) => {
    const ara = q.get('ara') ?? '';
    const bulunan = tumu.filter((g) => g.grup.includes(ara));
    const sayfa = Number(q.get('sayfa'));
    return {
      durum: 'acik', toplam: q.get('eksik') === 'rota' ? 0 : bulunan.length, yokSayilan: 0, sayfa, sayfaBoyu: 100,
      kumeler: [{ deger: '', sayi: bulunan.length }, { deger: 'kart', sayi: bulunan.length }, { deger: 'rota', sayi: 3 }],
      gruplar: q.get('eksik') === 'rota' ? [] : bulunan.slice((sayfa - 1) * 100, sayfa * 100),
    };
  };
  const listeIstekleri = (istekler: Istek[]) => istekler.filter((i) => i.yol.startsWith('/smartes/eksik-emirler?')).map((i) => new URLSearchParams(i.yol.split('?')[1]));

  it('arama kutusuna yazılan değer isteğe ara olarak gider; başka sayfadaki emir bulunur; sayfa 1\'e döner', async () => {
    const istekler = ciz(OKUYUCU, undefined, [], sunucu);
    await screen.findByText('ORN-IE-1000');
    expect(screen.queryByText('ORN-IE-1149')).toBeNull();
    expect(sayac()).toBe('150 SmartES emri');
    expect(screen.getByText(/Sıralama yalnız bu sayfada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    // Sayfa 2 ORN-IE-1149'u zaten gösterir: aramanın sonucu metinle değil, aramalı isteğin cevabıyla (sayaç) beklenir. Arama 300 ms
    // gecikmeyle gider; yüklü CI'da varsayılan 1 sn bekleme yetmeyebilir.
    expect(await screen.findByText('ORN-IE-1149')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'SmartES emirlerinde ara' }), { target: { value: 'ORN-IE-1149' } });
    await waitFor(() => { expect(sayac()).toBe('1 SmartES emri'); }, { timeout: 5000 });
    expect(screen.getByText('ORN-IE-1149')).toBeTruthy();
    const son = listeIstekleri(istekler).at(-1)!;
    expect([son.get('ara'), son.get('sayfa')]).toEqual(['ORN-IE-1149', '1']);
    expect(screen.queryByText(/Sıralama yalnız bu sayfada/)).toBeNull();
  });

  it('4616: sütun süzgeci bütün listeye uygulanır; öbür sayfadaki eşleşme öne gelir, sayfa 1\'e döner', async () => {
    const istekler = ciz(OKUYUCU, undefined, [], sunucu);
    await screen.findByText('ORN-IE-1000');
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki sayfa' }));
    await waitFor(() => { expect(screen.getAllByText('ORN-IE-1100').length).toBeGreaterThan(0); }, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'SmartES emri sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'SmartES emri süzgeci' }), { target: { value: 'ORN-IE-1120' } });
    // Sayfa 1'e dönülür ve 2. sayfadaki eşleşme yine görünür: süzgeç için bütün liste bir kez toplanır.
    await waitFor(() => { expect(within(screen.getByRole('navigation', { name: 'Sayfalar' })).getByRole('status').textContent).toBe('1 kayıttan 1–1'); }, { timeout: 5000 });
    expect(sayac()).toBe('1 / 150 SmartES emri');
    expect(screen.getAllByText('ORN-IE-1120').length).toBeGreaterThan(0);
    expect(listeIstekleri(istekler).filter((q) => q.get('sayfa') === '2').length).toBe(2);
    expect(listeIstekleri(istekler).at(-1)!.get('sayfa')).toBe('2');
    expect(screen.queryByText(/Sıralama yalnız bu sayfada/)).toBeNull();
  });

  it('eksik çipi isteğe eksik olarak gider, sayıları sunucunun kümelerinden; boşsa Süzgeci temizle hepsini kaldırır', async () => {
    const istekler = ciz(OKUYUCU, undefined, [], sunucu);
    await screen.findByText('ORN-IE-1000');
    expect(screen.getByRole('button', { name: 'Kart 150' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rota ve operasyon 3' }));
    expect(await screen.findByText('Süzgeçle eşleşen SmartES emri yok')).toBeTruthy();
    expect(listeIstekleri(istekler).at(-1)!.get('eksik')).toBe('rota');
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(await screen.findByText('ORN-IE-1000')).toBeTruthy();
    expect(listeIstekleri(istekler).at(-1)!.get('eksik')).toBeNull();
  });

  it('CSV bütün süzülmüş listeyi sayfa sayfa toplar (açık sayfa değil)', async () => {
    const indirilen: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: (b: Blob) => { indirilen.push(b); return 'blob:deneme'; }, revokeObjectURL: () => {} }));
    const istekler = ciz(OKUYUCU, undefined, [], sunucu);
    await screen.findByText('ORN-IE-1000');
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
    await waitFor(() => { expect(indirilen.length).toBe(1); });
    expect(listeIstekleri(istekler).filter((q) => q.get('sayfa') === '2').length).toBe(1);
    const metin = await new Promise<string>((coz) => { const o = new FileReader(); o.onload = () => { coz(o.result as string); }; o.readAsText(indirilen[0]!); });
    expect(metin).toContain('ORN-IE-1149');
    expect(metin.trim().split('\n').length).toBe(151);
  });
});
