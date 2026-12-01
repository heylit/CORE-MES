import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { RfqAyrintisi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { FormSablonlariCevabi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { FormCevapListesi } from './RfqFormlari.tsx';
import { RfqFormSablonlari } from './RfqFormSablonlari.tsx';
import { agirlikMetni, eskiSecenekCevabi, listeIpucu, puanCumlesi, secimCevabi } from './rfq-gorunum.ts';
import { rfqFormBelgesi } from './rfq-pdf.ts';
import { YAZAR, DEGERLENDIRICI, KARARCI, RFQ, KARAR_BEKLEYEN, SABLONLAR, json, sunucuKur, ac, yazmalar } from './test-ortak.tsx';

// Sekmelerdeki RFQ, ön teknik ve GO/NO-GO formları ve şablon düzenleyici (3902).

// Testte PDF yerleşik yazı tipiyle basılır (tarayıcıda uygulamayla gelen TTF indirilir).
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('3902 RFQ formları', () => {
  it('4001-5: eski kısaltma cevabı yeni "Ad (KISALTMA)" seçeneğine eşlenir; eşleşmeyen, seçim olmayan ve boş cevap olduğu gibi kalır', () => {
    const soru = { anahtar: 'teslim-sekli', metin: 'Teslim şekli', ipucu: null, tip: 'secim' as const, secenekler: ['İşyerinde teslim (EXW)', 'Belirlenen yerde teslim (DAP)'], agirlik: null };
    expect(eskiSecenekCevabi(soru, 'EXW')).toBe('İşyerinde teslim (EXW)');
    expect(eskiSecenekCevabi(soru, 'Belirlenen yerde teslim (DAP)')).toBe('Belirlenen yerde teslim (DAP)');
    expect(eskiSecenekCevabi(soru, 'DDP')).toBe('DDP');
    expect(eskiSecenekCevabi(soru, null)).toBe('');
    expect(eskiSecenekCevabi({ ...soru, tip: 'metin' as const, secenekler: [] }, 'EXW')).toBe('EXW');
  });

  it('4055 a: EN 10204 kodu belge adıyla okunur (eski kaydın kopyası da); ipucu yalnız seçimli soruda listeye çıkar', () => {
    const eski = { anahtar: 'malzeme-sertifikasi', metin: 'Malzeme sertifikası', ipucu: 'EN 10204', tip: 'secim' as const, secenekler: ['Gerekmez', '2.1', '2.2', '3.1', '3.2'], agirlik: null };
    const yeni = { ...eski, secenekler: ['Gerekmez', 'Uygunluk beyanı (2.1)', 'Deney raporu (2.2)', 'Muayene belgesi (3.1)', 'Bağımsız onaylı muayene belgesi (3.2)'] };
    expect(['2.1', '2.2', '3.1', '3.2', 'Gerekmez'].map((d) => secimCevabi(eski, d))).toEqual(['Uygunluk beyanı (2.1)', 'Deney raporu (2.2)', 'Muayene belgesi (3.1)', 'Bağımsız onaylı muayene belgesi (3.2)', 'Gerekmez']);
    expect(secimCevabi(yeni, '3.1')).toBe('Muayene belgesi (3.1)');
    expect(secimCevabi(yeni, 'Muayene belgesi (3.1)')).toBe('Muayene belgesi (3.1)');
    expect(eskiSecenekCevabi(yeni, '3.1')).toBe('Muayene belgesi (3.1)');
    expect(secimCevabi({ ...eski, ipucu: null }, '3.1')).toBe('3.1');
    expect(secimCevabi({ ...eski, tip: 'metin' as const, secenekler: [] }, '3.1')).toBe('3.1');
    expect(listeIpucu(eski)).toBe('EN 10204');
    expect(listeIpucu({ ...eski, tip: 'metin' as const, secenekler: [], ipucu: 'Örnek: 60 gün' })).toBeNull();
  });

  it('4055 a: cevap listesi ve PDF eski "3.1" cevabını belge adıyla, soruyu EN 10204 ipucuyla yazar', () => {
    const icerik = { esik: null, bolumler: [
      { anahtar: 'teknik', sorular: [{ anahtar: 'malzeme-sertifikasi', metin: 'Malzeme sertifikası', ipucu: 'EN 10204', tip: 'secim' as const, secenekler: ['Gerekmez', '2.1', '2.2', '3.1', '3.2'], agirlik: null },
        { anahtar: 'odeme', metin: 'Ödeme şartı', ipucu: 'Örnek: 60 gün', tip: 'metin' as const, secenekler: [], agirlik: null }] },
    ] };
    const cevaplar = { 'malzeme-sertifikasi': { deger: '3.1', not: null }, odeme: { deger: 'ORN-60 gün', not: null } };
    render(<FormCevapListesi bolumler={icerik.bolumler} cevaplar={cevaplar} baslik={() => 'Teknik gereksinimler'} />);
    const satirlar = screen.getAllByRole('term').map((t) => [t.textContent, t.nextElementSibling?.textContent]);
    expect(satirlar).toEqual([['Malzeme sertifikasıEN 10204', 'Muayene belgesi (3.1)'], ['Ödeme şartı', 'ORN-60 gün']]);
    const m = rfqFormBelgesi(RFQ, 'rfq', { icerik, cevaplar, yazan: null, zaman: '2026-11-29T10:00:00+03:00', sablonSurum: 2 });
    const liste = m.bolumler.find((b) => b.tur === 'liste');
    expect(liste?.tur === 'liste' && liste.satirlar).toEqual([
      { etiket: 'Malzeme sertifikası (EN 10204)', deger: 'Muayene belgesi (3.1)', not: null }, { etiket: 'Ödeme şartı', deger: 'ORN-60 gün', not: null },
    ]);
  });

  it('4058 a: puan cümlesi eşiğin altı, eşiği ve üstünü ayrı söyler; eşik yoksa öneri hesaplanmadı; ağırlık sözle', () => {
    expect(puanCumlesi(3.5, '3.5', 'go')).toBe('Ağırlıklı puan 3,50 / 5 (1 çok zayıf, 5 çok iyi), eşik 3,50: puan eşikte, öneri GO.');
    expect(puanCumlesi(3.51, '3.5', 'go')).toMatch(/puan eşiğin üstünde, öneri GO\.$/);
    expect(puanCumlesi(3.49, '3.5', 'no-go')).toMatch(/puan eşiğin altında, öneri NO-GO\.$/);
    expect(puanCumlesi(2, null, null)).toBe('Ağırlıklı puan 2,00 / 5 (1 çok zayıf, 5 çok iyi). Eşik tanımlı değil; öneri hesaplanmadı.');
    expect([1, 2, 3, 10, null].map(agirlikMetni)).toEqual(['×1 normal', '×2 önemli', '×3 çok önemli', '×10 çok önemli', 'ağırlık —']);
  });

  it('RFQ sekmesinde şablonun soruları "Cevaplanmadı" görünür; yazar formu doldurur ve cevaplar anahtarla gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/rfq-formu-yaz' ? json(200, RFQ) : undefined));
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = (await screen.findByRole('heading', { name: 'RFQ gereksinimleri' })).closest('.tc-kart') as HTMLElement;
    expect(await within(kart).findByText('0 / 3 soru cevaplandı')).toBeTruthy();
    expect(within(kart).getAllByText('Cevaplanmadı')).toHaveLength(3);
    fireEvent.click(within(kart).getByRole('button', { name: 'Formu doldur' }));
    const pencere = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(within(pencere).getByLabelText(/^Teslim şekli/), { target: { value: 'DAP' } });
    fireEvent.change(within(pencere).getByLabelText(/^Isıl işlem isteniyor/), { target: { value: 'evet' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Formu kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({
      cevaplar: { 'teslim-sekli': { deger: 'DAP', not: null }, odeme: { deger: null, not: null }, 'isil-islem': { deger: 'evet', not: null } }, surum: 1,
    });
  });

  it('GO/NO-GO sekmesi doldurulmuş kriterlerin ağırlıklı puanını ve bağlamayan öneriyi gösterir', async () => {
    const gng = SABLONLAR.sablonlar[2]!.icerik;
    const kayitli = { ...KARAR_BEKLEYEN, formlar: { rfq: null, onTeknik: null, goNoGo: {
      kayitId: 9, sablonSurum: 1, icerik: gng, cevaplar: { 'termin-riski': { deger: '4', not: 'Deneme not' } }, yazan: 'Deneme Mudur', zaman: '2026-11-29T10:00:00+03:00', puan: '4.00', oneri: 'go' as const,
    } } } satisfies RfqAyrintisi;
    sunucuKur(KARARCI, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, kayitli) : undefined));
    ac('/siparisler/rfq/41?sekme=go-no-go');
    const kart = (await screen.findByRole('heading', { name: 'GO / NO-GO' })).closest('.tc-kart') as HTMLElement;
    expect(within(kart).getByRole('status').textContent).toMatch(/^Ağırlıklı puan 4,00 \/ 5 \(1 çok zayıf, 5 çok iyi\), eşik 3,50: puan eşiğin üstünde, öneri GO\. Öneri bağlamaz/);
    expect(within(kart).getByText('4 / 5 İyi · ×2 önemli')).toBeTruthy();
    expect(within(kart).getByText('Deneme not')).toBeTruthy();
  });

  it('şablon düzenleyici: soru metni değişince kaydedilir; gövde sürümü ve kırpılmış ipucuyla gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq-form-sablonlari/rfq/kaydet' ? json(200, SABLONLAR) : undefined));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><RfqFormSablonlari /></BildirimSaglayici></QueryClientProvider>);
    const kaydet = await screen.findByRole('button', { name: 'Şablonu kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Ticari şartlar 2: soru/), { target: { value: 'Ödeme vadesi' } });
    fireEvent.change(screen.getByLabelText(/^Ticari şartlar 2: ipucu/), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Şablonu kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    const govde = yazmalar(istekler)[0]?.govde as { surum: number; icerik: FormSablonlariCevabi['sablonlar'][number]['icerik'] };
    expect(govde.surum).toBe(2);
    expect(govde.icerik.bolumler[0]?.sorular[1]).toMatchObject({ anahtar: 'odeme', metin: 'Ödeme vadesi', ipucu: null });
    expect(govde.icerik.bolumler.map((b) => b.anahtar)).toEqual(['ticari', 'teknik', 'kalite', 'lojistik']);
  });
  it('bitirme penceresi kontrol listesi uyarılarını gösterir ama bitirmeyi engellemez (karar 20:24Z c)', async () => {
    const on = SABLONLAR.sablonlar[1]!.icerik;
    const degerlendirmede = { ...KARAR_BEKLEYEN, durum: 'degerlendirmede', formlar: { rfq: null, goNoGo: null, onTeknik: {
      kayitId: 4, sablonSurum: 1, icerik: on, cevaplar: { 'tezgah-uygun': { deger: 'engel', not: null } }, yazan: 'Deneme CAM', zaman: '2026-11-29T10:00:00+03:00', puan: null, oneri: null,
    } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(DEGERLENDIRICI, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, degerlendirmede);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/degerlendirmeyi-bitir') return json(200, { ...degerlendirmede, durum: 'karar-bekliyor' });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=on-teknik');
    fireEvent.click(await screen.findByRole('button', { name: 'Değerlendirmeyi bitir' }));
    const pencere = await screen.findByRole('dialog');
    const uyari = await within(pencere).findByText('Uyarı (bitirmeyi engellemez)');
    const liste = within(uyari.parentElement!).getAllByRole('listitem').map((l) => l.textContent);
    expect(liste).toEqual(['"Uygun tezgah var mı?" engel işaretli ama notu yok.', 'Tezgah ve kapasite: kontrol listesinde engel var, başlık "Uygun" işaretli.']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bitir ve karara gönder' }));
    await waitFor(() => expect(yazmalar(istekler).map((i) => i.yol)).toEqual(['/siparisler/rfq/41/degerlendirmeyi-bitir']));
  });

  it('form kaydında PDF RFQ klasörüne kişinin hakkıyla yüklenir; dosya adı RFQ no ve form adı', async () => {
    const DOSYACI: Kullanici = { ...YAZAR, islemler: [...YAZAR.islemler, 'sayfa.ortak-dosyalar'] };
    const rfqSablon = SABLONLAR.sablonlar[0]!;
    const kayitli = { ...RFQ, surum: 2, formlar: { onTeknik: null, goNoGo: null, rfq: {
      kayitId: 3, sablonSurum: 2, icerik: rfqSablon.icerik, cevaplar: { 'teslim-sekli': { deger: 'DAP', not: null } }, yazan: 'Deneme Yazar', zaman: '2026-11-29T10:00:00+03:00', puan: null, oneri: null,
    } } } satisfies RfqAyrintisi;
    const istekler = sunucuKur(DOSYACI, (yontem, yol) => {
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/rfq-formu-yaz') return json(200, kayitli);
      if (yol === '/ortak-dosyalar/kayit/rfq/41') return json(200, { klasorId: 5 });
      if (yol === '/dosyalar/eksikler') return json(200, { eksikler: [] });
      if (yol === '/ortak-dosyalar/klasorler/5/yukle') return json(200, {});
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    const kart = (await screen.findByRole('heading', { name: 'RFQ gereksinimleri' })).closest('.tc-kart') as HTMLElement;
    fireEvent.click(await within(kart).findByRole('button', { name: 'Formu doldur' }));
    const pencere = await screen.findByRole('form', { name: 'RFQ gereksinimleri' });
    fireEvent.change(within(pencere).getByLabelText(/^Teslim şekli/), { target: { value: 'DAP' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Formu kaydet' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/ortak-dosyalar/klasorler/5/yukle')).toBe(true), { timeout: 5000 });
    const yukleme = istekler.find((i) => i.yol === '/ortak-dosyalar/klasorler/5/yukle');
    expect(yukleme?.govde).toMatchObject({ ad: 'RFQ-2026-001 RFQ gereksinimleri.pdf' });
    expect((yukleme?.govde as { ozet: string }).ozet).toMatch(/^[0-9a-f]{64}$/);
    expect(await screen.findByText(/PDF RFQ klasörüne eklendi/)).toBeTruthy();
    // Arayüz 3902-3 bulgu 1: Belgeler kartı yüklemeden sonra yeniden okunur, yeni PDF sayfa yenilenmeden görünür.
    const sira = istekler.indexOf(yukleme!);
    await waitFor(() => expect(istekler.slice(sira).some((i) => i.yontem === 'GET' && i.yol === '/siparisler/rfq/41/belgeler')).toBe(true));
  });

  it('PDF belgesi kaydın kendi sorularıyla: bölüm başlıkları, cevap metinleri, notlar; RFQ formunda kalemler tablosu', () => {
    const icerik = SABLONLAR.sablonlar[0]!.icerik;
    const m = rfqFormBelgesi(RFQ, 'rfq', { icerik, cevaplar: { 'teslim-sekli': { deger: 'DAP', not: 'Deneme not' }, 'isil-islem': { deger: 'hayir', not: null } }, yazan: 'Deneme Yazar', zaman: '2026-11-29T10:00:00+03:00', sablonSurum: 2 });
    expect(m.baslik).toBe('RFQ gereksinimleri');
    expect(m.altBaslik).toBe('RFQ-2026-001 · Deneme Musteri A · Deneme braket ailesi');
    expect(m.bilgiler?.find((b) => b.etiket === 'Müşteri RFQ no')?.deger).toBe('ORN-MRFQ-77');
    expect(m.bolumler.filter((b) => b.tur === 'baslik').map((b) => b.metin)).toEqual(['Kalemler', 'Ticari şartlar', 'Teknik gereksinimler']);
    const ticari = m.bolumler.find((b) => b.tur === 'liste');
    expect(ticari?.tur === 'liste' && ticari.satirlar).toEqual([
      { etiket: 'Teslim şekli', deger: 'DAP', not: 'Deneme not' }, { etiket: 'Ödeme şartı', deger: 'Cevaplanmadı', not: null },
    ]);
    const gng = SABLONLAR.sablonlar[2]!.icerik;
    const k = rfqFormBelgesi(KARAR_BEKLEYEN, 'go-no-go', { icerik: gng, cevaplar: { 'termin-riski': { deger: '3', not: null } }, yazan: null, zaman: '2026-11-29T10:00:00+03:00', sablonSurum: 1 });
    expect(k.bolumler.at(-1)).toEqual({ tur: 'paragraf', metin: 'Ağırlıklı puan 3,00 / 5 (1 çok zayıf, 5 çok iyi), eşik 3,50: puan eşiğin altında, öneri NO-GO. Öneri bağlamaz; kararı yetkili verir.' });
    const kriter = k.bolumler.find((b) => b.tur === 'liste');
    expect(kriter?.tur === 'liste' && kriter.satirlar).toEqual([{ etiket: 'Termin riski', deger: '3 / 5 Orta (×2 önemli)', not: null }]);
    expect(k.imzalar).toEqual(['Karar veren']);
  });
});
