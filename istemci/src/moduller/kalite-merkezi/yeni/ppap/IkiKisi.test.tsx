import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PpapDosyaCevabi, PpapOgesi } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { MUHENDIS, kmAc } from '../test-ortak.tsx';
import { YAYIN_DEGISTI_ILETISI } from './OgeIcerigi.tsx';
import { YAZILAN_DURUR_ILETISI, YENILE_ILETISI } from '../../../../ortak/arayuz/KayitHatasi.tsx';

// Aynı dosyada iki kişi: ikinci kaydeden, ilkinin yazdığını görmeden silmez; kendi yazdığı da uyarısız kaybolmaz. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DOSYA: PpapDosyaCevabi['dosya'] = {
  id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu: 'hazirlaniyor',
  acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', musteriFirmaId: null, musteriAd: null, siparisNo: null, parcaAgirligiKg: null,
  surum: 4, kapali: false, gonderilecek: 18, hazir: 0,
};
const oge = (n: number): PpapOgesi => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: 'gonder', kaynak: 'elle', durum: null, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null,
});
const NUMUNELER = [31, 32, 33].map((id) => ({
  id, emirNo: `ORN-UE-${String(id)}`, opNo: 10, neden: 'İlk parça', balonSayisi: 1, parcaSayisi: 5, karar: null, istendi: '2026-11-27T08:00:00.000Z',
}));
const YAYINLAR = [3, 2].map((revizyon) => ({ revizyon, resimId: 3, cizimRevizyonu: 'B', asama: 'seri', yayin: '2026-12-02T08:00:00.000Z' }));
const json = (govde: unknown, status = 200) => new Response(JSON.stringify(govde), { status });

// Sunucu gibi davranır: eski sürüm 409, geçen yazma sürümü artırır.
async function ac() {
  const s = { dosya: { ...DOSYA }, ogeler: Array.from({ length: 18 }, (_, i) => oge(i + 1)), secili: [31], yayin: null as number | null, ret: null as string | null, icerikBekle: null as Promise<void> | null };
  const giden: { yol: string; govde: Record<string, unknown>; sonuc: number }[] = [];
  const okunan = { dosya: 0 };
  kmAc('parcalar?dosya=7', MUHENDIS, {}, { parcalar: [{ malzemeNo: 40, kod: 'ORN-001', ad: 'ORN- Flanş', aktif: true }], uc: (yontem, yol, ham) => {
    if (!yol.startsWith('/kalite-merkezi/ppap')) return null;
    if (yontem === 'GET') {
      if (yol === '/kalite-merkezi/ppap') return json({ dosyalar: [{ ...s.dosya, iz: { acan: { ad: 'Deneme Açan', zaman: DOSYA.acilis }, duzenleyen: null }, onaylar: [] }] });
      if (yol === '/kalite-merkezi/ppap/7') { okunan.dosya += 1; return json(s); }
      if (yol.endsWith('/paketler')) return json({ paketler: [] });
      if (yol.includes('/musteriler')) return json({ musteriler: [] });
      if (yol.endsWith('/ogeler/9/icerik')) {
        const cevap = () => json({ icerik: { tur: 'boyutsal', kapali: false, secili: s.secili, secim: null, numuneler: NUMUNELER, olcumler: [] } });
        return s.icerikBekle === null ? cevap() : s.icerikBekle.then(cevap);
      }
      if (yol.endsWith('/ogeler/7/icerik')) {
        const cevap = () => json({ icerik: { tur: 'kontrol-plani', kapali: false, seciliRevizyon: s.yayin, secim: null, yayinlar: YAYINLAR } });
        return s.icerikBekle === null ? cevap() : s.icerikBekle.then(cevap);
      }
      return json({ icerik: { tur: 'yok' } });
    }
    const govde = ham as Record<string, unknown>;
    const uygun = govde['surum'] === s.dosya.surum && s.ret === null;
    giden.push({ yol, govde, sonuc: uygun ? 200 : 409 });
    if (!uygun) return json({ kod: 'CAKISMA', mesaj: s.ret ?? 'Dosya siz açtıktan sonra değişti. Yeniden açıp tekrar deneyin.' }, 409);
    s.dosya = { ...s.dosya, surum: s.dosya.surum + 1 };
    if (yol.endsWith('/secim')) {
      s.secili = govde['kayitlar'] as number[];
      return json({ icerik: { tur: 'boyutsal', kapali: false, secili: s.secili, secim: null, numuneler: NUMUNELER, olcumler: [] } });
    }
    if (yol.endsWith('/psw-alanlari')) s.dosya = { ...s.dosya, siparisNo: govde['siparisNo'] as string | null, parcaAgirligiKg: govde['parcaAgirligiKg'] as string | null };
    else s.ogeler = s.ogeler.map((o) => (yol.endsWith(`/ogeler/${String(o.oge)}`) ? { ...o, elleDurum: govde['durum'] as PpapOgesi['elleDurum'], aciklama: govde['aciklama'] as string | null } : o));
    return json(s);
  } });
  const baskasi = {
    psw: (ek: Partial<PpapDosyaCevabi['dosya']>) => { s.dosya = { ...s.dosya, ...ek, surum: s.dosya.surum + 1 }; },
    oge: (n: number, ek: Partial<PpapOgesi>) => { s.ogeler = s.ogeler.map((o) => (o.oge === n ? { ...o, ...ek } : o)); s.dosya = { ...s.dosya, surum: s.dosya.surum + 1 }; },
    yayin: (revizyon: number) => { s.yayin = revizyon; s.dosya = { ...s.dosya, surum: s.dosya.surum + 1 }; },
    secim: (secili: number[]) => { s.secili = secili; s.dosya = { ...s.dosya, surum: s.dosya.surum + 1 }; },
  };
  const nav = await screen.findByRole('navigation', { name: 'PPAP öğeleri' });
  return { s, giden, okunan, baskasi, ogeyiAc: (n: number) => { fireEvent.click(within(nav).getByText(`ORN- öğe ${String(n)}`)); } };
}
const pswAc = async () => {
  fireEvent.click(within(screen.getByRole('region', { name: 'PSW bilgileri' })).getByRole('button', { name: 'Düzenle' }));
  return within(await screen.findByRole('dialog', { name: 'PSW bilgileri' }));
};
const deger = (e: HTMLElement) => (e as HTMLInputElement).value;

describe('PPAP dosyasında iki kişi', () => {
  test('PSW: başkası sipariş no yazdıysa ikinci Kaydet onu silmez; "Kaydı yenile" ötekinin yazdığını getirir', async () => {
    const { s, giden, baskasi } = await ac();
    const p = await pswAc();
    fireEvent.change(p.getByLabelText('Parça ağırlığı (kg)'), { target: { value: '2' } });
    baskasi.psw({ siparisNo: 'ORN-SP-9' });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(p.getByRole('alert').textContent).toContain(YENILE_ILETISI));
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(giden.map((g) => g.sonuc)).toEqual([409, 409]));
    expect(s.dosya.siparisNo).toBe('ORN-SP-9');
    fireEvent.click(await p.findByRole('button', { name: 'Kaydı yenile' }));
    expect(deger(p.getByLabelText('Sipariş no'))).toBe('ORN-SP-9');
    expect(deger(p.getByLabelText('Parça ağırlığı (kg)'))).toBe('');
    expect(p.queryByRole('alert')).toBeNull();
    fireEvent.change(p.getByLabelText('Parça ağırlığı (kg)'), { target: { value: '2' } });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(giden[2]?.sonuc).toBe(200));
    expect([s.dosya.siparisNo, s.dosya.parcaAgirligiKg]).toEqual(['ORN-SP-9', '2']);
  });

  test('PSW: dosyanın başka yeri değiştiyse yazılan durur, yeniden Kaydet geçer', async () => {
    const { s, giden, baskasi } = await ac();
    const p = await pswAc();
    fireEvent.change(p.getByLabelText('Sipariş no'), { target: { value: 'ORN-SP-1' } });
    baskasi.oge(3, { aciklama: 'ORN- not' });
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(p.getByRole('alert').textContent).toContain(YAZILAN_DURUR_ILETISI));
    expect(p.queryByRole('button', { name: 'Kaydı yenile' })).toBeNull();
    expect(deger(p.getByLabelText('Sipariş no'))).toBe('ORN-SP-1');
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(giden.map((g) => g.sonuc)).toEqual([409, 200]));
    expect(s.dosya.siparisNo).toBe('ORN-SP-1');
  });

  test('PSW: sürüm dışı ret sunucunun iletisiyle formda kalır, yenileme önerilmez', async () => {
    const { s } = await ac();
    const p = await pswAc();
    fireEvent.change(p.getByLabelText('Sipariş no'), { target: { value: 'ORN-SP-1' } });
    s.ret = 'ORN- müşteri pasif.';
    fireEvent.click(p.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(p.getByRole('alert').textContent).toBe('ORN- müşteri pasif.'));
    expect(deger(p.getByLabelText('Sipariş no'))).toBe('ORN-SP-1');
  });

  test('öğe: başka öğe değiştiyse yazılan durur ve yeniden Kaydet geçer; aynı öğe değiştiyse ötekinin yazdığı silinmez', async () => {
    const { s, giden, baskasi, ogeyiAc } = await ac();
    ogeyiAc(4);
    const alan = await screen.findByLabelText('Açıklama ve kanıt');
    const kaydet = () => fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    fireEvent.change(alan, { target: { value: 'ORN- benim notum' } });
    baskasi.oge(3, { aciklama: 'ORN- başka öğe' });
    kaydet();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(YAZILAN_DURUR_ILETISI));
    expect(deger(screen.getByLabelText('Açıklama ve kanıt'))).toBe('ORN- benim notum');
    kaydet();
    await waitFor(() => expect(giden.map((g) => g.sonuc)).toEqual([409, 200]));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Kaydet' })).toHaveProperty('disabled', true));

    fireEvent.change(screen.getByLabelText('Açıklama ve kanıt'), { target: { value: 'ORN- ikinci notum' } });
    baskasi.oge(4, { aciklama: 'ORN- ötekinin notu' });
    kaydet();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(YENILE_ILETISI));
    expect(deger(screen.getByLabelText('Açıklama ve kanıt'))).toBe('ORN- ikinci notum');
    kaydet();
    await waitFor(() => expect(giden.map((g) => g.sonuc)).toEqual([409, 200, 409, 409]));
    expect(s.ogeler[3]?.aciklama).toBe('ORN- ötekinin notu');
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    expect(deger(screen.getByLabelText('Açıklama ve kanıt'))).toBe('ORN- ötekinin notu');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('numune seçimi: başkasının seçimi silinmez; içerik henüz okunmadan yeniden Kaydet de reddedilir', async () => {
    const { s, giden, okunan, baskasi, ogeyiAc } = await ac();
    ogeyiAc(9);
    fireEvent.click(await screen.findByLabelText('Numune ORN-UE-32 op 10 pakete al'));
    const kaydet = () => fireEvent.click(screen.getByRole('button', { name: 'Seçimi kaydet' }));
    baskasi.secim([31, 33]);
    let birak = () => {};
    s.icerikBekle = new Promise((c) => { birak = c; });
    const oncekiOkuma = okunan.dosya;
    kaydet();
    // Dosya yeni sürümle geldi, öğenin içeriği hâlâ yolda.
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    await waitFor(() => expect(okunan.dosya).toBeGreaterThan(oncekiOkuma));
    kaydet();
    await waitFor(() => expect(giden.map((g) => g.sonuc)).toEqual([409, 409]));
    birak();
    await screen.findByRole('button', { name: 'Kaydı yenile' });
    kaydet();
    await waitFor(() => expect(giden.map((g) => g.sonuc)).toEqual([409, 409, 409]));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    expect(s.secili).toEqual([31, 33]);
    expect(screen.getByLabelText('Numune ORN-UE-33 op 10 pakete al')).toHaveProperty('checked', true);
    expect(screen.getByLabelText('Numune ORN-UE-32 op 10 pakete al')).toHaveProperty('checked', false);
    fireEvent.click(screen.getByLabelText('Numune ORN-UE-32 op 10 pakete al'));
    kaydet();
    await waitFor(() => expect(s.secili).toEqual([31, 33, 32]));
  });

  test('kontrol planı yayını: içerik yolda iken yeniden "Pakete al" başkasının seçimini değiştirmez', async () => {
    const { s, giden, okunan, baskasi, ogeyiAc } = await ac();
    ogeyiAc(7);
    await screen.findByRole('table', { name: 'Kontrol planı yayınları' });
    const al = () => fireEvent.click(screen.getByRole('button', { name: 'Pakete al' }));
    baskasi.yayin(1);
    s.icerikBekle = new Promise(() => {});
    const onceki = okunan.dosya;
    al();
    await waitFor(() => expect(okunan.dosya).toBeGreaterThan(onceki));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pakete al' })).toHaveProperty('disabled', false));
    al();
    await waitFor(() => expect(giden.map((g) => g.sonuc)).toEqual([409, 409]));
    expect(s.yayin).toBe(1);
  });

  test('kontrol planı yayını: retten sonra tablo günceli gösterir, kişi sayfayı yenilemeye gönderilmez; yeniden seçince geçer', async () => {
    const { s, giden, baskasi, ogeyiAc } = await ac();
    ogeyiAc(7);
    await screen.findByRole('table', { name: 'Kontrol planı yayınları' });
    baskasi.yayin(2);
    fireEvent.click(screen.getByRole('button', { name: 'Pakete al' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(YAYIN_DEGISTI_ILETISI));
    expect(s.yayin).toBe(2);
    expect(screen.getByText('Pakete girecek')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Pakete al' }));
    await waitFor(() => expect(giden.map((g) => [g.govde['kayitlar'], g.sonuc])).toEqual([[[2], 409], [[3], 200]]));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  test('öğe: kaydedilmeden başka öğe açılınca yazılan ona taşınmaz', async () => {
    const { ogeyiAc } = await ac();
    ogeyiAc(4);
    fireEvent.change(await screen.findByLabelText('Açıklama ve kanıt'), { target: { value: 'ORN- dördüncünün notu' } });
    ogeyiAc(5);
    await waitFor(() => expect(deger(screen.getByLabelText('Açıklama ve kanıt'))).toBe(''));
  });
});
