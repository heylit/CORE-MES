import { beforeEach, describe, expect, it } from 'vitest';
import type { DegerlendirmeCevabi, TaslakCevabi, TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { AgHatasi, ApiHatasi } from '../../../../ortak/veri/api.ts';
import { OK_BEKLEME_MS, SONUC_BILINMIYOR, YazmaSirasi, type Hareket, type SiraDurumu, type SiraUcu } from './yazma-sirasi.ts';

// Sunucunun sahtesi: taslağın satırlarını ve sürümünü tutar; hesap testin elindedir (bitir), isteklerin sırası `olay`da kalır.
type Satir = { kalkti?: true; komut: { tur: string } & Record<string, unknown> };
const tasi = (isId: string, S: number): Hareket => ({ komut: { tur: 'tasi', isId, tezgah: 'M1', baslangic: S }, ad: isId });
const hata = (durum: number, mesaj: string): ApiHatasi => new ApiHatasi(durum, { kod: 'CAKISMA', mesaj } as never);
const tik = async (): Promise<void> => { for (let i = 0; i < 300; i++) await Promise.resolve(); };

// A işinin emri: tek adımının anahtarı 10, operasyonu op (5557).
const calismaOf = (op: string) => ({ D: { siparisler: [{ id: 'A', urun: 'U' }], urunler: [{ id: 'U', rota: [{ k: '10', opKimlik: op }] }] } });

function kur() {
  const olay: string[] = [], iletiler: string[] = [], saatler: { t: number; f: () => void }[] = [], hesaplar: { surum: number; bitir: (h?: Error) => void }[] = [];
  const s = { op: 'ilk', ortakOp: 'ilk', rotalar: [] as unknown[], satirlar: [] as Satir[], surum: 0, simdi: 0, red: new Map<string, Error>(), kayipCevap: false, okunamaz: false, hesapHatalari: [] as Error[], dizHatasi: null as Error | null, d: null as SiraDurumu | null, enCokHesap: 0, suren: 0 };
  const cevap = (): TaslakCevabi => ({ calisma: calismaOf(s.op), taslak: s.satirlar.length === 0 ? null : { surum: s.surum, satirlar: s.satirlar.map((x) => ({ ...x, ne: '', hata: null })) } }) as unknown as TaslakCevabi;
  const bekleyen = (): string[] => { const i = s.satirlar.findLastIndex((x) => x.komut.tur === 'diz'); return s.satirlar.slice(i + 1).map((x) => String(x.komut['isId'])); };
  const denetle = (surum: number | null): void => { if (s.satirlar.length > 0 && surum !== s.surum) throw hata(409, 'Taslak başka yerde değişti.'); };
  const u: SiraUcu = {
    oku: () => { olay.push('oku'); return s.okunamaz ? Promise.reject(new AgHatasi(null)) : Promise.resolve(cevap()); },
    komut: async (k, surum, rota) => {
      s.rotalar.push(rota?.['A']?.['10']);
      await Promise.resolve();
      const id = String((k as { isId?: string }).isId);
      olay.push(`komut ${id} ${String((k as { baslangic?: number }).baslangic)}`);
      const red = s.red.get(id);
      if (red) throw red;
      denetle(surum);
      s.satirlar.push({ komut: { ...k, sunucununEki: 1 } }); s.surum++;
      if (s.kayipCevap) { s.kayipCevap = false; throw new AgHatasi(null); }
      return cevap();
    },
    geriAl: async (surum) => { await Promise.resolve(); denetle(surum); olay.push(`geri ${s.satirlar.at(-1)!.komut.tur}`); s.satirlar.pop(); s.surum++; return cevap(); },
    hesapla: (isler, surum) => {
      const h = s.hesapHatalari.shift();
      if (h) { olay.push('hesap red'); return Promise.reject(h); }
      if (surum !== s.surum) return Promise.reject(hata(409, 'eski'));
      olay.push(`hesap ${isler.join('+')}`); s.suren++; s.enCokHesap = Math.max(s.enCokHesap, s.suren);
      return new Promise((coz, reddet) => {
        hesaplar.push({ surum, bitir: (e) => { s.suren--; if (e) reddet(e); else coz({ is: String(surum), cevap: { sonuc: { tur: 'plan-uygula', plan: {} } } as unknown as DegerlendirmeCevabi }); } });
      });
    },
    diz: async (is, surum) => {
      await Promise.resolve();
      if (s.dizHatasi) { const e = s.dizHatasi; s.dizHatasi = null; throw e; }
      if (is !== String(surum) || surum !== s.surum) throw hata(409, 'Taslak dizme sürerken değişti; yeniden dizin.');
      olay.push('diz'); s.satirlar.push({ komut: { tur: 'diz' } }); s.surum++;
      return cevap();
    },
    bekleyen: () => bekleyen(),
    ortak: () => calismaOf(s.ortakOp) as never,
  };
  const sira = new YazmaSirasi(u, { simdi: () => s.simdi, sonra: (ms, f) => { const x = { t: s.simdi + ms, f }; saatler.push(x); return () => { const i = saatler.indexOf(x); if (i >= 0) saatler.splice(i, 1); }; } }, (i) => { iletiler.push(i); }, (d) => { s.d = d; });
  const ilerle = async (ms: number): Promise<void> => {
    const son = s.simdi + ms;
    for (;;) {
      const x = [...saatler].sort((a, b) => a.t - b.t)[0];
      if (x === undefined || x.t > son) break;
      s.simdi = x.t; saatler.splice(saatler.indexOf(x), 1); x.f(); await tik();
    }
    s.simdi = son; await tik();
  };
  const git = (h: Hareket): Promise<boolean> => sira.yaz(h.komut, true, null, h);
  const isler = (): string[] => s.satirlar.map((x) => (x.komut.tur === 'diz' ? 'diz' : String(x.komut['isId'])));
  const hesapBitir = async (e?: Error): Promise<void> => { hesaplar.shift()!.bitir(e); await tik(); };
  return { s, sira, olay, iletiler, ilerle, git, isler, hesaplar, hesapBitir, d: () => s.d! };
}

describe('YazmaSirasi (5518 hemen taşıma)', () => {
  let k: ReturnType<typeof kur>;
  beforeEach(() => { k = kur(); });

  // 5557: komut, verildiği anda ekranda görülen rotayla gider; sonradan okunan rota eski anahtarın yanına yazılmaz.
  describe('görülen rota (5557)', () => {
    const X = tasi('A.10', 5), Y = tasi('A.10', 7);
    it('taslak yokken ekrandaki ortak çalışmanınkidir, taslağın okumasınınki değil', async () => {
      k.s.op = 'yeni';
      await k.sira.yenile();
      void k.git(X); await tik();
      expect(k.s.rotalar).toEqual(['ilk']);
    });
    it('sırada beklerken rota değişirse eskisi gider; değişiklikten sonra verilen yenisini taşır', async () => {
      void k.git(X); await tik();
      void k.git(Y); k.s.op = 'yeni'; void k.git(Y); await tik();
      void k.git(X); await tik();
      expect(k.s.rotalar).toEqual(['ilk', 'ilk', 'ilk', 'yeni']);
    });
    it('okla bekletilen, gönderilmeden geri alınan ve taslaktan geri alınıp yeniden yapılan taşıma verildiği andakini taşır', async () => {
      void k.git(tasi('B', 1)); await tik();
      k.sira.beklet('a', [X]);
      k.s.op = 'yeni'; void k.sira.yenile(); await tik();
      await k.ilerle(OK_BEKLEME_MS);
      expect(k.s.rotalar).toEqual([undefined, 'ilk']);
      k.s.op = 'ilk'; void k.sira.yenile(); await tik();
      void k.sira.geriAl(); await tik();
      k.s.op = 'yeni'; void k.sira.yenile(); await tik();
      void k.sira.ileriAl(); await tik();
      expect(k.s.rotalar.at(-1)).toBe('ilk');
      k.s.op = 'ilk'; void k.sira.yenile(); await tik();
      k.sira.beklet('a', [Y]); void k.sira.geriAl();
      k.s.op = 'yeni'; void k.sira.yenile(); await tik();
      void k.sira.ileriAl(); await tik();
      expect(k.s.rotalar.at(-1)).toBe('ilk');
      expect(k.s.rotalar).toHaveLength(4);
    });
    it('sayfa yenilenmeden rota değişirse geri alınan taşıma İleri ile de verildiği andaki rotayı taşır', async () => {
      void k.git(tasi('B', 1)); await tik();
      void k.git(X); await tik();
      k.s.op = 'yeni';
      void k.sira.geriAl(); await tik();
      void k.sira.ileriAl(); await tik();
      expect(k.s.rotalar).toEqual([undefined, 'ilk', 'ilk']);
    });
    it('sırada beklerken geri alınan taşıma İleri ile verildiği andaki rotayı taşır', async () => {
      void k.git(tasi('B', 1)); void k.git(X); void k.sira.geriAl(); await tik();
      expect(k.isler()).toEqual(['B']);
      k.s.op = 'yeni'; void k.sira.yenile(); await tik();
      void k.sira.ileriAl(); await tik();
      expect(k.s.rotalar).toEqual([undefined, 'ilk']);
    });
    it('operasyonu rotadan çıkan satır geri alınınca İleri ile yazılamaz; çevrilen satır yeni anahtarıyla yazılır', async () => {
      void k.git(tasi('B', 1)); await tik();
      void k.git(X); await tik();
      k.s.op = 'yeni'; k.s.satirlar[1] = { komut: { ...k.s.satirlar[1]!.komut }, kalkti: true };
      void k.sira.yenile(); await tik();
      void k.sira.geriAl(); await tik();
      expect(k.isler()).toEqual(['B']);
      expect(k.d().ileriAdim).toBe(0);
      void k.sira.ileriAl(); await tik();
      expect(k.s.rotalar).toHaveLength(2);
      void k.git(X); await tik();
      k.s.satirlar[1] = { komut: { ...k.s.satirlar[1]!.komut, isId: 'A.20' } };
      void k.sira.yenile(); await tik();
      void k.sira.geriAl(); await tik();
      expect(k.d().ileriAdim).toBe(1);
      void k.sira.ileriAl(); await tik();
      expect([k.isler().at(-1), k.s.rotalar.at(-1)]).toEqual(['A.20', 'yeni']);
    });
  });

  it('tek taşıma: komut hemen yazılır, iş saati gelene kadar bekleyen sayılır, hesap bitince sonuç gelir', async () => {
    const p = k.git(tasi('A', 5));
    expect(k.d().hareketler.map((x) => x.ad)).toEqual(['A']);
    expect(k.d().gonderilmemis).toBe(1);
    await tik();
    expect(k.isler()).toEqual(['A']);
    expect(k.d()).toMatchObject({ gonderilmemis: 0, yaziliyor: false, hesapBasi: 0, son: null });
    expect(k.d().hareketler).toHaveLength(1);
    await k.hesapBitir();
    expect(await p).toBe(true);
    expect(k.isler()).toEqual(['A', 'diz']);
    expect(k.d()).toMatchObject({ hareketler: [], hesapBasi: null, son: { tur: 'tamam' } });
  });

  it('hesap sürerken gelen taşımalar hemen yazılır; süren hesap atılır, hepsi bir kez hesaplanır, kişi ileti görmez (Kabul 22)', async () => {
    void k.git(tasi('A', 5)); await tik();
    void k.git(tasi('B', 6)); void k.git(tasi('C', 7)); await tik();
    expect(k.isler()).toEqual(['A', 'B', 'C']);
    expect(k.hesaplar).toHaveLength(1);
    await k.hesapBitir();
    expect(k.olay.filter((x) => x === 'diz')).toHaveLength(0);
    await k.hesapBitir();
    expect(k.isler()).toEqual(['A', 'B', 'C', 'diz']);
    expect(k.olay.filter((x) => x.startsWith('hesap'))).toEqual(['hesap A', 'hesap A+B+C']);
    expect(k.s.enCokHesap).toBe(1);
    expect(k.iletiler).toEqual([]);
    expect(k.d().son).toMatchObject({ tur: 'tamam', hareketler: [{ ad: 'A' }, { ad: 'B' }, { ad: 'C' }] });
  });

  it('dizme yazılırken gelen taşıma kaybolmaz: dizme yazılır, taşıma ardından yazılıp hesaplanır', async () => {
    void k.git(tasi('A', 5)); await tik();
    k.hesaplar.shift()!.bitir(); await Promise.resolve(); await Promise.resolve();
    void k.git(tasi('B', 6)); await tik();
    expect(k.isler()).toEqual(['A', 'diz', 'B']);
    expect(k.d().hareketler.map((x) => x.ad)).toEqual(['B']);
    await k.hesapBitir();
    expect(k.d().son).toMatchObject({ tur: 'tamam', hareketler: [{ ad: 'A' }, { ad: 'B' }] });
  });

  it('ortadaki red: birinci kalır ve dizilir, ikinci ile üçüncü düşer, nedeni hesap bitince de durur (Kabul 5, 16)', async () => {
    k.s.red.set('B', hata(422, 'Makine bu işe uygun değil.'));
    const p = [k.git(tasi('A', 5)), k.git(tasi('B', 6)), k.git(tasi('C', 7))]; await tik();
    expect(k.isler()).toEqual(['A']);
    expect(k.d().hareketler.map((x) => x.ad)).toEqual(['A']);
    expect(k.d().son).toMatchObject({ tur: 'red', ad: 'B', tasima: true, neden: 'Makine bu işe uygun değil.', dusen: 1 });
    await k.hesapBitir();
    expect(await Promise.all(p)).toEqual([true, false, false]);
    expect(k.isler()).toEqual(['A', 'diz']);
    expect(k.d().son).toMatchObject({ tur: 'red', ad: 'B' });
    expect(k.iletiler).toEqual([]);
  });

  it('yazılıp cevabı kaybolan komut yazılmış sayılır, iki kez gönderilmez (Kabul 21)', async () => {
    k.s.kayipCevap = true;
    void k.git(tasi('A', 5)); await tik(); await k.hesapBitir();
    expect(k.olay.filter((x) => x.startsWith('komut'))).toHaveLength(1);
    expect(k.isler()).toEqual(['A', 'diz']);
    expect(k.d().son).toMatchObject({ tur: 'tamam' });
  });

  it('taslakta aynı komut zaten varken reddedilen ikinci gönderim yazılmış sayılmaz', async () => {
    void k.git(tasi('A', 5)); await tik(); await k.hesapBitir();
    await k.sira.geriAl(); await tik();
    k.s.satirlar.push({ komut: { ...(tasi('A', 5).komut as Record<string, unknown>), tur: 'tasi' } }); k.s.surum++;
    await k.sira.yenile();
    k.s.red.set('A', hata(422, 'olmaz'));
    void k.git(tasi('A', 5)); await tik();
    expect(k.d().son).toMatchObject({ tur: 'red', neden: 'olmaz' });
  });

  it('taslak da okunamazsa sonuç bilinmiyor denir, sıra durur; okununca açılır', async () => {
    k.s.kayipCevap = true; k.s.okunamaz = true;
    void k.git(tasi('A', 5)); void k.git(tasi('B', 6)); await tik();
    expect(k.d().son).toMatchObject({ tur: 'bilinmiyor' });
    expect(k.d().hareketler).toEqual([]);
    expect(await k.git(tasi('C', 7))).toBe(false);
    expect(k.iletiler).toEqual([SONUC_BILINMIYOR]);
    expect(k.olay.filter((x) => x.startsWith('komut'))).toHaveLength(1);
    k.s.okunamaz = false; await k.sira.yenile();
    expect(k.d().son).toBeNull();
    void k.git(tasi('C', 7)); await tik();
    expect(k.isler()).toEqual(['A', 'C']);
  });

  it('hesap düşünce taşıma taslakta ve yeni yerinde kalır; Yeniden hesapla bitirir (Kabul 18)', async () => {
    const p = k.git(tasi('A', 5)); await tik(); await k.hesapBitir(hata(503, 'Hesap süresi doldu.'));
    expect(await p).toBe(true);
    expect(k.isler()).toEqual(['A']);
    expect(k.d()).toMatchObject({ hesapHatasi: 'Hesap süresi doldu.', hesapBasi: null });
    expect(k.d().hareketler).toHaveLength(1);
    const y = k.sira.diz(); await tik();
    expect(k.d().hesapHatasi).toBeNull();
    await k.hesapBitir();
    expect(await y).toBe(true);
    expect(k.d()).toMatchObject({ hesapHatasi: null, hareketler: [], son: { tur: 'tamam' } });
  });

  it('dizmenin cevabı kaybolup dizme yazılmışsa yeniden hesaplanmaz', async () => {
    void k.git(tasi('A', 5)); await tik(); await k.hesapBitir();
    const once = k.olay.filter((x) => x.startsWith('hesap')).length, y = k.sira.diz(['*']); await tik();
    k.s.dizHatasi = new AgHatasi(null); k.s.satirlar.push({ komut: { tur: 'diz' } }); k.s.surum++;
    await k.hesapBitir();
    expect(await y).toBe(true);
    expect(k.olay.filter((x) => x.startsWith('hesap'))).toHaveLength(once + 1); expect(k.hesaplar).toHaveLength(0);
  });

  it('yazma sürerken dışarıdan istenen okuma yazmanın cevabını ezmez', async () => {
    const oku = k.sira.yenile();
    const p = k.git(tasi('A', 5));
    await oku; await tik(); await k.hesapBitir(); await p;
    expect(k.d().cevap?.taslak?.satirlar).toHaveLength(2);
    let coz: (() => void) | null = null;
    const eski = k.d().cevap!, u = (k.sira as unknown as { u: SiraUcu }).u;
    u.oku = () => new Promise((t) => { coz = () => { t(eski); }; });
    const gec = k.sira.yenile();
    void k.git(tasi('B', 6)); await Promise.resolve();
    coz!(); await gec; await tik();
    expect(k.d().cevap?.taslak?.satirlar.map((x) => (x.komut as { isId?: string }).isId)).toContain('B');
  });

  it('Geri al ve İleri, cevabı gelene kadar sayılır', async () => {
    void k.git(tasi('A', 5)); await tik(); await k.hesapBitir();
    void k.sira.geriAl();
    expect(k.d()).toMatchObject({ geriAliniyor: 1, ileriAliniyor: 0 });
    await tik(); expect(k.d().geriAliniyor).toBe(0);
    void k.sira.ileriAl();
    expect(k.d()).toMatchObject({ geriAliniyor: 0, ileriAliniyor: 1 });
    await tik(); expect(k.d().ileriAliniyor).toBe(0);
  });

  it('dizme isteyen, hesap düşünce başarısız cevabı alır', async () => {
    void k.git(tasi('A', 5)); await tik(); await k.hesapBitir(hata(503, 'x'));
    const y = k.sira.diz(); await tik(); await k.hesapBitir(hata(503, 'x'));
    expect(await y).toBe(false);
  });

  it('dizmenin cevabı kaybolunca taslak okunur; yazılmışsa bitmiş, yazılmamışsa hesaplanamadı', async () => {
    void k.git(tasi('A', 5)); await tik();
    k.s.dizHatasi = new AgHatasi(null); await k.hesapBitir();
    expect(k.d().hesapHatasi).not.toBeNull();
    void k.sira.diz(); await tik();
    k.s.dizHatasi = new AgHatasi(null); k.s.satirlar.push({ komut: { tur: 'diz' } }); k.s.surum++;
    await k.hesapBitir();
    expect(k.d()).toMatchObject({ hesapHatasi: null, son: { tur: 'tamam' } });
  });

  it('başka sekmenin hesabı sürerken beklenir ve yeniden denenir; 30 saniyede bırakılır', async () => {
    k.s.hesapHatalari = [hata(429, 'Önceki planlama değerlendirmeniz sürüyor'), hata(429, 'Önceki planlama değerlendirmeniz sürüyor')];
    void k.git(tasi('A', 5)); await tik(); await k.ilerle(2000); await k.hesapBitir();
    expect(k.d()).toMatchObject({ hesapHatasi: null, son: { tur: 'tamam' } });
    k.s.hesapHatalari = Array.from({ length: 60 }, () => hata(429, 'Önceki planlama değerlendirmeniz sürüyor'));
    void k.git(tasi('B', 5)); await tik(); await k.ilerle(29_000);
    expect(k.d().hesapHatasi).toBeNull();
    await k.ilerle(3000);
    expect(k.d().hesapHatasi).toBe('Önceki planlama değerlendirmeniz sürüyor');
  });

  it('hesap başlarken taslak ikinci sekmede değişmişse son hâl okunup hesaplanır', async () => {
    k.s.hesapHatalari = [hata(409, 'eski')];
    void k.git(tasi('A', 5));
    await Promise.resolve(); await Promise.resolve();
    k.s.satirlar.push({ komut: { tur: 'tasi', isId: 'Z' } }); k.s.surum++;
    await tik(); await tik();
    expect(k.olay.at(-1)).toBe('hesap A+Z');
  });

  describe('Geri al ve İleri', () => {
    it('sırada bekleyen taşıma varsa o düşer, sunucuya gitmez; İleri geri getirir (Kabul 20)', async () => {
      void k.git(tasi('A', 5)); const b = k.git(tasi('B', 6)); void k.sira.geriAl(); await tik();
      expect(await b).toBe(false);
      expect(k.isler()).toEqual(['A']);
      expect(k.d().ileriAdim).toBe(1);
      void k.sira.ileriAl(); await tik();
      expect(k.isler()).toEqual(['A', 'B']);
      expect(k.d().ileriAdim).toBe(0);
    });
    it('hesap sürerken üç hızlı Geri al üç değişikliği alır, sonra İleri üçünü sırasıyla yazar', async () => {
      for (const x of ['A', 'B', 'C']) void k.git(tasi(x, 5));
      await tik();
      void k.sira.geriAl(); void k.sira.geriAl(); void k.sira.geriAl(); await tik();
      expect(k.isler()).toEqual([]);
      expect(k.d()).toMatchObject({ ileriAdim: 3, hareketler: [] });
      void k.sira.ileriAl(); void k.sira.ileriAl(); void k.sira.ileriAl(); await tik();
      expect(k.isler()).toEqual(['A', 'B', 'C']);
      expect(k.d().ileriAdim).toBe(0);
    });
    it('yeni taşıma ileri listesini boşaltır; önce yazılmakta olan taşıma sonradan düşürüleni silmez', async () => {
      void k.git(tasi('A', 5)); await tik(); void k.sira.geriAl(); await tik();
      expect(k.d().ileriAdim).toBe(1);
      void k.git(tasi('B', 5)); await tik();
      expect(k.d().ileriAdim).toBe(0);
    });
    it('dizilmiş taşımanın Geri al\'ı dizmeyi de alır; kalanı dizilmemişse yeniden hesaplanır', async () => {
      void k.git(tasi('A', 5)); void k.git(tasi('B', 6)); await tik(); await k.hesapBitir();
      void k.sira.geriAl(); await tik();
      expect(k.isler()).toEqual(['A']);
      expect(k.d().hesapBasi).not.toBeNull();
      await k.hesapBitir();
      expect(k.isler()).toEqual(['A', 'diz']);
    });
  });

  describe('okla taşıma', () => {
    it('dört kısa basış son yerle tek komut olur; beklerken sıra dolu sayılır (Kabul 23)', async () => {
      for (const S of [1, 2, 3, 4]) { k.sira.beklet('A', [tasi('A', S)]); await k.ilerle(300); }
      expect(k.olay).toEqual([]);
      expect(k.d()).toMatchObject({ gonderilmemis: 1, bekletilen: [{ ad: 'A' }] });
      await k.ilerle(OK_BEKLEME_MS);
      expect(k.olay[0]).toBe('komut A 4');
      expect(k.isler()).toEqual(['A']);
    });
    it('tuş basılı tutulurken gönderilmez, bırakılınca gider', async () => {
      let basili = true;
      k.sira.beklet('A', [tasi('A', 1)], () => basili); await k.ilerle(3 * OK_BEKLEME_MS);
      expect(k.olay).toEqual([]);
      basili = false; await k.ilerle(OK_BEKLEME_MS);
      expect(k.isler()).toEqual(['A']);
    });
    it('başka işe geçince ve başka komut yazılınca bekleyen önce gider; Geri al onu düşürür', async () => {
      k.sira.beklet('A', [tasi('A', 1)]); k.sira.beklet('B', [tasi('B', 2)]); await tik();
      expect(k.isler()).toEqual(['A']);
      void k.git(tasi('C', 3)); await tik();
      expect(k.isler()).toEqual(['A', 'B', 'C']);
      k.sira.beklet('D', [tasi('D', 4)]); void k.sira.geriAl(); await k.ilerle(2 * OK_BEKLEME_MS);
      expect(k.isler()).toEqual(['A', 'B', 'C']);
      expect(k.d()).toMatchObject({ bekletilen: [], ileriAdim: 1 });
    });
    it('iş ilk yerine dönünce hiçbir şey yazılmaz', async () => {
      k.sira.beklet('A', [tasi('A', 1)]); k.sira.beklet('A', []); await k.ilerle(2 * OK_BEKLEME_MS);
      expect(k.olay).toEqual([]);
      expect(k.d().gonderilmemis).toBe(0);
    });
    it('sayfa kapanınca bekleyen hemen gönderilir, yeni hesap başlamaz', async () => {
      k.sira.beklet('A', [tasi('A', 1)]); k.sira.kapat(); await tik();
      expect(k.isler()).toEqual(['A']);
      expect(k.hesaplar).toHaveLength(0);
    });
  });

  it('hesap süresi ilk bekleyişten sayılır, ikinci taşıma baştan başlatmaz (Kabul 27)', async () => {
    void k.git(tasi('A', 5)); await tik(); await k.ilerle(4000);
    void k.git(tasi('B', 5)); await tik(); await k.hesapBitir(); await tik();
    expect(k.d().hesapBasi).toBe(0);
  });

  it('taşıma olmayan komutun reddi bildirilir, ardındaki geri alma başka değişikliği almaz', async () => {
    void k.git(tasi('A', 5)); await tik(); await k.hesapBitir();
    k.s.red.set('undefined', hata(422, 'Ayar yazılamaz.'));
    const p = k.sira.yaz({ tur: 'yon', emirId: 'E', yon: 'geri' } as TaslakKomutu);
    await Promise.resolve(); void k.sira.geriAl(); await tik();
    expect(await p).toBe(false);
    expect(k.iletiler).toEqual(['Değişiklik yazılamadı: Ayar yazılamaz.']);
    expect(k.isler()).toEqual(['A', 'diz']);
  });

  it('karışık yazmalarda rastgele: yazılan her taşıma bir kez yazılır, sonunda dizilidir, aynı anda tek hesap koşar', async () => {
    for (let tohum = 1; tohum <= 400; tohum++) {
      const x = kur(); let r = tohum * 7919;
      const zar = (n: number): number => { r = (r * 48271) % 2147483647; return r % n; };
      const beklenen: string[] = [], ileri: string[] = [];
      for (let i = 0; i < 14; i++) {
        const z = zar(10);
        if (z < 5) { const id = `T${String(i)}`; void x.git(tasi(id, i)); beklenen.push(id); ileri.length = 0; }
        else if (z < 7) { if (beklenen.length > 0) ileri.push(beklenen.pop()!); void x.sira.geriAl(); }
        else if (z < 8) { const y = ileri.pop(); if (y !== undefined) beklenen.push(y); void x.sira.ileriAl(); }
        else if (z < 9) await tik();
        else if (x.hesaplar.length > 0) await x.hesapBitir();
      }
      await tik();
      for (let n = 0; n < 40 && x.hesaplar.length > 0; n++) await x.hesapBitir();
      expect([tohum, x.isler().filter((y) => y !== 'diz')]).toEqual([tohum, beklenen]);
      expect([tohum, x.iletiler, x.s.enCokHesap <= 1, x.d()?.hesapBasi ?? null, x.d()?.hareketler ?? []]).toEqual([tohum, [], true, null, []]);
      if (beklenen.length > 0) expect([tohum, x.isler().at(-1)]).toEqual([tohum, 'diz']);
    }
  });
});
