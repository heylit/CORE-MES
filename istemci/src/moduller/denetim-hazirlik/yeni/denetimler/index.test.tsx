import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CevapGovdesi, IcDenetimCevabi, IcDenetimlerCevabi, IcDenetimSorusu } from '#paylasilan/sozlesme/ic-denetimler.ts';
import type { Depo } from '../tipler.ts';
import { baglamlaAc, ornekDepo, sahteSunucu, YONETICI } from '../test-ortak.tsx';
import { IcDenetimler } from './index.tsx';
import { bosForm, taslaklariSakla } from './kurallar.ts';

afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });

const YOL = '/denetim-hazirlik/ic-denetimler';
const BEN = { id: 5, ad: 'Deneme Yönetici' };
const BASKASI = { id: 6, ad: 'Deneme Başkası' };
const soru = (id: number, cevap: IcDenetimSorusu['cevap'] = null): IcDenetimSorusu => ({ id, metin: `Örnek soru ${String(id)}`, maddeler: [{ belge: 'iso9001', madde: '8.4' }], cevap });
const cevapli = (sonuc: 'uygun' | 'gozlem', kim = BEN, surum = 1): NonNullable<IcDenetimSorusu['cevap']> =>
  ({ sonuc, gorulen: sonuc === 'gozlem' ? 'Başkasının yazdığı' : null, bakilmamaNedeni: null, sorumlu: null, takipTarihi: null, seviye: null, cevaplayan: kim, zaman: '2030-01-15T10:00:00+03:00', surum, dof: null, fotograflar: [] });
const PLANLI: IcDenetimCevabi = {
  id: 11, no: 'D-11', departman: { no: 3, ad: 'Örnek Satın Alma' }, liste: { id: 7, ad: 'Örnek liste' }, denetci: BEN, planTarihi: '2030-01-20', durum: 'planli',
  baslama: null, bitis: null, soruSayisi: null, cevapSayisi: 0, uygunDegil: 0, surum: 1, bitiren: null, iptal: null, yazmaEngeli: null, sorular: [],
};
const suren = (sorular: IcDenetimSorusu[]): IcDenetimCevabi => ({ ...PLANLI, durum: 'suruyor', baslama: '2030-01-15T09:00:00+03:00', surum: 2, soruSayisi: sorular.length, sorular });

// Uçların bellekteki karşılığı: sürüm ve kapanış denetimi gerçek sunucudaki gibidir.
function sunucu(ilk: IcDenetimCevabi | null = PLANLI, yazabilir = true, depo?: Depo) {
  let d = ilk;
  let kopuk = false;
  const gidenler: { yol: string; govde: unknown }[] = [];
  const liste = (): IcDenetimlerCevabi => ({
    bugun: '2030-01-15', denetimler: d ? [d] : [], departmanlar: [{ no: 3, ad: 'Örnek Satın Alma' }, { no: 4, ad: 'Örnek Depo' }],
    listeler: [{ id: 7, ad: 'Örnek liste', departmanNo: 3 }], denetciler: [{ ...BEN, departmanNo: 4, kademe: null }, { ...BASKASI, departmanNo: 3, kademe: null }],
  });
  const tamam = (y: IcDenetimCevabi) => { d = { ...y, cevapSayisi: y.sorular.filter((s) => s.cevap).length }; return { durum: 200, govde: d }; };
  const cakisma = (neden: string, mesaj: string) => ({ durum: 409, govde: { kod: 'CAKISMA', mesaj, ayrinti: { neden } } });
  sahteSunucu({ ...(depo ? { depo } : {}), yazabilir, kullanici: yazabilir ? YONETICI : { ...YONETICI, islemler: ['sayfa.denetim-hazirlik', 'denetim-hazirlik.oku'] }, ek: (yontem, yol, g) => {
    if (yol === '/denetim-hazirlik/denetim-planlari') return { durum: 200, govde: { bugun: '2030-01-15', planlar: [] } };
    if (yol === '/denetim-hazirlik/denetci-kademeleri') return { durum: 200, govde: { bugun: '2030-01-15', kisiler: [], kademeler: [] } };
    if (!yol.startsWith(YOL)) return null;
    if (yontem === 'GET') return { durum: 200, govde: yol === YOL ? liste() : d };
    gidenler.push({ yol: yol.slice(YOL.length), govde: g });
    if (kopuk) throw new TypeError('ag');
    if (!d) return tamam(PLANLI);
    const komut = yol.split('/').at(-1);
    if (d.durum === 'bitti' || d.durum === 'iptal') return cakisma('denetim-kapali', 'Denetim kapandı.');
    if (komut === 'baslat') return tamam({ ...suren([soru(1), soru(2), soru(3)]), denetci: d.denetci });
    if (komut === 'bitir') return tamam({ ...d, durum: 'bitti', bitis: '2030-01-15T12:00:00+03:00', bitiren: BEN });
    if (komut === 'iptal') return tamam({ ...d, durum: 'iptal', iptal: { zaman: '2030-01-15T12:00:00+03:00', neden: (g as { neden: string }).neden, kisi: BEN } });
    const c = g as CevapGovdesi;
    const eski = d.sorular.find((s) => s.id === c.soruId)!.cevap;
    if ((eski?.surum ?? 0) !== c.surum) return cakisma('eski-surum', 'Bu kayıt siz açtıktan sonra değişti.');
    const { soruId, ...alan } = c;
    return tamam({ ...d, sorular: d.sorular.map((s) => (s.id === soruId ? { ...s, cevap: { ...cevapli('uygun', BEN, c.surum + 1), ...alan, surum: c.surum + 1, sorumlu: c.sorumluId ? { id: c.sorumluId, ad: 'Deneme Kişi' } : null } } : s)) });
  } });
  return { gidenler, disaridan: (f: (x: IcDenetimCevabi) => IcDenetimCevabi) => { if (d) d = f(d); }, kopar: (x: boolean) => { kopuk = x; } };
}
const bas = (ad: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); };
const yaz = (etiket: string | RegExp, value: string) => { fireEvent.change(screen.getByLabelText(etiket), { target: { value } }); };
const listeyiAc = async () => { await baglamlaAc(<IcDenetimler />, 'icy'); await screen.findByRole('heading', { name: 'Sıradaki denetimler' }); };
const denetimiAc = async () => { await listeyiAc(); bas(/^Örnek Satın Alma ?D-11/); await screen.findByRole('heading', { name: 'Örnek Satın Alma denetimi' }); };

describe('İç denetimler', () => {
  it('planlanır: bölümün listesi kendiliğinden gelir, bölümün kendi çalışanı denetçi olamaz', async () => {
    const s = sunucu(null);
    await listeyiAc();
    bas('Denetim planla');
    const pencere = await screen.findByRole('dialog', { name: 'Denetim planla' });
    yaz(/^Bölüm/, '3');
    expect(screen.getByLabelText<HTMLSelectElement>(/^Soru listesi/).value).toBe('7');
    expect([...screen.getByLabelText<HTMLSelectElement>(/^Denetçi/, { selector: 'select' }).options].map((o) => o.text)).toEqual(['Seçiniz', 'Deneme Yönetici (kademe yazılmamış)']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Denetçi seçin.')).toBeTruthy();
    expect(s.gidenler).toEqual([]);
    yaz(/^Denetçi(?!ler)/, '5');
    yaz(/^Plan tarihi/, '2030-01-20');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('button', { name: /^Örnek Satın Alma.*D-11/ })).toBeTruthy();
    expect(s.gidenler).toEqual([{ yol: '', govde: { departmanNo: 3, listeId: 7, denetciId: 5, planTarihi: '2030-01-20' } }]);
  });

  it('başlar, Uygun tek dokunuşla yazılır ve sıradaki soruya geçer; Uygun değil alanlarını ister; hepsi cevaplanınca biter', async () => {
    const s = sunucu();
    await listeyiAc();
    bas('Örnek Satın Alma denetimini başlat');
    await screen.findByRole('heading', { name: 'Soru 1 / 3' });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Denetimi bitir' }).disabled).toBe(true);
    bas('Uygun');
    await screen.findByRole('heading', { name: 'Soru 2 / 3' });
    expect(document.activeElement?.textContent).toBe('Örnek soru 2');
    bas('Uygun değil');
    bas('Kaydet');
    expect(await screen.findByText('Ne görüldüğünü yazın.')).toBeTruthy();
    expect(screen.getByText('Sorumluyu seçin.')).toBeTruthy();
    expect(s.gidenler).toHaveLength(2);
    yaz(/^Ne görüldü/, 'Örnek bulgu');
    bas(/^Sorumlu/);
    fireEvent.click(await screen.findByRole('option', { name: 'Deneme Kişi' }));
    bas('Kaydet');
    // Fotoğraf eklenebilsin diye aynı soruda kalır.
    expect(await screen.findByRole('button', { name: 'Fotoğraf çek' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Soru 2 / 3' })).toBeTruthy();
    expect(s.gidenler.at(-1)).toEqual({ yol: '/11/cevapla', govde: { soruId: 2, sonuc: 'uygun_degil', surum: 0, gorulen: 'Örnek bulgu', bakilmamaNedeni: null, sorumluId: 1, takipTarihi: '2030-02-14', seviye: 'minor' } });
    bas('Sıradaki soru');
    bas('Bakılmadı');
    yaz(/^Neden bakılmadı/, 'Tezgah kapalıydı');
    bas('Kaydet');
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Denetimi bitir' }).disabled).toBe(false); });
    bas('Denetimi bitir');
    const onay = await screen.findByRole('dialog', { name: 'Denetimi bitir' });
    expect(onay.textContent).toContain('Uygun: 1, Uygun değil: 1, Gözlem: 0, Bakılmadı: 1.');
    expect(onay.textContent).toContain('1 düzeltici faaliyet açılacak');
    fireEvent.click(within(onay).getByRole('button', { name: 'Bitir' }));
    const okuma = await screen.findByRole('list', { name: 'Sorular ve cevaplar' });
    expect(within(okuma).getByText('Neden bakılmadı: Tezgah kapalıydı')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Uygun' })).toBeNull();
  });

  it('fotoğraf sorulmadan kaldırılmaz; hepsi cevaplı denetim listede bitirilmeyi bekler', async () => {
    const s = sunucu({ ...suren([soru(1, { ...cevapli('uygun'), fotograflar: [{ ozet: 'a'.repeat(64), ad: 'ORN- raf.png' }] })]), cevapSayisi: 1 });
    await listeyiAc();
    expect(screen.getByText('1 / 1, bitirilmeyi bekliyor')).toBeTruthy();
    bas('Örnek Satın Alma denetimini gözden geçir');
    fireEvent.click(await screen.findByRole('button', { name: 'Fotoğraf 1 kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'Fotoğraf kaldırılsın mı?' });
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    expect(s.gidenler).toEqual([]);
    bas('Fotoğraf 1 kaldır');
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Fotoğraf kaldırılsın mı?' })).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(s.gidenler).toEqual([{ yol: '/11/fotograf/kaldir', govde: { soruId: 1, ozet: 'a'.repeat(64) } }]); });
  });

  it('aynı soruyu başkası cevapladıysa ikisi gösterilir; kişi seçmeden üstüne yazılmaz', async () => {
    const s = sunucu(suren([soru(1), soru(2)]));
    await denetimiAc();
    bas('Gözlem');
    yaz(/^Ne görüldü/, 'Benim yazdığım');
    s.disaridan((d) => ({ ...d, sorular: [soru(1, cevapli('gozlem', BASKASI, 4)), soru(2)] }));
    bas('Kaydet');
    expect(await screen.findByText(/Siz yazarken Deneme Başkası bu soruyu cevapladı: Gözlem, "Başkasının yazdığı"/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Ne görüldü/).value).toBe('Benim yazdığım');
    expect(s.gidenler).toHaveLength(1);
    bas('Benimkini yaz');
    await screen.findByRole('heading', { name: 'Soru 2 / 2' });
    expect(s.gidenler[1]?.govde).toMatchObject({ gorulen: 'Benim yazdığım', surum: 4 });
  });

  it('kayıttaki bırakılırsa hiçbir şey yazılmaz', async () => {
    const s = sunucu(suren([soru(1), soru(2)]));
    await denetimiAc();
    s.disaridan((d) => ({ ...d, sorular: [soru(1, cevapli('gozlem', BASKASI, 1)), soru(2)] }));
    bas('Uygun');
    fireEvent.click(await screen.findByRole('button', { name: 'Kayıttakini bırak' }));
    expect(screen.getByText('Başkasının yazdığı')).toBeTruthy();
    expect(s.gidenler).toHaveLength(1);
  });

  it('bağlantı koparsa yazılan ekranda kalır, yeniden denenince kaydedilir', async () => {
    const s = sunucu(suren([soru(1), soru(2)]));
    await denetimiAc();
    s.kopar(true);
    bas('Gözlem');
    yaz(/^Ne görüldü/, 'Örnek gözlem');
    bas('Kaydet');
    // Gönderim kendiliğinden iki kez daha dener (1 ve 2 sn), sonra söyler.
    expect(await screen.findByText(/^Kaydedilmedi/, undefined, { timeout: 6000 })).toBeTruthy();
    expect(s.gidenler).toHaveLength(3);
    // Başka soruya gidip dönünce de durur; bitirme kapalıdır.
    bas(/^Soru 2:/);
    bas('Soru 1: kaydedilmedi');
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Ne görüldü/).value).toBe('Örnek gözlem');
    s.kopar(false);
    bas('Kaydet');
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Soru 1: Gözlem' })).toBeTruthy(); });
  });

  it('denetim siz yazarken kapandıysa yazılan kaybolmaz, okunur gösterilir', async () => {
    const s = sunucu(suren([soru(1)]));
    await denetimiAc();
    bas('Gözlem');
    yaz(/^Ne görüldü/, 'Yazdığım not');
    s.disaridan((d) => ({ ...d, durum: 'bitti', bitiren: BASKASI, bitis: '2030-01-15T12:00:00+03:00' }));
    bas('Kaydet');
    expect(await screen.findByText(/Deneme Başkası denetimi bitirdi\. Yazdığınız kaydedilmedi: Soru 1: Gözlem, "Yazdığım not"/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('4881: bulgunun DÖF numarası ve durumu görünür; bağlantı yalnız Kalite kaydını görende, silinen ve eski denetim ayrılır', async () => {
    const bulgu = (id: number, dof: NonNullable<IcDenetimSorusu['cevap']>['dof']) => soru(id, { ...cevapli('uygun'), sonuc: 'uygun_degil', gorulen: `Örnek bulgu ${String(id)}`, dof });
    sunucu({ ...suren([
      bulgu(1, { durum: 'acik', no: 'ORN-DOF-1', kimlik: 'capa-1' }), bulgu(2, { durum: 'kapali', no: 'ORN-DOF-2', kimlik: null }),
      bulgu(3, { durum: 'silinmis', no: null, kimlik: null }), bulgu(4, null),
    ]), durum: 'bitti', bitis: '2030-01-15T12:00:00+03:00', bitiren: BEN });
    await listeyiAc();
    bas(/^Örnek Satın Alma ?D-11/);
    const satirlar = within(await screen.findByRole('list', { name: 'Sorular ve cevaplar' })).getAllByRole('listitem').filter((x) => x.textContent.includes('Örnek bulgu'));
    expect(within(satirlar[0]!).getByRole('link', { name: 'ORN-DOF-1' }).getAttribute('href')).toBe('/kalite-merkezi/dof?ac=capa-1');
    expect(satirlar[0]!.textContent).toContain('Açık');
    expect(satirlar[1]!.textContent).toContain('Düzeltici faaliyet: ORN-DOF-2Kapalı');
    expect(within(satirlar[1]!).queryByRole('link')).toBeNull();
    expect(satirlar[2]!.textContent).toContain('Düzeltici faaliyetin kaydı silinmiş.');
    expect(satirlar[3]!.textContent).not.toContain('üzeltici faaliyet');
    // Rapor: her bulgunun numarası ve maddesi vardır, tablo başlığı ikinci sayfada yinelenecek yerdedir (T-m).
    const bas2 = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    bas('Raporu yazdır');
    const rapor = document.querySelector('.tc-dhy-yazdirma-alani .tc-dhv-rapor')!;
    expect(rapor.querySelector('.tc-dhv-rapor-bas')?.textContent).toContain('Rapor no: D-11');
    const tablo = rapor.querySelector('table[aria-label="Bulgular"]')!;
    expect(tablo.querySelectorAll('thead th')).toHaveLength(7);
    expect([...tablo.querySelectorAll('tbody tr')].map((x) => x.lastElementChild?.textContent)).toEqual(['ORN-DOF-1, Açık', 'ORN-DOF-2, Kapalı', 'Kaydı silinmiş', '']);
    expect([...tablo.querySelectorAll('tbody tr')].every((x) => x.textContent.includes('8.4'))).toBe(true);
    await waitFor(() => { expect(bas2).toHaveBeenCalledTimes(1); });
    window.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('.tc-dhy-yazdirma-alani')).toBeNull();
  });

  it('4881: takip tarihi geçmiş bulgu varken bitirilemez, hangi soru olduğu yazar; yazarken de uyarır', async () => {
    const eski = (id: number, takipTarihi: string) => soru(id, { ...cevapli('uygun'), sonuc: 'uygun_degil', gorulen: 'Örnek bulgu', sorumlu: BASKASI, takipTarihi, seviye: 'minor' });
    const s = sunucu(suren([eski(1, '2030-01-14'), eski(2, '2030-01-15'), eski(3, '2030-01-10')]));
    await denetimiAc();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Denetimi bitir' }).disabled).toBe(true);
    expect(screen.getByText('Takip tarihi geçmiş, ileri alın: soru 1, 3')).toBeTruthy();
    bas('Cevabı düzelt');
    expect(screen.getByText('Bu tarih geçmiş; denetim bu tarihle bitirilemez.')).toBeTruthy();
    yaz(/^Takip tarihi/, '2030-01-15');
    expect(screen.queryByText('Bu tarih geçmiş; denetim bu tarihle bitirilemez.')).toBeNull();
    expect(s.gidenler).toEqual([]);
  });

  it('iptal neden ister ve neden okunur kalır', async () => {
    const s = sunucu();
    await denetimiAc();
    bas('İptal et');
    bas('Denetimi iptal et');
    expect(await screen.findByText('İptal nedenini yazın.')).toBeTruthy();
    expect(s.gidenler).toEqual([]);
    yaz(/^İptal nedeni/, 'Bölüm taşınıyor');
    bas('Denetimi iptal et');
    expect(await screen.findByText(/iptal etti: Bölüm taşınıyor/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Başlat' })).toBeNull();
  });

  it('listede kişinin kendi bölümünde başlatma düğmesi çıkmaz, denetim yine açılır', async () => {
    sunucu({ ...PLANLI, departman: { no: 4, ad: 'Örnek Depo' } });
    await listeyiAc();
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Örnek Depo denetimini başlat' })).toBeNull(); });
    expect(screen.getByRole('button', { name: /^Örnek Depo ?D-11/ })).toBeTruthy();
  });

  it('kendi bölümünü denetleyen yazamaz, nedenini görür; okur düğme görmez', async () => {
    sunucu({ ...suren([soru(1, cevapli('uygun'))]), yazmaEngeli: 'Kendi bölümünüzün denetimine cevap yazamazsınız.' });
    await denetimiAc();
    expect(screen.getByText('Kendi bölümünüzün denetimine cevap yazamazsınız.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Uygun değil' })).toBeNull();
    expect(screen.getByRole('list', { name: 'Sorular ve cevaplar' })).toBeTruthy();
    for (const ad of ['Denetçiyi değiştir', 'İptal et']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sunucu(suren([soru(1)]), false);
    await denetimiAc();
    for (const ad of ['Uygun', 'İptal et', 'Denetçiyi değiştir', 'Denetimi bitir']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
  });

  it('taslak açıkken gelen başka cevap sessizce ezilmez', async () => {
    const s = sunucu(suren([soru(1), soru(2)]));
    await denetimiAc();
    bas('Gözlem');
    yaz(/^Ne görüldü/, 'Benim yazdığım');
    s.disaridan((d) => ({ ...d, sorular: [soru(1, cevapli('gozlem', BASKASI, 4)), soru(2)] }));
    bas(/^Soru 2:/);
    bas('Uygun');
    await waitFor(() => { expect(s.gidenler).toHaveLength(1); });
    await waitFor(() => { expect(screen.getByRole('button', { name: 'Soru 2: Uygun' })).toBeTruthy(); });
    bas('Soru 1: kaydedilmedi');
    bas('Kaydet');
    await waitFor(() => { expect(s.gidenler).toHaveLength(2); });
    expect((s.gidenler[1]?.govde as CevapGovdesi).surum).toBe(0);
    expect(await screen.findByText(/Siz yazarken Deneme Başkası bu soruyu cevapladı/)).toBeTruthy();
  });
  it('ara verince ya da geri dönünce yazılan durur; kaydedilince saklanmaz', async () => {
    sunucu(suren([soru(1), soru(2)]));
    await denetimiAc();
    bas('Gözlem');
    yaz(/^Ne görüldü/, 'Benim yazdığım');
    bas('Ara ver');
    await screen.findByRole('heading', { name: 'Sıradaki denetimler' });
    bas(/^Örnek Satın Alma ?D-11/);
    await screen.findByRole('heading', { name: 'Soru 1 / 2' });
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Ne görüldü/).value).toBe('Benim yazdığım');
    bas('Kaydet');
    await screen.findByRole('heading', { name: 'Soru 2 / 2' });
    await waitFor(() => { expect(sessionStorage).toHaveLength(0); });
  });
  it('kayıt sürerken ara verilirse dönünce kişinin kendi cevabı araya girmiş gibi sorulmaz', async () => {
    const s = sunucu(suren([soru(1), soru(2)]));
    const asil = globalThis.fetch;
    let birak = () => {};
    const kapi = new Promise<void>((r) => { birak = r; });
    vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => { const y = await asil(...a); if (String(a[0]).includes('/cevapla')) await kapi; return y; });
    await denetimiAc();
    bas('Uygun');
    await waitFor(() => { expect(s.gidenler).toHaveLength(1); });
    bas('Ara ver');
    await screen.findByRole('heading', { name: 'Sıradaki denetimler' });
    expect(sessionStorage).toHaveLength(1);
    birak();
    await waitFor(() => { expect(sessionStorage).toHaveLength(0); });
    bas(/^Örnek Satın Alma ?D-11/);
    expect(await screen.findByRole('button', { name: 'Soru 1: Uygun' })).toBeTruthy();
  });

  it('düzeltme, açıldığı andaki sürümle gider; yalnız "Benimkini yaz" yeni sürümün üstüne yazar', async () => {
    const s = sunucu(suren([soru(1, cevapli('gozlem', BEN, 2)), soru(2)]));
    await denetimiAc();
    bas(/^Soru 1:/);
    bas('Cevabı düzelt');
    yaz(/^Ne görüldü/, 'Benim');
    s.disaridan((d) => ({ ...d, sorular: [soru(1, cevapli('gozlem', BASKASI, 5)), soru(2)] }));
    bas(/^Soru 2:/);
    bas('Uygun');
    await screen.findByRole('button', { name: 'Soru 2: Uygun' });
    bas(/^Soru 1:/);
    await screen.findByText(/Siz yazarken Deneme Başkası/);
    bas('Kaydet');
    await waitFor(() => { expect(s.gidenler).toHaveLength(2); });
    await screen.findByText(/Siz yazarken Deneme Başkası/);
    bas('Benimkini yaz');
    await waitFor(() => { expect(s.gidenler).toHaveLength(3); });
    expect(s.gidenler.slice(1).map((g) => (g.govde as CevapGovdesi).surum)).toEqual([2, 5]);
  });

  it('kapanan denetimin yazılmamış cevabı bir kez gösterilir, saklanmaz', async () => {
    taslaklariSakla(BEN.id, 11, { 1: { ...bosForm('gozlem', '2030-01-15'), gorulen: 'Yazılmayan' } });
    sunucu({ ...suren([soru(1)]), durum: 'bitti', bitis: '2030-01-15T12:00:00+03:00', bitiren: BASKASI });
    await denetimiAc();
    expect(screen.getByText(/Yazdığınız kaydedilmedi: Soru 1: Gözlem, "Yazılmayan"/)).toBeTruthy();
    expect(sessionStorage).toHaveLength(0);
  });

  it('eski kayıtta bitmemiş denetim varsa söyler; bitmiş olanı saymaz', async () => {
    const depo = ornekDepo();
    const yarim = { id: 'r1', pid: 'p1', pname: 'ORN Süreç', date: '2029-12-01', aud: '', audId: '', done: false, items: [] };
    depo.data[depo.active]!.ic.runs = [yarim, { ...yarim, id: 'r2', done: true }];
    sunucu(null, true, depo);
    await listeyiAc();
    expect(screen.getByText(/Eski kayıtta bitmemiş 1 iç denetim var/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eski kaydı aç' })).toBeTruthy();
  });
});
