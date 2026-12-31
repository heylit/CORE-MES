import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { PpapDosyaCevabi, PpapIcerik, PpapOgesi, PpapPaketOzeti } from '#paylasilan/sozlesme/kalite-merkezi-ppap.ts';
import { MUAYENECI, MUHENDIS, OKUYAN, kmAc, type TestKullanicisi } from '../test-ortak.tsx';
import { depoBelleginiSifirla } from '../../../../ortak/veri/tercih-deposu.ts';

// PPAP klasörü (3975-1): liste, ayraçlar gereğe göre gruplu, öğe ayrıntısı ve işaret; PSW yalnız onaylayanda seçilir. Veri uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const oge = (n: number, ek: Partial<PpapOgesi> = {}): PpapOgesi => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: n === 15 || n === 16 ? 'sakla' : 'gonder', kaynak: 'elle', durum: null, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null, ...ek,
});
const DOSYA: PpapDosyaCevabi = {
  dosya: {
    id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu: 'hazirlaniyor',
    acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', musteriFirmaId: null, musteriAd: null, siparisNo: null, parcaAgirligiKg: null, surum: 4, kapali: false, gonderilecek: 16, hazir: 1,
  },
  ogeler: Array.from({ length: 18 }, (_, i) => {
    const n = i + 1;
    if (n === 1) return oge(1, { ad: 'Tasarım kaydı (balonlu resim)', kaynak: 'resim', durum: 'tamam', ozet: 'Rev B, 42 balon' });
    if (n === 8) return oge(8, { ad: 'Ölçüm sistemi analizi (MSA)', kaynak: 'msa', durum: 'eksik', ozet: '3 çalışma, 1 yetersiz' });
    return oge(n);
  }),
};
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
// 4206 D1a: öğe içeriği (uydurma); 1 balon listesi, 8 MSA, 14 numuneler.
const ICERIK: Record<number, PpapIcerik> = {
  1: { tur: 'resim', resimId: 3, revizyon: 'B', balonlar: [
    { no: 1, nominal: 'Ø10', tolerans: null, alt: '9.95', ust: '10.05', tur: null, kritik: false, sinif: 'CC' },
    { no: 2, nominal: 'Ra 1,6', tolerans: null, alt: null, ust: '1.6', tur: 'Yüzey', kritik: true, sinif: null },
    { no: 3, nominal: '45°', tolerans: '±0,5°', alt: null, ust: null, tur: null, kritik: false, sinif: 'IC' },
  ] },
  8: { tur: 'msa', calismalar: [
    { id: 21, balonNo: 1, olcu: 'Ø10', alet: 'ORN- mikrometre', yuzdeGrr: 12.5, yuzdeGrrTolerans: 8.25, ndc: 7, durum: 'yeterli', guncellendi: '2026-11-28T08:00:00.000Z' },
    { id: 23, balonNo: 2, olcu: 'Ra 1,6', alet: 'ORN- profilometre', yuzdeGrr: 21.4, yuzdeGrrTolerans: null, ndc: 4, durum: 'sartli', guncellendi: '2026-11-28T09:00:00.000Z' },
    { id: 22, balonNo: 4, olcu: null, alet: null, yuzdeGrr: null, yuzdeGrrTolerans: null, ndc: null, durum: null, guncellendi: '2026-11-29T08:00:00.000Z' },
  ] },
  // 4206 D1b: 7 yayınlar (seçili Rev 2, daha yeni Rev 3), 9 numuneler ve seçili numunenin ölçümleri, 11 yeterlilik.
  7: { tur: 'kontrol-plani', kapali: false, seciliRevizyon: 2, secim: { secenAd: 'Deneme Mühendis', secildi: '2026-12-01T08:00:00.000Z' }, yayinlar: [
    { revizyon: 3, resimId: 3, cizimRevizyonu: 'B', asama: 'seri', yayin: '2026-12-02T08:00:00.000Z' },
    { revizyon: 2, resimId: 3, cizimRevizyonu: 'B', asama: 'on_seri', yayin: '2026-11-20T08:00:00.000Z' },
  ] },
  9: { tur: 'boyutsal', kapali: false, secili: [31], secim: { secenAd: 'Deneme Mühendis', secildi: '2026-12-01T08:00:00.000Z' }, numuneler: [
    { id: 31, emirNo: 'ORN-UE-0042', opNo: 10, neden: 'İlk parça', balonSayisi: 2, parcaSayisi: 5, karar: 'onay', istendi: '2026-11-27T08:00:00.000Z' },
    { id: 32, emirNo: null, opNo: 20, neden: 'Periyodik', balonSayisi: 1, parcaSayisi: null, karar: null, istendi: '2026-11-26T08:00:00.000Z' },
  ], olcumler: [
    { numuneId: 31, balonNo: 1, nominal: 'Ø10', tolerans: null, alt: '9.95', ust: '10.05', deger: '10.02', nitel: null, uygun: true, zaman: '2026-11-27T09:00:00.000Z' },
    { numuneId: 31, balonNo: 2, nominal: 'Ra 1,6', tolerans: null, alt: null, ust: '1.6', deger: '1.8', nitel: null, uygun: false, zaman: '2026-11-27T09:00:00.000Z' },
  ] },
  11: { tur: 'yeterlilik', esikler: { ppkEnAz: 1.33, enAzOlcum: 3 }, balonlar: [
    { no: 1, nominal: 'Ø10', tolerans: null, alt: '9.9', ust: '10.1', tur: null, kritik: false, sinif: null },
    { no: 2, nominal: 'Ra 1,6', tolerans: null, alt: null, ust: null, tur: null, kritik: false, sinif: null },
  ], olcumler: [
    { no: 1, degerler: [10, 10.01, 9.99, 10, 10.01], emirSayisi: 2, ilk: '2026-11-20T08:00:00.000Z', son: '2026-11-27T08:00:00.000Z', kirpildi: false },
    { no: 2, degerler: [], emirSayisi: 0, ilk: null, son: null, kirpildi: false },
  ] },
  // 4206 D2a: 5 rota adımları, 6 PFMEA taslağı, 16 ölçü aletleri ve bağlama.
  5: { tur: 'akis', bagli: true, rotaRevizyonu: 'B', adimlar: [
    { opNo: 10, ad: 'ORN- torna', fason: false, tezgah: 'ORN-T1', olusan: 2, kontrolEdilen: null },
    { opNo: 20, ad: 'ORN- kaplama', fason: true, tezgah: null, olusan: null, kontrolEdilen: 1 },
  ] },
  6: { tur: 'pfmea', bagli: true, pfmea: { yayinliRevizyon: null, zincirler: [
    { zincirNo: 1, opNo: 10, balonNo: 1, hataTuru: 'ORN- çap büyük', etki: null, siddet: 8, neden: 'ORN- aşınma', onleme: null, tespit: 'ORN- ilk parça', oncelik: 'yuksek' },
  ] } },
  10: { tur: 'malzeme', numuneSayisi: 2, emirSayisi: 1, partisizSarf: 1, satirlar: [
    { emirNo: 'UE-000009', malzemeKodu: 'ORN-HM-1', malzemeAdi: 'ORN- çubuk', lotNo: 'LT-1', tedarikciPartiNo: null, dokumNo: 'ORN-D-1', sertifikaNo: 'ORN-S-1', miktar: '3.000', birim: 'kg',
      partiId: 11, belgeSayisi: 2, belgeler: [{ belgeId: 5, ad: 'ORN- sertifika.pdf', revKodu: 'A' }, { belgeId: 6, ad: 'ORN- analiz.pdf', revKodu: null }] },
    { emirNo: 'UE-000009', malzemeKodu: null, malzemeAdi: null, lotNo: 'LT-2', tedarikciPartiNo: 'ORN-T-2', dokumNo: null, sertifikaNo: null, miktar: '1.250', birim: null, partiId: 12, belgeSayisi: 0, belgeler: [] },
  ] },
  16: { tur: 'aparat', aletler: [
    { alet: 'ORN- kumpas', balonlar: [2, 3], kalibrasyon: { eslesme: 'tur', toplam: 3, gecerli: 2 } },
    { alet: 'ORN-M-7', balonlar: [4], kalibrasyon: { eslesme: 'alet', no: 'ORN-M-7', durum: 'gecmis', vade: '2026-11-30' } },
    { alet: 'ORN- mastar', balonlar: [5], kalibrasyon: { eslesme: 'yok' } },
  ], aletsiz: [1], balonSayisi: 5, baglama: null },
  // 4206 D2b-2b: öğe 2 değişiklik kayıtları (emir ve açık talep).
  2: { tur: 'degisiklik', bagli: true, toplam: 3, kayitlar: [
    { tur: 'emir', no: 'ECO-0007', baslik: 'ORN- delik çapı', sinif: 'D2', durum: 'kapandi', acilis: '2026-11-10T08:00:00.000Z', kapanis: '2026-11-20' },
    { tur: 'talep', no: 'ECR-0012', baslik: 'ORN- yüzey işlemi', sinif: null, durum: 'gonderildi', acilis: '2026-12-01T09:00:00.000Z', kapanis: null },
  ] },
  // 4206 D2c: ek öğesi 3'te bir kanıt dosyası.
  3: { tur: 'ek', kapali: false, ekler: [
    { ozet: 'a'.repeat(64), ad: 'ORN- musteri onayi.pdf', boyut: 2048, tur: 'pdf', ekleyenAd: 'Deneme Mühendis', zaman: '2026-12-01T08:00:00.000Z' },
  ] },
  14: { tur: 'numune', numuneler: [
    { id: 31, emirNo: 'ORN-UE-0042', opNo: 10, neden: 'İlk parça', balonSayisi: 3, parcaSayisi: 5, karar: 'onay', istendi: '2026-11-27T08:00:00.000Z' },
    { id: 32, emirNo: null, opNo: 20, neden: 'Periyodik', balonSayisi: 1, parcaSayisi: null, karar: null, istendi: '2026-11-26T08:00:00.000Z' },
  ] },
};

const MUSTERILER = [{ id: 5, ad: 'ORN- Müşteri A', kod: 'ORN-M5' }, { id: 6, ad: 'ORN- Müşteri B', kod: null }];

function ac(k: TestKullanicisi, dosya: PpapDosyaCevabi = DOSYA, gorunum = 'parcalar?dosya=7', paketler: PpapPaketOzeti[] = []) {
  const yazmalar: { yol: string; govde: unknown }[] = [];
  const icerikIstekleri: number[] = [];
  const s = kmAc(gorunum, k, {}, { parcalar: [{ malzemeNo: 40, kod: 'ORN-001', ad: 'ORN- Flanş', aktif: true }], uc: (yontem, yol, govde) => {
    // 4206 D2c: ek içeriği ortak dosya şeridiyle gider; içerik sunucuda var sayılır (eksik yok).
    if (yol === '/dosyalar/eksikler') { yazmalar.push({ yol, govde }); return json({ eksikler: [] }); }
    if (!yol.startsWith('/kalite-merkezi/ppap')) return null;
    const icerik = /^\/kalite-merkezi\/ppap\/7\/ogeler\/(\d+)\/icerik$/.exec(yol);
    // 4206 D3a: paket defteri; hazırlama listenin başına yeni numarayı koyar.
    if (yol === '/kalite-merkezi/ppap/7/paketler') {
      if (yontem === 'POST') {
        yazmalar.push({ yol, govde });
        paketler.unshift({ no: (paketler[0]?.no ?? 0) + 1, hazirlayanAd: 'Deneme Mühendis', hazirlama: '2026-12-06T11:05:00.000Z', pdfOzeti: null, hazirlayanUnvan: null, onaylayanAd: null, onaylayanUnvan: null, onaylandi: null, gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false });
      }
      return json({ paketler });
    }
    // 4206 D4: müşteri araması (ad ya da kod içinde).
    if (yontem === 'GET' && yol.startsWith('/kalite-merkezi/ppap/musteriler')) {
      const ara = new URLSearchParams(yol.split('?')[1] ?? '').get('ara') ?? '';
      return json({ musteriler: MUSTERILER.filter((m) => `${m.ad} ${m.kod ?? ''}`.toLocaleLowerCase('tr-TR').includes(ara.toLocaleLowerCase('tr-TR'))) });
    }
    if (yontem === 'GET' && icerik) { icerikIstekleri.push(Number(icerik[1])); return json({ icerik: ICERIK[Number(icerik[1])] ?? { tur: 'yok' } }); }
    if (yontem === 'GET') return yol === '/kalite-merkezi/ppap' ? json({ dosyalar: [{ ...dosya.dosya, iz: { acan: { ad: 'Deneme Açan', zaman: '2026-12-01T08:00:00.000Z' }, duzenleyen: { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T08:00:00.000Z' } },
      onaylar: [{ ad: 'Deneme Onaylayan', zaman: '2026-12-03T08:00:00.000Z', vekaleten: null, ne: null }] }] }) : yol === '/kalite-merkezi/ppap/7' ? json(dosya) : null;
    yazmalar.push({ yol, govde });
    const secim = /^\/kalite-merkezi\/ppap\/7\/ogeler\/(\d+)\/secim$/.exec(yol);
    if (secim) return json({ icerik: ICERIK[Number(secim[1])] });
    if (/\/ogeler\/\d+\/ekler/.test(yol)) return json({ icerik: ICERIK[3] });
    return json(dosya);
  } });
  return { ...s, yazmalar, icerikIstekleri };
}
const listeyeDon = () => { fireEvent.click(screen.getByRole('button', { name: 'PPAP dosyaları' })); };
const klasoruAc = async () => { return screen.findByRole('navigation', { name: 'PPAP öğeleri' }); };

describe('PPAP dosyaları', () => {
  test('5047 liste dosyayı açanı ve son düzenleyeni gösterir', async () => {
    ac(MUHENDIS);
    await klasoruAc();
    listeyeDon();
    expect(await screen.findByText('Deneme Açan')).toBeTruthy();
    expect(screen.getByText('Deneme Düzenleyen')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: /Açan \/ düzenleyen/ })).toBeTruthy();
    expect(screen.queryByText('Deneme Onaylayan')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Onaylayan', hidden: true }));
    expect(screen.getByText('Deneme Onaylayan')).toBeTruthy();
    localStorage.clear();
    depoBelleginiSifirla();
  });
  test('4206 D3a paket şeridi: paket yoksa yazılır; yazan hazırlar (sürümle), son paket P{n} · zaman · hazırlayan ve sayı; gönderilen dosyada ve okuyanda düğme yok', async () => {
    const { yazmalar } = ac(MUHENDIS);
    await klasoruAc();
    const serit = screen.getByRole('region', { name: 'Gönderim paketleri' });
    expect(await within(serit).findByText('Henüz paket yok')).toBeTruthy();
    // Paket kalıcıdır: düğmenin yanında ne yapacağı yazılır (bir sonraki numara).
    expect(within(serit).getByText('Geçerli içeriği P1 olarak dondurur; silinemez.')).toBeTruthy();
    fireEvent.click(within(serit).getByRole('button', { name: 'Paketi hazırla' }));
    await waitFor(() => expect(yazmalar).toContainEqual({ yol: '/kalite-merkezi/ppap/7/paketler', govde: { surum: 4 } }));
    expect(await within(serit).findByText('P1')).toBeTruthy();
    expect(within(serit).getByText('06.12.2026 11:05')).toBeTruthy();
    expect(within(serit).getByText('hazırlayan: Deneme Mühendis')).toBeTruthy();
    expect(within(serit).getByText('Geçerli içeriği P2 olarak dondurur; silinemez.')).toBeTruthy();
    expect(await screen.findByText('P1 hazırlandı')).toBeTruthy();
    // Tek pakette sayı yazılmaz; sayı ikinci paketten sonra görünür.
    expect(within(serit).queryByText(/\d+ paket$/)).toBeNull();
    fireEvent.click(within(serit).getByRole('button', { name: 'Paketi hazırla' }));
    expect(await within(serit).findByText('P2')).toBeTruthy();
    expect(within(serit).getByText('2 paket')).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    const eski: PpapPaketOzeti[] = [{ no: 3, hazirlayanAd: null, hazirlama: '2026-12-05T08:00:00.000Z', pdfOzeti: null, hazirlayanUnvan: null, onaylayanAd: null, onaylayanUnvan: null, onaylandi: null, gonderenAd: null, gonderme: null, musteriKarari: null, musteriKararNotu: null, kararVerenAd: null, kararZamani: null, musteriPswVar: false }];
    ac(MUHENDIS, { ...DOSYA, dosya: { ...DOSYA.dosya, pswDurumu: 'gonderildi' } }, 'parcalar?dosya=7', eski);
    await klasoruAc();
    const s2 = screen.getByRole('region', { name: 'Gönderim paketleri' });
    expect(await within(s2).findByText('P3')).toBeTruthy();
    expect(within(s2).getByText('hazırlayan: —')).toBeTruthy();
    expect(within(s2).queryByText(/\d+ paket$/)).toBeNull();
    expect(within(s2).queryByRole('button', { name: 'Paketi hazırla' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    ac(OKUYAN);
    await klasoruAc();
    expect(screen.queryByRole('button', { name: 'Paketi hazırla' })).toBeNull();
  });

  test('4206 D3a paket hazırlanamazsa sunucunun iletisi bildirilir, paket eklenmez ve düğme yeniden açılır', async () => {
    const yazmalar: string[] = [];
    kmAc('parcalar?dosya=7', MUHENDIS, {}, { parcalar: [{ malzemeNo: 40, kod: 'ORN-001', ad: 'ORN- Flanş', aktif: true }], uc: (yontem, yol) => {
      if (yol === '/kalite-merkezi/ppap/7/paketler') {
        if (yontem === 'POST') { yazmalar.push(yol); return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: 'ORN- dosya başkası tarafından değişti.' }), { status: 409 }); }
        return json({ paketler: [] });
      }
      if (yontem !== 'GET' || !yol.startsWith('/kalite-merkezi/ppap')) return null;
      return yol === '/kalite-merkezi/ppap' ? json({ dosyalar: [{ ...DOSYA.dosya }] }) : yol === '/kalite-merkezi/ppap/7' ? json(DOSYA) : json({ icerik: { tur: 'yok' } });
    } });
    await klasoruAc();
    const serit = screen.getByRole('region', { name: 'Gönderim paketleri' });
    expect(await within(serit).findByText('Henüz paket yok')).toBeTruthy();
    fireEvent.click(within(serit).getByRole('button', { name: 'Paketi hazırla' }));
    expect(await screen.findByText(/ORN- dosya başkası tarafından değişti\./)).toBeTruthy();
    expect(yazmalar).toEqual(['/kalite-merkezi/ppap/7/paketler']);
    expect(within(serit).getByText('Henüz paket yok')).toBeTruthy();
    expect((within(serit).getByRole('button', { name: 'Paketi hazırla' }) as HTMLButtonElement).disabled).toBe(false);
  });

  test('liste dosyayı gösterir; dosya açmak yazma yetkisinde', async () => {
    for (const [kisi, acar] of [[OKUYAN, false], [MUAYENECI, true]] as const) {
      ac(kisi);
      await klasoruAc();
      listeyeDon();
      expect(within(await screen.findByRole('table', { name: 'PPAP dosyaları' })).getByText('PPAP-7')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'PPAP dosyası aç' }) !== null).toBe(acar);
      cleanup(); vi.unstubAllGlobals();
    }
  });

  test('klasör: ayraçlar gereğe göre gruplu, öğe seçilince kanıtı görünür; seviye düğmesi sürümle yazar', async () => {
    const { yazmalar } = ac(MUAYENECI);
    const nav = await klasoruAc();
    expect(within(nav).getByText('Gönderilecek (seviye 3)')).toBeTruthy();
    expect(within(nav).getByText('Atölyede saklanacak')).toBeTruthy();
    fireEvent.click(within(nav).getByText('Ölçüm sistemi analizi (MSA)'));
    expect(await screen.findByRole('heading', { name: '8. Ölçüm sistemi analizi (MSA)' })).toBeTruthy();
    expect(screen.getByText('3 çalışma, 1 yetersiz')).toBeTruthy();
    // Kaynaklı öğede elle yalnız "gerekmez".
    const isaret = screen.getByLabelText('İşaret');
    expect(within(isaret).getAllByRole('option').map((o) => o.textContent)).toEqual(['Kaynaktan oku', 'Gerekmez']);
    fireEvent.click(within(screen.getByRole('group', { name: 'Sunum seviyesi' })).getByRole('button', { name: '2' }));
    await waitFor(() => expect(yazmalar).toContainEqual({ yol: '/kalite-merkezi/ppap/7/seviye', govde: { seviye: 2, surum: 4 } }));
  });

  test('kaynağı olmayan öğe elle işaretlenir; PSW elle seçilmez (4206 D5): onaylayan paketsiz dosyada ne gerektiğini görür, onaysız kullanıcı yalnız rozeti', async () => {
    const { yazmalar } = ac(MUHENDIS);
    const nav = await klasoruAc();
    fireEvent.click(within(nav).getByText('ORN- öğe 3'));
    await screen.findByRole('heading', { name: '3. ORN- öğe 3' });
    fireEvent.change(screen.getByLabelText('İşaret'), { target: { value: 'tamam' } });
    fireEvent.change(screen.getByLabelText('Açıklama ve kanıt'), { target: { value: 'ORN- onay yazısı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toContainEqual({
      yol: '/kalite-merkezi/ppap/7/ogeler/3', govde: { durum: 'tamam', musteriGeregi: null, aciklama: 'ORN- onay yazısı', surum: 4 },
    }));
    const ozet = screen.getByRole('region', { name: 'Dosya özeti' });
    expect(screen.queryByLabelText('PSW durumu')).toBeNull();
    expect(await within(ozet).findByText('Göndermek için önce paket hazırlanır')).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    ac(MUAYENECI);
    await klasoruAc();
    const ozet2 = screen.getByRole('region', { name: 'Dosya özeti' });
    expect(within(ozet2).getByText('Hazırlanıyor')).toBeTruthy();
    expect(within(ozet2).queryByText('Göndermek için önce paket hazırlanır')).toBeNull();
    expect(within(ozet2).queryByRole('button', { name: 'Müşteriye gönder' })).toBeNull();
  });

  test('3975-2 gönderilen dosyada seviye ve öğe yazılmaz, düğmeler pasif ve not görünür; gönderim onayla geri çekilir (4206 D5); PFMEA kaynağı adıyla', async () => {
    const gonderilen: PpapDosyaCevabi = {
      dosya: { ...DOSYA.dosya, pswDurumu: 'gonderildi' },
      ogeler: DOSYA.ogeler.map((o) => (o.oge === 6 ? { ...o, ad: 'PFMEA', kaynak: 'pfmea', durum: 'tamam', ozet: 'Yayın 2', yol: '/proses/pfmea?malzemeNo=40' } : o)),
    };
    const { yazmalar } = ac(MUHENDIS, gonderilen);
    const nav = await klasoruAc();
    expect(screen.getByText(/Dosya gönderildi: seviye ve öğeler gönderilen hâliyle kalır/)).toBeTruthy();
    const seviyeler = within(screen.getByRole('group', { name: 'Sunum seviyesi' })).getAllByRole('button');
    expect(seviyeler.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.click(within(nav).getByText('PFMEA'));
    await screen.findByRole('heading', { name: '6. PFMEA' });
    expect(screen.getByText('PFMEA yayını')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Kaynağı aç' }).getAttribute('href')).toBe('/proses/pfmea?malzemeNo=40');
    expect(screen.queryByLabelText('İşaret')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Geri çek' }));
    const soru = screen.getByRole('group', { name: 'Gönderimi geri çek' });
    expect(soru.textContent).toContain("Dosya Hazırlanıyor'a döner; yeniden göndermek için yeni paket hazırlanır.");
    expect(yazmalar.filter((y) => y.yol.endsWith('/psw'))).toEqual([]);
    fireEvent.click(within(soru).getByRole('button', { name: 'Geri çek' }));
    await waitFor(() => expect(yazmalar).toContainEqual({ yol: '/kalite-merkezi/ppap/7/psw', govde: { durum: 'hazirlaniyor', surum: 4 } }));
  });

  test('3975-2 adresten ?yeni=1 ile gelen yazan için dosya açma penceresi açılır; okuyan için açılmaz', async () => {
    ac(MUAYENECI, DOSYA, 'ppap?yeni=1');
    expect(await screen.findByRole('dialog', { name: 'PPAP dosyası aç' })).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    ac(OKUYAN, DOSYA, 'ppap?yeni=1');
    expect(await screen.findByRole('table', { name: 'Parçalar' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'PPAP dosyası aç' })).toBeNull();
  });

  test('4206 D1a öğe ayrıntısında o adımın verisi: 1 balon listesi (tolerans sınırdan, sınıf), 8 MSA (değerlendirilmemiş çalışma), 14 numuneler; içeriksiz öğe istek atmaz', async () => {
    const { icerikIstekleri } = ac(OKUYAN);
    const nav = await klasoruAc();
    fireEvent.click(within(nav).getByText('Tasarım kaydı (balonlu resim)'));
    const balon = await screen.findByRole('table', { name: 'Balon listesi' });
    const satir = (t: HTMLElement) => within(t).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent?.trim()));
    expect(satir(balon)).toEqual([
      ['1', 'Ø10', '9,95 – 10,05', '—', 'CC · emniyet'], ['2', 'Ra 1,6', '≤ 1,6', 'Yüzey', 'Kritik'], ['3', '45°', '±0,5°', '—', 'IC · iç önemli'],
    ]);
    // 4207 sınıf rozeti: tonu ve anlamı Kalite Merkezi'nin geri kalanıyla aynı (IC bilgi tonu, başlıkta açıklama).
    const ic = within(balon).getByText('IC').closest('.tc-rozet')!;
    expect([ic.className.includes('tc-rozet-bilgi'), ic.parentElement?.getAttribute('title')]).toEqual([true, 'IC · iç önemli']);
    fireEvent.click(within(nav).getByText('Ölçüm sistemi analizi (MSA)'));
    const msa = await screen.findByRole('table', { name: 'MSA çalışmaları' });
    // %GRR toleransa göredir; toleransı olmayan çalışmada toplam değişkenliğe göre değer ve tabanı yazılır (başlık ikisini birden söylemez).
    expect(within(msa).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toContain('%GRR');
    expect(satir(msa)).toEqual([
      ['1', 'Ø10', 'ORN- mikrometre', '8,25 tolerans', '7', 'Yeterli', '28.11.2026'],
      ['2', 'Ra 1,6', 'ORN- profilometre', '21,40 toplam', '4', 'Şartlı', '28.11.2026'], ['4', 'Balon kaldırıldı', '—', '—', '—', 'Değerlendirilmedi', '29.11.2026'],
    ]);
    fireEvent.click(within(nav).getByText('ORN- öğe 14'));
    const numune = await screen.findByRole('table', { name: 'Numuneler' });
    expect(within(numune).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toContain('Ölçüm sayısı');
    expect(satir(numune)).toEqual([
      ['ORN-UE-0042', '10', 'İlk parça', '3', '5', 'Onaylandı', '27.11.2026'], ['—', '20', 'Periyodik', '1', '—', 'Kararsız', '26.11.2026'],
    ]);
    fireEvent.click(within(nav).getByText('ORN- öğe 18'));
    await screen.findByRole('heading', { name: '18. ORN- öğe 18' });
    expect(screen.queryByRole('region', { name: 'Öğenin verisi' })).toBeNull();
    expect(icerikIstekleri).toEqual([1, 8, 14]);
  });

  test('4206 D2a 5 proses akışı (fason rozeti, sayılar), 6 PFMEA taslağı (AP rozeti), 16 ölçü aletleri, aletsiz balonlar ve bağlama bilgisi yok', async () => {
    const { icerikIstekleri } = ac(OKUYAN);
    const nav = await klasoruAc();
    const satir = (t: HTMLElement) => within(t).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent?.trim()));
    fireEvent.click(within(nav).getByText('ORN- öğe 5'));
    const akis = await screen.findByRole('table', { name: 'Proses akışı' });
    expect(screen.getByText('Rota Rev B · 2 operasyon')).toBeTruthy();
    expect(satir(akis)).toEqual([['10', 'ORN- torna', 'ORN-T1', '2', '—'], ['20', 'ORN- kaplama', 'Fason', '—', '1']]);
    fireEvent.click(within(nav).getByText('ORN- öğe 6'));
    const pfmea = await screen.findByRole('table', { name: 'PFMEA zincirleri' });
    expect(screen.getByText('Taslak')).toBeTruthy();
    expect(satir(pfmea)).toEqual([['Z1', '10', '1', 'ORN- çap büyük', '8', 'ORN- aşınma', '—', 'ORN- ilk parça', 'Yüksek']]);
    fireEvent.click(within(nav).getByText('ORN- öğe 16'));
    const alet = await screen.findByRole('table', { name: 'Ölçü aletleri' });
    // 4206 D2b: Kalibrasyon karşılığı: türde kaç alet geçerli; tek alette durum, no ve vade; eşleşmeyen "Kayıtlı alet değil".
    expect(satir(alet)).toEqual([
      ['ORN- kumpas', '2', '2, 3', '2/3 alet geçerli'], ['ORN-M-7', '1', '4', 'Kalibrasyonu geçmişORN-M-7vade 30.11.2026'], ['ORN- mastar', '1', '5', 'Kayıtlı alet değil'],
    ]);
    expect(screen.getByText('Aleti yazılmamış: 1 balon (no 1)')).toBeTruthy();
    expect(screen.getByText('Proses bağlama bilgisi yok.')).toBeTruthy();
    expect(icerikIstekleri).toEqual([1, 5, 6, 16]);
  });

  test("4206 D2b-2a öğe 10: numunelerin emirlerine sarf edilen partiler tablo; kaynak notu ve partisiz sayısı; numune yoksa öğe 9'a yönlendirir", async () => {
    ac(OKUYAN);
    const nav = await klasoruAc();
    fireEvent.click(within(nav).getByText('ORN- öğe 10'));
    const t = await screen.findByRole('table', { name: 'Malzeme partileri' });
    const satir = (x: HTMLElement) => within(x).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent?.trim()));
    expect(satir(t)).toEqual([
      ['UE-000009', 'ORN-HM-1 · ORN- çubuk', 'LT-1', '—', 'ORN-D-1', 'ORN-S-1', '3 kg', 'ORN- sertifika.pdf (Rev A)ORN- analiz.pdf'],
      ['UE-000009', '—', 'LT-2', 'ORN-T-2', '—', '—', '1,25', '—'],
    ]);
    // 4206 D2b-2c: sertifika dosyası Stok'un parti belge ucundan yeni sekmede açılır.
    const bag = within(t).getByRole('link', { name: 'ORN- sertifika.pdf (Rev A)' });
    expect([bag.getAttribute('href'), bag.getAttribute('target'), within(t).getByRole('link', { name: 'ORN- analiz.pdf' }).getAttribute('href')])
      .toEqual(['/api/stok/partiler/11/belgeler/5', '_blank', '/api/stok/partiler/11/belgeler/6']);
    expect(screen.getByText('Numunelerin emirlerine sarf edilen partiler; fason ve yarı mamul belgeleri dahil değil. 2 numune, 1 emir.')).toBeTruthy();
    expect(screen.getByText('Partisi olmayan sarf: 1 satır (listede yok).')).toBeTruthy();
    cleanup(); vi.unstubAllGlobals();
    const eski = ICERIK[10]!;
    ICERIK[10] = { tur: 'malzeme', numuneSayisi: 0, emirSayisi: 0, partisizSarf: 0, satirlar: [] };
    try {
      ac(OKUYAN);
      fireEvent.click(within(await klasoruAc()).getByText('ORN- öğe 10'));
      expect(await screen.findByText("Pakete girecek numune yok; önce öğe 9'da numune seçin.")).toBeTruthy();
      expect(screen.queryByRole('table', { name: 'Malzeme partileri' })).toBeNull();
    } finally {
      ICERIK[10] = eski;
    }
  });

  test('4206 D2b-2c stok okuma izni olmayana sunucu belge adı göndermez: yalnız sayı yazılır, bağlantı yok', async () => {
    const eski = ICERIK[10]!;
    if (eski.tur !== 'malzeme') throw new Error('öğe 10 malzeme değil');
    ICERIK[10] = { ...eski, satirlar: eski.satirlar.map(({ belgeler: _b, ...m }) => m) };
    try {
      ac(OKUYAN);
      fireEvent.click(within(await klasoruAc()).getByText('ORN- öğe 10'));
      const t = await screen.findByRole('table', { name: 'Malzeme partileri' });
      // Açıklama ipucunda değil görünür yazıda (dokunmatikte de okunur).
      expect(within(t).getByText(/^2 belge/).textContent).toBe('2 belge (stok izni gerekir)');
      expect(within(t).queryByRole('link')).toBeNull();
      expect(within(t).queryByText(/ORN- sertifika/)).toBeNull();
    } finally {
      ICERIK[10] = eski;
    }
  });

  test('4206 D2b-2b öğe 2: değişiklik kayıtları tablo (tür, sınıf, durum adı, tarihler) ve sınır notu; yalnız toplam, kayıt yok, bağlı değil yolları', async () => {
    const eski = ICERIK[2]!;
    const ac2 = async () => { ac(OKUYAN); fireEvent.click(within(await klasoruAc()).getByText('ORN- öğe 2')); };
    await ac2();
    const t = await screen.findByRole('table', { name: 'Değişiklik kayıtları' });
    const satir = within(t).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent?.trim()));
    expect(satir).toEqual([
      ['ECO-0007', 'Emir (ECO)', 'ORN- delik çapı', 'D2', 'Kapandı', '10.11.2026', '20.11.2026'],
      ['ECR-0012', 'Talep (ECR)', 'ORN- yüzey işlemi', '—', 'Gönderildi', '01.12.2026', '—'],
    ]);
    expect(within(t).getByText('D2').getAttribute('title')).toBe('D2 Tasarım, Sınıf II');
    expect(screen.getByText(/Son 2 gösteriliyor \(toplam 3\)\./)).toBeTruthy();
    const durumlar: [PpapIcerik, string][] = [
      [{ tur: 'degisiklik', bagli: true, toplam: 3 }, '3 değişiklik kaydı; ayrıntıyı değişiklik okuma izni olan görür.'],
      [{ tur: 'degisiklik', bagli: true, toplam: 0, kayitlar: [] }, 'Bu parçaya bağlı değişiklik kaydı yok.'],
      [{ tur: 'degisiklik', bagli: true, toplam: 0 }, 'Bu parçaya bağlı değişiklik kaydı yok.'],
      [{ tur: 'degisiklik', bagli: false, toplam: 0, kayitlar: [] }, 'Değişiklik kaynağı bağlı değil; kayıtlar okunamıyor.'],
    ];
    try {
      for (const [icerik, metin] of durumlar) {
        cleanup(); vi.unstubAllGlobals();
        ICERIK[2] = icerik;
        await ac2();
        expect(await screen.findByText(metin)).toBeTruthy();
        expect(screen.queryByRole('table', { name: 'Değişiklik kayıtları' })).toBeNull();
      }
      // Liste tamsa sınır notu yok.
      cleanup(); vi.unstubAllGlobals();
      ICERIK[2] = { ...eski, toplam: 2 } as PpapIcerik;
      await ac2();
      await screen.findByRole('table', { name: 'Değişiklik kayıtları' });
      expect(screen.queryByText(/gösteriliyor/)).toBeNull();
    } finally {
      ICERIK[2] = eski;
    }
  });

  test('4206 D2a 16 bağlama özeti yoksa durum etiketi yazılır (ham kod değil)', async () => {
    const eski = ICERIK[16];
    ICERIK[16] = { tur: 'aparat', aletler: [], aletsiz: [1], balonSayisi: 1, baglama: { durum: 'bilinmiyor', ozet: null } };
    try {
      ac(OKUYAN);
      const nav = await klasoruAc();
      fireEvent.click(within(nav).getByText('ORN- öğe 16'));
      expect(await screen.findByText('Bilinmiyor (okunamadı)')).toBeTruthy();
      expect(screen.queryByText('bilinmiyor')).toBeNull();
      cleanup(); vi.unstubAllGlobals();
      ICERIK[16] = { tur: 'aparat', aletler: [], aletsiz: [1], balonSayisi: 1, baglama: { durum: 'gerekmez', ozet: null } };
      ac(OKUYAN);
      fireEvent.click(within(await klasoruAc()).getByText('ORN- öğe 16'));
      expect(await screen.findByText('Aparat gerekmez')).toBeTruthy();
    } finally {
      ICERIK[16] = eski!;
    }
  });

  test('4206 D2a boş ve bağlı değil yolları: proses bağlı değil, yürürlükte rota yok, PFMEA bağlı değil, PFMEA yok, yayındaki PFMEA revizyonu, balonsuz resim', async () => {
    const eski = { 5: ICERIK[5], 6: ICERIK[6], 16: ICERIK[16] };
    const tur = async (icerik: Record<5 | 6 | 16, PpapIcerik>, beklenen: Record<5 | 6 | 16, string>) => {
      Object.assign(ICERIK, icerik);
      ac(OKUYAN);
      const nav = await klasoruAc();
      for (const n of [5, 6, 16] as const) {
        fireEvent.click(within(nav).getByText(`ORN- öğe ${String(n)}`));
        expect(await screen.findByText(beklenen[n])).toBeTruthy();
      }
      cleanup(); vi.unstubAllGlobals();
    };
    try {
      await tur({
        5: { tur: 'akis', bagli: false, rotaRevizyonu: null, adimlar: [] },
        6: { tur: 'pfmea', bagli: false, pfmea: null },
        16: { tur: 'aparat', aletler: [], aletsiz: [], balonSayisi: 0, baglama: null },
      }, { 5: 'Proses bağlı değil; rota okunamıyor.', 6: 'PFMEA bağlı değil; zincirler okunamıyor.', 16: 'Bu resimde balon yok.' });
      await tur({
        5: { tur: 'akis', bagli: true, rotaRevizyonu: null, adimlar: [] },
        6: { tur: 'pfmea', bagli: true, pfmea: null },
        16: eski[16]!,
      }, { 5: 'Yürürlükte rota yok.', 6: "Bu parçanın PFMEA'sı yok.", 16: 'Proses bağlama bilgisi yok.' });
      await tur({
        5: eski[5]!,
        6: { tur: 'pfmea', bagli: true, pfmea: { yayinliRevizyon: 2, zincirler: [] } },
        16: eski[16]!,
      }, { 5: 'Rota Rev B · 2 operasyon', 6: 'Yayında Rev 2 · 0 zincir', 16: 'Proses bağlama bilgisi yok.' });
    } finally {
      Object.assign(ICERIK, eski);
    }
  });

  test('4206 D2c ek öğesi: ekler listelenir; yazan ek ekler (önce dosya şeridi, sonra sürümle bağ) ve kaldırır; okuyan yalnız görür', async () => {
    const { yazmalar } = ac(MUHENDIS);
    const nav = await klasoruAc();
    fireEvent.click(within(nav).getByText('ORN- öğe 3'));
    const tablo = await screen.findByRole('table', { name: 'Ekler' });
    expect(within(tablo).getByRole('button', { name: 'ORN- musteri onayi.pdf' })).toBeTruthy();
    expect(within(tablo).getByText('2 KB')).toBeTruthy();
    expect(screen.getByText('Ek dosya (durum elle)')).toBeTruthy();
    fireEvent.click(within(tablo).getByRole('button', { name: 'ORN- musteri onayi.pdf ekini kaldır' }));
    await waitFor(() => { expect(yazmalar.map((y) => y.yol)).toContain(`/kalite-merkezi/ppap/7/ogeler/3/ekler/${'a'.repeat(64)}/kaldir`); });
    expect(yazmalar.find((y) => y.yol.endsWith('/kaldir'))?.govde).toEqual({ surum: 4 });
    const baytlar = new TextEncoder().encode('%PDF-1.4 ORN');
    const dosya = new File([baytlar], 'ORN- lab.pdf', { type: 'application/pdf' });
    // jsdom'un File'ında arrayBuffer yok; tarayıcıdaki gibi baytları verir.
    Object.defineProperty(dosya, 'arrayBuffer', { value: () => Promise.resolve(baytlar.buffer) });
    fireEvent.change(screen.getByLabelText('Ek dosya seç'), { target: { files: [dosya] } });
    await waitFor(() => { expect(yazmalar.some((y) => y.yol === '/kalite-merkezi/ppap/7/ogeler/3/ekler')).toBe(true); });
    const bag = yazmalar.find((y) => y.yol === '/kalite-merkezi/ppap/7/ogeler/3/ekler')!.govde as { ozet: string; ad: string; surum: number };
    expect([bag.ad, bag.surum, /^[0-9a-f]{64}$/.test(bag.ozet)]).toEqual(['ORN- lab.pdf', 4, true]);
    expect(yazmalar.findIndex((y) => y.yol === '/dosyalar/eksikler')).toBeLessThan(yazmalar.findIndex((y) => y.yol.endsWith('/ekler')));
    cleanup(); vi.unstubAllGlobals();
    ac(OKUYAN);
    const nav2 = await klasoruAc();
    fireEvent.click(within(nav2).getByText('ORN- öğe 3'));
    const t2 = await screen.findByRole('table', { name: 'Ekler' });
    expect(within(t2).queryByRole('button', { name: /kaldır/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ek ekle' })).toBeNull();
  });

  test('4206 D2c kapalı dosyada yazan da ek ekleyemez, kaldıramaz; neden yazılır, indirme kalır', async () => {
    const eski = ICERIK[3]!;
    Object.assign(ICERIK, { 3: { ...eski, kapali: true } });
    try {
      ac(MUHENDIS);
      const nav = await klasoruAc();
      fireEvent.click(within(nav).getByText('ORN- öğe 3'));
      const tablo = await screen.findByRole('table', { name: 'Ekler' });
      expect(screen.getByText('Gönderilen ya da kapanan dosyada ek eklenmez, kaldırılmaz.')).toBeTruthy();
      expect(within(tablo).getByRole('button', { name: 'ORN- musteri onayi.pdf' })).toBeTruthy();
      expect(within(tablo).queryByRole('button', { name: /kaldır/ })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Ek ekle' })).toBeNull();
      expect(screen.queryByLabelText('Ek dosya seç')).toBeNull();
    } finally {
      Object.assign(ICERIK, { 3: eski });
    }
  });

  test('4206 D2c ek öğesinde "gerekmez" gerekçesiz kaydedilmez; gerekçe yazılınca Kaydet açılır; gerekçesiz eski işaret uyarılır', async () => {
    const d: PpapDosyaCevabi = { ...DOSYA, ogeler: DOSYA.ogeler.map((x) => (x.oge === 13 ? { ...x, elleDurum: 'gerekmez', durum: 'gerekmez' } : x)) };
    ac(MUHENDIS, d);
    const nav = await klasoruAc();
    fireEvent.click(within(nav).getByText('ORN- öğe 13'));
    expect(await screen.findByText(/Gerekçe yazılmamış/)).toBeTruthy();
    fireEvent.click(within(nav).getByText('ORN- öğe 4'));
    await screen.findByRole('heading', { name: '4. ORN- öğe 4' });
    fireEvent.change(screen.getByLabelText('İşaret'), { target: { value: 'gerekmez' } });
    expect(screen.getAllByRole('status').some((x) => (x.textContent ?? '').startsWith('"Gerekmez" için gerekçe yazın'))).toBe(true);
    const kaydet = () => screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Açıklama ve kanıt'), { target: { value: 'ORN- müşteri istemiyor' } });
    expect(kaydet().disabled).toBe(false);
  });

  test('4206 D1b 7 yayınlar (pakete girecek, daha yeni yayın uyarısı, Pakete al sürümle yazar); 9 numune seçimi ve seçilenin ölçümleri (uygunsuz işaretli); 11 Cp/Cpk/Ppk ve durum', async () => {
    const { yazmalar } = ac(MUHENDIS);
    const nav = await klasoruAc();
    const satir = (t: HTMLElement) => within(t).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent?.trim()));
    fireEvent.click(within(nav).getByText('ORN- öğe 7'));
    const yayin = await screen.findByRole('table', { name: 'Kontrol planı yayınları' });
    expect(satir(yayin)).toEqual([['Rev 3', 'B', 'Seri', '02.12.2026', 'Pakete al'], ['Rev 2', 'B', 'Ön seri', '20.11.2026', 'Pakete girecek']]);
    expect(screen.getByRole('status').textContent).toContain('Daha yeni yayın var (Rev 3)');
    fireEvent.click(within(yayin).getByRole('button', { name: 'Pakete al' }));
    await waitFor(() => { expect(yazmalar).toEqual([{ yol: '/kalite-merkezi/ppap/7/ogeler/7/secim', govde: { kayitlar: [3], surum: 4 } }]); });

    fireEvent.click(within(nav).getByText('ORN- öğe 9'));
    const numune = await screen.findByRole('table', { name: 'Numuneler' });
    // Durumu elle verilen ama verisi gösterilen öğe "kaynağı yok" demez.
    expect(screen.getByText('Sistem verisi (durum elle)')).toBeTruthy();
    expect(screen.getByText('Veri sistemden gösterilir; durumu inceleyip elle işaretleyin.')).toBeTruthy();
    expect(screen.queryByText(/sistemde kaynağı yok/)).toBeNull();
    const kaydet = screen.getByRole('button', { name: 'Seçimi kaydet' });
    expect(kaydet).toHaveProperty('disabled', true);
    const olcum = screen.getByRole('table', { name: 'Boyutsal sonuçlar' });
    expect(satir(olcum)).toEqual([
      ['ORN-UE-0042', '1', 'Ø10', '9,95 – 10,05', '10,02', 'Uygun'], ['ORN-UE-0042', '2', 'Ra 1,6', '≤ 1,6', '1,8', 'Uygun değil'],
    ]);
    fireEvent.click(within(numune).getByLabelText('Numune 32 op 20 pakete al'));
    fireEvent.click(kaydet);
    await waitFor(() => { expect(yazmalar[1]).toEqual({ yol: '/kalite-merkezi/ppap/7/ogeler/9/secim', govde: { kayitlar: [31, 32], surum: 4 } }); });

    fireEvent.click(within(nav).getByText('ORN- öğe 11'));
    const yt = await screen.findByRole('table', { name: 'İlk proses çalışmaları' });
    const [bir, iki_] = satir(yt);
    expect([bir?.[0], bir?.[4], iki_?.[0], iki_?.[4], iki_?.[8]]).toEqual(['1', '5', '2', '0', 'Sınır yok']);
    expect(bir?.[6]).toMatch(/^\d+,\d\d$/);
  });

  test('4206 D1b okuyan seçim yapamaz: Pakete al ve işaret kutusu yok, seçili numune rozetle', async () => {
    ac(OKUYAN);
    const nav = await klasoruAc();
    fireEvent.click(within(nav).getByText('ORN- öğe 7'));
    const yayin = await screen.findByRole('table', { name: 'Kontrol planı yayınları' });
    expect(within(yayin).queryByRole('button', { name: 'Pakete al' })).toBeNull();
    fireEvent.click(within(nav).getByText('ORN- öğe 9'));
    const numune = await screen.findByRole('table', { name: 'Numuneler' });
    expect(within(numune).queryAllByRole('checkbox')).toEqual([]);
    expect(within(numune).getByText('Seçili')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Seçimi kaydet' })).toBeNull();
  });

  // 4206 D4: PSW bilgileri (müşteri, sipariş no, parça ağırlığı).
  test('4206 D4 PSW bilgileri: boşken "—"; yazan müşteriyi arayıp seçer, sipariş no ve virgüllü ağırlık yazar; kural dışı ağırlıkta Kaydet kapalı', async () => {
    const { yazmalar } = ac(MUHENDIS);
    await klasoruAc();
    const bilgi = screen.getByRole('region', { name: 'PSW bilgileri' });
    expect(within(bilgi).getAllByText('—')).toHaveLength(3);
    fireEvent.click(within(bilgi).getByRole('button', { name: 'Düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: 'PSW bilgileri' });
    const kaydet = within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(within(pencere).getByRole('searchbox', { name: 'Müşteri ara' }), { target: { value: 'm5' } });
    const secim = within(pencere).getByLabelText('Müşteri') as HTMLSelectElement;
    await waitFor(() => expect([...secim.options].map((o) => o.text)).toEqual(['Müşteri yok', 'ORN- Müşteri A (ORN-M5)']));
    fireEvent.change(secim, { target: { value: '5' } });
    fireEvent.change(within(pencere).getByLabelText('Sipariş no'), { target: { value: ' ORN-SP-9 ' } });
    const agirlik = within(pencere).getByLabelText('Parça ağırlığı (kg)');
    for (const yanlis of ['0', '1,23456', '-2', 'ORN']) {
      fireEvent.change(agirlik, { target: { value: yanlis } });
      expect(within(pencere).getByText('Sıfırdan büyük bir sayı yazın; en çok 4 ondalık (ör. 1,25).')).toBeTruthy();
      expect(kaydet.disabled).toBe(true);
    }
    fireEvent.change(agirlik, { target: { value: '1,25' } });
    expect(within(pencere).queryByText(/Sıfırdan büyük/)).toBeNull();
    // Aramayı değiştirmek seçili müşteriyi düşürmez.
    fireEvent.change(within(pencere).getByRole('searchbox', { name: 'Müşteri ara' }), { target: { value: 'B' } });
    await waitFor(() => expect([...secim.options].map((o) => o.text)).toEqual(['Müşteri yok', 'ORN- Müşteri A (ORN-M5)', 'ORN- Müşteri B']));
    expect(secim.value).toBe('5');
    fireEvent.click(kaydet);
    await waitFor(() => expect(yazmalar).toContainEqual({
      yol: '/kalite-merkezi/ppap/7/psw-alanlari', govde: { musteriFirmaId: 5, siparisNo: 'ORN-SP-9', parcaAgirligiKg: '1.25', surum: 4 },
    }));
    expect(await screen.findByText('PSW bilgileri kaydedildi')).toBeTruthy();
  });

  test('4206 D4 PSW bilgileri: dolu değerler okunur ("1,25 kg"); hepsini boşaltmak null yazar; okuyanda ve gönderilmiş dosyada düzenleme yok', async () => {
    const dolu: PpapDosyaCevabi = { ...DOSYA, dosya: { ...DOSYA.dosya, musteriFirmaId: 6, musteriAd: 'ORN- Müşteri B', siparisNo: 'ORN-SP-1', parcaAgirligiKg: '1.2500' } };
    const { yazmalar } = ac(MUHENDIS, dolu);
    await klasoruAc();
    const bilgi = screen.getByRole('region', { name: 'PSW bilgileri' });
    expect(within(bilgi).getByText('ORN- Müşteri B')).toBeTruthy();
    expect(within(bilgi).getByText('ORN-SP-1')).toBeTruthy();
    expect(within(bilgi).getByText('1,25 kg')).toBeTruthy();
    fireEvent.click(within(bilgi).getByRole('button', { name: 'Düzenle' }));
    const pencere = await screen.findByRole('dialog', { name: 'PSW bilgileri' });
    expect((within(pencere).getByLabelText('Parça ağırlığı (kg)') as HTMLInputElement).value).toBe('1,25');
    // Değişmeyen değer Kaydet'i açmaz (1,25 = 1.2500).
    expect((within(pencere).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText('Müşteri'), { target: { value: '' } });
    fireEvent.change(within(pencere).getByLabelText('Sipariş no'), { target: { value: '  ' } });
    fireEvent.change(within(pencere).getByLabelText('Parça ağırlığı (kg)'), { target: { value: '' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(yazmalar).toContainEqual({
      yol: '/kalite-merkezi/ppap/7/psw-alanlari', govde: { musteriFirmaId: null, siparisNo: null, parcaAgirligiKg: null, surum: 4 },
    }));
    for (const [k, d] of [[OKUYAN, dolu], [MUHENDIS, { ...dolu, dosya: { ...dolu.dosya, pswDurumu: 'gonderildi' as const } }]] as const) {
      cleanup(); vi.unstubAllGlobals();
      ac(k, d);
      await klasoruAc();
      const b = screen.getByRole('region', { name: 'PSW bilgileri' });
      expect(within(b).getByText('ORN- Müşteri B')).toBeTruthy();
      expect(within(b).queryByRole('button', { name: 'Düzenle' })).toBeNull();
    }
  });
});
