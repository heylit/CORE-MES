// Başka modül ekranlarının ithal edebildiği tek dosya.
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BaslatmaKartiCevabi, IsMalzemeleriCevabi, OkutCozCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AgHatasi, api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { TESLIM_KUTUSU, isMalzemeleriAnahtari } from './is-malzeme-durumu.ts';
import { hataMetni } from './ortak.tsx';
import { paneliAc, type PanelIstemi } from './panel-olayi.ts';
// Başlatırken girdi eksikse operatör ekranı Malzeme · Teslim panelini o malzemeyle açtırır (kart #1289); panel bu modüldedir.
export const MALZEME_TESLIM_AC = 'tmi:malzeme-teslim-ac';
// malzemeId null: işin bütün malzemesi ("Bu iş" bölümü, terminalin malzeme çipi; 618).
export interface MalzemeTeslimOdagi { istasyonId: number; uretimEmriId: number; malzemeId: number | null }
export { baslatmaMalzemesiMetni, durumMetni, kartMalzemeMetni, useBaslatmaMalzemesi, useIsMalzemeDurumu, useIsMalzemeleri, useKartMalzemeleri, type IsMalzemeDurumu, type MalzemeYetmesi } from './is-malzeme-durumu.ts';
export { buradaUretilen, CikanSepet, IstasyonSepetleri, useAdimMalzemeSayilari, useIstasyonSepetiSayilari, useIstasyonSepetleri, type AdimMalzemeSayilari } from './IstasyonSepetleri.tsx';
export { useIsinMalzemesi, type IsinMalzemeOzeti, type IsinMalzemesi, type MalzemePayi } from './isin-malzeme-ozeti.ts';
export { EtiketSatiri, HataliTeslimSatiri } from './IstasyonEtiketleri.tsx';
export { ekli, gonderMetni, kaliteyeVerilmedi, yerRozeti } from './hatali-yeri.ts';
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

// Terminalin kart okutmasına stoktan okudukları. Hiçbiri teslim almaz: teslim yalnız `useIsim`in onay kutusundan alınır (4868, 4870).
// `isGirdileri` istasyondaki bitmemiş bütün adımların rota girdileridir (Teslim al'ın okuduğu veri). Yetki stok.istek; yoksa yetkili false.
export interface TerminalKartOkutmasi {
  yetkili: boolean;
  // Kişinin kapsamındaki yoldaki teslimler; içerik değişmedikçe aynı nesnedir, teslim alınınca değişir. Okunmadıysa null.
  gelenler: readonly Teslim[] | null;
  isGirdileri: { uretimEmriId: number; opNo: number; malzemeIdler: number[] }[] | null;
  // 4706: numune penceresinde etiketin emri; teslim alınmaz. Etiketin emri yoksa ya da kod tanınmazsa null.
  etiketinEmri: (kod: string) => Promise<{ etiket: string; uretimEmriId: number } | null>;
  // 4404 D5: iş başlatmada okutulan malzeme etiketini başlatılan emrin refakat kartına çevirir; ret iletisi Error olarak döner.
  teslimdenKart: (kod: string, uretimEmriId: number, isEmriId: number) => Promise<number>;
}
export function useTerminalKartOkutmasi(istasyonKodu: string | null): TerminalKartOkutmasi {
  const yetkili = (useOturum().data?.islemler ?? []).includes('stok.istek');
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
  const baslatmaKarti = (kod: string, uretimEmriId: number, isEmriId: number): Promise<BaslatmaKartiCevabi> =>
    api.get<BaslatmaKartiCevabi>(`/stok/teslimler/baslatma-karti?${new URLSearchParams({ kod, uretimEmriId: String(uretimEmriId), isEmriId: String(isEmriId) }).toString()}`);
  const teslimdenKart = async (kod: string, uretimEmriId: number, isEmriId: number): Promise<number> => {
    try { return (await baslatmaKarti(kod, uretimEmriId, isEmriId)).refakatPartisiId; } catch (h) { throw h instanceof AgHatasi ? h : new Error(hataMetni(h)); }
  };
  const etiketinEmri = async (kod: string): Promise<{ etiket: string; uretimEmriId: number } | null> => {
    const c = await okutulanKoduCoz(kod);
    if (c.tur === 'malzeme') return c.refakat ? { etiket: c.refakat.etiket, uretimEmriId: c.refakat.uretimEmriId } : null;
    return c.tur !== 'teslim' || c.teslim.uretimEmriId === null ? null : { etiket: c.teslim.no, uretimEmriId: c.teslim.uretimEmriId };
  };
  return { yetkili, gelenler: kutu.data?.gelenler ?? null, isGirdileri, etiketinEmri, teslimdenKart };
}
// 4868: okutunca açılan onay kutusu.
export { useTeslimOnayi, type OkutmaCevabi } from './teslim-onayi.tsx';
export type { OkunanIs, TeslimSonucu } from './teslim-onayi-kurallar.ts';
// 4868 D1c: İşim ekranının Malzeme, Gönder ve Diğer bölümü ile sıradaki malzeme işi; okutma ve onay kutusu içindedir.
export { useIsim, type IsimIstemi } from './Isim.tsx';
export { parcaAdi, parcaMiktari } from './isim-metinleri.ts';
export type { SiradakiMalzeme } from './Isim.tsx';
export type { MalzemeEylemi } from './isim-kurallar.ts';
export { BEKLEYEN_SAYFA_BOYU, TerminalMalKabul, useBekleyenKabulSayisi } from './TerminalMalKabul.tsx';
export { FasonKabulOnayi, SatinAlmaKabulu, kabulKalani, useKabulIsleri, useKabulLotlari, type KabulIsi, type KabulLotu } from './TerminalKabul.tsx';
export type { YazilanKabul } from './PanelMalKabul.tsx';
