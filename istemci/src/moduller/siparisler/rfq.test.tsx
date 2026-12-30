import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { RfqAyrintisi, RfqListesiCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { KOK, LISTE, OKUYUCU, YAZAR, RFQ, KARAR_BEKLEYEN, SABLONLAR, json, sunucuKur, ac, yazmalar, musteriSec } from './test-ortak.tsx';

// RFQ listesi ve RFQ sekmesi: açma, kayıt, düzenleme, iptal.

// Testte PDF yerleşik yazı tipiyle basılır (tarayıcıda uygulamayla gelen TTF indirilir).
vi.mock('../../ortak/pdf/yazi-tipi.ts', () => ({ yaziTipleriniYukle: () => Promise.resolve('yerlesik') }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4423-D5: liste satırındaki PDF düğmesi RFQ formunu basar; basım burada yalnız çağrıyla ölçülür.
const rfqPdf = vi.hoisted(() => ({ indir: vi.fn<(r: RfqAyrintisi, tur: string) => Promise<void>>(() => Promise.resolve()) }));
vi.mock('./rfq-pdf-kaydet.ts', async (asil) => ({ ...await asil<object>(), rfqFormPdfIndir: rfqPdf.indir }));

describe('3829 Satış RFQ', () => {
  it('liste: RFQ no, konu, müşteri, kalem sayısı ve durum; yazamayan "Yeni RFQ" görmez', async () => {
    sunucuKur(OKUYUCU);
    ac('/siparisler/rfq');
    const satir = within((await screen.findByText('RFQ-2026-001')).closest('tr')!);
    expect(satir.getByText('Deneme braket ailesi')).toBeTruthy();
    expect(satir.getByText('Deneme Musteri A')).toBeTruthy();
    expect(satir.getByText('Taslak')).toBeTruthy();
    expect(satir.getByText('10.01.2099')).toBeTruthy();
    // 3903-2: müşterinin RFQ numarası ayrı sütun; liste veri ızgarasıdır.
    expect(screen.getByRole('columnheader', { name: 'Müşteri RFQ no' })).toBeTruthy();
    expect(satir.getByText('ORN-MRFQ-77')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'RFQ sütunu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni RFQ' })).toBeNull();
    expect(screen.getByRole('tablist', { name: 'RFQ durumu' })).toBeTruthy();
  });

  it('5047: açan ve son düzenleyen tek sütunda, Durum ve son tarihten sonra', async () => {
    const iz = { acan: { ad: 'ORN Açan', zaman: '2026-11-28T09:00:00+03:00' }, duzenleyen: { ad: 'ORN Düzenleyen', zaman: '2026-11-29T10:00:00+03:00' } };
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol.startsWith('/siparisler/rfq?') ? json(200, { ...LISTE, satirlar: [{ ...RFQ, iz }] } satisfies RfqListesiCevabi) : undefined));
    ac('/siparisler/rfq');
    await screen.findByText('RFQ-2026-001');
    expect(screen.getByTitle('Açan: ORN Açan, 28.11.2026 09:00')).toBeTruthy();
    expect(screen.getByTitle('Düzenleyen: ORN Düzenleyen, 29.11.2026 10:00')).toBeTruthy();
    const basliklar = screen.getAllByRole('columnheader').map((b) => b.textContent);
    const yer = (ad: string): number => basliklar.findIndex((b) => b.startsWith(ad));
    expect(yer('Durum')).toBeGreaterThan(0);
    expect(yer('Açan / düzenleyen')).toBeGreaterThan(yer('Durum'));
    expect(yer('Açan / düzenleyen')).toBe(yer('Teklif son tarihi') + 1);
  });

  it('4424: RFQ sütununun süzgeci sunucuda arar; üstte ayrı Ara kutusu yok, sekmeler araç satırında', async () => {
    const istekler = sunucuKur(OKUYUCU);
    ac('/siparisler/rfq');
    await screen.findByText('RFQ-2026-001');
    expect(screen.queryByRole('searchbox', { name: 'Ara' })).toBeNull();
    expect(screen.getByRole('tablist', { name: 'RFQ durumu' }).closest('.tc-tablo-arac')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'RFQ sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'RFQ süzgeci' }), { target: { value: 'braket' } });
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/siparisler/rfq?') && i.yol.includes('ara=braket'))).toBe(true));
    expect(screen.queryByText(/bu sayfadaki/)).toBeNull();
  });

  it('4423-D5: satırdaki PDF RFQ formunu basar, kayda gitmez; form doldurulmamışsa söyler', async () => {
    rfqPdf.indir.mockClear();
    sunucuKur(OKUYUCU);
    ac('/siparisler/rfq');
    await screen.findByText('RFQ-2026-001');
    expect(screen.getByRole('columnheader', { name: 'PDF' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'RFQ-2026-001 RFQ formu PDF' }));
    expect(await screen.findByText(/RFQ formu doldurulmamış; basılacak PDF yok/)).toBeTruthy();
    expect(rfqPdf.indir).not.toHaveBeenCalled();
    expect(screen.getByRole('table', { name: 'Satış RFQ' })).toBeTruthy();
    cleanup();

    const formlu = { ...RFQ, formlar: { ...RFQ.formlar, rfq: {
      kayitId: 3, sablonSurum: 2, icerik: SABLONLAR.sablonlar[0]!.icerik, cevaplar: {}, yazan: 'Deneme Yazar', zaman: '2026-11-29T10:00:00+03:00', puan: null, oneri: null,
    } } } satisfies RfqAyrintisi;
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, formlu) : undefined));
    ac('/siparisler/rfq');
    fireEvent.click(await screen.findByRole('button', { name: 'RFQ-2026-001 RFQ formu PDF' }));
    await waitFor(() => expect(rfqPdf.indir).toHaveBeenCalledTimes(1));
    expect(rfqPdf.indir.mock.calls[0]![0].id).toBe(41);
    expect(rfqPdf.indir.mock.calls[0]![1]).toBe('rfq');
    expect(screen.getByRole('table', { name: 'Satış RFQ' })).toBeTruthy();
  });

  it('4764: yeni RFQ\'da müşteri aramasında "Yalnız CRM\'i olanlar" süzgeci vardır', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/yeni');
    fireEvent.focus(await screen.findByRole('combobox', { name: /^Müşteri/ }));
    expect(await screen.findByRole('checkbox', { name: 'Yalnız CRM\'i olanlar' })).toBeTruthy();
  });

  it('yeni RFQ: eksikte kayıt yok; müşteri, konu, kalem girilince ekle gövdesi doğru gider ve kayda geçilir', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/ekle' ? json(200, RFQ) : undefined));
    ac('/siparisler/rfq/yeni');
    fireEvent.click(await screen.findByRole('button', { name: "RFQ'yu aç (4 eksik)" }));
    expect(await screen.findAllByText('Müşteri seçin.')).not.toHaveLength(0);
    expect(screen.getAllByText('Konu zorunlu.')).not.toHaveLength(0);
    expect(screen.getAllByText('Müşteri RFQ numarası zorunlu.')).not.toHaveLength(0);
    expect(screen.getAllByText('Miktar zorunlu.')).not.toHaveLength(0);
    expect(yazmalar(istekler)).toHaveLength(0);
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ailesi' } });
    fireEvent.change(screen.getByLabelText(/^Müşteri RFQ no/), { target: { value: ' ORN-MRFQ-77 ' } });
    fireEvent.change(screen.getByLabelText(/^Teklif son tarihi/), { target: { value: '2099-01-10' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: "RFQ'yu aç" }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({
      firmaId: 7, musteriRfqNo: 'ORN-MRFQ-77', konu: 'Deneme braket ailesi', sonTarih: '2099-01-10', istenenTarih: null,
      kalemler: [{ malzemeNo: null, tanim: 'Deneme Mil 20mm', miktar: '40', birim: 'adet' }],
    });
    expect(await screen.findByRole('heading', { name: /RFQ-2026-001/ })).toBeTruthy();
  });

  it('yeni RFQ: aynı müşterinin aynı numaralı RFQ\'su söylenir, başka müşterininki ve iptal edilen söylenmez; kayıt durmaz', async () => {
    const satir = (id: number, no: string, ek: Partial<RfqAyrintisi> = {}) => ({ ...RFQ, id, no, ...ek });
    const satirlar = [satir(41, 'RFQ-2026-001'), satir(42, 'RFQ-2026-002', { firmaId: 8 }), satir(43, 'RFQ-2026-003', { durum: 'iptal' }), satir(44, 'RFQ-2026-004', { musteriRfqNo: 'ORN-MRFQ-771' })];
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol.startsWith('/siparisler/rfq?ara=') ? json(200, { satirlar, sayfa: 1, sayfaBoyu: 50, toplam: 4 })
      : yontem === 'POST' && yol === '/siparisler/rfq/ekle' ? json(200, RFQ) : undefined));
    ac('/siparisler/rfq?yeni=1');
    await screen.findByRole('region', { name: 'Yeni satış RFQ' });
    fireEvent.change(screen.getByLabelText(/^Müşteri RFQ no/), { target: { value: 'orn-mrfq-77 ' } });
    await musteriSec();
    const uyari = (await screen.findByText("Bu müşterinin aynı numaralı RFQ'su var.")).closest<HTMLElement>('[role="status"]')!;
    expect(within(uyari).getAllByRole('link').map((b) => [b.textContent, b.getAttribute('href')])).toEqual([['RFQ-2026-001', '/siparisler/rfq/41']]);
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'Deneme braket ailesi' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: "RFQ'yu aç" }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
  });

  it.each([['kalemler'], [undefined]])('yeni RFQ: kutusu olmayan ret formun başında görünür, girilenler durur (alan: %s)', async (alan) => {
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/ekle' ? json(400, { kod: 'DOGRULAMA', mesaj: 'ORN en çok 200 kalem.', ...(alan === undefined ? {} : { alan }) }) : undefined));
    ac('/siparisler/rfq?yeni=1');
    fireEvent.change(await screen.findByLabelText(/^Konu/), { target: { value: 'Deneme braket ailesi' } });
    fireEvent.change(screen.getByLabelText(/^Müşteri RFQ no/), { target: { value: 'ORN-MRFQ-9' } });
    await musteriSec();
    fireEvent.change(screen.getByLabelText(/^Kalem 1 tanım/), { target: { value: 'Deneme Mil 20mm' } });
    fireEvent.change(screen.getByLabelText(/^Kalem 1 miktar/), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: "RFQ'yu aç" }));
    expect((await screen.findByText('ORN en çok 200 kalem.')).closest('form')).not.toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>(/^Konu/).value).toBe('Deneme braket ailesi');
  });

  it('yeni RFQ: geçmiş tarih yazılınca alanın altında söylenir, ileri tarihte söylenmez', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq?yeni=1');
    await screen.findByRole('region', { name: 'Yeni satış RFQ' });
    fireEvent.change(screen.getByLabelText(/^Teklif son tarihi/), { target: { value: '2099-01-10' } });
    expect(screen.queryByText(/^Tarih geçmiş/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Teklif son tarihi/), { target: { value: '2020-01-10' } });
    expect(screen.getAllByText(/^Tarih geçmiş/)).toHaveLength(1);
  });

  it('4423: Yeni RFQ listenin sayfasında açılır, Vazgeç listeye döner; yazamayan ?yeni=1 ile de listeyi görür', async () => {
    sunucuKur(OKUYUCU);
    ac('/siparisler/rfq?yeni=1');
    expect(await screen.findByText('RFQ-2026-001')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Yeni satış RFQ' })).toBeNull();
    cleanup();
    sunucuKur(YAZAR);
    ac('/siparisler/rfq');
    fireEvent.click(await screen.findByRole('button', { name: 'Yeni RFQ' }));
    const form = await screen.findByRole('region', { name: 'Yeni satış RFQ' });
    expect(screen.queryByText('RFQ-2026-001')).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByText('RFQ-2026-001')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Yeni satış RFQ' })).toBeNull();
  });

  it('kayıt: aşama şeridi RFQ aşamasında, bilgiler ve kalemler; taslakta düzenle ve iptal yazana görünür', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq/41');
    const serit = await screen.findByRole('list', { name: 'RFQ aşamaları' });
    expect(within(serit).getAllByRole('listitem').map((l) => l.querySelector('.tc-asama-ad')?.textContent)).toEqual(['RFQ', 'Ön teknik', 'GO/\u200bNO\u2011GO', 'Teklif']);
    expect(within(serit).getAllByRole('listitem')[0]?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByText('Deneme Ilgili')).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'RFQ kalemleri' })).getByText('Deneme Mil 20mm')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Düzenle' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'İptal et' })).toBeTruthy();
  });

  it('okuyucu kayıtta düzenle ve iptal görmez; iptal edilmiş RFQ şeritte durdu ve neden yazılı', async () => {
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...RFQ, durum: 'iptal', iptalNedeni: 'Deneme vazgeçti' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    expect(await screen.findByText('İptal nedeni: Deneme vazgeçti')).toBeTruthy();
    await new Promise((coz) => setTimeout(coz, 30));
    const serit = screen.getByRole('list', { name: 'RFQ aşamaları' });
    expect(within(serit).getAllByRole('listitem')[0]?.className).toContain('tc-asama-durdu');
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'İptal et' })).toBeNull();
  });

  it('belgeler: Ortak Dosyalar sayfası olana RFQ klasörünün bağlantısı görünür; olmayana istek atılmaz', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...KOK, 'sayfa.ortak-dosyalar'] }, (yontem, yol) => (yontem === 'GET' && yol === '/ortak-dosyalar/kayit/rfq/41'
      ? json(200, { klasorId: 90 }) : undefined));
    ac('/siparisler/rfq/41');
    expect((await screen.findByRole('link', { name: 'Klasör' })).getAttribute('href')).toBe('/ortak-dosyalar?klasor=90');
    cleanup();
    const istekler2 = sunucuKur(OKUYUCU);
    ac('/siparisler/rfq/41');
    expect(await screen.findByRole('heading', { name: /RFQ-2026-001/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Klasör' })).toBeNull();
    expect(istekler2.some((i) => i.yol.startsWith('/ortak-dosyalar'))).toBe(false);
    expect(istekler.some((i) => i.yol === '/ortak-dosyalar/kayit/rfq/41')).toBe(true);
  });

  it('NO-GO kararı şeritte GO/NO-GO aşamasında durdu', async () => {
    sunucuKur(OKUYUCU, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41'
      ? json(200, { ...RFQ, durum: 'no-go' } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    const serit = await screen.findByRole('list', { name: 'RFQ aşamaları' });
    const hucreler = within(serit).getAllByRole('listitem');
    expect(hucreler[2]?.className).toContain('tc-asama-durdu');
    expect(hucreler.filter((l) => l.className.includes('tc-asama-durdu'))).toHaveLength(1);
  });

  it('iptal: neden zorunlu; nedenle iptal komutu sürümle gider', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/iptal'
      ? json(200, { ...RFQ, durum: 'iptal', iptalNedeni: 'Deneme neden', surum: 2 } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41');
    fireEvent.click(await screen.findByRole('button', { name: 'İptal et' }));
    const pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: "RFQ'yu iptal et" }));
    expect(await within(pencere).findByText('İptal nedeni zorunlu.')).toBeTruthy();
    expect(yazmalar(istekler)).toHaveLength(0);
    fireEvent.change(within(pencere).getByLabelText(/^İptal nedeni/), { target: { value: 'Deneme neden' } });
    fireEvent.click(within(pencere).getByRole('button', { name: "RFQ'yu iptal et" }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({ neden: 'Deneme neden', surum: 1 });
    expect(await screen.findByText('İptal nedeni: Deneme neden')).toBeTruthy();
  });

  it('düzenle: taslak kayıtlı değerlerle açılır, güncelle sürümle gider; 4001-8: geçmiş aşama uyarıyla, kalem kimliğiyle düzenlenir; teklife dönmüş düzenlenmez', async () => {
    const istekler = sunucuKur(YAZAR, (yontem, yol) => (yontem === 'POST' && yol === '/siparisler/rfq/41/guncelle' ? json(200, { ...RFQ, konu: 'Yeni konu', surum: 2 }) : undefined));
    ac('/siparisler/rfq/41/duzenle');
    const konu = await screen.findByLabelText(/^Konu/);
    expect((konu as HTMLInputElement).value).toBe('Deneme braket ailesi');
    expect((screen.getByLabelText(/^Müşteri RFQ no/) as HTMLInputElement).value).toBe('ORN-MRFQ-77');
    const musteri = screen.getByLabelText(/^Müşteri$/) as HTMLInputElement;
    expect([musteri.value, musteri.readOnly]).toEqual(['Deneme Musteri A', true]);
    expect(screen.queryByRole('combobox', { name: /^Müşteri/ })).toBeNull();
    fireEvent.change(konu, { target: { value: 'Yeni konu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toMatchObject({ konu: 'Yeni konu', musteriRfqNo: 'ORN-MRFQ-77', surum: 1, firmaId: 7, kalemler: [{ id: 1, tanim: 'Deneme Mil 20mm' }] });
    expect(screen.queryByText(/Bu aşama geçti/)).toBeNull();
    cleanup();
    const geride = sunucuKur(YAZAR, (yontem, yol) => {
      if (yontem === 'GET' && yol === '/siparisler/rfq/41') return json(200, KARAR_BEKLEYEN);
      if (yontem === 'POST' && yol === '/siparisler/rfq/41/guncelle') return json(200, { ...KARAR_BEKLEYEN, surum: 2 });
      return undefined;
    });
    ac('/siparisler/rfq/41?sekme=rfq');
    fireEvent.click(await screen.findByRole('button', { name: 'Düzenle' }));
    const alan = await screen.findByRole('form', { name: 'RFQ bilgileri' });
    expect(within(alan).getByText(/^Bu aşama geçti; RFQ şu an "Karar bekliyor"\. Kaydederseniz RFQ'nun aşaması değişmez/)).toBeTruthy();
    fireEvent.click(within(alan).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar(geride)).toHaveLength(1));
    expect(yazmalar(geride)[0]?.govde).toMatchObject({ kalemler: [{ id: 1 }], surum: 1 });
    cleanup();
    sunucuKur(YAZAR, (yontem, yol) => (yontem === 'GET' && yol === '/siparisler/rfq/41' ? json(200, { ...KARAR_BEKLEYEN, durum: 'teklife-dondu', teklifId: 90, teklifNo: 'TK-2026-090', karar: { karar: 'go', neden: null, aciklama: null, veren: null, zaman: '2026-11-29T10:00:00+03:00' } } satisfies RfqAyrintisi) : undefined));
    ac('/siparisler/rfq/41/duzenle');
    expect(await screen.findByText('Teklife dönmüş ya da iptal edilmiş RFQ düzenlenmez.')).toBeTruthy();
  });
});

describe('4423 D4 RFQ formu düzeni', () => {
  it('başlık alanları tek hizalı ızgarada; kalemler ortak kalem tablosunda, sütun başlıkları bir kez', async () => {
    sunucuKur(YAZAR);
    ac('/siparisler/rfq?yeni=1');
    const konu = await screen.findByLabelText(/^Konu/);
    const izgara = konu.closest('.tc-fizgara');
    expect(izgara).not.toBeNull();
    for (const ad of [/^Müşteri RFQ no/, /^Para birimi/, /^İlgili kişi/, /^Teklif son tarihi/]) expect(screen.getByLabelText(ad).closest('.tc-fizgara')).toBe(izgara);
    const kalemler = screen.getByRole('group', { name: 'Kalem' });
    for (const b of ['Malzeme kodu', 'Ad ya da tanım', 'Miktar', 'Yıllık adet', 'Parti miktarı', 'Birim']) expect(within(kalemler).getAllByText(b)).toHaveLength(1);
    fireEvent.click(within(kalemler).getByRole('button', { name: 'Kalem ekle' }));
    expect(within(kalemler).getAllByText('Yıllık adet')).toHaveLength(1);
    expect(screen.getByLabelText(/^Kalem 2 yıllık adet/)).toBeTruthy();
  });
});
