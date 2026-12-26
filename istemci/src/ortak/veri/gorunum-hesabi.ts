import { useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { LISTE_ADI_BICIMI, LISTE_DOLU_ILETISI, LISTE_GORUNUMU_BOYUT_SINIRI, LISTE_GORUNUMU_LISTE_SINIRI, saklanabilirMi } from '#paylasilan/liste-gorunumu.ts';
import type { ListeGorunumleriCevabi, ListeGorunumuTamamCevabi, ListeGorunumuTasiCevabi } from '#paylasilan/sozlesme/profil.ts';
import { anahtarlar } from './anahtarlar.ts';
import { api, hataIletisi, IstekKesildi } from './api.ts';
import { tekrarKorumaliGonder } from './istek-kimligi.ts';
import { VARSAYILAN_TAZELIK_MS } from './sorgu-istemcisi.ts';
import { abone, oku, tazeOku, yaz } from './tercih-deposu.ts';

// 3881, 5240: tabloya göre kayıtlı görünümler kişinin hesabındadır. Değer ekranındır (süzgeç, sıralama, düzen); burada yalnız ad ve
// nesne olarak taşınır. Şerit hep tarayıcıdaki son kopyadan çizilir, hesap okununca kopya yenilenir: hesap okunamazsa liste
// beklemez, son kopya görünür. Telefon profilindeki cihaza `profil` uçları kapalıdır; orada görünüm yalnız tarayıcıdadır.
export interface KayitliGorunum {
  ad: string;
  deger: unknown;
  // Hesaba geçemeyen (bozuk, çok büyük ya da sığmayan) eski kayıt: yalnız bu tarayıcıdadır.
  yalnizBurada?: true;
}

export interface GorunumIslemleri {
  // İkisi de hata fırlatmaz: yazılamazsa kişiye gösterilecek nedeni, yazılırsa null döner.
  kaydet: (ad: string, deger: unknown, telefonda: boolean) => Promise<string | null>;
  sil: (gorunum: KayitliGorunum) => Promise<string | null>;
  // Kişi ad yazarken gelen liste, kutu kapanana kadar bekler: şeridi kayıt sayısına göre çizen ekranda kutu yazıyla birlikte gitmesin.
  kutuAc: () => () => void;
}

// 3927: görünüm arama metni ve süzgeç taşır; aynı tarayıcıyı paylaşan kişiler birbirininkini görmesin diye her anahtar kişiyedir.
// Kullanıcısız eski anahtar (3881) kimin olduğu bilinmediğinden kimseye taşınmaz, silinir.
const kisiAnahtari = (tur: string) => (kisi: number, tablo: string): string => `tmi:kullanici:${String(kisi)}:tablo:${tur}:${tablo}`;
const kopyaAnahtari = kisiAnahtari('gorunumler');
const isaretAnahtari = kisiAnahtari('gorunum-tasindi');
const kalanAnahtari = kisiAnahtari('gorunum-kalan');
const eskiAnahtar = (tablo: string): string => `tmi:tablo:gorunumler:${tablo}`;

const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);

const BOS_LISTE: readonly KayitliGorunum[] = [];
const cozulmus = new Map<string, readonly KayitliGorunum[]>();
function coz(deger: string | null): readonly KayitliGorunum[] {
  if (!deger) return BOS_LISTE;
  const hazir = cozulmus.get(deger);
  if (hazir) return hazir;
  let ham: unknown = null;
  try { ham = JSON.parse(deger); } catch { /* bozuk değer */ }
  const liste = Array.isArray(ham)
    ? ham.filter((g): g is KayitliGorunum => nesneMi(g) && typeof g.ad === 'string' && g.ad.trim() !== '' && 'deger' in g)
    : [];
  cozulmus.set(deger, liste);
  return liste;
}
const listeYaz = (anahtar: string, liste: readonly KayitliGorunum[]): void => { yaz(anahtar, liste.length > 0 ? JSON.stringify(liste) : null); };
// Kopyada hesaba geçmeyi bekleyen adlar. İşaret yoksa null: kopyanın hepsi bekler. '1' ise hiçbiri. Ad listesi, hesaba geçmiş cihaz
// Telefon profilindeyken orada kaydedilenlerdir: Tam profile dönünce yalnız onlar taşınır, bu arada hesapta silinen geri gelmez.
function bekleyenAdlar(kisi: number, tablo: string): ReadonlySet<string> | null {
  const isaret = tazeOku(isaretAnahtari(kisi, tablo));
  if (isaret === null) return null;
  let ham: unknown = null;
  try { ham = JSON.parse(isaret); } catch { /* bozuk değer */ }
  return new Set(Array.isArray(ham) ? ham.filter((ad): ad is string => typeof ad === 'string') : []);
}
// Aynı ad yerinde yenilenir, yeni ad sona eklenir (sunucudaki sıra).
const eklenmis = (liste: readonly KayitliGorunum[], g: KayitliGorunum): readonly KayitliGorunum[] =>
  (liste.some((k) => k.ad === g.ad) ? liste.map((k) => (k.ad === g.ad ? g : k)) : [...liste, g]);

// Sütun gizleme ve düzeni bilgisayarındır: telefonda uygulanmaz ve telefondan kaydedilmez.
const DUZEN_ALANLARI = ['gizli', 'duzen'] as const;
export function duzensiz(deger: unknown): unknown {
  if (!nesneMi(deger)) return deger;
  return Object.fromEntries(Object.entries(deger).filter(([alan]) => !(DUZEN_ALANLARI as readonly string[]).includes(alan)));
}
function duzeniniKoru(deger: unknown, hesaptaki: unknown): unknown {
  const yeni = duzensiz(deger);
  if (!nesneMi(yeni) || !nesneMi(hesaptaki)) return yeni;
  return { ...yeni, ...Object.fromEntries(DUZEN_ALANLARI.filter((a) => a in hesaptaki).map((a) => [a, hesaptaki[a]])) };
}

// Bir kişinin bir listesi için süren iş. `surum` geç gelen cevabı ayırır: okuma sürerken yenisi başladıysa ya da bir kayıt
// yazıldıysa cevap eskidir, kopyanın üstüne yazılmaz.
interface Durum { surum: number; suren: Promise<void> | null; okundu: number | null; acikKutu: number; bekleyen: readonly KayitliGorunum[] | null }
const durumlar = new Map<string, Durum>();
function durumu(kisi: number, tablo: string): Durum {
  const anahtar = kopyaAnahtari(kisi, tablo);
  let d = durumlar.get(anahtar);
  if (!d) { d = { surum: 0, suren: null, okundu: null, acikKutu: 0, bekleyen: null }; durumlar.set(anahtar, d); }
  return d;
}

// Oturum istekte çerezden bilinir: her istek ekrandaki kişinin numarasını da taşır, çerez başkasınınsa sunucu reddeder (PRF-15).
// Ekranı kapanmış ya da yerine başkası girmiş kişinin bekleyen işi ise hiç gönderilmez; taşıma sonraki açılışta yeniden denenir.
const acikListeler = new Map<number, number>();
const listeAcildi = (kisi: number): (() => void) => {
  acikListeler.set(kisi, (acikListeler.get(kisi) ?? 0) + 1);
  return () => { acikListeler.set(kisi, (acikListeler.get(kisi) ?? 1) - 1); };
};
const ekrandaDegilseKes = (kisi: number): void => { if ((acikListeler.get(kisi) ?? 0) === 0) throw new IstekKesildi('iptal'); };

async function hesaptanOku(kisi: number, tablo: string): Promise<readonly KayitliGorunum[]> {
  ekrandaDegilseKes(kisi);
  const d = durumu(kisi, tablo);
  d.surum += 1;
  const { surum } = d;
  const cevap = await api.get<ListeGorunumleriCevabi | null>(`/profil/liste-gorunumleri?tablo=${encodeURIComponent(tablo)}&kisiId=${String(kisi)}`);
  if (!Array.isArray(cevap?.gorunumler)) throw new Error('Beklenmeyen görünüm cevabı');
  // Kopyada henüz taşınmamış görünüm varsa üstüne yazılmaz.
  if (d.surum === surum && bekleyenAdlar(kisi, tablo)?.size === 0) {
    d.okundu = Date.now();
    if (d.acikKutu > 0) d.bekleyen = cevap.gorunumler;
    else listeYaz(kopyaAnahtari(kisi, tablo), cevap.gorunumler);
  }
  return cevap.gorunumler;
}

// Ekranın kendi gönderimi: açık penceredeki yazıyı kaydedilmiş saydırmaz.
const gonder = <C>(kisi: number, uc: string, govde: object, arkaPlan = false): Promise<C> => tekrarKorumaliGonder(async (deneme) => {
  ekrandaDegilseKes(kisi);
  return api.post<C>(`/profil/${uc}`, { ...govde, kisiId: kisi }, { ...deneme, kayitDegil: true, arkaPlan });
}, { tekrar: 1 });

// Bütün isteği düşürecek olan gönderilmeden ayrılır; gerisini sunucu tek tek eler.
const gonderilebilirMi = (g: KayitliGorunum): boolean =>
  saklanabilirMi([g.ad, g.deger]) && new TextEncoder().encode(JSON.stringify(g.deger)).length <= LISTE_GORUNUMU_BOYUT_SINIRI;

// Tarayıcıda bugüne kadar kaydedilenler hesaba bir kez geçer; geçen bir daha taşınmaz, hesapta silinen geri doğmaz.
async function tasi(kisi: number, tablo: string): Promise<void> {
  const bekleyen = bekleyenAdlar(kisi, tablo);
  if (bekleyen?.size === 0) return;
  const hepsi = coz(tazeOku(kopyaAnahtari(kisi, tablo))).filter((g) => bekleyen === null || bekleyen.has(g.ad));
  const giden = hepsi.filter(gonderilebilirMi).slice(0, LISTE_GORUNUMU_LISTE_SINIRI);
  const gecen = new Set(giden);
  if (giden.length > 0) {
    const { tasinmayan } = await gonder<ListeGorunumuTasiCevabi>(kisi, 'liste-gorunumu-tasi', { tablo, gorunumler: giden.map(({ ad, deger }) => ({ ad, deger })) }, true);
    for (const { sira } of tasinmayan) gecen.delete(giden[sira]!);
  }
  const kalan = hepsi.filter((g) => !gecen.has(g));
  if (kalan.length > 0) {
    listeYaz(kalanAnahtari(kisi, tablo), kalan.reduce(eklenmis, coz(tazeOku(kalanAnahtari(kisi, tablo)))));
    listeYaz(kopyaAnahtari(kisi, tablo), coz(oku(kopyaAnahtari(kisi, tablo))).filter((g) => !kalan.includes(g)));
  }
  yaz(isaretAnahtari(kisi, tablo), '1');
}

// Önce taşıma, sonra okuma; taşınamadıysa okunmaz, sonraki açılışta yeniden denenir. Hata sessizdir: liste son kopyayla çalışır.
const esitle = (kisi: number, tablo: string): Promise<void> => tasi(kisi, tablo).then(() => hesaptanOku(kisi, tablo)).then(() => undefined, () => undefined);

// Aynı listeyi çizen iki kanca ve kısa arayla yeniden açılan liste tek okumayla yetinir.
function acilistaEsitle(kisi: number, tablo: string): void {
  const d = durumu(kisi, tablo);
  if (d.suren !== null || (d.okundu !== null && Date.now() - d.okundu < VARSAYILAN_TAZELIK_MS)) return;
  d.suren = esitle(kisi, tablo).finally(() => { d.suren = null; });
}

function yazildi(kisi: number, tablo: string, liste: (onceki: readonly KayitliGorunum[]) => readonly KayitliGorunum[]): void {
  const d = durumu(kisi, tablo);
  d.surum += 1;
  const onceki = d.bekleyen ?? coz(oku(kopyaAnahtari(kisi, tablo)));
  d.bekleyen = null;
  listeYaz(kopyaAnahtari(kisi, tablo), liste(onceki));
  void esitle(kisi, tablo);
}

const kalandanDus = (kisi: number, tablo: string, ad: string): void => {
  const anahtar = kalanAnahtari(kisi, tablo);
  const kalan = coz(oku(anahtar));
  if (kalan.some((g) => g.ad === ad)) listeYaz(anahtar, kalan.filter((g) => g.ad !== ad));
};

function islemleriKur(kisi: number | null, tablo: string, hesapsiz: boolean): GorunumIslemleri {
  const kopya = kisi === null ? '' : kopyaAnahtari(kisi, tablo);
  return {
    async kaydet(ad, deger, telefonda) {
      if (kisi === null) return 'Oturum açılmamış.';
      if (hesapsiz) {
        const liste = coz(oku(kopya));
        const eski = liste.find((g) => g.ad === ad);
        if (eski === undefined && liste.length >= LISTE_GORUNUMU_LISTE_SINIRI) return LISTE_DOLU_ILETISI;
        listeYaz(kopya, eklenmis(liste, { ad, deger: telefonda ? duzeniniKoru(deger, eski?.deger) : deger }));
        // Cihaz sonradan Tam profile dönerse burada kaydedilen de hesaba geçsin.
        const bekleyen = bekleyenAdlar(kisi, tablo);
        if (bekleyen !== null) yaz(isaretAnahtari(kisi, tablo), JSON.stringify([...new Set([...bekleyen, ad])]));
        return null;
      }
      try {
        // Telefondaki kopya sabahtan kalmış olabilir: bilgisayarın düzeni hesaptan okunur, okunamazsa yazılmaz.
        const yazilan = telefonda ? duzeniniKoru(deger, (await hesaptanOku(kisi, tablo)).find((g) => g.ad === ad)?.deger) : deger;
        await gonder<ListeGorunumuTamamCevabi>(kisi, 'liste-gorunumu-kaydet', { tablo, ad, deger: yazilan });
        kalandanDus(kisi, tablo, ad);
        yazildi(kisi, tablo, (l) => eklenmis(l, { ad, deger: yazilan }));
        return null;
      } catch (hata) {
        return hataIletisi(hata, 'Görünüm kaydedilemedi, yeniden deneyin.');
      }
    },
    async sil(gorunum) {
      if (kisi === null) return 'Oturum açılmamış.';
      if (gorunum.yalnizBurada) { kalandanDus(kisi, tablo, gorunum.ad); return null; }
      if (hesapsiz) { listeYaz(kopya, coz(oku(kopya)).filter((g) => g.ad !== gorunum.ad)); return null; }
      try {
        await gonder<ListeGorunumuTamamCevabi>(kisi, 'liste-gorunumu-sil', { tablo, ad: gorunum.ad });
        yazildi(kisi, tablo, (l) => l.filter((g) => g.ad !== gorunum.ad));
        return null;
      } catch (hata) {
        return hataIletisi(hata, 'Görünüm silinemedi, yeniden deneyin.');
      }
    },
    kutuAc() {
      if (kisi === null) return () => undefined;
      const d = durumu(kisi, tablo);
      d.acikKutu += 1;
      return () => {
        d.acikKutu -= 1;
        if (d.acikKutu > 0 || d.bekleyen === null) return;
        const liste = d.bekleyen;
        d.bekleyen = null;
        listeYaz(kopya, liste);
      };
    },
  };
}

// Kullanıcı bilinmiyorsa (oturum yok) liste boştur ve saklanmaz.
export function useKayitliGorunumler(tablo: string, kullanici: number | null): [readonly KayitliGorunum[], GorunumIslemleri] {
  // Sunucunun tanımadığı ad o listede kaydetmeyi sessizce bozardı; geliştirmede ve testte hemen görünsün.
  if (!import.meta.env.PROD && !LISTE_ADI_BICIMI.test(tablo)) throw new Error(`Liste adı kurala uymuyor: ${tablo}`);
  const hesapsiz = useContext(QueryClientContext)?.getQueryData<Kullanici | null>(anahtarlar.oturum)?.cihazProfili === 'telefon';
  const kopya = useSyncExternalStore(abone, () => (kullanici === null ? null : oku(kopyaAnahtari(kullanici, tablo))));
  const kalan = useSyncExternalStore(abone, () => (kullanici === null ? null : oku(kalanAnahtari(kullanici, tablo))));
  const liste = useMemo(() => {
    const burada = coz(kalan);
    return burada.length === 0 ? coz(kopya) : [...coz(kopya), ...burada.map((g) => ({ ...g, yalnizBurada: true as const }))];
  }, [kopya, kalan]);
  useEffect(() => { if (oku(eskiAnahtar(tablo)) !== null) yaz(eskiAnahtar(tablo), null); }, [tablo]);
  useEffect(() => {
    if (kullanici === null || hesapsiz) return undefined;
    const kapandi = listeAcildi(kullanici);
    acilistaEsitle(kullanici, tablo);
    return kapandi;
  }, [tablo, kullanici, hesapsiz]);
  const islemler = useMemo(() => islemleriKur(kullanici, tablo, hesapsiz), [kullanici, tablo, hesapsiz]);
  return [liste, islemler];
}

export function gorunumHesabiniSifirla(): void { durumlar.clear(); acikListeler.clear(); }
