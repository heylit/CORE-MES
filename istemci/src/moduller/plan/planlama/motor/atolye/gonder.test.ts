import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgHatasi, api, ApiHatasi } from '../../../../../ortak/veri/api.ts';
import { calismaOku } from '../../durum.ts';
import { CalismaYazici, type CalismaKomutu } from '../../kayit.ts';
import { acmaOzeti, calismayaAc, calismayiGeriAl, calismayiGonder as gonderHam, canliDegistiIletisi, GonderHatasi, gonderHataIletisi, gonderOzeti, ESKI_LISTE, senaryoHataIletisi, SURUM_ESKIDI, taslakAdi } from './gonder.ts';

afterEach(() => { vi.restoreAllMocks(); });

const TASLAK = { taslak: { id: 12, surum: 1 }, yazilan: 5, atlanan: 1, yazilamaz: ['A-1 / 10'] };
const liste = (durum: string, surum = 2) => ({ canli: null, canliSurum: 3, senaryolar: [{ id: 12, durum, surum }] });
const komut = (surum: number | null) => ({ kaydet: vi.fn(async () => surum) }) as unknown as CalismaKomutu;
const yollar = (post: { mock: { calls: unknown[][] } }) => post.mock.calls.map((x) => x[0]);
const ONAY = '/plan/planlama-calismasi/onaya-gonder';
const CANLI = '/plan/planlama-calismasi/canliya-al';
// Sunucunun yollarına göre cevap; `ret` verilen yol o hatayla reddedilir.
const sunucu = (ret: Record<string, ApiHatasi> = {}) => vi.spyOn(api, 'post').mockImplementation(((yol: string) => {
  if (ret[yol]) return Promise.reject(ret[yol]);
  if (yol === ONAY) return Promise.resolve({ ...TASLAK, senaryolar: liste('onayda') });
  if (yol === CANLI) return Promise.resolve({ ...TASLAK, senaryolar: liste('canliya_alindi', 3) });
  return Promise.resolve(TASLAK);
}) as never);

const G = { calismaSurumu: 8, taslakSurumu: null, planSurumu: 3 };
// Seçim istemeyen göndermenin sonucu.
const calismayiGonder = async (a: Parameters<typeof gonderHam>[0]) => { const r = await gonderHam(a); if (r.tur !== 'gonderildi') throw new Error('seçim beklenmiyordu'); return r.sonuc; };

describe('calismayiGonder', () => {
  it('önce kaydeder, kayıtlı sürümle tek komutta onaya gönderir; canlıya almaz', async () => {
    const post = sunucu();
    const k = komut(8);
    const g = await calismayiGonder({ komut: k, ad: 'Onay 25.10 Cum · Ayşe', not: 'acil', gorulen: G, hedef: 'onay' });
    expect(k.kaydet).toHaveBeenCalledOnce();
    expect(post.mock.calls.map((x) => x.slice(0, 2))).toEqual([[ONAY, { ad: 'Onay 25.10 Cum · Ayşe', calismaSurumu: 8, planSurumu: 3, not: 'acil' }]]);
    expect(g).toMatchObject({ taslak: 12, yazilan: 5, atlanan: 1, yazilamaz: ['A-1 / 10'] });
    expect(g.senaryolar?.senaryolar[0]?.durum).toBe('onayda');
    expect(gonderOzeti(g)).toBe('5 iş taslağa yazıldı, 1 iş yerinde kaldı (başlamış, kilitli ya da dondurulmuş); 1 iş sunucuda karşılığı olmadığı için yazılmadı (A-1 / 10).');
  });

  it('kaydedilemezse sunucuya gitmez', async () => {
    const post = sunucu();
    await expect(calismayiGonder({ komut: komut(null), ad: 'x', not: null, gorulen: G, hedef: 'onay' })).rejects.toThrow(/çalışma kaydedilemedi/);
    expect(post).not.toHaveBeenCalled();
  });

  it('sunucu reddederse (yetki, çalışma arada değişti) iletisi gösterilir; başka istek gitmez', async () => {
    const post = sunucu({ [ONAY]: new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }) });
    const h = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'onay' }).catch((e: unknown) => e);
    expect(gonderHataIletisi(h)).toBe('Plan onaya gönderilemedi: Bu işlem için yetkiniz yok.');
    expect(yollar(post)).toEqual([ONAY]);
  });

  it('Onayla ve canlıya al: tek komut; gerekçe verilmediyse boş gider', async () => {
    const post = sunucu();
    const g = await calismayiGonder({ komut: komut(8), ad: 'x', not: 'n', gorulen: G, hedef: 'canli' });
    expect(post.mock.calls.map((x) => x.slice(0, 2))).toEqual([[CANLI, { ad: 'x', calismaSurumu: 8, planSurumu: 3, not: 'n', dortSaatGerekcesi: null }]]);
    expect(g.senaryolar?.senaryolar[0]?.durum).toBe('canliya_alindi');
  });

  it('4931: kapalı saate düşen iş reddinin işleri engelle birlikte taşınır; kabul edilenler yalnız canlıya almada gider', async () => {
    const isler = [{ isEmriId: 41, emirNo: 'ORN-E-1', opNo: 10, kaynak: 'ORN-T1', baslangic: '2026-10-26T14:00:00Z', bitis: '2026-10-26T15:30:00Z' }];
    sunucu({ [CANLI]: new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Kapalı saate düşen iş var.', ayrinti: { neden: 'kapali-saat', isler } }) });
    const h = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'canli' }).catch((e: unknown) => e);
    expect(h).toBeInstanceOf(GonderHatasi);
    expect(h).toMatchObject({ engel: 'kapali-saat', kapaliSaat: isler });
    vi.restoreAllMocks();
    const post = sunucu();
    for (const hedef of ['canli', 'onay'] as const) await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef, kapaliSaatKabul: [41] });
    expect(post.mock.calls.map((x) => (x[1] as { kapaliSaatKabul?: number[] }).kapaliSaatKabul)).toEqual([[41], undefined]);
  });

  it('canlıya alma reddedilirse (dört göz) hiçbir şey yazılmaz; ileti planın onaya da gitmediğini söyler', async () => {
    const post = sunucu({ [CANLI]: new ApiHatasi(422, { kod: 'GECERSIZ', mesaj: 'Kendi gönderdiğiniz planı canlıya alamazsınız.' }) });
    const h = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'canli' }).catch((e: unknown) => e);
    expect(gonderHataIletisi(h)).toBe('Plan canlıya alınamadı, onaya da gönderilmedi: Kendi gönderdiğiniz planı canlıya alamazsınız.');
    expect((h as GonderHatasi).engel).toBeNull();
    expect(yollar(post)).toEqual([CANLI]);
  });

  it('taslak varsa sürümü de gider; kayıt görülen çalışma sürümünden ilerlediyse komut gitmez', async () => {
    const post = sunucu();
    await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: { ...G, taslakSurumu: 12 }, hedef: 'canli' });
    expect(post.mock.calls[0]?.[1]).toEqual({ ad: 'x', calismaSurumu: 8, taslak: { surum: 12 }, planSurumu: 3, not: null, dortSaatGerekcesi: null });
    post.mockClear();
    const h = await gonderHam({ komut: komut(9), ad: 'x', not: null, gorulen: G, hedef: 'canli' }).catch((e: unknown) => e);
    expect((h as GonderHatasi).engel).toBe('eski');
    expect(gonderHataIletisi(h)).toBe(ESKI_LISTE);
    expect(post).not.toHaveBeenCalled();
  });

  describe('başka sayfada yeni emir açılmışken (5277)', () => {
    // Sayfanın gerçek yazıcısı: satır okunurken eklenir, ilk komuttan önceki kayıtla yazılır ve kaydı bir sürüm ilerletir.
    const yazici = () => {
      const yazilan: number[] = [];
      const y = new CalismaYazici({
        calisma: calismaOku({ surum: 2, D: { siparisler: [], tezgahlar: [], urunler: [] }, dataVer: 4, plan: { dataVer: 3 }, iz: [] })!, surum: 8, kim: 'Deneme Planlamaci', sayfa: () => 'Kokpit',
        yaz: (g) => { yazilan.push((g.beklenenSurum ?? 0) + 1); return Promise.resolve({ kayit: { anahtar: g.anahtar, bicim: 'json' as const, deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } }); }, uyar: () => {},
      });
      y.kaynakDegisikliginiYaz({ id: 'dis-4', ne: 'Başka sayfada değişti: Siparişler', ayrinti: '', kim: '', t: 1, isler: ['*'], geri: null });
      return { y, yazilan };
    };

    it('ilk basış gider: kaydı ilerleten sayfanın kendi yazmasıdır, istek yazılan sürümle gider', async () => {
      for (const [hedef, yol] of [['canli', CANLI], ['onay', ONAY]] as const) {
        const post = sunucu();
        const { y, yazilan } = yazici();
        await calismayiGonder({ komut: y, ad: 'x', not: null, gorulen: { ...G, taslakSurumu: 12 }, hedef });
        expect(yazilan).toEqual([9]);
        expect(post.mock.calls.map((x) => [x[0], (x[1] as { calismaSurumu: number }).calismaSurumu])).toEqual([[yol, 9]]);
        vi.restoreAllMocks();
      }
    });

    it('sunucu gerekçe isterse aynı listeyle ikinci basış da gider', async () => {
      const ret: Record<string, ApiHatasi> = { [CANLI]: new ApiHatasi(409, { kod: 'CAKISMA', mesaj: '4 saat', ayrinti: { neden: 'dort-saat', gerekceIle: true } as never }) };
      const post = sunucu(ret);
      const { y, yazilan } = yazici();
      expect((await gonderHam({ komut: y, ad: 'x', not: null, gorulen: G, hedef: 'canli' }).catch((e: unknown) => e) as GonderHatasi).engel).toBe('gerekce');
      delete ret[CANLI];
      await calismayiGonder({ komut: y, ad: 'x', not: null, gorulen: G, hedef: 'canli', dortSaatGerekcesi: 'ORN-acil' });
      expect(yazilan).toEqual([9]);
      expect(post.mock.calls.map((x) => (x[1] as { calismaSurumu: number }).calismaSurumu)).toEqual([9, 9]);
    });

    it('kişinin listede görmediği kendi değişikliği de yazıldıysa istek gitmez', async () => {
      const post = sunucu();
      const { y } = yazici();
      y.degistir('Ağırlık değişti', (t) => { t.w.sure = 5; });
      const h = await gonderHam({ komut: y, ad: 'x', not: null, gorulen: G, hedef: 'canli' }).catch((e: unknown) => e);
      expect((h as GonderHatasi).engel).toBe('eski');
      expect(post).not.toHaveBeenCalled();
    });
  });

  it('sunucu seçim isterse gönderilmiş sayılmaz', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ durum: 'secim', catismalar: [] } as never);
    expect(await gonderHam({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'canli' })).toEqual({ tur: 'secim' });
  });

  it('2311 S1: "canlı değişti" reddi ekrana engel olarak gelir', async () => {
    sunucu({ [CANLI]: new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Canlı plan değişti.', ayrinti: { neden: 'canli-degisti', tabanSurumu: 3, canliSurumu: 4 } }) });
    const h = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'canli' }).catch((e: unknown) => e);
    expect((h as GonderHatasi).engel).toBe('canli-degisti');
  });

  it('2311 S1: eski sürüm döner ve canlı ilerlemişse engel canlının değiştiğidir; canlı aynıysa liste eskimiştir', async () => {
    const eski = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Bu kayıt siz açtıktan sonra değiştirildi.', ayrinti: { neden: 'eski-surum' } });
    sunucu({ [ONAY]: eski });
    const get = vi.spyOn(api, 'get').mockResolvedValue({ planSurumu: 4, sonCanliyaAlma: { zaman: '2026-11-08T09:00:00Z', kisi: 'Deneme B' } } as never);
    const h = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'onay' }).catch((e: unknown) => e);
    expect(get).toHaveBeenCalledWith('/plan/surum');
    expect((h as GonderHatasi).engel).toBe('canli-degisti');
    get.mockResolvedValue({ planSurumu: 3, sonCanliyaAlma: null } as never);
    const d = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'onay' }).catch((e: unknown) => e);
    expect((d as GonderHatasi).engel).toBe('eski');
    expect(gonderHataIletisi(d)).toBe(ESKI_LISTE);
  });

  it('2311 S1: soru metni canlıya alanı söyler; bilinmiyorsa yalnız değiştiğini', () => {
    expect(canliDegistiIletisi({ zaman: '2026-11-08T09:00:00Z', kisi: 'Deneme B' })).toMatch(/^Bu plan hazırlandıktan sonra canlı plan değişti\. Deneme B .+ canlıya aldı\./);
    expect(canliDegistiIletisi(null)).toBe('Bu plan hazırlandıktan sonra canlı plan değişti. Canlıya alırsanız o değişiklikler bu planla değişir; önce canlıya alan kişiyle konuşun.');
  });

  it('990 a: 4 saat kuralına takılırsa hata gerekçe ister; gerekçeyle yeniden yollanınca gövdede gider; onaya göndermede istemez', async () => {
    const dort = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'İş 4 saatten kısa sürede başlayacak.', ayrinti: { neden: 'dort-saat', gerekceIle: true } });
    sunucu({ [CANLI]: dort, [ONAY]: dort });
    const h = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'canli' }).catch((e: unknown) => e);
    expect(h).toBeInstanceOf(GonderHatasi);
    expect((h as GonderHatasi).engel).toBe('gerekce');
    const o = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'onay' }).catch((e: unknown) => e);
    expect((o as GonderHatasi).engel).toBeNull();
    vi.restoreAllMocks();
    const post = sunucu();
    await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef: 'canli', dortSaatGerekcesi: 'Acil sevkiyat' });
    expect(post.mock.calls[0]?.[1]).toMatchObject({ dortSaatGerekcesi: 'Acil sevkiyat' });
  });
});

describe('taslakAdi', () => {
  it('onaya giden planın adı günü ve kişiyi taşır', () => {
    expect(taslakAdi('25.10 Cum ', 'Ayşe')).toBe('Onay 25.10 Cum · Ayşe');
  });
});

describe('Çalışmaya aç ve geri al (507 3 a, 508 2 a)', () => {
  it('önce kaydeder, kayıtlı sürümle taslağı çalışmaya yazar; atlananlar özette', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ calismaSurumu: 9, oncekiSurum: 8, yazilan: 4, kilitli: 1, atlanan: ['E-1|10'] } as never);
    const k = komut(8);
    const r = await calismayaAc({ komut: k, taslakId: 12, taslakSurumu: 3 });
    expect(k.kaydet).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]?.slice(0, 2)).toEqual(['/plan/planlama-calismasi/taslaktan-yaz', { taslakId: 12, taslakSurumu: 3, calismaSurumu: 8 }]);
    expect(acmaOzeti(r)).toBe('4 iş çalışmaya yazıldı, 1 kilit; 1 iş çalışmada karşılığı olmadığı için yazılmadı (E-1|10). Plan yeniden çözülmeli.');
  });

  it('kaydedilemezse yazmaz; sunucu reddederse (eski sürüm) iletisi gösterilir', async () => {
    const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Taslak bu arada değişti.' }));
    await expect(calismayaAc({ komut: komut(null), taslakId: 12, taslakSurumu: 3 })).rejects.toThrow(/çalışma kaydedilemedi/);
    expect(post).not.toHaveBeenCalled();
    const h = await calismayaAc({ komut: komut(8), taslakId: 12, taslakSurumu: 3 }).catch((e: unknown) => e);
    expect(gonderHataIletisi(h)).toBe('Plan çalışmaya açılamadı: Taslak bu arada değişti.');
  });

  it('geri al yazmanın sürümüyle gider; arada başka yazma olduysa ret iletisi', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValueOnce({ calismaSurumu: 10, donulenSurum: 8 } as never)
      .mockRejectedValueOnce(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Çalışma bu arada değişti.' }));
    expect(await calismayiGeriAl(9)).toEqual({ calismaSurumu: 10, donulenSurum: 8 });
    expect(post.mock.calls[0]?.slice(0, 2)).toEqual(['/plan/planlama-calismasi/geri-al', { calismaSurumu: 9 }]);
    expect(gonderHataIletisi(await calismayiGeriAl(9).catch((e: unknown) => e))).toBe('Geri alınamadı: Çalışma bu arada değişti.');
  });

  it('canlıya almada sunucunun uyarıları sonuca taşınır; uyarı yoksa alan hiç gelmez (3414-7 a)', async () => {
    const uyari = 'ORN-1 OP 10 terminalde durdurulmayı bekliyor: canlıda eski yerinde kalır, operatör durdurunca kalan adet yeni yerine geçer.';
    vi.spyOn(api, 'post').mockResolvedValueOnce({ ...TASLAK, uyarilar: [uyari], senaryolar: liste('canliya_alindi', 3) } as never);
    const g = await calismayiGonder({ komut: komut(8), ad: 'Onay 25.10 Cum · Ayşe', not: '', gorulen: G, hedef: 'canli' });
    expect(g.uyarilar).toEqual([uyari]);
    expect(gonderOzeti(g)).toContain(uyari);
    sunucu();
    const u = await calismayiGonder({ komut: komut(8), ad: 'Onay 25.10 Cum · Ayşe', not: '', gorulen: G, hedef: 'canli' });
    expect('uyarilar' in u).toBe(false);
  });

  it('sunucunun yazım uyarısı (terminalde durdurulmayı bekleyen iş) özetin sonunda söylenir', async () => {
    const uyari = 'ORN-1 / OP 10 terminalde durdurulmayı bekliyor: canlıda eski yerinde kalır, operatör durdurunca kalan adet yeni yerine geçer.';
    expect(gonderOzeti({ yazilan: 3, atlanan: 1, yazilamaz: [], uyarilar: [uyari] })).toBe(`3 iş taslağa yazıldı, 1 iş yerinde kaldı (başlamış, kilitli ya da dondurulmuş). ${uyari}`);
    expect(gonderOzeti({ yazilan: 3, atlanan: 0, yazilamaz: [], uyarilar: [] })).toBe('3 iş taslağa yazıldı.');
  });

  it('taslağa geçmeyen ek vardiya gönderme özetinde söylenir', () => {
    expect(gonderOzeti({ yazilan: 2, atlanan: 0, yazilamaz: [], ekMesaiAtlanan: 1 })).toBe('2 iş taslağa yazıldı; 1 ek vardiya sunucuda karşılığı olmadığı için taslağa geçmedi.');
    expect(gonderOzeti({ yazilan: 2, atlanan: 0, yazilamaz: [], ekMesaiAtlanan: 1 }, 'canli')).toBe('2 iş canlıya alındı; 1 ek vardiya sunucuda karşılığı olmadığı için canlıya geçmedi.');
  });
});

// 5518: cevap gelmeyen istek sunucuda uygulanmış olabilir; ekran "alınamadı" demez, okuduğu canlı sürümü söyler.
describe('cevapsız gönderme', () => {
  const dene = async (h: Error, surum: number | null, hedef: 'canli' | 'onay' = 'canli') => {
    vi.spyOn(api, 'post').mockRejectedValue(h);
    const get = vi.spyOn(api, 'get').mockImplementation((() => (surum === null ? Promise.reject(new AgHatasi(new TypeError('Failed to fetch'))) : Promise.resolve({ planSurumu: surum }))) as never);
    const e = await calismayiGonder({ komut: komut(8), ad: 'x', not: null, gorulen: G, hedef }).catch((x: unknown) => x) as GonderHatasi;
    return { e, get };
  };
  const kopan = () => new AgHatasi(new TypeError('Failed to fetch'));

  it('canlı sürüm ilerlediyse alınmış olabileceği, ilerlemediyse yeniden denenebileceği söylenir', async () => {
    const ileri = (await dene(kopan(), 4)).e;
    expect(ileri.engel).toBe('bilinmiyor');
    expect(ileri.message).toContain('canlı plan artık sürüm 4');
    expect(ileri.message).toContain('yeniden basmadan');
    const ayni = (await dene(new ApiHatasi(502, null), 3)).e;
    expect(ayni.engel).toBe('bilinmiyor');
    expect(ayni.message).toContain('Canlı plan hâlâ sürüm 3');
  });

  it('sürüm de okunamazsa bilinmediği söylenir; onaya göndermede canlı sürüm okunmaz', async () => {
    expect((await dene(kopan(), null)).e.message).toContain('alınıp alınmadığı bilinmiyor');
    vi.restoreAllMocks();
    const { e, get } = await dene(kopan(), 4, 'onay');
    expect(e.engel).toBe('bilinmiyor');
    expect(e.message).toContain('onaya gidip gitmediği bilinmiyor');
    expect(get.mock.calls.filter((x) => x[0] === '/plan/surum')).toHaveLength(0);
  });

  it('sunucunun açık reddi bilinen sonuçtur', async () => {
    const { e } = await dene(new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' }), 3);
    expect(e.engel).toBeNull();
    expect(e.message).toContain('yetkiniz yok');
  });
});

// 3270-1: "plan değişti" yalnız sürüm eskiyince; sunucunun öteki 409 engeli kendi iletisiyle görünür.
describe('senaryo komutunun hata iletisi', () => {
  it('eski sürümde yeniden dene der, başka 409 ve öteki hatalarda sunucunun iletisini verir', () => {
    expect(senaryoHataIletisi(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'x', ayrinti: { neden: 'eski-surum' } }), 'yedek')).toBe(SURUM_ESKIDI);
    expect(senaryoHataIletisi(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Başlamış ya da bitmiş iş emri taşınamaz.' }), 'yedek')).toContain('Başlamış ya da bitmiş iş emri taşınamaz.');
    expect(senaryoHataIletisi(new Error('ağ'), 'yedek')).not.toBe(SURUM_ESKIDI);
  });
});
