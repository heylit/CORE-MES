// Başka modül ekranlarının ithal edebildiği tek dosya.
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BaslatmaKartiCevabi, IsMalzemeleriCevabi, OkutCozCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AgHatasi, api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { TESLIM_KUTUSU, isMalzemeleriAnahtari } from './is-malzeme-durumu.ts';
import { birimliMiktar } from './gorunum.ts';
import { hataMetni, korumaliPost } from './ortak.tsx';
import { etiketEngeli } from './teslim-onayi-kurallar.ts';
import { paneliAc, type PanelIstemi } from './panel-olayi.ts';
// Başlatırken girdi eksikse operatör ekranı Malzeme · Teslim panelini o malzemeyle açtırır (kart #1289); panel bu modüldedir.
export const MALZEME_TESLIM_AC = 'tmi:malzeme-teslim-ac';
// malzemeId null: işin bütün malzemesi ("Bu iş" bölümü, terminalin malzeme çipi; 618).
export interface MalzemeTeslimOdagi { istasyonId: number; uretimEmriId: number; malzemeId: number | null }
export function isMalzemesiniAc(odak: MalzemeTeslimOdagi): void {
  window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: odak }));
}
export { baslatmaMalzemesiMetni, durumMetni, useBaslatmaMalzemesi, useIsMalzemeDurumu, useIsMalzemeleri, type IsMalzemeDurumu, type MalzemeYetmesi } from './is-malzeme-durumu.ts';
export { buradaUretilen, CikanSepet, IstasyonSepetleri, useAdimMalzemeSayilari, useIstasyonSepetiSayilari, useIstasyonSepetleri, type AdimMalzemeSayilari } from './IstasyonSepetleri.tsx';
export { EtiketSatiri } from './IstasyonEtiketleri.tsx';
export { adetMetni } from './parca-adedi.ts';
export { KaliteRozeti } from './ortak.tsx';
export { satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
// Terminalin sayımı ve bitirmesi stoğu sunucuda değiştirir: sepet, girdi ve etiket sayıları, bir stok komutundan sonraki gibi yeniden okunur.
export function useTerminalStokunuYenile(): () => void {
  const istemci = useQueryClient();
  return useCallback(() => { void istemci.invalidateQueries({ queryKey: TESLIM_KUTUSU }); }, [istemci]);
}
// 4653: terminal açık istasyonunu Okut paneline bildirir (panel bulunduğum istasyonu önce bundan alır).
export { useTerminalIstasyonu } from './teslim-yeri.ts';
// 4646 D2: terminal rotasındaki adımdan Malzeme iste; Malzeme · Teslim paneli Malzeme iste bölümünde, girdi ve teslim yeri seçili açılır.
export type { AdimGirdisi } from './IstasyonSepetleri.tsx';
export type { PanelIstemi } from './panel-olayi.ts';
export function adimMalzemesiniIste(iste: PanelIstemi): void {
  paneliAc({ sekme: 'iste', iste });
}

// 1908 a: terminal okutulan lot ya da malzeme etiketini çalışan işin rota girdisiyle karşılaştırır. Girdiler malzeme çipinin okuduğu
// veridir (aynı anahtarlar, tek istek); kodun çözümü panelin okutmasıyla aynıdır. Yetki ve kapsam da çipinkidir: stok.istek yoksa null.
export interface IsGirdisi { malzemeId: number; kod: string | null; ad: string | null }
// Aynı istasyonda emrin birden çok adımı olabilir: opNo verilince yalnız o adımın girdileri döner; bilinmiyorsa (null) emrin buradaki bütün adımlarınınki.
export function useIsGirdileri(istasyonKodu: string | null, uretimEmriId: number | null, opNo: number | null): { girdiler: IsGirdisi[] | null; istasyonId: number | null } {
  const yetkili = (useOturum().data?.islemler ?? []).includes('stok.istek');
  const kutu = useQuery({
    queryKey: TESLIM_KUTUSU,
    queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'),
    enabled: yetkili && istasyonKodu !== null && uretimEmriId !== null,
    refetchInterval: 60_000,
    retry: false,
  });
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const liste = useQuery({
    queryKey: isMalzemeleriAnahtari(istasyonId ?? 0),
    queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyonId}`),
    enabled: istasyonId !== null && uretimEmriId !== null,
    refetchInterval: 60_000,
    retry: false,
  });
  if (istasyonId === null || uretimEmriId === null || !liste.data) return { girdiler: null, istasyonId };
  const girdiler = liste.data.isler.filter((x) => x.uretimEmriId === uretimEmriId && (opNo === null || x.opNo === opNo)).flatMap((x) => x.malzemeler.map((m) => ({ malzemeId: m.malzemeId, kod: m.kod, ad: m.ad })));
  return { girdiler, istasyonId };
}
export const okutulanKoduCoz = (kod: string): Promise<OkutCozCevabi> => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);

// 2928 a: terminalde okutulan refakat kartı, karta bağlı ve bu istasyona yoldaki teslimleri alır (Okut panelinin "Teslim al"ı gibi,
// gönderilen miktarla, sırayla ve ayrı kayıt; biri düşerse ötekiler alınmış kalır, `hatalar` söyler). Yalnız bu istasyona gelen alınır;
// istasyon bilinmiyorsa hiçbiri alınmaz. 2933 a: `buradakiMalzemeler` kartla bu istasyona gelen ya da burada duran malzemelerdir;
// `isGirdileri` istasyondaki bitmemiş bütün adımların rota girdileridir (Teslim al'ın okuduğu veri). Yetki stok.istek; yoksa yetkili false.
export interface KartTeslimi {
  kart: { id: number; etiket: string; uretimEmriId: number };
  alinan: number; alinmayan: number; hatalar: string[]; buradakiMalzemeler: number[];
  // Alınan toplam miktar birimiyle ("40 adet"); hiçbiri alınmadıysa null.
  alinanMiktar: string | null;
  // 3718 a: alınan teslimlerin kimlikleri; kalite istasyonu yoldaki numunesini bununla teslim alır.
  alinanTeslimIdler: number[];
}
// 4703: terminalde okutulan teslim etiketi (TS) refakat kartı gibi davranır: bu istasyona yoldaki teslim alınır ve emrin işi açılır;
// alınmış etiket yalnız işi açar. Kart, alınan teslimden sunucuda bulunur (başlatma penceresiyle aynı okuma); bulunamazsa null, iş yine
// açılır ama kartı değişmez. Öteki etikette (eski, başka yere yolda) `ileti` Okut panelindekiyle aynıdır, hiçbir şey yazılmaz.
export type EtiketTeslimi =
  | { tur: 'is'; kart: { id: number; etiket: string } | null; teslimNo: string; uretimEmriId: number; alinanMiktar: string | null; alinanTeslimIdler: number[]; malzemeId: number }
  // 4706: kâğıdı eskimiş üretim lotu; lotun kartı okutulmuş gibi sürer.
  | { tur: 'kart'; teslim: KartTeslimi }
  | { tur: 'ileti'; metin: string; alindi: boolean };
export interface TerminalKartOkutmasi {
  yetkili: boolean;
  // Kişinin kapsamındaki yoldaki teslimler; içerik değişmedikçe aynı nesnedir, teslim alınınca değişir. Okunmadıysa null.
  gelenler: readonly Teslim[] | null;
  isGirdileri: { uretimEmriId: number; opNo: number; malzemeIdler: number[] }[] | null;
  // null: kod bir refakat kartı değil (eski kart, lot, bilinmeyen).
  kartiAl: (kod: string) => Promise<KartTeslimi | null>;
  etiketiAl: (kod: string) => Promise<EtiketTeslimi>;
  // 4706: numune penceresinde etiketin emri; teslim alınmaz. Etiketin emri yoksa ya da kod tanınmazsa null.
  etiketinEmri: (kod: string) => Promise<{ etiket: string; uretimEmriId: number } | null>;
  // 4404 D5: iş başlatmada okutulan malzeme etiketini başlatılan emrin refakat kartına çevirir; ret iletisi Error olarak döner.
  teslimdenKart: (kod: string, uretimEmriId: number, isEmriId: number) => Promise<number>;
}
// Miktarlar üç ondalıklıdır; toplam üç ondalığa yuvarlanır ki 0,1 + 0,2 gibi kayan nokta artığı iletiye çıkmasın.
const toplamMiktar = (ms: readonly string[]): string => ms.reduce((t, m) => t + Number(m), 0).toFixed(3);
export function useTerminalKartOkutmasi(istasyonKodu: string | null): TerminalKartOkutmasi {
  const yetkili = (useOturum().data?.islemler ?? []).includes('stok.istek');
  const istemci = useQueryClient();
  const kutu = useQuery({
    queryKey: TESLIM_KUTUSU,
    queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'),
    enabled: yetkili && istasyonKodu !== null,
    refetchInterval: 60_000,
    retry: false,
  });
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const liste = useQuery({
    queryKey: isMalzemeleriAnahtari(istasyonId ?? 0),
    queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyonId}`),
    enabled: istasyonId !== null,
    refetchInterval: 60_000,
    retry: false,
  });
  const isGirdileri = liste.data ? liste.data.isler.map((x) => ({ uretimEmriId: x.uretimEmriId, opNo: x.opNo, malzemeIdler: x.malzemeler.map((m) => m.malzemeId) })) : null;
  const kartiAl = async (kod: string): Promise<KartTeslimi | null> => kartTeslimi(await okutulanKoduCoz(kod));
  const kartTeslimi = async (c: OkutCozCevabi): Promise<KartTeslimi | null> => {
    if (c.tur !== 'malzeme' || !c.refakat) return null;
    const gelenler = c.gelenler ?? [];
    const buraya = istasyonId === null ? [] : gelenler.filter((t) => t.hedef.istasyonId === istasyonId);
    const alinanlar: Teslim[] = [];
    const hatalar: string[] = [];
    for (const t of buraya) {
      try { await korumaliPost(`/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar }); alinanlar.push(t); } catch (h) { hatalar.push(`${t.no}: ${hataMetni(h)}`); }
    }
    if (alinanlar.length > 0) void istemci.invalidateQueries({ queryKey: TESLIM_KUTUSU });
    const burada = istasyonId === null ? [] : (c.kartSatirlari ?? []).filter((x) => x.istasyonId === istasyonId).map((x) => x.malzemeId);
    return {
      kart: { id: c.refakat.id, etiket: c.refakat.etiket, uretimEmriId: c.refakat.uretimEmriId },
      alinan: alinanlar.length, alinmayan: gelenler.length - alinanlar.length, hatalar,
      alinanMiktar: alinanlar.length === 0 ? null : birimliMiktar(toplamMiktar(alinanlar.map((x) => x.miktar)), c.malzeme.birim),
      buradakiMalzemeler: [...new Set([...alinanlar.map((t) => t.malzemeId), ...burada])],
      alinanTeslimIdler: alinanlar.map((t) => t.id),
    };
  };
  const baslatmaKarti = (kod: string, uretimEmriId: number, isEmriId: number): Promise<BaslatmaKartiCevabi> =>
    api.get<BaslatmaKartiCevabi>(`/stok/teslimler/baslatma-karti?${new URLSearchParams({ kod, uretimEmriId: String(uretimEmriId), isEmriId: String(isEmriId) }).toString()}`);
  const teslimdenKart = async (kod: string, uretimEmriId: number, isEmriId: number): Promise<number> => {
    try { return (await baslatmaKarti(kod, uretimEmriId, isEmriId)).refakatPartisiId; } catch (h) { throw h instanceof AgHatasi ? h : new Error(hataMetni(h)); }
  };
  const etiketiAl = async (kod: string): Promise<EtiketTeslimi> => {
    const c = await okutulanKoduCoz(kod);
    if (c.tur !== 'teslim') {
      const teslim = await kartTeslimi(c);
      return teslim === null ? { tur: 'ileti', metin: `Kod tanınmadı: ${kod}`, alindi: false } : { tur: 'kart', teslim };
    }
    const t = c.teslim;
    const engel = etiketEngeli(c, istasyonId);
    if (engel !== null) return { tur: 'ileti', metin: engel, alindi: false };
    if (c.eylem === 'teslim-al') {
      try { await korumaliPost(`/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar }); } catch (h) { return { tur: 'ileti', metin: `${t.no}: teslim alınamadı; iş açılmadı. ${hataMetni(h)}`, alindi: false }; }
      void istemci.invalidateQueries({ queryKey: TESLIM_KUTUSU });
    }
    const alinanMiktar = c.eylem === 'teslim-al' ? birimliMiktar(t.miktar, null) : null;
    if (t.uretimEmriId === null) return { tur: 'ileti', metin: `${t.no}: ${alinanMiktar === null ? 'teslim alınmış' : `${alinanMiktar} alındı`}; emirsiz malzeme, iş açılmadı.`, alindi: alinanMiktar !== null };
    const kart = c.adim == null ? null : await baslatmaKarti(kod, t.uretimEmriId, c.adim.isEmriId).then((k) => ({ id: k.refakatPartisiId, etiket: k.etiket }), () => null);
    return { tur: 'is', kart, teslimNo: t.no, uretimEmriId: t.uretimEmriId, alinanMiktar, alinanTeslimIdler: c.eylem === 'teslim-al' ? [t.id] : [], malzemeId: t.malzemeId };
  };
  const etiketinEmri = async (kod: string): Promise<{ etiket: string; uretimEmriId: number } | null> => {
    const c = await okutulanKoduCoz(kod);
    if (c.tur === 'malzeme') return c.refakat ? { etiket: c.refakat.etiket, uretimEmriId: c.refakat.uretimEmriId } : null;
    return c.tur !== 'teslim' || c.teslim.uretimEmriId === null ? null : { etiket: c.teslim.no, uretimEmriId: c.teslim.uretimEmriId };
  };
  return { yetkili, gelenler: kutu.data?.gelenler ?? null, isGirdileri, kartiAl, etiketiAl, etiketinEmri, teslimdenKart };
}
// 4868: okutunca açılan onay kutusu; terminale bağlanınca kartiAl ve etiketiAl kalkar.
export { useTeslimOnayi, type OkutmaCevabi } from './teslim-onayi.tsx';
export type { OkunanIs, TeslimSonucu } from './teslim-onayi-kurallar.ts';
// 4868 D1c: İşim ekranının Malzeme, Gönder ve Diğer bölümü ile sıradaki malzeme işi; okutma ve onay kutusu içindedir.
export { useIsim, type IsimIstemi } from './Isim.tsx';
export { parcaAdi, parcaMiktari } from './isim-metinleri.ts';
export type { SiradakiMalzeme } from './isim-kurallar.ts';
export { BEKLEYEN_SAYFA_BOYU, TerminalMalKabul, useBekleyenKabulSayisi } from './TerminalMalKabul.tsx';
export { FasonKabulOnayi, SatinAlmaKabulu, kabulKalani, useKabulIsleri, useKabulLotlari, type KabulIsi, type KabulLotu } from './TerminalKabul.tsx';
export type { YazilanKabul } from './PanelMalKabul.tsx';
