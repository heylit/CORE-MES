import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import type {
  IkAlani, IkAyarCevabi, IkBen, IkGecmis, IkIzinGunuCevabi, IkIzinOnayi, IkKayit, IkKisiVardiyasiCevabi, IkOzetiCevabi, IkPuantajCevabi,
  IkPuantajGunuGirdisi, IkPuantajYazCevabi, IkTopluCevabi, IkTuru, IkVeriCevabi, IkYazCevabi,
} from '#paylasilan/sozlesme/ik.ts';
import { useBildirim } from '../../../ortak/arayuz/index.ts';
import { useAcilisKaydi, useAcilisParcasi, type AcilisKaydi } from '../../../ortak/veri/acilis-kaydi.ts';
import { ApiHatasi, api, eskiSurumHatasiMi, hataIletisi } from '../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yenidenDenenebilirMi, yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import type { IkAyarlar, Kayit, KayitTurleri } from './tipler.ts';
import { yazmaYetkisiKur, type YazmaYetkisi } from './yetki.ts';

export type Istemci = Pick<typeof api, 'get' | 'post'>;

// Sözleşmedeki alan -> tür eşlemesinin tersi (istemci zod'lu sözleşmeyi değer olarak almaz).
export const TUR_ALANI = {
  emp: 'personel', dept: 'departmanlar', title: 'pozisyon-tanimlari', leave: 'izinler', att: 'devam', perf: 'performans', train: 'egitimler',
  job: 'pozisyonlar', cand: 'adaylar', intv: 'gorusmeler',
} as const satisfies Record<Exclude<IkTuru, 'pay'>, IkAlani>;
type YazilanTur = keyof typeof TUR_ALANI;

const PAKET = 100;
const ILETISIM = ['telefon', 'eposta', 'adres', 'acilKisi', 'acilYakinlik', 'acilTelefon'] as const;
export const ESKI_SURUM_ILETISI = 'Kayıt siz açtıktan sonra değişmiş; güncel hali yüklendi. Açık pencere varsa yenileyin ya da kapatıp açın, sonra yeniden deneyin.';

export const PUANTAJ_ONEKI = ['ik', 'yeni', 'puantaj'] as const;
export const ikAnahtarlari = {
  veri: ['ik', 'yeni', 'veri'] as const,
  puantaj: (ay: string, personel: string | null) => ['ik', 'yeni', 'puantaj', ay, personel] as const,
  izinGunu: (personel: string, baslangic: string, bitis: string) => ['ik', 'yeni', 'izin-gunu', personel, baslangic, bitis] as const,
  kisiVardiyasi: (personel: string) => ['ik', 'yeni', 'kisi-vardiyasi', personel] as const,
  ozet: ['ik', 'yeni', 'ozet'] as const,
};

/* ---------------- depo: GET /ik/veri'nin bellekteki hali ---------------- */

export interface IkDeposu {
  ben: IkBen;
  kayitlar: ReadonlyMap<string, Kayit>;
  // Okunan sürüm; yazma bu sürümle gider (sürüm denetimi sunucuda).
  surumler: ReadonlyMap<string, number>;
  // Kaydı açan ve son düzenleyen (IK-96); yalnız İK'ya gelir. Gövdede durmaz ki yazmayla geri gitmesin.
  izler: ReadonlyMap<string, KayitIzi>;
  // İznin yürürlükteki onayları, yeniden eskiye; izler gibi yalnız İK'ya gelir.
  izinOnaylayanlari: ReadonlyMap<string, readonly KayitOnayi[]>;
  ayarlar: IkAyarlar;
  ayarSurumu: number | null;
  // Değişiklik geçmişi, yeniden eskiye (son 1000 satır ve bu oturumda yazılanlar).
  gecmis: readonly IkGecmis[];
  // İzin talebinin üç onayı, izin kimliğine göre; hiç onay satırı olmayan sonuçlanmış izinde yoktur.
  izinOnaylari: ReadonlyMap<string, IkIzinOnayi>;
  tur: <T extends IkTuru>(tur: T) => readonly KayitTurleri[T][];
  al: (id: string | null | undefined) => Kayit | null;
  // Bu okuma başlarken kaç cevapsız yazma olmuştu (bak: okunmamisYazma).
  okumaIzi: number;
}

function depoBagla(
  ben: IkBen, kayitlar: Map<string, Kayit>, surumler: Map<string, number>, izler: Map<string, KayitIzi>, izinOnaylayanlari: Map<string, readonly KayitOnayi[]>, ayarlar: IkAyarlar, ayarSurumu: number | null, gecmis: readonly IkGecmis[],
  izinOnaylari: ReadonlyMap<string, IkIzinOnayi>, okumaIzi: number,
): IkDeposu {
  const turlere = new Map<IkTuru, Kayit[]>();
  for (const k of kayitlar.values()) turlere.set(k.kind, [...(turlere.get(k.kind) ?? []), k]);
  return {
    ben, kayitlar, surumler, izler, izinOnaylayanlari, ayarlar, ayarSurumu, gecmis, izinOnaylari, okumaIzi,
    tur: <T extends IkTuru>(tur: T) => (turlere.get(tur) ?? []) as unknown as readonly KayitTurleri[T][],
    al: (id) => (id ? kayitlar.get(id) ?? null : null),
  };
}

// Kaydın okunduğu sürüm kaydın üstünde taşınır: form açık dururken depo yenilense de `{ ...kayit, alan }` okuduğu sürümle yazılır.
// Anahtar semboldür: yayma ile kopyalanır, JSON gövdesine ve alan listelerine girmez.
const OKUNAN_SURUM: unique symbol = Symbol('okunan-surum');
export const okunanSurum = (k: Kayit): number | null => (k as Kayit & { [OKUNAN_SURUM]?: number })[OKUNAN_SURUM] ?? null;
const surumuyle = <K extends Kayit>(k: K, surum: number): K => ({ ...k, [OKUNAN_SURUM]: surum });

// Yeni kaydın yazma sürümü depodan alınmaz: arada depoya giren hali kullanıcı görmemiştir, üstüne yazılmasın.
const VERILEN_SURUM = Symbol('verilenSurum');
type VerilenSurumlu = Kayit & { [VERILEN_SURUM]: number | null };
const verilenSurumlu = (k: Kayit): k is VerilenSurumlu => VERILEN_SURUM in k;

const govdesi = (k: IkKayit): Kayit => surumuyle({ ...k.govde, id: k.kimlik, kind: k.tur }, k.surum);

const izKoy = (izler: Map<string, KayitIzi>, onaylayanlar: Map<string, readonly KayitOnayi[]>, k: IkKayit): void => {
  if (k.iz) izler.set(k.kimlik, k.iz);
  if (k.onaylar) onaylayanlar.set(k.kimlik, k.onaylar);
};

export function depoKur(v: IkVeriCevabi, okumaIzi = 0): IkDeposu {
  const kayitlar = new Map<string, Kayit>();
  const surumler = new Map<string, number>();
  const izler = new Map<string, KayitIzi>();
  const onaylayanlar = new Map<string, readonly KayitOnayi[]>();
  for (const k of v.kayitlar) { kayitlar.set(k.kimlik, govdesi(k)); surumler.set(k.kimlik, k.surum); izKoy(izler, onaylayanlar, k); }
  return depoBagla(v.ben, kayitlar, surumler, izler, onaylayanlar, (v.ayarlar.govde ?? {}) as IkAyarlar, v.ayarlar.surum, v.gecmis, new Map(v.izinOnaylari.map((o) => [o.izin, o])), okumaIzi);
}

export interface DepoYamasi {
  kayitlar?: readonly IkKayit[];
  silinen?: readonly { kimlik: string; surum: number }[];
  ayarlar?: { govde: IkAyarlar; surum: number };
  gecmis?: readonly IkGecmis[];
  izinOnaylari?: readonly IkIzinOnayi[] | undefined;
}

// Yazma cevabı depoya işlenir; depo değişmez nesnedir, yeni hali döner.
export function depoyaYaz(d: IkDeposu, y: DepoYamasi): IkDeposu {
  const kayitlar = new Map(d.kayitlar);
  const surumler = new Map(d.surumler);
  const izler = new Map(d.izler);
  const onaylayanlar = new Map(d.izinOnaylayanlari);
  for (const k of y.kayitlar ?? []) { kayitlar.set(k.kimlik, govdesi(k)); surumler.set(k.kimlik, k.surum); izKoy(izler, onaylayanlar, k); }
  // İptal edilen kaydın sürümü saklanır: günlükten geri getirilirken bu sürümle yazılır.
  for (const s of y.silinen ?? []) { kayitlar.delete(s.kimlik); surumler.set(s.kimlik, s.surum); }
  const izinOnaylari = new Map(d.izinOnaylari);
  // Cevapta onayı gelmeyen izin artık okuyanı ilgilendirmez; eski sıra ekranda kalmasın.
  for (const k of [...(y.kayitlar ?? []), ...(y.silinen ?? [])]) izinOnaylari.delete(k.kimlik);
  for (const o of y.izinOnaylari ?? []) izinOnaylari.set(o.izin, o);
  const gecmis = y.gecmis?.length ? [...[...y.gecmis].reverse(), ...d.gecmis] : d.gecmis;
  return depoBagla(d.ben, kayitlar, surumler, izler, onaylayanlar, y.ayarlar?.govde ?? d.ayarlar, y.ayarlar?.surum ?? d.ayarSurumu, gecmis, izinOnaylari, d.okumaIzi);
}

/* ---------------- yazma ucunun seçimi (bugünkü köprü kuralları) ---------------- */

export interface YazmaIstegi { yol: string; govde: unknown }

const yol = (alan: string, kimlik: string, eylem: string): string => `/ik/${alan}/${encodeURIComponent(kimlik)}/${eylem}`;
const yazilanMi = (tur: string): tur is YazilanTur => Object.hasOwn(TUR_ALANI, tur);

export class IkVeriHatasi extends Error {}

// Yetkisi dar olan kişi kaydı kendi ucuna yollar: izin talebi, devam onayı, pozisyon onayı, iletişim bilgisi.
export function yazmaHedefi(kayit: Kayit, onceki: Kayit | null, surum: number | null, yetki: YazmaYetkisi): YazmaIstegi {
  const tur = kayit.kind;
  if (!yazilanMi(tur)) throw new IkVeriHatasi(`Bu kayıt türü bu yoldan yazılmaz: ${tur}`);
  const alan = TUR_ALANI[tur];
  if (tur === 'leave' && !yetki.izinYaz) return { yol: yol(alan, kayit.id, 'talep'), govde: { govde: kayit, surum } };
  // Devam yazma yetkisi olmayan onaycı yalnız onayı değiştirir (IK-78).
  if (tur === 'att' && !yetki.devamYaz && onceki !== null && surum !== null) {
    return { yol: yol(alan, kayit.id, 'onay'), govde: { durum: kayit['onay'] === 'Onaylandı' ? 'Onaylandı' : 'Beklemede', surum } };
  }
  if (tur === 'job' && !yetki.iseAlimYaz && kayit['durum'] === 'Açık' && onceki !== null) {
    return { yol: yol(alan, kayit.id, 'onayla'), govde: { surum } };
  }
  if (tur === 'emp' && !yetki.personelYaz && onceki !== null && surum !== null) {
    const alanlar = Object.fromEntries(ILETISIM.map((a) => [a, typeof kayit[a] === 'string' ? kayit[a] : '']));
    return { yol: yol(alan, kayit.id, 'iletisim'), govde: { alanlar, surum } };
  }
  return { yol: yol(alan, kayit.id, 'kaydet'), govde: { govde: kayit, surum } };
}

const sayi = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

// Bordro kaydı istemcide kurulmaz: girdiler gider, sunucu hesaplayıp yazar.
export function bordroGirdisi(r: Kayit): { brut: number; gun?: number; ek: number; mesaiSaat: number; tatilSaat: number; kesinti: number } {
  const g = { brut: sayi(r['brut']), ek: sayi(r['ek']), mesaiSaat: sayi(r['mesaiSaat']), tatilSaat: sayi(r['tatilSaat']), kesinti: sayi(r['kesinti']) };
  return typeof r['gun'] === 'number' ? { ...g, gun: Math.round(r['gun']) } : g;
}

/* ---------------- komutlar ---------------- */

export interface IkAyarKaydi { ayarlar: IkAyarlar; surum: number | null }
export type IzinKarari = 'Onaylandı' | 'Reddedildi';
export interface IzinKararSonucu { durum: string; sirada: number | null }

export interface IkKomutlari {
  // Sunucunun yazdığı kayıt döner (yeni personelin kendiliğinden açılan kişisi govde.kisiId'dedir, 1878 a); bordroda null.
  kaydet: (kayit: Kayit) => Promise<IkKayit | null>;
  topluKaydet: (kayitlar: readonly Kayit[]) => Promise<void>;
  // Onay sırası gelenin kararı; talebin karardan sonraki durumu ve varsa sıradaki basamağı döner.
  izinKarar: (id: string, durum: IzinKarari) => Promise<IzinKararSonucu>;
  // `okunan`: silinen kaydın ekranda açık duran hali; verilirse arada değişmiş kayıt silinmez.
  iptal: (id: string, okunan?: Kayit) => Promise<void>;
  // Az önce yazılan değişikliği geri alır: `onceki` ancak kayıt yazılan sürümdeyken geri konur.
  geriAl: (onceki: Kayit, yazilan: IkKayit | null) => Promise<IkKayit | null>;
  // `surum`: ekrandaki ayarların okunduğu sürüm.
  ayarKaydet: (ayarlar: IkAyarlar, surum: number | null) => Promise<IkAyarKaydi>;
  bordroKesinlestir: (bordrolar: readonly Kayit[]) => Promise<void>;
  bordroGordum: (id: string) => Promise<void>;
  puantajYaz: (gunler: readonly IkPuantajGunuGirdisi[]) => Promise<IkPuantajYazCevabi>;
}

// Komutlar saf kurulur (test edilir): okuma depodan, yazılan cevap `yaz` ile depoya döner.
export function komutlariKur(istemci: Istemci, depo: () => IkDeposu | undefined, yaz: (y: DepoYamasi) => void, yetki: YazmaYetkisi, uyar: (m: string) => void): IkKomutlari {
  const surumu = (id: string): number | null => depo()?.surumler.get(id) ?? null;
  // Kayıt duruyorsa okunduğu sürümle yazılır. Silinmiş kayıt geri getirilirken silmenin ilerlettiği sürüm geçerlidir.
  const yazimSurumu = (k: Kayit): number | null => verilenSurumlu(k) ? k[VERILEN_SURUM] : (depo()?.al(k.id) ? okunanSurum(k) : null) ?? surumu(k.id);
  const cevap = (c: IkYazCevabi): void => {
    yaz({ kayitlar: [c.kayit], gecmis: c.gecmis, izinOnaylari: c.izinOnaylari });
    if (c.uyari !== undefined) uyar(c.uyari);
  };

  async function bordroKesinlestir(rs: readonly Kayit[]): Promise<void> {
    const aylar = new Map<string, Record<string, ReturnType<typeof bordroGirdisi>>>();
    for (const r of rs) {
      const ay = String(r['donem']);
      aylar.set(ay, { ...(aylar.get(ay) ?? {}), [String(r['empId'])]: bordroGirdisi(r) });
    }
    for (const [ay, girdiler] of aylar) {
      // Zaman aşımında aynı kimlikle yinelenir; sunucu ikinciyi yazmaz.
      const c = await tekrarKorumaliGonder((deneme) => istemci.post<IkTopluCevabi>(`/ik/bordro/${encodeURIComponent(ay)}/kesinlestir`, { girdiler }, {
        istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}),
      }), { istekKimligi: yeniIstekKimligi() });
      yaz({ kayitlar: c.kayitlar, gecmis: c.gecmis });
    }
  }

  async function kaydet(kayit: Kayit): Promise<IkKayit | null> {
    if (kayit.kind === 'pay') {
      await bordroKesinlestir([kayit]);
      return null;
    }
    const h = yazmaHedefi(kayit, depo()?.al(kayit.id) ?? null, yazimSurumu(kayit), yetki);
    const c = await istemci.post<IkYazCevabi>(h.yol, h.govde);
    cevap(c);
    return c.kayit;
  }

  async function topluKaydet(rs: readonly Kayit[]): Promise<void> {
    const bordro = rs.filter((r) => r.kind === 'pay');
    if (bordro.length) await bordroKesinlestir(bordro);
    const turlere = new Map<YazilanTur, Kayit[]>();
    for (const r of rs) {
      if (r.kind === 'pay') continue;
      if (!yazilanMi(r.kind)) throw new IkVeriHatasi(`Bu kayıt türü bu yoldan yazılmaz: ${r.kind}`);
      turlere.set(r.kind, [...(turlere.get(r.kind) ?? []), r]);
    }
    for (const [tur, liste] of turlere) {
      // Talep, karar ve onay tek tek kendi ucuna gider; toplu uç yalnız alanı yazabilen içindir.
      if ((tur === 'leave' && !yetki.izinYaz) || (tur === 'att' && !yetki.devamYaz)) {
        for (const r of liste) await kaydet(r);
        continue;
      }
      for (let i = 0; i < liste.length; i += PAKET) {
        const parca = liste.slice(i, i + PAKET).map((r) => ({ kimlik: r.id, govde: r, surum: yazimSurumu(r) }));
        const c = await istemci.post<IkTopluCevabi>(`/ik/${TUR_ALANI[tur]}/toplu-kaydet`, { kayitlar: parca });
        yaz({ kayitlar: c.kayitlar, gecmis: c.gecmis, izinOnaylari: c.izinOnaylari });
      }
    }
  }

  // Karar ekranda görünen basamak içindir: istek onun numarasını taşır, arada sıra ilerlediyse sunucu reddeder.
  async function izinKarar(id: string, durum: IzinKarari): Promise<IzinKararSonucu> {
    const basamak = depo()?.izinOnaylari.get(id)?.sirada ?? null;
    if (basamak === null) throw new IkVeriHatasi('İzin onayı değişti; sayfayı yenileyip yeniden deneyin.');
    const c = await istemci.post<IkYazCevabi>(yol('izinler', id, 'karar'), { durum, surum: surumu(id), basamak });
    cevap(c);
    return { durum: String(c.kayit.govde['durum']), sirada: c.izinOnaylari?.find((o) => o.izin === id)?.sirada ?? null };
  }

  const geriAl = (onceki: Kayit, yazilan: IkKayit | null): Promise<IkKayit | null> => kaydet(yazilan === null ? onceki : surumuyle(onceki, yazilan.surum));

  async function iptal(id: string, okunan?: Kayit): Promise<void> {
    const k = depo()?.al(id) ?? null;
    if (k === null || !yazilanMi(k.kind)) throw new IkVeriHatasi('Bu kayıt silinemez.');
    const c = await istemci.post<IkYazCevabi>(yol(TUR_ALANI[k.kind], id, 'iptal'), { surum: okunan ? yazimSurumu(okunan) : surumu(id) });
    yaz({ silinen: [{ kimlik: id, surum: c.kayit.surum }], gecmis: c.gecmis });
  }

  async function ayarKaydet(ayarlar: IkAyarlar, surum: number | null): Promise<IkAyarKaydi> {
    const c = await istemci.post<IkAyarCevabi>('/ik/ayarlar/kaydet', { govde: ayarlar, surum });
    const govde = c.ayarlar.govde as IkAyarlar;
    yaz({ ayarlar: { govde, surum: c.ayarlar.surum }, gecmis: c.gecmis });
    return { ayarlar: govde, surum: c.ayarlar.surum };
  }

  // Bordro onayı okunan sürümü taşır: arada yeniden kesinleşen bordro onaylanmaz (IK-43).
  async function bordroGordum(id: string): Promise<void> {
    if (depo()?.al(id)?.kind !== 'pay') throw new IkVeriHatasi('Bordro bulunamadı.');
    cevap(await istemci.post<IkYazCevabi>(`/ik/bordrolar/${encodeURIComponent(id)}/gordum`, { surum: surumu(id) }));
  }

  const puantajYaz = (gunler: readonly IkPuantajGunuGirdisi[]): Promise<IkPuantajYazCevabi> =>
    istemci.post<IkPuantajYazCevabi>('/ik/puantaj/yaz', { gunler });

  return { kaydet, topluKaydet, izinKarar, iptal, geriAl, ayarKaydet, bordroKesinlestir, bordroGordum, puantajYaz };
}

/* ---------------- kancalar ---------------- */

// Cevabı gelmeyen yazmaların sayısı. Eldeki depo sonuncusundan önce okunmaya başlandıysa yazılanı göstermiyor olabilir.
const cevapsizYazma = new WeakMap<QueryClient, number>();
const izBirak = (sorgu: QueryClient): void => { cevapsizYazma.set(sorgu, (cevapsizYazma.get(sorgu) ?? 0) + 1); };
const guncelMi = (sorgu: QueryClient): boolean =>
  (sorgu.getQueryData<IkDeposu>(ikAnahtarlari.veri)?.okumaIzi ?? -1) >= (cevapsizYazma.get(sorgu) ?? 0);
// Okumanın bittiğine değil, sonucunun depoya girdiğine bakılır: çevrimdışıyken bekletilen ve yarıda kesilen okuma hata vermez.
async function izdenSonraOku(sorgu: QueryClient, hata: () => ApiHatasi): Promise<void> {
  try { await sorgu.refetchQueries({ queryKey: ikAnahtarlari.veri }, { throwOnError: true }); } catch { throw hata(); }
  if (!guncelMi(sorgu)) throw hata();
}

export function useIkDeposu({ acik = true }: { acik?: boolean } = {}) {
  const sorgu = useQueryClient();
  return useQuery({
    enabled: acik, queryKey: ikAnahtarlari.veri,
    queryFn: async () => {
      const iz = cevapsizYazma.get(sorgu) ?? 0;
      return depoKur(await api.get<IkVeriCevabi>('/ik/veri'), iz);
    },
  });
}

// Form alanlarını ve yazacağı sürümü açılıştaki kayıttan alır; kayıt arada değiştiyse `yeni` doludur ("Kaydı yenile").
export function useFormKaydi<K extends Kayit>(kayit: K | null, depo: IkDeposu, acik = true): AcilisKaydi<K | null> {
  return useAcilisKaydi<K | null>(kayit && ((depo.al(kayit.id) as K | null) ?? kayit), { acik, surumu: okunanSurum });
}

// `uyariFormda`: çakışmayı çağıran form kendi içinde, "Kaydı yenile"nin yanında gösterir; ayrıca bildirim çıksa telefonda o düğmeyi örter.
export interface YazmaSecenegi { uyariFormda?: boolean }

export const CEVAPSIZ_ILETISI = 'Cevap gelmedi; kayıt yazılmış olabilir. Yeniden basarsanız ikinci kez yazılmaz.';
// Yeni kaydı yazar. Cevabı gelmeyen ilk deneme yazılmış olabilir: çağıran sonraki denemede aynı kimliği verir, sunucu ikinci kaydı açmaz.
// Yazıldıysa null döner. Kimlik sunucuda duruyorsa hiçbir şey yazılmaz: depo yeniden okunur ve kayıtların duran halleri aynı sırayla
// döner (silinmişse ya da hiç yazılmamışsa null). `surum`: duran hali kullanıcıya gösterildikten sonra onun üstüne yazmak için.
// `guncelDepo`: arada cevapsız yazma varsa depoyu önce sunucudan okur; okunamazsa hata verir.
export interface YeniKayitYazici {
  yaz: (kayitlar: readonly Kayit[], surum?: number | null) => Promise<readonly (Kayit | null)[] | null>;
  // Kendi ucu olan yeni kayıt (işe alma) aynı yoldan gider: `zatenVar` sunucunun "bu kimlik duruyor" cevabını tanır.
  gonder: <T>(kimlikler: readonly string[], istek: () => Promise<T>, zatenVar: (hata: unknown) => boolean) => Promise<{ cevap: T } | { duran: readonly (Kayit | null)[] }>;
  guncelDepo: () => Promise<IkDeposu | undefined>;
  calisiyor: boolean;
}
export function useYeniKayitYaz(): YeniKayitYazici {
  const komut = useIkKomutu();
  const sorgu = useQueryClient();
  const cevapsiz = () => new ApiHatasi(0, { kod: 'SUNUCU', mesaj: CEVAPSIZ_ILETISI });
  const gonder: YeniKayitYazici['gonder'] = async (kimlikler, istek, zatenVar) => {
    try {
      return { cevap: await istek() };
    } catch (h) {
      if (yenidenDenenebilirMi(h)) {
        izBirak(sorgu);
        void sorgu.invalidateQueries({ queryKey: ikAnahtarlari.veri });
        throw cevapsiz();
      }
      if (!zatenVar(h)) throw h;
      izBirak(sorgu);
      await izdenSonraOku(sorgu, cevapsiz);
      const depo = sorgu.getQueryData<IkDeposu>(ikAnahtarlari.veri);
      return { duran: kimlikler.map((k) => depo?.al(k) ?? null) };
    }
  };
  const yaz = async (kayitlar: readonly Kayit[], surum: number | null = null) => {
    const giden = kayitlar.map((k) => ({ ...k, [VERILEN_SURUM]: surum }));
    const c = await gonder<unknown>(kayitlar.map((k) => k.id), () => (giden.length === 1 ? komut.kaydet(giden[0]!, { uyariFormda: true }) : komut.topluKaydet(giden, { uyariFormda: true })), eskiSurumHatasiMi);
    return 'duran' in c ? c.duran : null;
  };
  const guncelDepo = async () => {
    if (!guncelMi(sorgu)) {
      await izdenSonraOku(sorgu, () => new ApiHatasi(0, { kod: 'SUNUCU', mesaj: 'Liste okunamadı; önceki kayıt yazılmış olabilir. Bağlantı gelince yeniden deneyin.' }));
    }
    return sorgu.getQueryData<IkDeposu>(ikAnahtarlari.veri);
  };
  return { yaz, gonder, guncelDepo, calisiyor: komut.calisiyor };
}

export const SILERKEN_DEGISTI = 'Kayıt siz silmeye başladıktan sonra değişti; silinmedi. Güncel haline bakıp yeniden silin.';
// Onay penceresi açılırken okunan kayıtlar silinirken hâlâ aynı mı: araya giren değişiklik ya da yeni bağlı kayıt görülmeden silinmez.
export const ayniKayitlar = (okunan: readonly Kayit[], guncel: readonly Kayit[]): boolean =>
  okunan.length === guncel.length && okunan.every((k) => guncel.some((g) => g.id === k.id && okunanSurum(g) === okunanSurum(k)));

export function useIkKomutu(): Omit<IkKomutlari, 'kaydet' | 'topluKaydet' | 'ayarKaydet'> & {
  kaydet: (kayit: Kayit, secenek?: YazmaSecenegi) => Promise<IkKayit | null>;
  topluKaydet: (kayitlar: readonly Kayit[], secenek?: YazmaSecenegi) => Promise<void>;
  ayarKaydet: (ayarlar: IkAyarlar, surum: number | null, secenek?: YazmaSecenegi) => Promise<IkAyarKaydi>;
  calisiyor: boolean;
} {
  const sorgu = useQueryClient();
  const yetki = useYetki();
  const { bildir } = useBildirim();
  const { izinYaz, devamYaz, iseAlimYaz, personelYaz } = yazmaYetkisiKur(yetki);
  const komutlar = useMemo(() => komutlariKur(
    api,
    () => sorgu.getQueryData<IkDeposu>(ikAnahtarlari.veri),
    (y) => { sorgu.setQueryData<IkDeposu>(ikAnahtarlari.veri, (d) => (d ? depoyaYaz(d, y) : d)); },
    { izinYaz, devamYaz, iseAlimYaz, personelYaz },
    (m) => { bildir('bilgi', m); },
  ), [sorgu, bildir, izinYaz, devamYaz, iseAlimYaz, personelYaz]);

  // Eski sürümle yazılamadıysa kayıt başkasınca değişmiştir: depo yeniden okunur, kullanıcı iletiyi görür; hata çağırana döner.
  const mutasyon = useMutation({
    mutationFn: (y: { is: () => Promise<unknown> } & YazmaSecenegi) => y.is(),
    onError: (hata, { uyariFormda }) => {
      if (hata instanceof ApiHatasi && eskiSurumMu(hata.govde)) {
        void sorgu.invalidateQueries({ queryKey: ikAnahtarlari.veri });
        if (!uyariFormda) bildir('hata', ESKI_SURUM_ILETISI);
      }
    },
  });
  const sar = useCallback(<A extends unknown[], R>(f: (...a: A) => Promise<R>) => (...a: A): Promise<R> => mutasyon.mutateAsync({ is: () => f(...a) }) as Promise<R>, [mutasyon]);
  // Yönetici bağı değişince bekleyen izinlerin onaycısı da değişir: onayı sunucu her okumada kayıttan bulur (4879-2).
  const kaydet = useCallback(async (kayit: Kayit, secenek: YazmaSecenegi = {}) => {
    const c = await mutasyon.mutateAsync({ is: () => komutlar.kaydet(kayit), ...secenek }) as IkKayit | null;
    const bekleyen = [...(sorgu.getQueryData<IkDeposu>(ikAnahtarlari.veri)?.izinOnaylari.values() ?? [])].some((o) => o.sirada !== null);
    if (bekleyen && (kayit.kind === 'emp' || kayit.kind === 'dept')) void sorgu.invalidateQueries({ queryKey: ikAnahtarlari.veri });
    return c;
  }, [mutasyon, komutlar, sorgu]);
  const topluKaydet = useCallback(async (kayitlar: readonly Kayit[], secenek: YazmaSecenegi = {}) => {
    await mutasyon.mutateAsync({ is: () => komutlar.topluKaydet(kayitlar), ...secenek });
  }, [mutasyon, komutlar]);
  const ayarKaydet = useCallback((ayarlar: IkAyarlar, surum: number | null, secenek: YazmaSecenegi = {}) =>
    mutasyon.mutateAsync({ is: () => komutlar.ayarKaydet(ayarlar, surum), ...secenek }) as Promise<IkAyarKaydi>, [mutasyon, komutlar]);
  // Puantaj depoya girmez: yazınca açık ayların sorguları yeniden okunur.
  const puantajYazSar = sar(komutlar.puantajYaz);
  const puantajYaz = useCallback(async (gunler: readonly IkPuantajGunuGirdisi[]) => {
    const c = await puantajYazSar(gunler);
    await sorgu.invalidateQueries({ queryKey: PUANTAJ_ONEKI });
    return c;
  }, [puantajYazSar, sorgu]);
  return {
    kaydet, topluKaydet, izinKarar: sar(komutlar.izinKarar), iptal: sar(komutlar.iptal), geriAl: sar(komutlar.geriAl), ayarKaydet,
    bordroKesinlestir: sar(komutlar.bordroKesinlestir), bordroGordum: sar(komutlar.bordroGordum), puantajYaz,
    calisiyor: mutasyon.isPending,
  };
}

export interface IkAyarFormu {
  // Yazılacak ayarlar: ekranın parçası bunun üstüne konur.
  ayarlar: IkAyarlar;
  kaydet: (ayarlar: IkAyarlar) => Promise<boolean>;
  calisiyor: boolean;
  // Ekrandaki KayitHatasi'nin özellikleri.
  hata: { ileti: string | null; yenile: (() => void) | undefined; yazilanDurur: true };
}

// Ayarlar tek kayıttır ve tamamı yazılır; ekran yalnız `parca`sını düzenler. Parçayı başkası değiştirdiyse üstüne yazılmaz, başka
// yeri değiştirdiyse yazılan durur ve onun yazdığıyla birlikte gider. `acik`: ekranda kaydedilmemiş değişiklik var.
export function useIkAyarFormu(
  depo: IkDeposu, parca: (ayarlar: IkAyarlar) => unknown, { acik = true, yenilendi }: { acik?: boolean; yenilendi: (yeni: IkAyarlar, eski: IkAyarlar) => void },
): IkAyarFormu {
  const komut = useIkKomutu();
  const canli = useMemo<IkAyarKaydi>(() => ({ ayarlar: depo.ayarlar, surum: depo.ayarSurumu }), [depo]);
  const { kayit, yeni, al } = useAcilisParcasi(canli, (k) => parca(k.ayarlar), acik);
  const [ileti, iletiYaz] = useState<string | null>(null);
  if (!acik && ileti !== null) iletiYaz(null);
  const kaydet = async (ayarlar: IkAyarlar): Promise<boolean> => {
    iletiYaz(null);
    try {
      al(await komut.ayarKaydet(ayarlar, kayit.surum, { uyariFormda: true }));
      return true;
    } catch (h) {
      iletiYaz(hataIletisi(h, 'Ayarlar kaydedilemedi.'));
      return false;
    }
  };
  return {
    ayarlar: kayit.ayarlar, kaydet, calisiyor: komut.calisiyor,
    hata: { ileti, yazilanDurur: true, yenile: yeni === null ? undefined : () => { al(yeni); iletiYaz(null); yenilendi(yeni.ayarlar, kayit.ayarlar); } },
  };
}

// Puantaj (kart #1571) depoya girmez: ay ay okunur.
export function useIkPuantaj(ay: string, personel: string | null = null) {
  const q = personel ? `&personel=${encodeURIComponent(personel)}` : '';
  return useQuery({ queryKey: ikAnahtarlari.puantaj(ay, personel), queryFn: () => api.get<IkPuantajCevabi>(`/ik/puantaj?ay=${encodeURIComponent(ay)}${q}`) });
}

// Soru 74: izin gün önerisi sunucunun iş günü hesabından (kişinin vardiya takvimi).
export function useIzinGunu(personel: string | null, baslangic: string | null, bitis: string | null) {
  return useQuery({
    queryKey: ikAnahtarlari.izinGunu(personel ?? '', baslangic ?? '', bitis ?? ''),
    enabled: Boolean(personel && baslangic && bitis && baslangic <= bitis),
    queryFn: () => api.get<IkIzinGunuCevabi>(`/ik/izin-gunu?${new URLSearchParams({ personel: personel ?? '', baslangic: baslangic ?? '', bitis: bitis ?? '' }).toString()}`),
  });
}

// Soru 75: kişi sayfasının salt okunur Vardiya bölümü; vardiya Vardiya modülünündür.
export function useKisiVardiyasi(personel: string | null) {
  return useQuery({
    queryKey: ikAnahtarlari.kisiVardiyasi(personel ?? ''),
    enabled: personel !== null,
    queryFn: () => api.get<IkKisiVardiyasiCevabi>(`/ik/kisi-vardiyasi?${new URLSearchParams({ personel: personel ?? '' }).toString()}`),
  });
}

export function useIkOzeti(acik = true) {
  return useQuery({ queryKey: ikAnahtarlari.ozet, enabled: acik, queryFn: () => api.get<IkOzetiCevabi>('/ik/ozet') });
}

// Uygulamanın kimlik biçimi (`emp_x1y2`); sözleşme `^[A-Za-z0-9_-]{1,80}$` ister.
export function yeniKimlik(tur: IkTuru): string {
  const parca = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('');
  return `${tur}_${parca}`;
}
