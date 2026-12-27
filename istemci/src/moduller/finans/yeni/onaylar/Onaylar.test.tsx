import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { DuzenliFaturaAdayi, OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { json, sunucuKur } from '../test-ortak.tsx';
import { ekranAc, OKUR, tuvalsiz } from '../plan/test-yardim.tsx';
import { useFinansKomutu } from '../veri.ts';
import { Onaylar } from './index.tsx';
import { OnayIstegiSaglayici } from './OnayIste.tsx';

beforeEach(tuvalsiz);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// Kişiler ve talepler uydurmadır.
const kisi = (id: number, islemler: string[]): Kullanici => ({ id, ad: `Deneme ${String(id)}`, islemler: islemler as Kullanici['islemler'] });
const ONAYLAYAN = kisi(7, ['sayfa.finans', 'finans.oku', 'finans.onay']);
const TALEP_EDEN = kisi(1, ['sayfa.finans', 'finans.oku', 'finans.yaz']);
const talep = (id: number, durum: OnayTalebi['durum'], talepEdenId: number, hedef = 'odeme:ekle'): OnayTalebi => ({
  id, tur: 'odeme', hedef, tutarTl: '1500.00', gerekce: 'Deneme gerekçe', ayrinti: { firma: 'ORN-Firma', hesap: 'ORN-Kasa', tarih: '2026-10-10', tutar: '1500.00 TRY', iptalNedeni: null, ayniGunTl: null, ayniGunTalepTl: null },
  talepEdenId, talepEdenAdi: `Deneme ${String(talepEdenId)}`, talepZamani: `2026-10-1${String(id)}T07:00:00.000Z`, durum, kararVerenAdi: null, kararZamani: null, kararNotu: null, kullanimZamani: null, surum: 2,
});
const listele = (talepler: OnayTalebi[]) => ({ 'GET /finans/onay-talepleri': () => json(200, { talepler }) });
const tablo = () => screen.findByRole('table', { name: 'Onay talepleri' });

describe('3971 Onaylar ekranı', () => {
  it('onaylayan başkasının talebini onaylar; kendi talebinde yalnız vazgeç görünür', async () => {
    const istekler = sunucuKur(ONAYLAYAN, { ...listele([talep(1, 'bekliyor', 1), talep(2, 'bekliyor', 7, 'cek:4:iptal')]), 'POST /finans/onay-talepleri/1/onayla': () => json(200, { talep: talep(1, 'onaylandi', 1) }) });
    ekranAc(Onaylar, OKUR);
    const t = await tablo();
    await waitFor(() => expect(within(t).getAllByRole('button', { name: /talebini onayla$/ })).toHaveLength(1));
    expect(within(t).getByRole('button', { name: /Çek iptali talebini vazgeç$/ })).toBeTruthy();
    expect(within(t).queryByRole('button', { name: /Çek iptali talebini onayla$/ })).toBeNull();
    fireEvent.click(within(t).getByRole('button', { name: /Ödeme talebini onayla$/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Talebi onayla' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/finans/onay-talepleri/1/onayla', govde: { surum: 2, not: null } }));
  });

  it('reddet gerekçesiz gitmez; gerekçeyle reddet ucuna gider', async () => {
    const istekler = sunucuKur(ONAYLAYAN, { ...listele([talep(1, 'bekliyor', 1)]), 'POST /finans/onay-talepleri/1/reddet': () => json(200, { talep: talep(1, 'reddedildi', 1) }) });
    ekranAc(Onaylar, OKUR);
    fireEvent.click(await within(await tablo()).findByRole('button', { name: /Ödeme talebini reddet$/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Talebi reddet' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Reddet' }));
    expect(await within(pencere).findByText(/Red gerekçesi en az 3 karakter/)).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.change(within(pencere).getByLabelText('Red gerekçesi'), { target: { value: 'Belge eksik' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Reddet' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ surum: 2, not: 'Belge eksik' }));
  });

  it('talep eden onaylanan talebi uygular; onay yetkisi olmayan karar düğmesi görmez', async () => {
    const istekler = sunucuKur(TALEP_EDEN, { ...listele([talep(1, 'onaylandi', 1), talep(2, 'bekliyor', 9)]), 'POST /finans/onay-talepleri/1/uygula': () => json(200, { talep: talep(1, 'kullanildi', 1) }) });
    ekranAc(Onaylar, OKUR);
    const t = await tablo();
    await within(t).findByRole('button', { name: /Ödeme talebini uygula$/ });
    expect(within(t).queryByRole('button', { name: /talebini onayla$/ })).toBeNull();
    expect(within(t).getByText('Onaylandı')).toBeTruthy();
    expect(within(t).getByText('Karar bekliyor')).toBeTruthy();
    fireEvent.click(within(t).getByRole('button', { name: /Ödeme talebini uygula$/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Onaylanan işlemi uygula' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toEqual({ yontem: 'POST', yol: '/finans/onay-talepleri/1/uygula', govde: { surum: 2 } }));
  });

  it('talep yoksa boş durum iletisi', async () => {
    sunucuKur(ONAYLAYAN, listele([]));
    ekranAc(Onaylar, OKUR);
    expect(await screen.findByText(/Onay talebi yok/)).toBeTruthy();
  });
});

// Eşiğe takılan herhangi bir finans komutu: sunucu ayrıntıda talebin türünü ve hedefini verir, pencere aynı gövdeyle talep açar.
function Gonderen({ uc = 'POST /finans/odemeler', govde = { tutar: '1500', paraBirimi: 'TRY' } }: { uc?: string; govde?: Record<string, unknown> }) {
  const komut = useFinansKomutu();
  useEffect(() => { komut.mutate({ komutlar: [{ uc, govde, tekrar: false, basari: '' }] }); }, []);
  return null;
}

describe('3971 Onay iste', () => {
  it('eşiğe takılan iptalde gerekçe yazılan nedenle dolu gelir; onaylayan listede ve pencerede farklı nedeni görür', async () => {
    const hedef = 'belge:12:iptal';
    const istekler = sunucuKur(TALEP_EDEN, {
      'POST /finans/belgeler/12/iptal': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Onay gerekir.', alan: 'onayId', ayrinti: { onay: { tur: 'iptal', hedef } } }),
      'POST /finans/onay-talepleri/ac': () => json(200, { talep: talep(1, 'bekliyor', 1, hedef) }),
    });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const govde = { surum: 3, neden: 'İki kez kesildi' };
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><OnayIstegiSaglayici><Gonderen uc="POST /finans/belgeler/12/iptal" govde={govde} /></OnayIstegiSaglayici></BildirimSaglayici></QueryClientProvider>);
    const pencere = await screen.findByRole('dialog', { name: 'İkinci kişinin onayı gerekiyor' });
    expect((within(pencere).getByLabelText('Gerekçe') as HTMLTextAreaElement).value).toBe('İki kez kesildi');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onay iste' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/finans/onay-talepleri/ac')?.govde).toEqual({ tur: 'iptal', hedef, govde, gerekce: 'İki kez kesildi' }));
    cleanup();

    const t = talep(1, 'bekliyor', 1, hedef);
    sunucuKur(ONAYLAYAN, listele([{ ...t, ayrinti: { ...t.ayrinti, iptalNedeni: 'İki kez kesildi' } }]));
    ekranAc(Onaylar, OKUR);
    const liste = await tablo();
    expect(within(liste).getByText('İptal nedeni: İki kez kesildi')).toBeTruthy();
    fireEvent.click(await within(liste).findByRole('button', { name: /Belge iptali talebini onayla$/ }));
    expect(within(await screen.findByRole('dialog', { name: 'Talebi onayla' })).getByText('İptal nedeni: İki kez kesildi')).toBeTruthy();
  });

  it('eşik hatası pencereyi açar; gerekçeyle talep aynı komut gövdesiyle açılır', async () => {
    const istekler = sunucuKur(TALEP_EDEN, {
      'POST /finans/odemeler': () => json(400, { kod: 'DOGRULAMA', mesaj: 'Bu tutar ikinci kişinin onayını ister.', alan: 'onayId', ayrinti: { onay: { tur: 'odeme', hedef: 'odeme:ekle' } } }),
      'POST /finans/onay-talepleri/ac': () => json(200, { talep: talep(1, 'bekliyor', 1) }),
    });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><OnayIstegiSaglayici><Gonderen /></OnayIstegiSaglayici></BildirimSaglayici></QueryClientProvider>);
    const pencere = await screen.findByRole('dialog', { name: 'İkinci kişinin onayı gerekiyor' });
    expect(within(pencere).getByText(/onay eşiğini aşıyor/)).toBeTruthy();
    expect(within(pencere).getByText(/1\.500/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onay iste' }));
    expect(await within(pencere).findByText(/Gerekçe en az 3 karakter/)).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText('Gerekçe'), { target: { value: 'Ay sonu ödemesi' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onay iste' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/finans/onay-talepleri/ac')?.govde).toEqual({
      tur: 'odeme', hedef: 'odeme:ekle', govde: { tutar: '1500', paraBirimi: 'TRY' }, gerekce: 'Ay sonu ödemesi',
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

// Sunucu kaydetmeden önce sorar (aynı fatura, kur sapması): hepsi tek pencerede, onaylanınca aynı komut onaylanan uyarılarla gider.
const uyari = (...anahtarlar: string[]) => json(400, { kod: 'DOGRULAMA', mesaj: 'Uyarı var.', alan: 'onaylananUyarilar', ayrinti: { uyarilar: anahtarlar.map((a) => ({ anahtar: a, ileti: `Deneme ${a}` })) } });
const onaylanan = (g: unknown) => (g as { onaylananUyarilar?: string[] }).onaylananUyarilar ?? [];
const gondereniAc = () => {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><OnayIstegiSaglayici><Gonderen /></OnayIstegiSaglayici></BildirimSaglayici></QueryClientProvider>);
};
const soru = () => screen.findByRole('dialog', { name: 'Kaydetmeden önce kontrol edin' });
const govdeler = (istekler: { yontem: string; govde: unknown }[]) => istekler.filter((i) => i.yontem === 'POST').map((i) => onaylanan(i.govde));

describe('kayıt uyarıları', () => {
  it('iki uyarı tek pencerede sorulur; sonradan çıkan uyarı ayrıca sorulur ve onaylananlar birikir', async () => {
    const istekler = sunucuKur(TALEP_EDEN, {
      'POST /finans/odemeler': (g) => (onaylanan(g).length === 0 ? uyari('a', 'b') : onaylanan(g).length === 2 ? uyari('c') : json(200, {})),
    });
    gondereniAc();
    const p = await soru();
    expect(within(p).getByText('Deneme a')).toBeTruthy();
    expect(within(p).getByText('Deneme b')).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de kaydet' }));
    fireEvent.click(await screen.findByText('Deneme c').then(() => screen.getByRole('button', { name: 'Yine de kaydet' })));
    await waitFor(() => expect(govdeler(istekler)).toEqual([[], ['a', 'b'], ['a', 'b', 'c']]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('geri dönülürse komut yeniden gitmez', async () => {
    const istekler = sunucuKur(TALEP_EDEN, { 'POST /finans/odemeler': () => uyari('a') });
    gondereniAc();
    fireEvent.click(within(await soru()).getByRole('button', { name: 'Geri dön' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(govdeler(istekler)).toEqual([[]]);
  });

  it('uyarıdan sonra sınıra takılan komutun talebi onaylanan uyarıyı taşır ve aynı günkü toplam yazar', async () => {
    const istekler = sunucuKur(TALEP_EDEN, {
      'POST /finans/odemeler': (g) => (onaylanan(g).length === 0 ? uyari('a')
        : json(400, { kod: 'DOGRULAMA', mesaj: 'Onay gerekir.', alan: 'onayId', ayrinti: { onay: { tur: 'odeme', hedef: 'odeme:ekle', ayniGun: { onceTl: '60.00', toplamTl: '1560.00' } } } })),
      'POST /finans/onay-talepleri/ac': () => json(200, { talep: talep(1, 'bekliyor', 1) }),
    });
    gondereniAc();
    fireEvent.click(within(await soru()).getByRole('button', { name: 'Yine de kaydet' }));
    const p = await screen.findByRole('dialog', { name: 'İkinci kişinin onayı gerekiyor' });
    expect(within(p).getByText(/aynı gün .*60.* ödendi; bu ödemeyle toplam .*1\.560/)).toBeTruthy();
    fireEvent.change(within(p).getByLabelText('Gerekçe'), { target: { value: 'Ay sonu ödemesi' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Onay iste' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/finans/onay-talepleri/ac')?.govde).toMatchObject({ govde: { onaylananUyarilar: ['a'] } }));
  });

  it('Onaylar: uygularken çıkan uyarı sorulur; sınır boşsa yazar; aynı günün toplamı ve öteki talepler görünür', async () => {
    const t1 = talep(1, 'onaylandi', 1);
    const istekler = sunucuKur(TALEP_EDEN, {
      ...listele([{ ...t1, ayrinti: { ...t1.ayrinti, ayniGunTl: '60.00', ayniGunTalepTl: '300.00' } }]),
      'GET /finans/onay-ayari': () => json(200, { ayar: { esikOdeme: null, esikIptal: '5.00', esikEsitleme: null, surum: 1, guncelleyenAdi: null, guncelleme: null } }),
      'POST /finans/onay-talepleri/1/uygula': (g) => (onaylanan(g).length === 0 ? uyari('a') : json(200, { talep: talep(1, 'kullanildi', 1) })),
    });
    ekranAc((p: Parameters<typeof Onaylar>[0]) => <OnayIstegiSaglayici><Onaylar {...p} /></OnayIstegiSaglayici>, OKUR);
    expect(await screen.findByText('Ödeme eşiği girilmedi')).toBeTruthy();
    expect(within(await tablo()).getByText(/aynı gün ödenen .*60.*, aynı gün açık öteki talepler .*300/)).toBeTruthy();
    fireEvent.click(await within(await tablo()).findByRole('button', { name: /talebini uygula$/ }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Onaylanan işlemi uygula' })).getByRole('button', { name: 'Uygula' }));
    fireEvent.click(within(await soru()).getByRole('button', { name: 'Yine de kaydet' }));
    await waitFor(() => expect(govdeler(istekler)).toEqual([[], ['a']]));
  });
});

// 5001: düzenli ödemenin faturası zaten kayıtlıysa kişi faturayı seçer ya da ayrı gider der; ikisi de olmadan yazılmaz.
describe('5001 düzenli ödemenin kayıtlı faturası', () => {
  const UC = 'POST /finans/duzenli-odemeler/1/odendi';
  const aday = (ek: Partial<DuzenliFaturaAdayi>): DuzenliFaturaAdayi => ({ id: 7, belgeNo: 'ORN-7', aciklama: null, belgeTarihi: '2026-10-03', vade: '2026-10-30', paraBirimi: 'TRY', toplam: '130.00', kalan: '130.00', engel: null, ...ek });
  const ADAYLAR = [aday({}), aday({ id: 8, belgeNo: null, aciklama: 'ORN elektrik', toplam: '90.00', kalan: '0.00' }), aday({ id: 9, belgeNo: 'ORN-9', engel: 'Başka ayın tarihini taşıyor.' })];
  function Odeyen() {
    const komut = useFinansKomutu();
    useEffect(() => { komut.mutate({ komutlar: [{ uc: 'POST /finans/duzenli-odemeler/:id/odendi', parametre: { id: 1 }, govde: { hesapId: 1 }, tekrar: true, basari: '', odenen: { ad: 'ORN Kira', firma: 'Deneme Firma', hesap: 'ORN Banka', paraBirimi: 'TRY', kdvli: true, tutar: 120 } }] }); }, []);
    return <p>{komut.error?.message}</p>;
  }
  const baslat = async (son: () => Response = () => json(200, {})) => {
    const istekler = sunucuKur(TALEP_EDEN, { [UC]: (g) => ('fatura' in (g as object) || onaylanan(g).length > 0 ? son()
      : json(400, { kod: 'DOGRULAMA', mesaj: 'Faturası olabilir.', alan: 'onaylananUyarilar', ayrinti: { uyarilar: [{ anahtar: 'duzenli-fatura:9/3', ileti: 'Faturası olabilir.' }], duzenliFaturalar: ADAYLAR } })) });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><OnayIstegiSaglayici><Odeyen /></OnayIstegiSaglayici></BildirimSaglayici></QueryClientProvider>);
    const p = within(await screen.findByRole('dialog', { name: 'Bu ödemenin faturası kayıtlı mı?' }));
    return { p, govde: () => istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde) };
  };
  it('neyin ödendiği yazar: ad, firma, KDV dahil tutar; ayrı giderin tutarı ve hesabı da', async () => {
    const { p } = await baslat();
    for (const m of ['ORN Kira', 'Deneme Firma', '₺120,00', 'KDV dahil']) expect(p.getByText(m)).toBeTruthy();
    expect(p.getByText('Yeni gider açılır, ORN Banka hesabından ₺120,00 ödenir.')).toBeTruthy();
  });
  it('hiçbiri seçili gelmez; seçilen fatura görülen kalanıyla gider; bağlanamayan seçilemez, nedeni yazar', async () => {
    const { p, govde } = await baslat();
    expect(p.getAllByRole('radio').map((r) => (r as HTMLInputElement).checked)).toEqual([false, false, false, false]);
    expect((p.getByRole('button', { name: 'Faturayı öde ve bağla' }) as HTMLButtonElement).disabled).toBe(true);
    expect((p.getByRole('radio', { name: /ORN-9/ }) as HTMLInputElement).disabled).toBe(true);
    expect(p.getByText('Başka ayın tarihini taşıyor.')).toBeTruthy();
    fireEvent.click(p.getByRole('radio', { name: /ORN-7/ }));
    expect(p.getByText('Seçilirse ORN Banka hesabından ₺130,00 ödenir.')).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: 'Faturayı öde ve bağla' }));
    await waitFor(() => expect(govde()).toEqual([{ hesapId: 1 }, { hesapId: 1, fatura: { id: 7, kalan: 130 } }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('ödenmiş faturada düğme "Faturaya bağla", para çıkmayacağı yazar; ayrı gider görülen uyarıyla gider', async () => {
    const { p, govde } = await baslat();
    fireEvent.click(p.getByRole('radio', { name: /ORN elektrik/ }));
    expect(p.getByText(/hesaptan para çıkmaz/)).toBeTruthy();
    expect(p.getByRole('button', { name: 'Faturaya bağla' })).toBeTruthy();
    fireEvent.click(p.getByRole('radio', { name: /Hiçbiri/ }));
    fireEvent.click(p.getByRole('button', { name: 'Ayrı gider yaz' }));
    await waitFor(() => expect(govde()).toEqual([{ hesapId: 1 }, { hesapId: 1, onaylananUyarilar: ['duzenli-fatura:9/3'] }]));
  });
  it('geri dönülürse yeniden gönderilmez; seçimden sonra sınıra takılan komutun talebi seçilen faturayı taşır', async () => {
    const ilk = await baslat();
    fireEvent.click(ilk.p.getByRole('button', { name: 'Geri dön' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(ilk.govde()).toHaveLength(1);
    expect(await screen.findByText('Faturası olabilir.')).toBeTruthy();
    cleanup();
    const { p } = await baslat(() => json(400, { kod: 'DOGRULAMA', mesaj: 'Onay ister.', alan: 'onayId', ayrinti: { onay: { tur: 'odeme', hedef: 'duzenli:1:odendi' } } }));
    fireEvent.click(p.getByRole('radio', { name: /ORN-7/ }));
    fireEvent.click(p.getByRole('button', { name: 'Faturayı öde ve bağla' }));
    const onay = within(await screen.findByRole('dialog', { name: 'İkinci kişinin onayı gerekiyor' }));
    expect(onay.getByText(/130/)).toBeTruthy();
  });
});
