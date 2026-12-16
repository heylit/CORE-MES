import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { json, rrAc, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';
import { statuAdi, ymOlusturYolu } from './kurallar.ts';

beforeEach(() => { try { localStorage.setItem('tc-rr1-gorunum', 'dikey'); } catch { /* test ortamında depo yoksa */ } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 4352: Malzeme Ekle'de kaydedilen YM ile rotaya dönüş (`?urun&adim&ciktiKod`). Veriler uydurmadır (ORN-).
const BEKLE = { timeout: 4000 };
const kayitlar = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem === 'POST' && i.yol === '/rota/revizyonlar/72/kaydet');
const rotaYazmalari = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem !== 'GET' && i.yol.startsWith('/rota/'));
const kart = (id: string, code: string, aktif = true) => ({
  id, kayitNo: Number(id), code, name: `${code} adı`, type: 'yari' as const, unit: 'adet', cost: null, stock: null, min: null, aktif, kategori: null, kategoriAdi: null, girdiOlabilir: true,
});
const adimlar = () => [adimOrnegi({ ciktiId: null }), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [], ciktiId: null })];
function durum(revler = [revizyonOrnegi('72', 'B', 'taslak', 4, adimlar())]) {
  const d = rotaDurumu(revler);
  return { ...d, items: [...(d.items ?? []), kart('14', 'YM-TRN-00001'), kart('17', 'YM-TRN-00009', false)] };
}
const kur = (d = durum(), kisi = YONETICI) => sunucuKur(kisi, {
  durum: d,
  yazmalar: { 'POST /rota/revizyonlar/72/kaydet': () => json(200, { id: 72, durum: 'taslak', surum: 5 }) },
});
const ac = (kod: string) => { rrAc(`/recete-rota/schema?urun=11&adim=o10&ciktiKod=${kod}`); };

describe('4352 YM kartı oluştur: ad ve adres', () => {
  it('statü adı OP numarası ve operasyondur; operasyonsuz adımda "Adım"', () => {
    expect(statuAdi({ seq: 10 }, 'Tornalama')).toBe('OP 10 Tornalama');
    expect(statuAdi({ seq: 30 }, null)).toBe('OP 30 Adım');
    const q = new URLSearchParams(ymOlusturYolu({ id: '11', name: 'Örnek mil', code: 'MM-0001' }, { id: 'o30', seq: 30 }, null, '/recete-rota/schema').split('?').slice(1).join('?'));
    expect(q.get('ad')).toBe('Örnek mil OP 30 Adım');
    expect(q.has('op')).toBe(false);
  });
});

describe('4352 Malzeme Ekle\'den rotaya dönüş', () => {
  it('aktif kart adımın çıktısı olur, rota kaydına gider, adım açılır ve tek bildirim çıkar', async () => {
    const istekler = kur();
    ac('YM-TRN-00001');
    await waitFor(() => { expect(kayitlar(istekler)).toHaveLength(1); }, BEKLE);
    expect(kayitlar(istekler)[0]?.govde).toMatchObject({ adimlar: [{ ciktiMalzemeId: 14 }, { ciktiMalzemeId: null }] });
    expect(await screen.findByText('YM-TRN-00001 kaydedildi ve OP 10 çıktısı oldu.')).toBeTruthy();
    const panel = screen.getByRole('complementary', { name: 'Düzenleme paneli' });
    // Dönülen adım açık gelir (sınama sunucusu kayıttan sonra eski durumu döndürdüğü için çıktı kayıt gövdesinden sınanır).
    expect(within(panel).getByRole('tab', { name: /^Malzeme/ })).toBeTruthy();
    // Başlık dönülen adımı (T10 · OP 10) gösterir; ürün kodu başlıkta olmayabilir (4353 düzeni).
    expect(panel.textContent).toMatch(/^(MM-0001)?T10\u00a0·\u00a0OP\u00a010(?!\d)/);
  }, 30000);

  it('rotada olmayan kod (onay bekleyen kart) bağlanmaz; uyarı söyler', async () => {
    const istekler = kur();
    ac('YM-TRN-00005');
    expect(await screen.findByText(/YM-TRN-00005 kaydedildi ve onaya gönderildi\. Onaylanınca bu adımın çıktısı olarak listeden seç\./)).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(kayitlar(istekler)).toEqual([]);
  }, 30000);

  it('kullanım dışı kart bağlanmaz', async () => {
    const istekler = kur();
    ac('YM-TRN-00009');
    expect(await screen.findByText('YM-TRN-00009 kullanım dışı; çıktı olamaz.')).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(kayitlar(istekler)).toEqual([]);
  }, 30000);

  it('bilinmeyen adımda bağlanmaz; uyarı söyler', async () => {
    const istekler = kur();
    rrAc('/recete-rota/schema?urun=11&adim=o99&ciktiKod=YM-TRN-00001');
    expect(await screen.findByText(/YM-TRN-00001 kaydedildi; rota şu an düzenlenemiyor/)).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(kayitlar(istekler)).toEqual([]);
  }, 30000);

  it('yürürlükteki yanında açık taslak varsa çıktı taslağa yazılır', async () => {
    const istekler = kur(durum([revizyonOrnegi('71', 'A', 'yururlukte', 3, adimlar()), revizyonOrnegi('72', 'B', 'taslak', 4, adimlar())]));
    ac('YM-TRN-00001');
    await waitFor(() => { expect(kayitlar(istekler)).toHaveLength(1); }, BEKLE);
    expect(kayitlar(istekler)[0]?.govde).toMatchObject({ adimlar: [{ ciktiMalzemeId: 14 }, { ciktiMalzemeId: null }] });
    expect(await screen.findByText('YM-TRN-00001 kaydedildi ve OP 10 çıktısı oldu.')).toBeTruthy();
  }, 30000);

  it('düzenlenemeyen rotada (açık taslak yok, taslak açma yetkisi yok) bağlanmaz; uyarı söyler', async () => {
    const taslakAcamaz = { ...YONETICI, islemler: YONETICI.islemler.filter((x) => x !== 'rota.taslak-ac') };
    const istekler = kur(durum([revizyonOrnegi('71', 'A', 'yururlukte', 3, adimlar())]), taslakAcamaz);
    ac('YM-TRN-00001');
    expect(await screen.findByText(/YM-TRN-00001 kaydedildi; rota şu an düzenlenemiyor/)).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(rotaYazmalari(istekler)).toEqual([]);
  }, 30000);

  it('aday olmayan aktif kart (hammadde) elle yazılmış adresle de bağlanmaz; uyarı söyler', async () => {
    const istekler = kur();
    ac('HM-0012');
    expect(await screen.findByText('HM-0012 bu adımın çıktısı olamaz.')).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(rotaYazmalari(istekler)).toEqual([]);
  }, 30000);
});
