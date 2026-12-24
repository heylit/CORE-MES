import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { RfqAyrintisi, RfqBelgeleriCevabi, RfqToplantilariCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import { kirliAdlar } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { baslikDurumOnerisi, goNoGoOnerileri } from './rfq-gorunum.ts';
import { YAZAR, DEGERLENDIRICI, KARARCI, RFQ, BASLIKLAR_UYGUN, DEGERLENDIRME, KARAR_BEKLEYEN, SABLONLAR, json, sunucuKur, ac, yazmalar, soru } from './test-ortak.tsx';

// Kartların yerinde düzenlenmesi, RFQ içinden dosya ve toplantı, geçmiş aşama düzeltmesi (4001).

// Testte PDF yerleşik yazı tipiyle basılır (tarayıcıda uygulamayla gelen TTF indirilir).
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4001 yerinde düzenleme', () => {
  const dosyaAc = (ad: string): File => Object.assign(new File(['x'], ad), { arrayBuffer: async () => new ArrayBuffer(1) });
  const BOS_BELGELER = { teklifNo: null, teklifSurumNo: null, belgeler: [] } satisfies RfqBelgeleriCevabi;

  it('4001-6 a: RFQ içinden dosya eklenir; tür ve müşteri revizyonu yüklerken seçilir, yüklenen dosya etiketlenir', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BOS_BELGELER);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: 5 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(200, { id: 77, ad: 'ORN-cizim.step' });
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/belge-etiketle') return json(200, BOS_BELGELER);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = within((await screen.findByRole('heading', { name: 'Belgeler' })).closest('.tc-kart')!);
    fireEvent.click(await kart.findByRole('button', { name: 'Dosya ekle' }));
    const alan = await screen.findByRole('form', { name: 'Dosya ekle' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText('Dosya seçin.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(alan).getByLabelText(/^Dosya/), { target: { files: [dosyaAc('ORN-cizim.step')] } });
    fireEvent.change(within(alan).getByRole('combobox', { name: /^Tür/ }), { target: { value: 'sartname' } });
    fireEvent.change(within(alan).getByRole('textbox', { name: /^Müşteri revizyonu/ }), { target: { value: ' Rev B ' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/siparisler/rfq/41/belge-etiketle')).toBe(true));
    expect(istekler.find((i) => i.yol === '/ortak-dosyalar/klasorler/5/yukle')?.govde).toMatchObject({ ad: 'ORN-cizim.step' });
    expect(istekler.find((i) => i.yol === '/siparisler/rfq/41/belge-etiketle')?.govde).toEqual({ dosyaId: 77, tur: 'sartname', musteriRev: 'Rev B' });
    expect(await screen.findByText(/ORN-cizim.step eklendi/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Dosya ekle' })).toBeNull());
  });

  it('4001-3 a: "GO ver" değişen kriterleri önce yazar, kararı kriter yazımının döndürdüğü sürümle verir', async () => {
    const gng = SABLONLAR.sablonlar[2]!.icerik;
    const KRITERLI = { ...KARAR_BEKLEYEN, surum: 2, formlar: { ...KARAR_BEKLEYEN.formlar, goNoGo: {
      kayitId: 9, sablonSurum: 1, icerik: gng, cevaplar: { 'termin-riski': { deger: '4', not: null } }, yazan: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00', puan: '4.00', oneri: 'go' as const,
    } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/go-no-go-formu-yaz') return json(200, KRITERLI);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/karar') {
        return json(200, { ...KRITERLI, durum: 'go', karar: { karar: 'go', neden: null, aciklama: null, veren: 'Deneme Mudur', zaman: '2026-11-29T11:00:00+03:00' }, surum: 3 } satisfies RfqAyrintisi);
      }
      return undefined;
    });
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'Karar ver' }));
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    // 4058 a: puan adı yazan düğmeyle seçilir; ölçek ve ağırlık sözle yazar.
    const termin = within(alan).getByRole('radiogroup', { name: 'Termin riski' });
    expect(within(termin).getAllByRole('radio').map((d) => d.textContent)).toEqual(['1Çok zayıf', '2Zayıf', '3Orta', '4İyi', '5Çok iyi']);
    fireEvent.click(within(termin).getByRole('radio', { name: '4 İyi' }));
    expect(within(termin).getByRole('radio', { name: '4 İyi' }).getAttribute('aria-checked')).toBe('true');
    // Seçili düğmeye yeniden basmak seçimi kaldırır; yeniden seçilir.
    fireEvent.click(within(termin).getByRole('radio', { name: '4 İyi' }));
    expect(within(termin).getAllByRole('radio').map((d) => d.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'false', 'false']);
    fireEvent.click(within(termin).getByRole('radio', { name: '4 İyi' }));
    expect(within(alan).getByRole('status').textContent).toMatch(/^Ağırlıklı puan 4,00 \/ 5 \(1 çok zayıf, 5 çok iyi\), eşik 3,50: puan eşiğin üstünde, öneri GO\./);
    fireEvent.click(within(alan).getByRole('button', { name: /^GO/ }));
    fireEvent.click(within(alan).getByRole('button', { name: 'GO ver' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'GO ver' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler).map((i) => [i.yol, (i.govde as { surum: number }).surum])).toEqual([
      ['/siparisler/rfq/41/go-no-go-formu-yaz', 1], ['/siparisler/rfq/41/karar', 2],
    ]);
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ cevaplar: { 'termin-riski': { deger: '4', not: null } } });
  });

  it('4001-6 a: RFQ klasörü yoksa yüklenmez; yüklenip etiketlenemeyen dosya adıyla söylenir', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    let klasor: number | null = null;
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BOS_BELGELER);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: klasor });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(200, { id: 78, ad: 'ORN-rev.pdf' });
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/belge-etiketle') return json(409, { kod: 'CAKISMA', mesaj: 'Deneme çakışma.' } satisfies HataGovdesi);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = within((await screen.findByRole('heading', { name: 'Belgeler' })).closest('.tc-kart')!);
    fireEvent.click(await kart.findByRole('button', { name: 'Dosya ekle' }));
    const alan = await screen.findByRole('form', { name: 'Dosya ekle' });
    fireEvent.change(within(alan).getByLabelText(/^Dosya/), { target: { files: [dosyaAc('ORN-rev.pdf')] } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText('RFQ klasörü bulunamadı.')).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/ortak-dosyalar/klasorler/'))).toBe(false);
    klasor = 5;
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText(/^ORN-rev.pdf klasöre eklendi ama etiketlenemedi: Deneme çakışma\. Tablodan etiketleyin\.$/)).toBeTruthy();
    expect(screen.getByRole('form', { name: 'Dosya ekle' })).toBeTruthy();
  });

  it('4001-6 a: klasöre yazma hakkı yoksa etiket istenmez, neden adıyla yazılır', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41/belgeler') return json(200, BOS_BELGELER);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: 5 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(403, { kod: 'YETKI_YOK', mesaj: 'Yetkiniz yok.' } satisfies HataGovdesi);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = within((await screen.findByRole('heading', { name: 'Belgeler' })).closest('.tc-kart')!);
    fireEvent.click(await kart.findByRole('button', { name: 'Dosya ekle' }));
    const alan = await screen.findByRole('form', { name: 'Dosya ekle' });
    fireEvent.change(within(alan).getByLabelText(/^Dosya/), { target: { files: [dosyaAc('ORN-ek.pdf')] } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Dosyayı ekle' }));
    expect(await within(alan).findByText(/RFQ klasörüne yazma hakkınız yok/)).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/siparisler/rfq/41/belge-etiketle')).toBe(false);
  });

  it('4001-1 a: kaydedilmemiş değişiklikle Vazgeç önce sorar; değişiklik yoksa sormadan kapanır', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = (await screen.findByRole('heading', { name: 'RFQ gereksinimleri' })).closest('.tc-kart') as HTMLElement;
    fireEvent.click(await within(kart).findByRole('button', { name: 'Formu doldur' }));
    let alan = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    fireEvent.click(within(alan).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'RFQ gereksinimleri' })).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: 'Formu doldur' }));
    alan = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    expect(kirliAdlar()).toEqual([]);
    fireEvent.change(within(alan).getByLabelText(/^Teslim şekli/), { target: { value: 'DAP' } });
    expect(kirliAdlar()).toEqual(['RFQ gereksinimleri']);
    fireEvent.click(within(alan).getByRole('button', { name: 'Vazgeç' }));
    const soru = await screen.findByRole('dialog');
    expect(within(soru).getByText(/kaydedilmedi/)).toBeTruthy();
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('form', { name: 'RFQ gereksinimleri' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('form', { name: 'RFQ gereksinimleri' })).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kaydetmeden çık' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'RFQ gereksinimleri' })).toBeNull());
  });

  it('4001-2 a: başlık sonucu önerisi altındaki soruların en kötüsüdür; boş ve bilinmeyen cevap öneri vermez', () => {
    expect(baslikDurumOnerisi(['uygun', 'risk', ''])).toBe('risk');
    expect(baslikDurumOnerisi(['risk', 'engel', 'uygun'])).toBe('engel');
    expect(baslikDurumOnerisi(['uygun'])).toBe('uygun');
    expect(baslikDurumOnerisi(['', 'evet'])).toBeNull();
    expect(baslikDurumOnerisi([])).toBeNull();
  });

  it('4001-4 a: GO/NO-GO önerisi yalnız puan sorularına; teknik yeterlilik öneriden, kapasite tezgahtan, hacim yıllık tekrardan', () => {
    const icerik = { esik: '3.5', bolumler: [{ anahtar: 'teknik', sorular: [
      soru('teknik-yeterlilik', 'Teknik', 'puan'), soru('kapasite', 'Kapasite', 'puan'), soru('hacim', 'Hacim', 'puan'), soru('termin-riski', 'Termin', 'puan'),
    ] }] };
    const rfq = { ...KARAR_BEKLEYEN, degerlendirme: { ...DEGERLENDIRME, oneri: 'sartli' as const, basliklar: { ...BASLIKLAR_UYGUN, tezgah: { durum: 'risk' as const, not: null } } },
      kalemler: [{ ...KARAR_BEKLEYEN.kalemler[0]!, yillikAdet: '480.000', partiMiktari: '40.000' }] } satisfies RfqAyrintisi;
    expect(goNoGoOnerileri(rfq, icerik)).toEqual({ 'teknik-yeterlilik': '3', kapasite: '3', hacim: '5' });
    // Kapasite sorusu ön teknik formunda cevaplanmışsa o kullanılır; yıllık adet yoksa hacim önerilmez.
    const formlu = { ...rfq, kalemler: KARAR_BEKLEYEN.kalemler, formlar: { ...rfq.formlar, onTeknik: {
      kayitId: 1, sablonSurum: 1, icerik, cevaplar: { kapasite: { deger: 'engel', not: null } }, yazan: null, zaman: '2026-11-29T10:00:00+03:00', puan: null, oneri: null,
    } } } satisfies RfqAyrintisi;
    expect(goNoGoOnerileri(formlu, icerik)).toEqual({ 'teknik-yeterlilik': '3', kapasite: '1' });
    // Puan sorusu olmayan anahtar önerilmez.
    expect(goNoGoOnerileri(rfq, { esik: null, bolumler: [{ anahtar: 'teknik', sorular: [soru('kapasite', 'Kapasite', 'metin')] }] })).toEqual({});
  });

  it('4001-7: toplantı yazabilen RFQ\'dan "Toplantı aç" ile RFQ\'lu toplantı formuna gider; iptal RFQ\'da ve yetkisizde yok; RFQ\'nun toplantıları listelenir', async () => {
    const TOPLANTICI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.toplantilar', 'toplantilar.yaz'] };
    sunucuKur(TOPLANTICI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41/toplantilar'
      ? json(200, { toplantilar: [{ id: 12, baslik: 'Deneme GG', baslangic: '2099-03-05T10:00:00+03:00', durum: 'planlandi' }] } satisfies RfqToplantilariCevabi) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    expect((await screen.findByRole('link', { name: 'Toplantı aç' })).getAttribute('href')).toBe('/toplantilar/yeni?rfq=41');
    const kart = within((await screen.findByRole('heading', { name: 'Toplantılar' })).closest('.tc-kart')!);
    expect((await kart.findAllByRole('link', { name: 'Deneme GG' }))[0]!.getAttribute('href')).toBe('/toplantilar/12');
    expect(kart.getAllByText('Planlandı').length).toBeGreaterThan(0);
    // Oturum yüklenince çizilen toplantı bağlantısı beklenir; yokluk ancak ondan sonra anlamlıdır (Test2 4001-b N1).
    const yokMu = async (k: Kullanici, rfq: RfqAyrintisi) => {
      cleanup();
      sunucuKur(k, (yontem, yol) => {
        if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, rfq);
        if (yontem === 'GET' && yol === '/siparisler/rfq/41/toplantilar') return json(200, { toplantilar: [{ id: 12, baslik: 'Deneme GG', baslangic: '2099-03-05T10:00:00+03:00', durum: 'planlandi' }] } satisfies RfqToplantilariCevabi);
        return undefined;
      });
      ac('/siparisler/rfq/41?sekme=rfq');
      expect((await screen.findAllByRole('link', { name: 'Deneme GG' })).length).toBeGreaterThan(0);
      return screen.queryByRole('link', { name: 'Toplantı aç' }) === null;
    };
    expect(await yokMu(TOPLANTICI, { ...RFQ, durum: 'iptal', iptalNedeni: 'Deneme' })).toBe(true);
    expect(await yokMu(TOPLANTICI, RFQ)).toBe(false);
    expect(await yokMu({ ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.toplantilar'] }, RFQ)).toBe(true);
    cleanup();
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/41?sekme=rfq');
    expect(await screen.findByText('Görebildiğiniz toplantı yok.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Toplantı aç' })).toBeNull();
  });

  it('4001-8 a: gönderilmiş RFQ\'da RFQ gereksinimleri formu uyarıyla doldurulur; teklife dönmüşte düğme yok', async () => {
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, KARAR_BEKLEYEN) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    fireEvent.click(await screen.findByRole('button', { name: 'Formu doldur' }));
    expect(await screen.findByText(/^Bu aşama geçti; RFQ şu an "Karar bekliyor"/)).toBeTruthy();
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, { ...KARAR_BEKLEYEN, durum: 'teklife-dondu' }) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    expect(await screen.findByText('Görebildiğiniz toplantı yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Formu doldur' })).toBeNull();
  });

  it('4001-8 a: değerlendirme bittikten sonra ön teknik uyarıyla düzeltilir, bitir düğmesi yoktur', async () => {
    const istekler = sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/on-teknik-yaz') return json(200, { ...KARAR_BEKLEYEN, surum: 3 });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=on-teknik');
    expect(await screen.findByRole('button', { name: 'Düzenle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Değerlendirmeyi bitir' })).toBeNull();
    expect(screen.queryByText(/^Bitirmek için eksik/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    const alan = await screen.findByRole('form', { name: 'Ön teknik değerlendirme' });
    expect(within(alan).getByText(/^Bu aşama geçti; RFQ şu an "Karar bekliyor"/)).toBeTruthy();
    fireEvent.change(within(alan).getByLabelText(/^Tahmini çevrim/), { target: { value: '14' } });
    fireEvent.click(within(alan).getByRole('button', { name: 'Ön tekniği kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/on-teknik-yaz', govde: { degerlendirme: { cevrimDk: '14' }, surum: 1 } });
  });

  it('4001-8 a: GO verilmiş RFQ\'da kriterler uyarıyla düzeltilir; karar alanı ve karar düğmesi yoktur', async () => {
    const GO = { ...KARAR_BEKLEYEN, durum: 'go', surum: 4, karar: { karar: 'go', neden: null, aciklama: null, veren: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00' } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, GO);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/go-no-go-formu-yaz') return json(200, { ...GO, surum: 5 });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=go-no-go');
    fireEvent.click(await screen.findByRole('button', { name: 'Kriterleri düzenle' }));
    const alan = await screen.findByRole('form', { name: 'GO / NO-GO' });
    expect(within(alan).getByText(/^Bu aşama geçti; RFQ şu an "GO"/)).toBeTruthy();
    expect(within(alan).queryByRole('button', { name: /^NO-GO/ })).toBeNull();
    expect(within(alan).queryByRole('button', { name: /ver$/ })).toBeNull();
    fireEvent.click(within(within(alan).getByRole('radiogroup', { name: 'Termin riski' })).getByRole('radio', { name: '2 Zayıf' }));
    expect(within(alan).getByText(/eşiğin altında, öneri NO-GO/)).toBeTruthy();
    fireEvent.click(within(alan).getByRole('button', { name: 'Puanları kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]).toMatchObject({ yol: '/siparisler/rfq/41/go-no-go-formu-yaz', govde: { cevaplar: { 'termin-riski': { deger: '2' } }, surum: 4 } });

    cleanup();
    const SORUSUZ = { sablonlar: SABLONLAR.sablonlar.map((t) => (t.tur === 'go-no-go' ? { ...t, icerik: { ...t.icerik, bolumler: t.icerik.bolumler.map((b) => ({ ...b, sorular: [] })) } } : t)) };
    sunucuKur(KARARCI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, GO);
      if (yontem === 'GET' && yol === '/siparisler/rfq-form-sablonlari') return json(200, SORUSUZ);
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=go-no-go');
    expect(await screen.findByRole('button', { name: 'İptal et' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kriterleri düzenle' })).toBeNull();
  });
});
