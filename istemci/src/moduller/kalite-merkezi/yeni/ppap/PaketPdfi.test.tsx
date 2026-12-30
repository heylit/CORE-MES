import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PpapDosyaCevabi, PpapOgesi, PpapPaketOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { MUHENDIS, kmAc, type TestKullanicisi } from '../test-ortak.tsx';
import type * as DosyaAktarimi from '../../../../ortak/veri/dosya-aktarimi.ts';
import type * as OrtakPdf from '../../../../ortak/pdf/index.ts';
import type * as PpapPdfModulu from './pdf.ts';

// 4206 D3c-2: paket şeridinde son paketin PDF'i. Üretmek yazana (yazılabilir dosyada, PDF yokken), indirmek ve iç kopya okura; ikisi de
// stok ve değişiklik okuma izni ister. PDF üreticisi ve dosya yükleme sahtedir (PDF içeriği pdf.test.ts'te ölçülür). Veri uydurmadır.
const uretilen = vi.hoisted(() => ({ cagrilar: [] as { icKopya: boolean; icerik: unknown; paket: unknown }[], indirilen: [] as string[] }));
vi.mock('./pdf.ts', async (asil) => ({
  ...(await asil<typeof PpapPdfModulu>()),
  ppapPdf: (g: { icKopya: boolean; icerik: unknown; paket: unknown }) => { uretilen.cagrilar.push({ icKopya: g.icKopya, icerik: g.icerik, paket: g.paket }); return Promise.resolve(new Uint8Array([37, 80, 68, 70])); },
}));
vi.mock('../../../../ortak/veri/dosya-aktarimi.ts', async (asil) => ({
  ...(await asil<typeof DosyaAktarimi>()),
  dosyaYukle: () => Promise.resolve('c'.repeat(64)),
  ikiliOku: () => Promise.resolve(new Uint8Array([37, 80, 68, 70])),
}));
vi.mock('../../../../ortak/pdf/index.ts', async (asil) => ({
  ...(await asil<typeof OrtakPdf>()),
  pdfIndir: (_v: Uint8Array, ad: string) => { uretilen.indirilen.push(ad); },
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); uretilen.cagrilar.length = 0; uretilen.indirilen.length = 0; });

const PDF_YAZAN: TestKullanicisi = { kullanici: { id: 8, ad: 'Deneme PDF Yazan', islemler: ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'sayfa.stok', 'degisiklik-yonetimi.talep-ac'] }, yonetici: false };
const PDF_OKUR: TestKullanicisi = { kullanici: { id: 9, ad: 'Deneme PDF Okur', islemler: ['kalite-merkezi.oku', 'stok.giris', 'degisiklik-yonetimi.kapat'] }, yonetici: false };
// 4206 D4: onaylayan (kalite-merkezi.onayla) PDF izniyle; onay yetkisi PDF yetkisinden ayrıdır.
const ONAYLAYAN: TestKullanicisi = {
  kullanici: { id: 11, ad: 'Deneme Onaylayan', islemler: ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'kalite-merkezi.onayla', 'sayfa.stok', 'degisiklik-yonetimi.talep-ac'] },
  yonetici: false,
};
const STOKSUZ: TestKullanicisi = { kullanici: { id: 10, ad: 'Deneme Stoksuz', islemler: ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'degisiklik-yonetimi.talep-ac'] }, yonetici: false };

const oge = (n: number): PpapOgesi => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: 'gonder', kaynak: 'elle', durum: null, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null,
});
const dosya = (pswDurumu: PpapDosyaCevabi['dosya']['pswDurumu'] = 'hazirlaniyor'): PpapDosyaCevabi => ({
  dosya: {
    id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu,
    acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', musteriFirmaId: null, musteriAd: null, siparisNo: null, parcaAgirligiKg: null, surum: 4, kapali: false, gonderilecek: 16, hazir: 1,
  },
  ogeler: Array.from({ length: 18 }, (_, i) => oge(i + 1)),
});
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });

const ONAY = { onaylayanAd: 'Deneme Onaylayan', onaylayanUnvan: 'ORN- Kalite sorumlusu', onaylandi: '2026-12-06T12:10:00.000Z' };
function ac(k: TestKullanicisi, pdfOzeti: string | null, secenek: { d?: PpapDosyaCevabi; cakisma?: boolean; onaysiz?: boolean } = {}) {
  const d = secenek.d ?? dosya();
  const paketler: PpapPaketOzeti[] = [{
    no: 2, hazirlayanAd: 'Deneme Mühendis', hazirlama: '2026-12-06T11:05:00.000Z', pdfOzeti, hazirlayanUnvan: 'ORN- Mühendis', gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false,
    ...(secenek.onaysiz ? { onaylayanAd: null, onaylayanUnvan: null, onaylandi: null } : ONAY),
  }];
  const yazmalar: { yol: string; govde: unknown }[] = [];
  const okunan: string[] = [];
  kmAc('parcalar?dosya=7', k, {}, { parcalar: [{ malzemeNo: 40, kod: 'ORN-001', ad: 'ORN- Flanş', aktif: true }], uc: (yontem, yol, govde) => {
    if (!yol.startsWith('/kalite-merkezi/ppap')) return null;
    if (yol === '/kalite-merkezi/ppap/7/paketler') return json({ paketler });
    if (yol === '/kalite-merkezi/ppap/7/paketler/2' && yontem === 'GET') { okunan.push(yol); return json({ paket: paketler[0], icerik: { bicim: 1, dosya: d, ogeler: {} } }); }
    if (yol === '/kalite-merkezi/ppap/7/paketler/2/pdf' && yontem === 'POST') {
      yazmalar.push({ yol, govde });
      if (secenek.cakisma) return json({ kod: 'CAKISMA', mesaj: "ORN- PDF zaten var." }, 409);
      paketler[0] = { ...paketler[0]!, pdfOzeti: (govde as { ozet: string }).ozet };
      return json({ paketler });
    }
    if (yol === '/kalite-merkezi/ppap/7/paketler/2/onayla' && yontem === 'POST') {
      yazmalar.push({ yol, govde });
      paketler[0] = { ...paketler[0]!, ...ONAY };
      return json({ paketler });
    }
    if (yontem !== 'GET') return null;
    return yol === '/kalite-merkezi/ppap' ? json({ dosyalar: [{ ...d.dosya }] }) : yol === '/kalite-merkezi/ppap/7' ? json(d) : json({ icerik: { tur: 'yok' } });
  } });
  return { yazmalar, okunan };
}
const serit = async () => {
  const s = await screen.findByRole('region', { name: 'Gönderim paketleri' });
  await within(s).findByText('P2');
  return s;
};

describe('PPAP paket PDF düğmeleri (4206 D3c-2)', () => {
  test('yazan üretir: önce bir kez saklanır uyarısı ve eksik öğe sayısı, onayla müşteri kopyası üretilir, yüklenir, özet son pakete yazılır; sonra PDF indir', async () => {
    const { yazmalar, okunan } = ac(PDF_YAZAN, null);
    const s = await serit();
    fireEvent.click(within(s).getByRole('button', { name: 'PDF üret' }));
    const onay = await within(s).findByRole('group', { name: 'PDF onayı' });
    expect(onay.textContent).toContain("P2 PDF'i pakete bir kez saklanır, sonra yeniden üretilmez. 17 öğe EKSİK sayfası olarak girer.");
    expect(yazmalar).toEqual([]);
    expect(uretilen.cagrilar).toEqual([]);
    fireEvent.click(within(onay).getByRole('button', { name: 'Üret ve sakla' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/paketler/2/pdf', govde: { ozet: 'c'.repeat(64) } }]));
    expect(okunan).toEqual(['/kalite-merkezi/ppap/7/paketler/2']);
    expect(uretilen.cagrilar.map((c) => c.icKopya)).toEqual([false]);
    expect(uretilen.cagrilar[0]?.paket).toMatchObject({ hazirlayanUnvan: 'ORN- Mühendis', ...ONAY });
    expect(await within(s).findByRole('button', { name: 'PDF indir' })).toBeTruthy();
    expect(within(s).queryByRole('button', { name: 'PDF üret' })).toBeNull();
    fireEvent.click(within(s).getByRole('button', { name: 'PDF indir' }));
    await waitFor(() => expect(uretilen.indirilen).toEqual(['PPAP-7 P2.pdf']));
  });

  test('PDF bu arada üretildiyse 409 iletisi bildirilir, liste yenilenir', async () => {
    const { yazmalar } = ac(PDF_YAZAN, null, { cakisma: true });
    const s = await serit();
    fireEvent.click(within(s).getByRole('button', { name: 'PDF üret' }));
    fireEvent.click(await within(s).findByRole('button', { name: 'Üret ve sakla' }));
    expect(await screen.findByText("Bu paketin PDF'i bu arada üretildi; liste yenilendi.")).toBeTruthy();
    expect(yazmalar).toHaveLength(1);
    expect((within(s).getByRole('button', { name: 'PDF üret' }) as HTMLButtonElement).disabled).toBe(false);
  });

  test('vazgeçen üretmez: uyarı kapanır, PDF üret geri gelir, yazma yok; eksik yoksa sayı söylenmez', async () => {
    const tam = dosya();
    tam.ogeler = tam.ogeler.map((o) => ({ ...o, durum: 'tamam' as const }));
    const { yazmalar } = ac(PDF_YAZAN, null, { d: tam });
    const s = await serit();
    fireEvent.click(within(s).getByRole('button', { name: 'PDF üret' }));
    const onay = await within(s).findByRole('group', { name: 'PDF onayı' });
    expect(onay.textContent).not.toContain('EKSİK');
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    expect(await within(s).findByRole('button', { name: 'PDF üret' })).toBeTruthy();
    expect(yazmalar).toEqual([]);
    expect(uretilen.cagrilar).toEqual([]);
  });

  test('okur PDF üretemez; iç kopya filigranlı üretilir ve yalnız indirilir (sunucuya yazılmaz)', async () => {
    const { yazmalar } = ac(PDF_OKUR, null);
    const s = await serit();
    expect(within(s).queryByRole('button', { name: 'PDF üret' })).toBeNull();
    fireEvent.click(within(s).getByRole('button', { name: 'İç kopya (müşteriye verilmez)' }));
    await waitFor(() => expect(uretilen.indirilen).toEqual(['PPAP-7 P2 iç kopya.pdf']));
    expect(uretilen.cagrilar.map((c) => c.icKopya)).toEqual([true]);
    expect(yazmalar).toEqual([]);
  });

  test('stok ya da değişiklik okuma izni olmayan PDF görmez: düğme yok, PDF varsa yalnız söylenir', async () => {
    for (const k of [MUHENDIS, STOKSUZ]) {
      ac(k, 'd'.repeat(64));
      const s = await serit();
      expect(within(s).getByText("P2 PDF'i var; PDF için stok ve değişiklik okuma izni gerekir")).toBeTruthy();
      expect(within(s).queryByRole('button', { name: /PDF|İç kopya/ })).toBeNull();
      cleanup(); vi.unstubAllGlobals();
    }
  });

  test('gönderilen dosyada yazan da PDF üretmez; iç kopya kalır', async () => {
    ac(PDF_YAZAN, null, { d: dosya('gonderildi') });
    const s = await serit();
    expect(within(s).queryByRole('button', { name: 'PDF üret' })).toBeNull();
    expect(within(s).getByRole('button', { name: 'İç kopya (müşteriye verilmez)' })).toBeTruthy();
  });
});

describe('PPAP paket onayı (4206 D4, karar 11)', () => {
  test('onaysız pakette PDF üretilmez: soluk not, iç kopya kalır; onay yetkisi olmayana "Onay bekliyor"', async () => {
    const { yazmalar } = ac(PDF_YAZAN, null, { onaysiz: true });
    const s = await serit();
    expect(within(s).getByText('PDF için önce paket onaylanır')).toBeTruthy();
    expect(within(s).queryByRole('button', { name: 'PDF üret' })).toBeNull();
    expect(within(s).queryByRole('button', { name: 'P2 onayla' })).toBeNull();
    expect(within(s).getByText('Onay bekliyor')).toBeTruthy();
    expect(within(s).getByRole('button', { name: 'İç kopya (müşteriye verilmez)' })).toBeTruthy();
    expect(yazmalar).toEqual([]);
  });

  test('onaylayan önce geri alınmaz uyarısını görür; Onayla gövdesiz yazar, onaylayan ad, görev ve zaman görünür, PDF üret açılır', async () => {
    const { yazmalar } = ac(ONAYLAYAN, null, { onaysiz: true });
    const s = await serit();
    expect(within(s).getByText('hazırlayan: Deneme Mühendis (ORN- Mühendis)')).toBeTruthy();
    fireEvent.click(within(s).getByRole('button', { name: 'P2 onayla' }));
    const soru = await within(s).findByRole('group', { name: 'Paket onayı' });
    expect(soru.textContent).toContain('P2 onaylanır; onaydan sonra PDF üretilir, onay geri alınmaz.');
    expect(yazmalar).toEqual([]);
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(within(s).queryByRole('group', { name: 'Paket onayı' })).toBeNull();
    fireEvent.click(within(s).getByRole('button', { name: 'P2 onayla' }));
    fireEvent.click(within(await within(s).findByRole('group', { name: 'Paket onayı' })).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/paketler/2/onayla', govde: {} }]));
    expect(await within(s).findByText('Onaylayan: Deneme Onaylayan (ORN- Kalite sorumlusu) · 06.12.2026 12:10')).toBeTruthy();
    expect(within(s).getByText('Onaylı')).toBeTruthy();
    expect(within(s).queryByRole('button', { name: 'P2 onayla' })).toBeNull();
    expect(await within(s).findByRole('button', { name: 'PDF üret' })).toBeTruthy();
  });

  test('gönderilmiş dosyada onaylayan da onaylamaz; D4 öncesi PDF\'li onaysız paket onaylanamaz, yeni paket söylenir', async () => {
    ac(ONAYLAYAN, null, { d: dosya('gonderildi'), onaysiz: true });
    let s = await serit();
    expect(within(s).queryByRole('button', { name: 'P2 onayla' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    ac(ONAYLAYAN, 'd'.repeat(64), { onaysiz: true });
    s = await serit();
    expect(within(s).getByText('P2 onaysız; onay için yeni paket hazırlanır')).toBeTruthy();
    expect(within(s).queryByRole('button', { name: 'P2 onayla' })).toBeNull();
    expect(within(s).getByRole('button', { name: 'PDF indir' })).toBeTruthy();
  });
});
