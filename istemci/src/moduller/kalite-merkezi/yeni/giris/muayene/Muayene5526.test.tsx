import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { MuayeneAyrintisi, MuayeneKararSatiri, MuayeneSatiri, MuayeneYapilanSatiri } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kmAc, MUHENDIS } from '../../test-ortak.tsx';

// 5526: kaynağında muayenenin randevusu ve kararı. Kayıtlar ve adlar sentetiktir.
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const BUGUN = tesisGunu(Date.now()); // saat-serbest: ekran da aynı gerçek günü okur
const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: ekran da aynı gerçek günü okur
const SATIR: MuayeneSatiri = {
  isEmriId: 91, uretimEmriId: 9, emirNo: 'ORN-UE-0009', opNo: 20, parcaNo: 'ORN-P-09', parcaAd: 'Deneme flanş', yer: 'bizde', yerAdi: 'Deneme istasyonu', yapan: 'musteri', istenen: ['Muayene raporu'],
  toplam: 13, bekleyen: 8, kabul: 5, red: 0, kararSayisi: 1, bitti: false, bekletildi: false, planlanan: gun(5), haberTarihi: gun(-2), randevu: null,
};
const ILK: MuayeneKararSatiri = { kararNo: 1, kabul: 5, red: 0, muayeneEden: 'Deneme Kişi', kurulus: 'Deneme Kuruluş', muayeneTarihi: BUGUN, aciklama: null, yazan: 'Deneme Mühendis', zaman: '2026-12-01T08:00:00.000Z', geriAlma: null, belgeler: [] };
const RANDEVU = { sira: 1, hal: 'acik' as const, cagri: gun(-3), an: `${BUGUN}T09:00:00.000Z`, gelecek: 'Deneme Kuruluş', aciklama: null, yazan: 'Deneme Mühendis', zaman: '2026-12-01T08:00:00.000Z' };
const belge = { ozet: 'a'.repeat(64), dosyaAdi: 'rapor.pdf', boyut: 1000, tur: 'application/pdf', belgeTuru: 'Muayene raporu', yukleyen: 'Deneme Mühendis', zaman: '2026-12-01T08:00:00.000Z' };

function ac(satir: Partial<MuayeneSatiri> = {}, ek: Partial<MuayeneAyrintisi> = {}, cevap: (yol: string) => Response | null = () => null) {
  const m: MuayeneSatiri = { ...SATIR, ...satir };
  const ayrinti = (): MuayeneAyrintisi => ({ satir: m, kararNo: 2, belgeler: [], kararlar: [ILK], randevular: m.randevu === null ? [] : [m.randevu], nedenler: [{ kod: 'ORN-H', ad: 'Ölçü dışı' }], ...ek });
  const yapilan: MuayeneYapilanSatiri = { ...ILK, isEmriId: 91, uretimEmriId: 9, emirNo: m.emirNo, opNo: 20, parcaNo: m.parcaNo, parcaAd: m.parcaAd } as unknown as MuayeneYapilanSatiri;
  const s = kmAc('giris-kontrolu', MUHENDIS, {}, { uc: (yontem, yol, govde) => {
    if (yontem === 'POST' && yol.startsWith('/kaynakta-muayeneler/')) {
      s.yazmalar.push({ yol, govde });
      return cevap(yol) ?? json(200, { ayrinti: { ...ayrinti(), satir: { ...m, bekleyen: 0 } }, uyari: null });
    }
    if (yol === '/kalite-merkezi/giris/bekleyenler') return json(200, { kayitlar: [], fason: [], kaynakta: [], muayeneler: [m] });
    if (yol.startsWith('/kalite-merkezi/giris/kayitlar?')) return json(200, { kayitlar: [], fason: [], sinirda: false });
    if (yol.startsWith('/kaynakta-muayeneler/yapilan')) return json(200, { satirlar: [yapilan], sinirda: false });
    if (yol === '/kaynakta-muayeneler/91') return json(200, ayrinti());
    return null;
  } });
  return s;
}
const liste = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /^Kaynağında muayene/ }));
  return within(await screen.findByRole('table', { name: 'Kaynağında muayene' }));
};
const yaz = (etiket: string, value: string) => { fireEvent.change(screen.getByLabelText(etiket), { target: { value } }); };
const dugme = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('5526 kaynağında muayene', () => {
  it('listede bekleyen, yeri, yapanı, planı ve durumu yazar; sıradaki iş randevudur', async () => {
    ac();
    const t = await liste();
    for (const metin of ['8 adet', 'toplam 13', 'Bizde, Deneme istasyonu', 'Müşteri', 'Haber günü geldi', '5 kabul verildi']) expect(t.getByText(metin)).toBeTruthy();
    expect(t.getByRole('button', { name: 'Randevu yaz' })).toBeTruthy();
    cleanup();
    ac({ planlanan: null, haberTarihi: null, bekletildi: true });
    const u = await liste();
    expect(u.getByText('Planda yeri yok')).toBeTruthy();
    expect(u.getByText('Bekletildi')).toBeTruthy();
    cleanup();
    ac({ yapan: 'kalite', bekleyen: 0, kabul: 0, kararSayisi: 0 });
    const v = await liste();
    expect(v.getByText('Parça bekleniyor')).toBeTruthy();
    expect(v.getByRole('button', { name: 'Karar ver' }).className).not.toMatch(/birincil/);
  });

  it('randevu: boş alan yazılmaz ve nedeni söylenir; dolu randevu okunan sırayla tesis saatinden gider', async () => {
    const s = ac();
    fireEvent.click((await liste()).getByRole('button', { name: 'Randevu yaz' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Randevuyu kaydet' }));
    expect(await screen.findByText('Kimin geleceğini yazın.')).toBeTruthy();
    expect(screen.getByText('Günü seçin.')).toBeTruthy();
    expect(s.yazmalar).toEqual([]);
    yaz('Randevu günü', gun(3)); yaz('Saat', '10:30'); yaz('Gelecek kişi ya da kuruluş', 'Deneme Kuruluş');
    fireEvent.click(dugme('Randevuyu kaydet'));
    await waitFor(() => { expect(s.yazmalar).toHaveLength(1); });
    expect(s.yazmalar[0]).toEqual({ yol: '/kaynakta-muayeneler/91/randevu', govde: { sonSira: 0, cagri: BUGUN, an: `${gun(3)}T07:30:00.000Z`, gelecek: 'Deneme Kuruluş', aciklama: null } });
  });

  it('randevu ve iptali: başkası arada yazdıysa ikinci basış onun randevusunun üstüne yazmaz', async () => {
    let okunan: Partial<MuayeneAyrintisi> = {};
    const s = ac({ randevu: { ...RANDEVU, an: `${gun(3)}T09:00:00.000Z` } }, { get randevular() { return okunan.randevular ?? [RANDEVU]; } }, () => {
      okunan = { randevular: [RANDEVU, { ...RANDEVU, sira: 2, gelecek: 'Başka Kuruluş' }] };
      return json(409, { kod: 'CAKISMA', mesaj: 'Randevu bu arada değişti; pencereyi kapatıp yeniden açın.' });
    });
    fireEvent.click((await liste()).getAllByRole('button', { name: 'Randevu' }).at(-1)!);
    await screen.findByRole('button', { name: 'Randevuyu değiştir' });
    yaz('Saat', '11:30');
    for (const n of [1, 2]) {
      fireEvent.click(dugme('Randevuyu değiştir'));
      await waitFor(() => { expect(s.yazmalar).toHaveLength(n); });
      expect(await screen.findByText(/Randevu bu arada değişti/)).toBeTruthy();
      // Yenilenen ayrıntı pencereye ulaşmıştır: ikinci basış yine açılıştaki randevuyu söyler.
      expect(await screen.findByText(/Şimdiki randevu .+, Başka Kuruluş; yazan /)).toBeTruthy();
      await waitFor(() => { expect(dugme('Randevuyu değiştir').disabled).toBe(false); });
    }
    fireEvent.click(dugme('Randevuyu iptal et'));
    const soru = within(await screen.findByRole('dialog', { name: 'Randevu iptal edilsin mi?' }));
    fireEvent.change(soru.getByLabelText('Neden'), { target: { value: 'ORN' } });
    fireEvent.click(soru.getByRole('button', { name: 'Randevuyu iptal et' }));
    await waitFor(() => { expect(s.yazmalar).toHaveLength(3); });
    expect(s.yazmalar.map((y) => (y.govde as { sonSira: number }).sonSira)).toEqual([1, 1, 1]);
  });

  it('karar: belge eksikken kabul kapalı, yalnız ret açık; retin nedeni istenir', async () => {
    const s = ac({ randevu: RANDEVU });
    fireEvent.click((await liste()).getByRole('button', { name: 'Karar ver' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tamamı kabul (8)' }));
    yaz('Muayene eden kişi', 'Deneme Kişi');
    // Randevuya kişi adı da yazılır; kuruluş ondan doldurulmaz.
    expect((screen.getByLabelText<HTMLInputElement>('Kuruluş')).value).toBe('');
    yaz('Kuruluş', 'Deneme Kuruluş');
    expect(dugme('Kararı yaz').disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toMatch(/Muayene raporu/);
    yaz('Kabul', ''); yaz('Ret', '8');
    expect(dugme('Kararı yaz').disabled).toBe(true);
    yaz('Ret nedeni', 'ORN-H');
    await waitFor(() => { expect(dugme('Kararı yaz').disabled).toBe(false); });
    fireEvent.click(dugme('Kararı yaz'));
    await waitFor(() => { expect(s.yazmalar).toHaveLength(1); });
    expect(s.yazmalar[0]).toEqual({ yol: '/kaynakta-muayeneler/91/karar', govde: {
      bekleyen: 8, kararNo: 2, kabul: 0, red: 8, muayeneEden: 'Deneme Kişi', kurulus: 'Deneme Kuruluş', muayeneTarihi: BUGUN, hurdaNedeniKodu: 'ORN-H', aciklama: null,
    } });
  });

  it('karar: kısmi kabul kalanı söyler; bekleyeni aşan yazılmaz; sunucunun reddi pencerede kalır', async () => {
    const s = ac({ randevu: RANDEVU }, { belgeler: [belge] as unknown as MuayeneAyrintisi['belgeler'] }, () => json(409, { kod: 'CAKISMA', mesaj: 'Bu arada başka karar yazıldı.' }));
    fireEvent.click((await liste()).getByRole('button', { name: 'Karar ver' }));
    await screen.findByRole('button', { name: 'Tamamı kabul (8)' });
    yaz('Muayene eden kişi', 'Deneme Kişi'); yaz('Kuruluş', 'Deneme Kuruluş'); yaz('Kabul', '9');
    expect(dugme('Kararı yaz').disabled).toBe(true);
    yaz('Kabul', '6');
    expect(screen.getByRole('status').textContent).toBe('6 adet sonraki adıma geçer, 2 adet muayene bekler.');
    await waitFor(() => { expect(dugme('Kararı yaz').disabled).toBe(false); });
    fireEvent.click(dugme('Kararı yaz'));
    expect(await screen.findByText('Bu arada başka karar yazıldı.')).toBeTruthy();
    expect(s.yazmalar).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>('Kabul').value).toBe('6');
  });

  it('firmadaki karar: kabul firmadan gelebilir, ret için uygunsuzluk açılır; sonraki adıma geçtiği söylenmez', async () => {
    ac({ yer: 'firmada', yerAdi: 'Deneme Fason', istenen: [], randevu: RANDEVU });
    fireEvent.click((await liste()).getByRole('button', { name: 'Karar ver' }));
    await screen.findByLabelText('Kabul');
    yaz('Muayene eden kişi', 'Deneme Kişi');
    yaz('Kuruluş', 'Deneme Kuruluş');
    yaz('Kabul', '5');
    yaz('Ret', '1');
    yaz('Ret nedeni', 'ORN-H');
    expect(screen.getByText('5 adet firmadan gelebilir, 1 adet için uygunsuzluk açılır, parça karantinada döner, 2 adet muayene bekler.')).toBeTruthy();
    fireEvent.click(dugme('Kararı yaz'));
    expect(await screen.findByText(/5 kabul, 1 ret için uygunsuzluk açıldı/)).toBeTruthy();
  });

  it('önceki karar nedeniyle geri alınır; bizim kalitede randevu istenmeden karar açılır ve kişi oturumdan gelir', async () => {
    const s = ac({ yapan: 'kalite' });
    fireEvent.click((await liste()).getByRole('button', { name: 'Karar ver' }));
    expect((await screen.findByLabelText<HTMLInputElement>('Muayene eden kişi')).value).toBe('Deneme Mühendis');
    fireEvent.click(dugme('1. kararı geri al'));
    const soru = within(await screen.findByRole('dialog', { name: 'Karar geri alınsın mı?' }));
    fireEvent.click(soru.getByRole('button', { name: 'Kararı geri al' }));
    expect(await soru.findByText('Nedenini yazın.')).toBeTruthy();
    fireEvent.change(soru.getByLabelText('Neden'), { target: { value: 'Yanlış adet' } });
    fireEvent.click(soru.getByRole('button', { name: 'Kararı geri al' }));
    await waitFor(() => { expect(s.yazmalar).toEqual([{ yol: '/kaynakta-muayeneler/91/kararlar/1/geri-al', govde: { neden: 'Yanlış adet' } }]); });
  });

  it('verilen karar Yapılan görünümünde ayrı tabloda durur', async () => {
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^Yapılan/ }));
    const t = within(await screen.findByRole('table', { name: 'Kaynağında muayene kararları' }));
    expect(t.getByText('5 kabul')).toBeTruthy();
    expect(t.getByText('Deneme Kişi')).toBeTruthy();
    expect(screen.getByText(/GKK'sı yok; kaynağında muayene kararları aşağıda/)).toBeTruthy();
  });
});
