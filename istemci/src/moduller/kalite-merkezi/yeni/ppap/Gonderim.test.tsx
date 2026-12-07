import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PpapDosyaCevabi, PpapOgesi, PpapPaketOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { MUAYENECI, MUHENDIS, OKUYAN, kmAc, type TestKullanicisi } from '../test-ortak.tsx';
import type * as DosyaAktarimi from '../../../../ortak/veri/dosya-aktarimi.ts';

// 4206 D5: PSW durumu elle seçilmez. Hazırlanıyor'da "Müşteriye gönder" (son paket onaylı, PDF'li; eksik ve eskilik paketin donmuş
// içeriğinden), Gönderildi'de "Müşteri kararı" ve "Geri çek", Şartlı onayda "Yeniden sunum". Paket şeridinde son gönderim satırı.
// Dosya yükleme ve indirme sahtedir. Veri uydurmadır.
const aktarim = vi.hoisted(() => ({ kaydedilen: [] as { ad: string; tur: string }[], okunan: [] as string[], yukleHatasi: null as Error | null }));
vi.mock('../../../../ortak/veri/dosya-aktarimi.ts', async (asil) => ({
  ...(await asil<typeof DosyaAktarimi>()),
  dosyaYukle: () => (aktarim.yukleHatasi === null ? Promise.resolve('c'.repeat(64)) : Promise.reject(aktarim.yukleHatasi)),
  ikiliOku: (yol: string) => { aktarim.okunan.push(yol); return Promise.resolve(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])); },
  kaydet: (_v: Uint8Array, ad: string, tur: string) => { aktarim.kaydedilen.push({ ad, tur }); },
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); aktarim.kaydedilen.length = 0; aktarim.okunan.length = 0; aktarim.yukleHatasi = null; });

const oge = (n: number, durum: PpapOgesi['durum'] = 'tamam'): PpapOgesi => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: 'gonder', kaynak: 'elle', durum: n === 18 ? 'bekliyor' : durum, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null,
});
const dosya = (pswDurumu: PpapDosyaCevabi['dosya']['pswDurumu'] = 'hazirlaniyor', surum = 4, eksikOge: number | null = null): PpapDosyaCevabi => ({
  dosya: {
    id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu,
    acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', musteriFirmaId: null, musteriAd: null, siparisNo: null, parcaAgirligiKg: null,
    surum, kapali: pswDurumu === 'onaylandi' || pswDurumu === 'ret', gonderilecek: 18, hazir: 17,
  },
  ogeler: Array.from({ length: 18 }, (_, i) => oge(i + 1, i + 1 === eksikOge ? 'eksik' : 'tamam')),
});
const paket = (ek: Partial<PpapPaketOzeti> = {}): PpapPaketOzeti => ({
  no: 2, hazirlayanAd: 'Deneme Mühendis', hazirlama: '2026-12-06T11:05:00.000Z', pdfOzeti: 'd'.repeat(64), hazirlayanUnvan: null,
  onaylayanAd: 'Deneme Onaylayan', onaylayanUnvan: null, onaylandi: '2026-12-06T12:10:00.000Z',
  gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false, ...ek,
});
const GONDERILMIS = { gonderenAd: 'Deneme Mühendis', gonderme: '2026-12-06T13:00:00.000Z' };
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum });

function ac(k: TestKullanicisi, d: PpapDosyaCevabi, paketler: PpapPaketOzeti[], donmus: PpapDosyaCevabi = d) {
  const yazmalar: { yol: string; govde: unknown }[] = [];
  const okunan: string[] = [];
  kmAc('ppap', k, {}, { uc: (yontem, yol, govde) => {
    if (!yol.startsWith('/kalite-merkezi/ppap')) return null;
    if (yol === '/kalite-merkezi/ppap/7/paketler') return json({ paketler });
    if (/^\/kalite-merkezi\/ppap\/7\/paketler\/\d+$/.test(yol) && yontem === 'GET') {
      okunan.push(yol);
      return json({ paket: paketler[0], icerik: { bicim: 1, dosya: donmus, ogeler: {} } });
    }
    if (yontem === 'POST') { yazmalar.push({ yol, govde }); return json(d); }
    if (yontem !== 'GET') return null;
    return yol === '/kalite-merkezi/ppap' ? json({ dosyalar: [{ ...d.dosya }] }) : yol === '/kalite-merkezi/ppap/7' ? json(d) : json({ icerik: { tur: 'yok' } });
  } });
  return { yazmalar, okunan };
}
const ozet = async () => {
  fireEvent.click(await screen.findByText('PPAP-7'));
  return screen.findByRole('region', { name: 'Dosya özeti' });
};

describe('PPAP gönderimi (4206 D5)', () => {
  test('gönder düğmesi yerine yapılacak iş: paket yok, onaysız, PDF\'siz, son paket gönderilmiş; onay yetkisi olmayan hiçbirini görmez', async () => {
    for (const [paketler, metin] of [
      [[], 'Göndermek için önce paket hazırlanır'],
      [[paket({ onaylayanAd: null, onaylandi: null, pdfOzeti: null })], 'Göndermek için önce P2 onaylanır'],
      [[paket({ pdfOzeti: null })], "Göndermek için önce P2 PDF'i üretilir"],
      [[paket(GONDERILMIS)], 'P2 gönderildi; yeniden göndermek için yeni paket hazırlanır'],
    ] as const) {
      ac(MUHENDIS, dosya(), [...paketler]);
      const o = await ozet();
      expect(await within(o).findByText(metin)).toBeTruthy();
      expect(within(o).queryByRole('button', { name: 'Müşteriye gönder' })).toBeNull();
      cleanup(); vi.unstubAllGlobals();
    }
    ac(MUAYENECI, dosya(), [paket()]);
    const o = await ozet();
    expect(within(o).getByText('Hazırlanıyor')).toBeTruthy();
    await screen.findByRole('region', { name: 'Gönderim paketleri' });
    expect(within(o).queryByRole('button', { name: 'Müşteriye gönder' })).toBeNull();
  });

  test('onaylı ve PDF\'li son paket: önce paketin donmuş içeriği okunur, onay sorulur; Gönder sürümle yazar, Vazgeç yazmaz', async () => {
    const { yazmalar, okunan } = ac(MUHENDIS, dosya(), [paket()]);
    const o = await ozet();
    fireEvent.click(await within(o).findByRole('button', { name: 'Müşteriye gönder' }));
    let soru = await within(o).findByRole('group', { name: 'Müşteriye gönderim' });
    expect(okunan).toEqual(['/kalite-merkezi/ppap/7/paketler/2']);
    expect(soru.textContent).toContain('P2 müşteriye gönderilir; gönderilen dosyanın seviye ve öğeleri değişmez.');
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    expect(yazmalar).toEqual([]);
    fireEvent.click(within(o).getByRole('button', { name: 'Müşteriye gönder' }));
    soru = await within(o).findByRole('group', { name: 'Müşteriye gönderim' });
    fireEvent.click(within(soru).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/gonder', govde: { surum: 4 } }]));
  });

  test('pakette eksik öğe varsa ya da paket dosyanın eski sürümündense gönderilmez: neden yazılır, Gönder yok (canlı dosya tamam olsa da)', async () => {
    for (const [donmus, metin] of [
      [dosya('hazirlaniyor', 4, 9), "P2 içinde 1 öğe eksik (PDF'te EKSİK sayfası): öğeyi tamamlayıp yeni paket hazırlayın."],
      [dosya('hazirlaniyor', 3), 'P2 hazırlandıktan sonra dosya değişti: göndermeden önce yeni paket hazırlayın.'],
    ] as const) {
      const { yazmalar } = ac(MUHENDIS, dosya(), [paket()], donmus);
      const o = await ozet();
      fireEvent.click(await within(o).findByRole('button', { name: 'Müşteriye gönder' }));
      const soru = await within(o).findByRole('group', { name: 'Müşteriye gönderim' });
      expect(within(soru).getByRole('status').textContent).toBe(metin);
      expect(within(soru).queryByRole('button', { name: 'Gönder' })).toBeNull();
      expect(yazmalar).toEqual([]);
      cleanup(); vi.unstubAllGlobals();
    }
  });
});

describe('PPAP müşteri kararı (4206 D5)', () => {
  test('şartlı onay not ister (kırpılır); imzalı PSW yüklenir, özet ve adıyla yazılır; pencere kapanır', async () => {
    const { yazmalar } = ac(MUHENDIS, dosya('gonderildi'), [paket(GONDERILMIS)]);
    const o = await ozet();
    fireEvent.click(await within(o).findByRole('button', { name: 'Müşteri kararı' }));
    const p = await screen.findByRole('dialog', { name: 'Müşteri kararı' });
    expect(p.textContent).toContain("Karar P2 paketine bir kez yazılır, geri alınmaz.");
    const kaydet = () => within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet().disabled).toBe(false);
    fireEvent.change(within(p).getByLabelText('Karar'), { target: { value: 'sartli' } });
    expect(kaydet().disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText(/Müşterinin notu/), { target: { value: '   ' } });
    expect(kaydet().disabled).toBe(true);
    expect(within(p).getByText('Şartlı onay ve retde müşterinin notunu yazın.')).toBeTruthy();
    fireEvent.change(within(p).getByLabelText(/Müşterinin notu/), { target: { value: '  ORN- 3 numaralı ölçüye sapma  ' } });
    const baytlar = new Uint8Array([37, 80, 68, 70]);
    const imzali = new File([baytlar], 'ORN- imzali.pdf', { type: 'application/pdf' });
    // jsdom'un File'ında arrayBuffer yok; tarayıcıdaki gibi baytları verir.
    Object.defineProperty(imzali, 'arrayBuffer', { value: () => Promise.resolve(baytlar.buffer) });
    fireEvent.change(within(p).getByLabelText('İmzalı PSW seç'), { target: { files: [imzali] } });
    expect(within(p).getByText('ORN- imzali.pdf')).toBeTruthy();
    fireEvent.click(kaydet());
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/musteri-karari', govde: {
      karar: 'sartli', not: 'ORN- 3 numaralı ölçüye sapma', ek: { ozet: 'c'.repeat(64), ad: 'ORN- imzali.pdf' }, surum: 4,
    } }]));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Müşteri kararı' })).toBeNull());
  });

  test('onay notsuz ve eksiz yazılır; çıkarılan imzalı PSW gönderilmez; ret not ister', async () => {
    const { yazmalar } = ac(MUHENDIS, dosya('gonderildi'), [paket(GONDERILMIS)]);
    const o = await ozet();
    fireEvent.click(await within(o).findByRole('button', { name: 'Müşteri kararı' }));
    const p = await screen.findByRole('dialog', { name: 'Müşteri kararı' });
    fireEvent.change(within(p).getByLabelText('Karar'), { target: { value: 'ret' } });
    expect((within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(p).getByLabelText('Karar'), { target: { value: 'onaylandi' } });
    fireEvent.change(within(p).getByLabelText('İmzalı PSW seç'), { target: { files: [new File(['x'], 'ORN- yanlis.pdf')] } });
    fireEvent.click(within(p).getByRole('button', { name: "İmzalı PSW'yi çıkar" }));
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/musteri-karari', govde: { karar: 'onaylandi', not: null, ek: null, surum: 4 } }]));
  });

  test('imzalı PSW yüklenemezse karar yazılmaz, pencere açık kalır ve yeniden denenebilir', async () => {
    const { yazmalar } = ac(MUHENDIS, dosya('gonderildi'), [paket(GONDERILMIS)]);
    const o = await ozet();
    fireEvent.click(await within(o).findByRole('button', { name: 'Müşteri kararı' }));
    const p = await screen.findByRole('dialog', { name: 'Müşteri kararı' });
    const baytlar = new Uint8Array([37, 80, 68, 70]);
    const imzali = new File([baytlar], 'ORN- imzali.pdf', { type: 'application/pdf' });
    Object.defineProperty(imzali, 'arrayBuffer', { value: () => Promise.resolve(baytlar.buffer) });
    fireEvent.change(within(p).getByLabelText('İmzalı PSW seç'), { target: { files: [imzali] } });
    aktarim.yukleHatasi = new Error('ORN- bağlantı koptu');
    const kaydet = () => within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    fireEvent.click(kaydet());
    await waitFor(() => expect(kaydet().disabled).toBe(false));
    expect(yazmalar).toEqual([]);
    expect(screen.getByRole('dialog', { name: 'Müşteri kararı' })).toBeTruthy();
    expect(within(p).getByText('ORN- imzali.pdf')).toBeTruthy();
    aktarim.yukleHatasi = null;
    fireEvent.click(kaydet());
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/musteri-karari', govde: {
      karar: 'onaylandi', not: null, ek: { ozet: 'c'.repeat(64), ad: 'ORN- imzali.pdf' }, surum: 4,
    } }]));
  });

  test('iki gönderilmiş paket (geri çekilip yeniden gönderilmiş): karar penceresi ve gönderim satırı son gönderilene (P3) aittir', async () => {
    const iki = [paket({ no: 3, gonderenAd: 'Deneme Yeni', gonderme: '2026-12-06T16:00:00.000Z' }), paket({ no: 2, ...GONDERILMIS })];
    ac(MUHENDIS, dosya('gonderildi'), iki);
    const o = await ozet();
    const g = await screen.findByRole('group', { name: 'Gönderim' });
    expect(g.textContent).toContain('P3 gönderildi: Deneme Yeni · ');
    expect(g.textContent).not.toContain('P2');
    fireEvent.click(await within(o).findByRole('button', { name: 'Müşteri kararı' }));
    const p = await screen.findByRole('dialog', { name: 'Müşteri kararı' });
    expect(p.textContent).toContain('Karar P3 paketine bir kez yazılır, geri alınmaz.');
  });

  test('gönderilmiş paketi olmayan (D5 öncesi) dosyada imzalı PSW alanı yok, karar dosyaya yazılır', async () => {
    const { yazmalar } = ac(MUHENDIS, dosya('gonderildi'), [paket()]);
    const o = await ozet();
    fireEvent.click(await within(o).findByRole('button', { name: 'Müşteri kararı' }));
    const p = await screen.findByRole('dialog', { name: 'Müşteri kararı' });
    expect(within(p).queryByLabelText('İmzalı PSW seç')).toBeNull();
    expect(p.textContent).toContain('Bu dosya önceki sürümde gönderildi, gönderilen paketi yok: karar yalnız dosyaya yazılır, imzalı PSW eklenmez.');
    expect(p.textContent).toContain('Karar dosyaya bir kez yazılır');
    fireEvent.click(within(p).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/musteri-karari', govde: { karar: 'onaylandi', not: null, ek: null, surum: 4 } }]));
  });

  test('şartlı onaylı dosyada yeniden sunum Hazırlanıyor\'a yazar; onay yetkisi olmayan karar ve geri çekme görmez', async () => {
    const { yazmalar } = ac(MUHENDIS, dosya('sartli'), [paket({ ...GONDERILMIS, musteriKarari: 'sartli', musteriKararNotu: 'ORN- not', kararVerenAd: 'Deneme Mühendis', kararZamani: '2026-12-06T15:00:00.000Z' })]);
    const o = await ozet();
    fireEvent.click(await within(o).findByRole('button', { name: 'Yeniden sunum' }));
    await waitFor(() => expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/psw', govde: { durum: 'hazirlaniyor', surum: 4 } }]));
    cleanup(); vi.unstubAllGlobals();
    ac(MUAYENECI, dosya('gonderildi'), [paket(GONDERILMIS)]);
    const o2 = await ozet();
    await screen.findByRole('region', { name: 'Gönderim paketleri' });
    for (const ad of ['Müşteri kararı', 'Geri çek', 'Yeniden sunum']) expect(within(o2).queryByRole('button', { name: ad })).toBeNull();
  });
});

describe('PPAP kapanmış dosya (4206 D5)', () => {
  test('onaylanan ya da reddedilen dosyada onay yetkilisine de eylem ve engel metni çıkmaz; yalnız rozet ve gönderim satırı', async () => {
    for (const [durum, rozet] of [['onaylandi', 'Onaylandı'], ['ret', 'Reddedildi']] as const) {
      ac(MUHENDIS, dosya(durum), [paket({ ...GONDERILMIS, musteriKarari: durum, musteriKararNotu: durum === 'ret' ? 'ORN- not' : null, kararVerenAd: 'Deneme Karar', kararZamani: '2026-12-06T15:00:00.000Z' })]);
      const o = await ozet();
      await screen.findByRole('group', { name: 'Gönderim' });
      expect(within(o).getAllByText(rozet).length).toBeGreaterThan(0);
      for (const ad of ['Müşteriye gönder', 'Müşteri kararı', 'Geri çek', 'Yeniden sunum']) expect(within(o).queryByRole('button', { name: ad })).toBeNull();
      expect(within(o).queryByText(/yeniden göndermek için|Göndermek için önce/)).toBeNull();
      cleanup(); vi.unstubAllGlobals();
    }
  });
});

describe('PPAP paket şeridinde gönderim satırı (4206 D5)', () => {
  test('kararsız gönderim "bekleniyor" der, onay düğmesi yok; kararda rozet, karar veren, not ve imzalı PSW indirmesi (uzantı içerikten)', async () => {
    ac(OKUYAN, dosya('gonderildi'), [paket(GONDERILMIS)]);
    fireEvent.click(await screen.findByText('PPAP-7'));
    let g = await screen.findByRole('group', { name: 'Gönderim' });
    expect(g.textContent).toContain('P2 gönderildi: Deneme Mühendis · ');
    expect(within(g).getByText('Müşteri kararı bekleniyor')).toBeTruthy();
    expect(screen.queryByText('Onay bekliyor')).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    ac(OKUYAN, { ...dosya('sartli') }, [paket({ ...GONDERILMIS, musteriKarari: 'sartli', musteriKararNotu: 'ORN- 3 numaralı ölçüye sapma', kararVerenAd: 'Deneme Karar', kararZamani: '2026-12-06T15:00:00.000Z', musteriPswVar: true })]);
    fireEvent.click(await screen.findByText('PPAP-7'));
    g = await screen.findByRole('group', { name: 'Gönderim' });
    expect(within(g).getByText('Şartlı onay')).toBeTruthy();
    expect(g.textContent).toContain('Deneme Karar · ');
    expect(within(g).getByText('Müşteri notu: ORN- 3 numaralı ölçüye sapma')).toBeTruthy();
    fireEvent.click(within(g).getByRole('button', { name: 'İmzalı PSW' }));
    await waitFor(() => expect(aktarim.kaydedilen).toEqual([{ ad: 'PPAP-7 P2 imzalı PSW.png', tur: 'image/png' }]));
    expect(aktarim.okunan).toEqual(['/kalite-merkezi/ppap/7/paketler/2/musteri-psw']);
  });

  test('imzalı PSW eklenmemiş kararda indirme düğmesi yok', async () => {
    ac(OKUYAN, dosya('onaylandi'), [paket({ ...GONDERILMIS, musteriKarari: 'onaylandi', kararVerenAd: 'Deneme Karar', kararZamani: '2026-12-06T15:00:00.000Z', musteriPswVar: false })]);
    fireEvent.click(await screen.findByText('PPAP-7'));
    const g = await screen.findByRole('group', { name: 'Gönderim' });
    expect(within(g).getByText('Onaylandı')).toBeTruthy();
    expect(within(g).queryByRole('button', { name: 'İmzalı PSW' })).toBeNull();
  });

  test('gönderilmiş dosyada onaysız kalmış paket "Onaysız" der (bekleyen onay yok); gönderim yoksa satır yok', async () => {
    ac(MUHENDIS, dosya('gonderildi'), [paket({ onaylayanAd: null, onaylandi: null, pdfOzeti: null })]);
    fireEvent.click(await screen.findByText('PPAP-7'));
    const s = await screen.findByRole('region', { name: 'Gönderim paketleri' });
    expect(await within(s).findByText('Onaysız')).toBeTruthy();
    expect(within(s).queryByText('Onay bekliyor')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Gönderim' })).toBeNull();
  });
});
