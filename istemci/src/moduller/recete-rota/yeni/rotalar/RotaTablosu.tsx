import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  Dugme, HucreTablosu, Menu, OnayPenceresi, Simge, type HucreHali, type HucreOnerisi, type HucreTabloKolu, type HucreTabloSutunu, type SatirIstegi, type TabloMesaji, type YazmaOlayi,
} from '../../../../ortak/arayuz/index.ts';
import { FIRMADA_MUAYENE_ADI, MUAYENE_YAPAN_BOS, MUAYENE_YERI_BOS } from '#paylasilan/kaynakta-muayene.ts';
import { sayi } from '../bicim.ts';
import { doluSatir } from './bekleyen.ts';
import {
  malzemeEki,
  acikDalMetni, acikRevizyon, adimAdi, adimCarpani, adimSuresi, catalFarki, ciktiAdaylari, ciktiEngeli, dalHatasi, disKontrolMu, fasonMu, icerideMi, islemSuresiBos, istasyonBos, kontrolOperasyonuMu, muayeneOperasyonuMu, REV_DURUMU,
  topluTasi, turKisa, type Adim, type Dugum, type Operasyon,
} from './kurallar.ts';
import { tercihOku, tercihYaz, type RotaEkrani } from './ortak.tsx';
import { KayitHatasiEylemleri } from './RevizyonCubugu.tsx';
import {
  AZAMI_ADIM, doluAdimSayisi, duzeltilecekler, hucreBekleyeni, hucreYazisi, kapaliHucre, parcayaYaz, satirAnahtari, satirCogalt, satirEkle, satirGrubu, satirSil, tabloSatirlari,
  type ParcaHali, type ParcaSonucu, type TabloParcasi, type TabloSatiri,
} from './rotaTablosu.ts';
import { DIS_KONTROL_METNI, FASON_METNI, opMetni, tabloKatalogu, yerMetni } from './tabloCozum.ts';
import { duzenlemeAcar } from '../yetki.ts';
import { atlananParcalar, olayiCevir } from './tabloOlayi.ts';
import { TABLO_SUTUNLARI, sutunEnleri, takimSutunlari, type TabloTakimi } from './tabloSutunlari.ts';
import { sureMetni } from './SureSeridi.tsx';
import { yeniKimlik } from './useRotaDuzeni.ts';
import { BuyutDugmesi, TakimSecimi } from './TabloTakimi.tsx';
import { YenidenUygula } from './YenidenUygula.tsx';

// Rota tablosu: ürünün ve alt parçalarının bütün adımları tek tabloda, Excel gibi toplu yazılır. Tablonun hareketi satır yazılarına çevrilir (`tabloOlayi`),
// anlaşılan değer taslağa girer, anlaşılmayan hücrede bekler (`rotaTablosu`); kayıt ve geri alma `useRotaDuzeni`nindir.

const disKontrolOnerisi = (op: Operasyon | undefined): string[] => (muayeneOperasyonuMu(op) ? [FIRMADA_MUAYENE_ADI] : kontrolOperasyonuMu(op) ? [DIS_KONTROL_METNI] : []);
export interface TabloIstegi { satir: string; sutun: string }
type Istek = { tur: 'olay'; olay: YazmaOlayi } | { tur: 'satir'; istek: SatirIstegi; satirlar: string[] };
interface ParcaIsi { id: string; sonuc: ParcaSonucu }
interface Onay { istek: Istek; ortak: string[]; taslak: string[]; farklar: string[] }

const TOPLU: ReadonlySet<string> = new Set(['yapistir', 'doldur', 'sil', 'kes']);
const ISLEM_ADI: Readonly<Record<YazmaOlayi['kaynak'], string>> = { yaz: 'Tabloda değişti', yapistir: 'Tabloya yapıştırıldı', doldur: 'Tabloda dolduruldu', sil: 'Tabloda silindi', kes: 'Tablodan kesildi' };
const kumeOku = (ad: string): string[] => { try { const x: unknown = JSON.parse(tercihOku(ad, '[]')); return Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : []; } catch { return []; } };
const enleriOku = (): Record<string, number> => {
  try { const x: unknown = JSON.parse(tercihOku('tablo-enler', '{}')); return typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).filter((y): y is [string, number] => typeof y[1] === 'number' && y[1] > 0)) : {}; } catch { return {}; }
};
const hataliSayisi = (h: ParcaHali): number => Object.values(h.bekleyen.hucreler).filter((x) => x.hatali).length + h.bekleyen.satirlar.reduce((n, s) => n + Object.values(s.hucreler).filter((x) => x.hatali).length, 0);
const GENIS_SORGU = '(min-width: 1500px)';
function useGenisEkran(): boolean {
  const sorgu = typeof window.matchMedia === 'function' ? window.matchMedia(GENIS_SORGU) : null;
  const [genis, yaz] = useState(sorgu?.matches ?? false);
  useEffect(() => {
    const m = typeof window.matchMedia === 'function' ? window.matchMedia(GENIS_SORGU) : null;
    const f = () => { yaz(m?.matches ?? false); };
    m?.addEventListener?.('change', f);
    return () => { m?.removeEventListener?.('change', f); };
  }, []);
  return genis;
}

// Tabloya kalan en; ölçülemeyen yerde (ilk çizim, test ortamı) null.
function useKapEni(kap: RefObject<HTMLDivElement | null>): number | null {
  const [en, yaz] = useState<number | null>(null);
  useLayoutEffect(() => {
    const k = kap.current;
    if (!k || typeof ResizeObserver === 'undefined') return undefined;
    // Kayan kutunun içi ölçülür: dikey kaydırma çubuğu sütunlardan yer alır.
    const olc = () => { const n = k.querySelector('.tc-ht-kap')?.clientWidth ?? 0; yaz(n > 0 ? n : null); };
    olc();
    const g = new ResizeObserver(olc);
    g.observe(k);
    return () => { g.disconnect(); };
  }, [kap]);
  return en;
}

// Ağaçtaki bütün geçişlerinin toplamı: parçanın ve her adımının yapılacak adedi (fire payıyla).
function adetler(kok: Dugum): Map<string, { parca: number; adim: Map<string, number> }> {
  const m = new Map<string, { parca: number; adim: Map<string, number> }>();
  const gez = (d: Dugum) => {
    if (d.dongu) return;
    const x = m.get(d.id) ?? { parca: 0, adim: new Map<string, number>() };
    m.set(d.id, x);
    x.parca += d.miktar;
    for (const s of d.adimlar) { x.adim.set(s.a.id, (x.adim.get(s.a.id) ?? 0) + s.miktar); for (const g of s.girenler) gez(g.dugum); }
  };
  gez(kok);
  return m;
}

export function RotaTablosu({ r, kok, urunler, sorunlar, istek, istekYaz, buyuk, buyukYaz, panel, panelYaz, revUrun, revSec, takim, takimSec, emir }: {
  r: RotaEkrani; kok: Dugum; urunler: readonly string[]; sorunlar: readonly { urunId: string; adimId: string; metin: string }[];
  // Gidilecek hücre (Eksikler listesinden ya da durum satırından).
  istek: TabloIstegi | null; istekYaz: (x: TabloIstegi | null) => void; buyuk: boolean; buyukYaz: (v: boolean) => void; panel: boolean; panelYaz: (v: boolean) => void;
  // Revizyon işleri (onaya gönder, karşılaştır, sil) üst çubuktadır; parçanın revizyon düğmesi çubuğu o parçaya geçirir.
  revUrun: string | null; revSec: (urunId: string) => void;
  takim: TabloTakimi; takimSec: (x: TabloTakimi, kalici: boolean) => void; emir: boolean;
}) {
  const { duzen } = r;
  const { h, durum } = duzen;
  const kol = useRef<HucreTabloKolu>(null);
  const [mesaj, setMesaj] = useState<TabloMesaji | null>(null);
  const [onay, setOnay] = useState<Onay | null>(null);
  const [gizli, setGizli] = useState(() => kumeOku('tablo-gizli'));
  const [enler, setEnler] = useState(enleriOku);
  // Takımın varsayılanından ayrılan adımlar: Malzeme'de kapatılan, ötekilerde açılan.
  const [girenIstisna, setGirenIstisna] = useState<ReadonlySet<string>>(new Set());
  const [kapali, setKapali] = useState<ReadonlySet<string>>(new Set());
  const genis = useGenisEkran();
  const kap = useRef<HTMLDivElement>(null);
  const kapEni = useKapEni(kap);
  // Ortak parça uyarısı parça başına bir kez sorulur.
  const sorulan = useRef(new Set<string>());
  const sonBildirim = useRef<TabloMesaji | null>(null);
  // Yazma sırasında verilen ileti, aynı hareketin seçimi ilerletmesiyle silinmesin.
  const tutulan = useRef(false);
  const git = useRef<{ satir: string; sutun?: string } | null>(null);
  const yazilanYeni = useRef<{ satir: string; sutun: string; sonraki: string | undefined; sonuc: string; bos: string } | null>(null);
  // Seçili adımın satırı; kayıttan sonra adımın kimliği değişse de satırınki kalır.
  const etkinAdim = useRef<string | null>(null);

  const k = useMemo(() => {
    const rotalilar = new Set((durum.routeRevs ?? []).map((x) => x.itemId));
    return tabloKatalogu({ op: h.op, istasyon: h.istasyon, malzeme: h.malzeme, firmalar: durum.fasonFirms ?? [], rotali: (id) => rotalilar.has(id) });
  }, [h, durum]);
  const opOnerileri = useMemo<HucreOnerisi[]>(() => [...h.op.values()].filter((x) => x.aktif).map((x) => ({ metin: opMetni(k, x.id), ad: x.name, ek: [x.abbr ?? x.code, x.groupName].filter(Boolean).join(' · ') })), [h, k]);
  const yerOnerileri = useMemo(() => {
    const ornek = { fason: false, fasonId: null, machineId: null, kontrolDisi: false } as unknown as Adim;
    return {
      ic: [...h.istasyon.values()].filter((x) => x.aktif).map((x): HucreOnerisi => ({ metin: yerMetni(k, { ...ornek, stationId: x.id }), ad: x.name, ek: x.code })),
      fason: [{ metin: FASON_METNI, ad: FASON_METNI, ek: 'firma sonra' }, ...[...k.firma.values()].map((x): HucreOnerisi => ({ metin: yerMetni(k, { ...ornek, stationId: null, fason: true, fasonId: x.id }), ad: x.name, ek: `fason${x.code ? ` · ${x.code}` : ''}` }))],
    };
  }, [h, k]);
  const kartOnerileri = useMemo(() => [...h.malzeme.values()].filter((m) => m.aktif !== false), [h]);
  const girenOnerileri = useMemo(() => kartOnerileri.filter((m) => m.girdiOlabilir !== false && m.type !== 'hizmet').map((m): HucreOnerisi => ({ metin: m.code, ad: m.code, ek: malzemeEki(m) })), [kartOnerileri]);

  // Boş satırın kimliği yazılınca adımın kimliği olur; kullanılmış kimlik bir daha boş satıra verilmez.
  const bosKimlikler = useRef(new Map<string, string>());
  const halOku = (id: string): ParcaHali => ({ adimlar: duzen.tabloAdimlari(id), bekleyen: duzen.bekleyen(id) });
  const parcalar = urunler.map((id): TabloParcasi => {
    const hal = halOku(id);
    const satirKimligi = (adimId: string) => duzen.satirKimligi(id, adimId);
    const dolu = new Set([...hal.adimlar.map((a) => satirKimligi(a.id)), ...hal.bekleyen.satirlar.map((s) => s.kimlik)]);
    return {
      urunId: id, hal, yazilir: duzen.duzenlenebilir(id), satirKimligi,
      bosKimlik: (yer) => {
        const ad = `${id}|${yer}`;
        let x = bosKimlikler.current.get(ad);
        if (x === undefined || dolu.has(x)) { x = yeniKimlik(); bosKimlikler.current.set(ad, x); }
        return x;
      },
    };
  });
  const parcaBul = (id: string) => parcalar.find((p) => p.urunId === id);
  const girenleriAcik = (urunId: string, satir: string) => (takim === 'malzeme') !== girenIstisna.has(satirAnahtari(urunId, satir));
  const satirlar = tabloSatirlari(parcalar, girenleriAcik).filter((t) => t.tur === 'parca' || !kapali.has(t.urunId));
  const satirBul = new Map(satirlar.map((t) => [t.anahtar, t]));
  const kod = (id: string) => h.malzeme.get(id)?.code ?? id;
  const yazabilir = parcalar.some((p) => p.yazilir);
  const adet = useMemo(() => adetler(kok), [kok]);
  const isler = parcalar.flatMap((p) => duzeltilecekler(p.urunId, p));
  const dalHatalari = new Map(parcalar.map((p) => [p.urunId, dalHatasi(p.hal.adimlar)]));
  const sorunMetni = new Map<string, string[]>();
  for (const x of sorunlar) { const a = `${x.urunId}|${x.adimId}`; const m = x.metin.slice(x.metin.indexOf(':') + 1).trim(); const l = sorunMetni.get(a); if (l) l.push(m); else sorunMetni.set(a, [m]); }

  const bildir = (m: TabloMesaji | null) => { if (m === null && tutulan.current) return; sonBildirim.current = m; setMesaj(m); };
  const soyle = (m: TabloMesaji) => { tutulan.current = true; window.setTimeout(() => { tutulan.current = false; }, 0); sonBildirim.current = m; setMesaj(m); };

  /* ---------------- hücre ---------------- */

  const toplam = (id: string, a: Adim): number | null => {
    const ist = a.stationId ? h.istasyon.get(a.stationId) : undefined;
    return icerideMi(a) && !islemSuresiBos(a) ? adimSuresi(a, (adet.get(id)?.adim.get(a.id) ?? 1) * adimCarpani(a), ist, r.gunSaati(ist?.wcId ?? null))?.dk ?? null : null;
  };
  const oku = (t: TabloSatiri, sutun: string): string => {
    if (t.tur === 'parca') return '';
    if (sutun === 'no') return t.tur === 'adim' ? adimAdi(t.adim) : t.tur === 'bekleyen' && doluSatir(t.satir) ? 'yeni' : '';
    if (sutun === 'sure') { const dk = t.tur === 'adim' ? toplam(t.urunId, t.adim) : null; return dk === null ? '' : sureMetni(dk); }
    if (sutun === 'eksik') return t.tur === 'adim' ? (sorunMetni.get(`${t.urunId}|${t.adim.id}`) ?? []).join(', ') : '';
    return hucreYazisi(k, parcaBul(t.urunId)!.hal.bekleyen, t, sutun);
  };
  const kapaliNedeni = (t: TabloSatiri, sutun: string): string | null => {
    const p = parcaBul(t.urunId);
    return p && !p.yazilir ? duzen.kilitNedeni(t.urunId) ?? 'Bu rota değişmez.' : kapaliHucre(t, sutun);
  };
  const hucreHali = (t: TabloSatiri, sutun: string): HucreHali | null => {
    const b = hucreBekleyeni(parcaBul(t.urunId)!.hal.bekleyen, t, sutun);
    if (b) return { tur: b.hatali ? 'hata' : 'eksik', neden: b.neden };
    if (t.tur !== 'adim') return null;
    const a = t.adim;
    if (sutun === 'dal' || sutun === 'birlesen') { const d = dalHatalari.get(t.urunId); return d?.adimId === a.id ? { tur: 'hata', neden: d.ileti } : null; }
    if (sutun === 'yer' && muayeneOperasyonuMu(h.op.get(a.opId))) {
      if ((a.muayene?.yer ?? null) === null) return { tur: 'eksik', neden: `${MUAYENE_YERI_BOS} "${FIRMADA_MUAYENE_ADI}" yaz ya da adımın ayrıntısında seç.` };
      if ((a.muayene?.yapan ?? null) === null) return { tur: 'eksik', neden: `${MUAYENE_YAPAN_BOS} Adımın ayrıntısında seçilir.` };
    }
    if (sutun === 'yer') return istasyonBos(a) ? { tur: 'eksik', neden: 'İstasyon yazılmamış.' } : null;
    if (sutun === 'isl') return islemSuresiBos(a) ? { tur: 'eksik', neden: 'İşlem süresi yazılmamış.' } : null;
    return null;
  };
  const ornek = (t: TabloSatiri, sutun: string): string | null => {
    if (t.tur === 'yeni' || t.tur === 'bekleyen') return sutun === 'op' ? 'Operasyon yaz' : null;
    if (t.tur === 'yeniGiren' || t.tur === 'bekleyenGiren') return sutun === 'giren' ? 'Malzeme yaz ya da yapıştır' : null;
    if (t.tur !== 'adim') return null;
    const icerde = icerideMi(t.adim);
    if (sutun === 'haz' || sutun === 'isl' || sutun === 'deg') return icerde ? null : '—';
    // Boş günde planın saydığı gün soluk yazar; hücrenin değeri boştur, kopyalanınca boş gider.
    return sutun !== 'gun' ? null : icerde ? '—' : r.fasonGunu === null ? 'ayar' : `ayar ${String(r.fasonGunu)}`;
  };
  const oneriler = (t: TabloSatiri, sutun: string): readonly HucreOnerisi[] => {
    if (sutun === 'op') return opOnerileri;
    if (sutun === 'yer') return [...yerOnerileri.ic, ...(t.tur !== 'adim' ? [] : disKontrolOnerisi(h.op.get(t.adim.opId))).map((x) => ({ metin: x, ad: x })), ...yerOnerileri.fason];
    if (sutun === 'giren') return girenOnerileri;
    if (sutun !== 'cikti' || t.tur !== 'adim') return [];
    return ciktiAdaylari(kartOnerileri, '', t.urunId, parcaBul(t.urunId)!.hal.adimlar, t.adim.id).filter((m) => ciktiEngeli(m, k.rotali) === null).map((m) => ({ metin: m.code, ad: m.code, ek: malzemeEki(m) }));
  };
  const girenleriCevir = (t: TabloSatiri) => {
    if (t.tur !== 'adim') return;
    const y = new Set(girenIstisna);
    if (!y.delete(t.anahtar)) y.add(t.anahtar);
    setGirenIstisna(y);
  };
  const ciz: Readonly<Record<string, (t: TabloSatiri) => ReactNode>> = {
    op: (t) => (t.tur !== 'adim' || hucreBekleyeni(parcaBul(t.urunId)!.hal.bekleyen, t, 'op') ? undefined : <><b>{oku(t, 'op')}</b> {h.op.get(t.adim.opId)?.name}</>),
    yer: (t) => {
      if (t.tur !== 'adim' || hucreBekleyeni(parcaBul(t.urunId)!.hal.bekleyen, t, 'yer')) return undefined;
      const a = t.adim;
      if (disKontrolMu(a)) return undefined;
      if (fasonMu(a)) return a.fasonId === null ? <>Fason <span className="tc-rr1-rt-soluk">firma sonra</span></> : <><span className="tc-rr1-rt-soluk">Fason</span> {k.firma.get(a.fasonId)?.name}</>;
      return a.stationId === null ? undefined : <>{h.istasyon.get(a.stationId)?.name} <span className="tc-rr1-rt-soluk">{h.istasyon.get(a.stationId)?.code}</span></>;
    },
    giren: (t) => {
      const metin = oku(t, 'giren');
      if (t.tur === 'giren') { const m = h.malzeme.get(t.adim.ins[t.sira]?.itemId ?? ''); return m && metin === m.code ? <><i className={`tc-rr1-slot tc-rr1-slot-k tc-rr1-slot-${m.type}`}>{turKisa(m.type)}</i> <b>{m.code}</b> {m.name}</> : undefined; }
      if (t.tur !== 'adim') return undefined;
      const acik = girenleriAcik(t.urunId, duzen.satirKimligi(t.urunId, t.adim.id));
      const n = t.adim.ins.length;
      return (
        <span className="tc-rr1-rt-giren">
          <button type="button" tabIndex={-1} aria-expanded={acik} aria-label={`${adimAdi(t.adim)} girenleri`} title={acik ? 'Girenleri kapat (Enter)' : 'Girenleri satır olarak aç (Enter)'} onClick={() => { girenleriCevir(t); }}><Simge ad={acik ? 'chev-down' : 'chev-right'} boyut="k" /></button>
          <span className="tc-ht-ic">{hucreBekleyeni(parcaBul(t.urunId)!.hal.bekleyen, t, 'giren') ? metin : n === 0 ? <span className="tc-ht-ornek">yok</span> : n === 1 ? metin : <><b>{n} giren</b> <span className="tc-rr1-rt-soluk">{metin}</span></>}</span>
        </span>
      );
    },
    eksik: (t) => { const m = oku(t, 'eksik'); return m === '' ? undefined : <span title={m}>{m}</span>; },
    adet: (t) => (t.tur === 'giren' && !hucreBekleyeni(parcaBul(t.urunId)!.hal.bekleyen, t, 'adet') ? <>{oku(t, 'adet')} <span className="tc-rr1-rt-soluk">{h.malzeme.get(t.adim.ins[t.sira]?.itemId ?? '')?.unit}</span></> : undefined),
  };
  const gorunen = takimSutunlari(takim, genis).filter((a) => a === 'op' || !gizli.includes(a));
  const genislikler = sutunEnleri(takim, gorunen, kapEni, enler);
  const sutunlar = TABLO_SUTUNLARI.filter((x) => gorunen.includes(x.anahtar)).map((x): HucreTabloSutunu<TabloSatiri> => { const c = ciz[x.anahtar]; return { ...x, en: genislikler[x.anahtar] ?? x.en, ...(c ? { ciz: c } : {}) }; });

  /* ---------------- yazma ---------------- */

  const uygula = (istegi: Istek, isl: readonly ParcaIsi[], metin: string, onayli: boolean, farkSor: boolean): boolean => {
    const degisen = isl.filter((x) => JSON.stringify(x.sonuc.adimlar) !== JSON.stringify(duzen.tabloAdimlari(x.id))).map((x) => x.id);
    if (!onayli) {
      const ortak = degisen.filter((id) => !sorulan.current.has(id) && baskaKullanan(id).length > 0);
      const acilacak = degisen.filter((id) => !duzen.yapisiAcik(id));
      const farklar = farkSor ? isl.flatMap((x) => catalFarki(duzen.tabloAdimlari(x.id), x.sonuc.adimlar).map((f) => (isl.length > 1 ? `${kod(x.id)}: ${f}` : f))) : [];
      if (ortak.length > 0 || acilacak.length > 1 || farklar.length > 0) { setOnay({ istek: istegi, ortak, taslak: acilacak.length > 1 ? acilacak : [], farklar }); return false; }
    }
    const { yazildi, yazilamayan } = duzen.topluYaz(isl.map((x) => ({ id: x.id, adimlar: x.sonuc.adimlar, bekleyen: x.sonuc.bekleyen, yazilar: x.sonuc.yazilar })), metin);
    if (yazilamayan.length > 0) soyle({ tur: 'uyari', metin: `Yazılamadı, artık değişmiyor: ${yazilamayan.map(kod).join(', ')}.`, geriAlinir: yazildi });
    return yazildi;
  };
  const baskaKullanan = (id: string) => duzen.kullananlar(id).filter((x) => !urunler.includes(x));

  const olayIsle = (olay: YazmaOlayi, onayli: boolean) => {
    const yazilar = olayiCevir(olay, satirlar, yeniKimlik);
    const isl = [...yazilar].map(([id, l]) => ({ id, once: halOku(id), sonuc: parcayaYaz(k, id, halOku(id), l, { elle: olay.kaynak === 'yaz', silme: olay.kaynak === 'sil' || olay.kaynak === 'kes' }) }));
    const yazildi = uygula({ tur: 'olay', olay }, isl, ISLEM_ADI[olay.kaynak], onayli, TOPLU.has(olay.kaynak));
    if (!yazildi && isl.some((x) => JSON.stringify([x.sonuc.adimlar, x.sonuc.bekleyen]) !== JSON.stringify([x.once.adimlar, x.once.bekleyen]))) return;
    const atlanan = isl.flatMap((x) => x.sonuc.atlanan);
    const hatali = isl.reduce((n, x) => n + Math.max(0, hataliSayisi(x.sonuc) - hataliSayisi(x.once)), 0);
    if (olay.kaynak === 'yaz' && olay.hucreler.length === 1) { tekHucreSonrasi(olay, isl, atlanan[0]?.neden ?? null); return; }
    const kilit = atlananParcalar(olay, satirlar, (id) => parcaBul(id)?.yazilir === false);
    const ekler = [
      ...(hatali > 0 ? [`${String(hatali)} hücre anlaşılmadı, kırmızı duruyor`] : []),
      ...(atlanan.length > 0 ? [`${String(atlanan.length)} hücre yazılmadı: ${atlanan[0]!.baslik}, ${atlanan[0]!.neden}`] : []),
      ...[...kilit.kilitli].map(([id, n]) => `${kod(id)} değişmez, ${String(n)} satırı atlandı`),
    ];
    if (ekler.length === 0) return;
    const on = olay.kaynak === 'yapistir' ? sonBildirim.current?.metin.replace(/\.$/, '') : undefined;
    soyle({ tur: 'uyari', metin: `${[...(on ? [on] : []), ...ekler].join('; ')}.`, geriAlinir: yazildi });
  };
  // Tek hücre yazınca neden hemen söylenir; yeni satırda seçim Excel'deki gibi sıradaki boş satıra iner.
  const tekHucreSonrasi = (olay: YazmaOlayi, isl: readonly ParcaIsi[], atlama: string | null) => {
    const hucre = olay.hucreler[0]!;
    const t = satirBul.get(hucre.satir);
    const x = isl[0];
    if (t === undefined || x === undefined) return;
    if (atlama !== null) { soyle({ tur: 'uyari', metin: `Yazılmadı: ${atlama}.` }); return; }
    const bekleyen = t.tur === 'yeni' || t.tur === 'yeniGiren' ? x.sonuc.bekleyen.satirlar.find((s) => s.kimlik === t.kimlik)?.hucreler[hucre.sutun] : hucreBekleyeni(x.sonuc.bekleyen, t, hucre.sutun);
    if (bekleyen?.hatali) soyle({ tur: 'hata', metin: `${hucre.metin}: ${bekleyen.neden}.` });
    if (t.tur !== 'yeni' && t.tur !== 'yeniGiren') return;
    const i = satirlar.indexOf(t);
    let sonuc = t.anahtar;
    if (t.tur === 'yeniGiren' && !x.sonuc.bekleyen.satirlar.some((s) => s.kimlik === t.kimlik)) sonuc = satirlarSonrasi(t.urunId, t.adim.id, x.sonuc) ?? sonuc;
    yazilanYeni.current = { satir: t.anahtar, sutun: hucre.sutun, sonraki: satirlar[i + 1]?.anahtar, sonuc, bos: t.tur === 'yeni' ? '' : duzen.satirKimligi(t.urunId, t.adim.id) };
    window.setTimeout(() => { yazilanYeni.current = null; }, 0);
  };
  const satirlarSonrasi = (urunId: string, adimId: string, s: ParcaSonucu): string | null => {
    const a = s.adimlar.find((x) => x.id === adimId);
    const l = a === undefined ? [] : tabloSatirlari([{ ...parcaBul(urunId)!, hal: { adimlar: [a], bekleyen: { hucreler: {}, satirlar: [] } }, yazilir: false }], () => true);
    return l.at(-1)?.anahtar ?? null;
  };

  const satirIsle = (istek_: SatirIstegi, l: string[], onayli: boolean) => {
    const secili = l.flatMap((x) => satirBul.get(x) ?? []);
    const urunleri = [...new Set(secili.map((t) => t.urunId))];
    const son = secili.at(-1);
    if (son === undefined) return;
    if (istek_ === 'ekle') {
      if (!parcaBul(son.urunId)?.yazilir) { soyle({ tur: 'uyari', metin: kapaliNedeni(son, 'op') ?? '' }); return; }
      if (son.tur === 'yeni') { kol.current?.git(son.anahtar, 'op'); return; }
      if (son.tur === 'giren' || son.tur === 'bekleyenGiren' || son.tur === 'yeniGiren') {
        const bos = satirlar.find((t) => t.tur === 'yeniGiren' && t.urunId === son.urunId && t.adim.id === son.adim.id);
        if (bos) kol.current?.git(bos.anahtar, 'giren');
        return;
      }
      if (doluAdimSayisi(halOku(son.urunId)) >= AZAMI_ADIM) { soyle({ tur: 'uyari', metin: `Rotada en çok ${String(AZAMI_ADIM)} adım olur.` }); return; }
      const kimlik = yeniKimlik();
      const sonuc = satirEkle(halOku(son.urunId), son.tur === 'adim' ? son.adim.id : son.tur === 'bekleyen' ? son.satir.kimlik : null, kimlik);
      git.current = { satir: satirAnahtari(son.urunId, kimlik), sutun: 'op' };
      duzen.topluYaz([{ id: son.urunId, adimlar: sonuc.adimlar, bekleyen: sonuc.bekleyen, yazilar: [] }], 'Satır eklendi');
      return;
    }
    if (istek_ === 'yukari' || istek_ === 'asagi') {
      const adimlar = secili.flatMap((t) => (t.tur === 'adim' ? [t.adim.id] : []));
      if (urunleri.length > 1 || adimlar.length !== secili.length || adimlar.length === 0) { soyle({ tur: 'bilgi', metin: urunleri.length > 1 ? 'Taşımak için tek parçanın satırlarını seç.' : 'Yalnız adım satırı taşınır.' }); return; }
      duzen.tasi(son.urunId, (x) => topluTasi(x, new Set(adimlar), istek_ === 'yukari' ? -1 : 1), adimlar.length === 1 ? 'Adım taşındı' : `${String(adimlar.length)} adım taşındı`);
      return;
    }
    const isl: ParcaIsi[] = [];
    const atlanan: string[] = [];
    let sigmayan = 0;
    let silinen = 0;
    for (const id of urunleri) {
      const s = secili.filter((t) => t.urunId === id);
      const hal = halOku(id);
      if (!parcaBul(id)?.yazilir) { atlanan.push(`${kod(id)} değişmez`); continue; }
      const adimlar = new Set(s.flatMap((t) => (t.tur === 'adim' ? [t.adim.id] : [])));
      if (istek_ === 'cogalt') {
        const c = satirCogalt(hal, s.flatMap((t) => (t.tur === 'adim' ? [t.adim.id] : t.tur === 'bekleyen' ? [t.satir.kimlik] : [])), yeniKimlik);
        sigmayan += c.sigmayan;
        const ilk = c.yeniler[0];
        if (ilk !== undefined) { isl.push({ id, sonuc: c }); git.current ??= { satir: satirAnahtari(id, ilk) }; }
        continue;
      }
      // 4878: yürürlükteki rotada satır silmek önce taslak ister; girenin satırı ve bekleyen satır alan değişikliğidir.
      if (adimlar.size > 0 && !duzen.yapisiAcik(id)) {
        if (urunleri.length === 1) { duzen.adimlariSil(id, adimlar); return; }
        atlanan.push(`${kod(id)} yürürlükte, satırları için önce taslak aç`);
        continue;
      }
      const silinecek = s.filter((t) => t.tur !== 'yeni' && t.tur !== 'yeniGiren' && t.tur !== 'parca');
      if (silinecek.length === 0) continue;
      silinen += silinecek.length;
      isl.push({ id, sonuc: satirSil(hal, {
        adimlar, bekleyen: new Set(s.flatMap((t) => (t.tur === 'bekleyen' || t.tur === 'bekleyenGiren' ? [t.satir.kimlik] : []))),
        girenler: s.flatMap((t) => (t.tur === 'giren' && !adimlar.has(t.adim.id) ? [{ adimId: t.adim.id, giren: t.giren }] : [])),
      }) });
    }
    const yazildi = isl.length > 0 && uygula({ tur: 'satir', istek: istek_, satirlar: l }, isl, istek_ === 'sil' ? `${String(silinen)} satır silindi` : 'Satır çoğaltıldı', onayli, false);
    if (!yazildi) git.current = null;
    if (!yazildi && isl.length > 0) return;
    const metinler = [...(yazildi && istek_ === 'sil' ? [`${String(silinen)} satır silindi`] : []), ...(sigmayan > 0 ? [`${String(sigmayan)} satır sığmadı: rotada en çok ${String(AZAMI_ADIM)} adım olur`] : []), ...atlanan];
    if (metinler.length > 0) soyle({ tur: atlanan.length > 0 || sigmayan > 0 ? 'uyari' : 'bilgi', metin: `${metinler.join('; ')}.`, geriAlinir: yazildi });
  };
  // Onay beklerken rota kaydedilip satırlar yeniden numaralanabilir: istek onaydan sonra tablonun son hâliyle yeniden hesaplanır.
  const isle = (i: Istek, onayli: boolean) => { if (i.tur === 'olay') olayIsle(i.olay, onayli); else satirIsle(i.istek, i.satirlar, onayli); };

  /* ---------------- seçim ---------------- */

  const etkinDegisti = (satir: string, sutun: string) => {
    const y = yazilanYeni.current;
    yazilanYeni.current = null;
    if (y !== null && sutun === y.sutun && (satir === y.satir || satir === y.sonraki)) git.current = { satir: `bos:${y.satir.split('|')[0] ?? ''}|${y.bos}`, sutun };
    else if (y !== null && satir === y.satir && y.sonuc !== y.satir) git.current = { satir: y.sonuc, sutun };
    const t = satirBul.get(satir);
    const adim = t !== undefined && 'adim' in t ? t.adim : null;
    const ad = t === undefined || adim === null ? null : satirAnahtari(t.urunId, duzen.satirKimligi(t.urunId, adim.id));
    if (ad === etkinAdim.current) return;
    etkinAdim.current = ad;
    if (t !== undefined && adim !== null) r.sec({ tur: 'adim', urunId: t.urunId, adimId: adim.id, seq: adim.seq, miktar: adet.get(t.urunId)?.adim.get(adim.id) ?? 1 });
  };
  const hucreyeGit = (satir: string, sutun: string | undefined) => {
    const x = satir.startsWith('bos:') ? (() => { const [id = '', yer = ''] = satir.slice(4).split('|'); return `${id}|${yer === '' ? '' : `${yer}|`}${bosKimlikler.current.get(`${id}|${yer}`) ?? ''}`; })() : satir;
    tutulan.current = true;
    kol.current?.git(x, sutun);
    tutulan.current = false;
  };
  useEffect(() => {
    const g = git.current;
    if (g === null) return;
    git.current = null;
    hucreyeGit(g.satir, g.sutun);
  });
  // Eksikler listesinden gelen istek: hücre görünür kılınır (parça açılır, sütun gösterilir), sonra seçilir.
  useEffect(() => {
    if (istek === null) return;
    const [urunId = '', satir = '', giren] = istek.satir.split('|');
    if (kapali.has(urunId)) { setKapali((x) => new Set([...x].filter((y) => y !== urunId))); return; }
    if (giren !== undefined && !girenleriAcik(urunId, satir)) { const t = satirBul.get(satirAnahtari(urunId, satir)); if (t) { girenleriCevir(t); return; } }
    if (!gorunen.includes(istek.sutun)) {
      if (gizli.includes(istek.sutun)) { const y = gizli.filter((x) => x !== istek.sutun); setGizli(y); tercihYaz('tablo-gizli', JSON.stringify(y)); }
      if (!takimSutunlari(takim, genis).includes(istek.sutun)) takimSec('tumu', false);
      return;
    }
    hucreyeGit(istek.satir, istek.sutun);
    istekYaz(null);
  });
  // Adım başka yerden (süre şeridi, ayrıntı alanı) seçilince tablo ona iner; odak seçimin yapıldığı yerde kalır.
  const secilen = r.secim && 'adimId' in r.secim ? satirAnahtari(r.secim.urunId, duzen.satirKimligi(r.secim.urunId, r.secim.adimId)) : null;
  useEffect(() => {
    if (secilen === null || secilen === etkinAdim.current) return;
    etkinAdim.current = secilen;
    // Belli bir hücreye gitme isteği varsa sütunu o belirler.
    if (istek !== null) return;
    const odak = document.activeElement;
    hucreyeGit(secilen, undefined);
    if (odak instanceof HTMLElement && odak !== document.body) odak.focus({ preventScroll: true });
  }, [secilen]);

  // Tablo boyunu sayfadaki yerinden ölçer ve pencere değişince yeniler; büyüyünce yeri de değişir.
  useEffect(() => {
    window.dispatchEvent(new Event('resize'));
  }, [buyuk]);

  /* ---------------- çizim ---------------- */

  const parcaBasligi = (t: TabloSatiri): ReactNode => {
    if (t.tur !== 'parca') return null;
    const id = t.urunId;
    const m = h.malzeme.get(id);
    const p = parcaBul(id)!;
    const V = duzen.gorulen(id);
    const baska = baskaKullanan(id);
    const hata = duzen.kayitHatasi(id);
    const dalBekleyen = hata === null ? duzen.dalBekleyen(id) : [];
    const kilit = p.yazilir ? null : V?.status === 'onay' ? 'onay sürerken değişmez' : duzen.kilitNedeni(id);
    return (
      <span className="tc-rr1-rt-parca">
        {urunler.length > 1 && (
          <button type="button" tabIndex={-1} aria-expanded={!kapali.has(id)} aria-label={`${m?.code ?? ''} satırları`} onClick={() => { setKapali((x) => { const y = new Set(x); if (!y.delete(id)) y.add(id); return y; }); }}>
            <Simge ad={kapali.has(id) ? 'chev-right' : 'chev-down'} boyut="k" />
          </button>
        )}
        {m && <i className={`tc-rr1-slot tc-rr1-slot-k tc-rr1-slot-${m.type}`}>{turKisa(m.type)}</i>}
        <b>{m?.code}</b><span>{m?.name}</span>
        <button type="button" tabIndex={-1} className={`tc-rr1-rvchip tc-rr1-as-btn tc-rr1-rv-${V?.status ?? 'taslak'}`} aria-pressed={revUrun === id} title="Bu parçanın revizyon işlerini üstte aç" onClick={() => { revSec(id); }}>
          {V ? `Rev ${V.no} ${REV_DURUMU[V.status].toLocaleLowerCase('tr-TR')}` : p.hal.adimlar.length > 0 ? 'yeni taslak' : 'rota yok'}
        </button>
        <small>{p.hal.adimlar.length} adım{id !== kok.id && adet.has(id) ? `, ${sayi(Math.round(adet.get(id)!.parca * 100) / 100)} ${m?.unit ?? 'adet'}` : ''}</small>
        {baska.length > 0 && <small className="tc-rr1-rt-ortak" title={`Başka ürünler de kullanıyor: ${baska.map(kod).join(', ')}`}><Simge ad="alert" boyut="k" />{baska.length} başka üründe de var</small>}
        {kilit !== null && <small><Simge ad="lock" boyut="k" /> {kilit}</small>}
        {dalBekleyen.length > 0 && <small role="status">{acikDalMetni(dalBekleyen)}.<KayitHatasiEylemleri duzen={duzen} urunId={id} denenir={false} /></small>}
        {hata !== null && <small className="tc-rr1-hata" role="alert">Kaydedilmedi: {hata}<KayitHatasiEylemleri duzen={duzen} urunId={id} /></small>}
      </span>
    );
  };
  const etkinSatir = r.secim && 'adimId' in r.secim ? parcaBul(r.secim.urunId)?.hal.adimlar.find((a) => a.id === (r.secim as { adimId: string }).adimId) : undefined;
  const kayit = duzen.topluKayit();
  const ilkIs = isler[0];
  const ozet = (
    <>
      {etkinSatir && <b className="tc-rr1-rt-etkin">{adimAdi(etkinSatir)} {h.op.get(etkinSatir.opId)?.name}</b>}
      {ilkIs && <button type="button" className="tc-ht-bag" onClick={() => { istekYaz({ satir: ilkIs.satir, sutun: ilkIs.sutun }); }}><Simge ad="alert" boyut="k" />{isler.length} yer düzeltilecek</button>}
      {kayit.toplam > 1 && kayit.kalan > 0 && <span>{kayit.toplam - kayit.kalan} / {kayit.toplam} parça kaydedildi</span>}
    </>
  );
  const gizle = (a: string) => { const y = gizli.includes(a) ? gizli.filter((x) => x !== a) : [...gizli, a]; setGizli(y); tercihYaz('tablo-gizli', JSON.stringify(y)); };
  const aracEki = (
    <>
      <TakimSecimi takim={takim} sec={(x) => { setGirenIstisna(new Set()); takimSec(x, true); }} emir={emir} />
      <Menu etiket="Sütunlar" metin={<span className="tc-rr1-rt-uzun">Sütunlar</span>} simge="grid" ogeler={[
        ...takimSutunlari(takim, genis).filter((a) => a !== 'op').map((a) => ({ anahtar: a, baslik: TABLO_SUTUNLARI.find((x) => x.anahtar === a)?.baslik ?? a, simge: gizli.includes(a) ? 'plus' as const : 'check' as const, sec: () => { gizle(a); } })),
        ...(Object.keys(enler).length > 0 ? [{ anahtar: '_enler', baslik: 'Sütun genişliklerini sıfırla', simge: 'rotate' as const, sec: () => { setEnler({}); tercihYaz('tablo-enler', '{}'); } }] : []),
      ]} />
      <Dugme className="tc-rr1-kd" tur="ikincil" simge="edit" aria-expanded={panel} aria-controls="tc-rr1-duzen" aria-label="Seçili adımın ayrıntısı" title="Seçili adımın bütün alanları: talimat, ekipman, bağımlılık" onClick={() => { panelYaz(!panel); }}><span className="tc-rr1-rt-uzun">Ayrıntı</span></Dugme>
      <BuyutDugmesi buyuk={buyuk} buyukYaz={buyukYaz} />
    </>
  );
  return (
    <div ref={kap} className="tc-rr1-rt">
      {takim === 'emir' && <p className="tc-rr1-pr-bilgi" role="status"><Simge ad="eye" /><span>{kod(kok.id)} için yürürlükte rota yok: taslak gösteriliyor. Emir numaraları rota yürürlüğe alınınca verilir.</span></p>}
      {urunler.filter((id) => duzen.dusenYazilar(id).length > 0).map((id) => <YenidenUygula key={id} duzen={duzen} katalog={k} urunId={id} />)}
      <HucreTablosu<TabloSatiri>
        etiket="Rota tablosu" satirlar={satirlar} kimlik={(t) => t.anahtar} sutunlar={sutunlar} tumSutunlar={TABLO_SUTUNLARI} oku={oku} yazabilir={yazabilir}
        degistir={(olay) => { isle({ tur: 'olay', olay }, false); }} satirIste={(i, l) => { isle({ tur: 'satir', istek: i, satirlar: l }, false); }}
        kapali={kapaliNedeni} oneriler={oneriler} hucreHali={hucreHali} ornek={ornek} araSatir={parcaBasligi} grup={satirGrubu}
        satirHali={(t) => (t.tur === 'bekleyen' && doluSatir(t.satir) ? { tur: 'uyari', neden: 'Satır, operasyonu anlaşılınca rotaya eklenir.' } : null)}
        yeniSatirSiniri={(g) => { const p = g === null ? undefined : parcaBul(g); return p === undefined ? Number.POSITIVE_INFINITY : !p.yazilir ? 0 : Math.max(0, AZAMI_ADIM - doluAdimSayisi(p.hal) - 1); }}
        hucreAc={(t, sutun) => { if (sutun !== 'giren' || t.tur !== 'adim') return false; girenleriCevir(t); return true; }}
        geriAl={duzen.donebilir(urunler, 'geri') ? () => { duzen.geriAlSon(urunler, 'geri'); } : null} yinele={duzen.donebilir(urunler, 'ileri') ? () => { duzen.geriAlSon(urunler, 'ileri'); } : null}
        mesaj={mesaj} bildir={bildir} etkinDegisti={etkinDegisti} enler={enler} enDegisti={(x) => { setEnler(x); tercihYaz('tablo-enler', JSON.stringify(x)); }} aracEki={aracEki} ozet={ozet} kol={kol}
      />
      {!duzen.mesgul && duzen.adimlar(kok.id).length === 0 && duzenlemeAcar(r.yetki, acikRevizyon(duzen.revler(kok.id)) !== null) && (
        <p className="tc-rr1-ipucu">Rotası yok. Satırlara yaz, Excel&apos;den yapıştır ya da <button type="button" className="tc-ht-bag" onClick={() => { r.urundenAc(kok.id); }}>şablondan ya da benzer üründen başla</button></p>
      )}
      <OnayPenceresi acik={onay !== null} baslik={onay && onay.ortak.length > 0 ? 'Başka ürünlerde de kullanılan parça değişsin mi?' : onay && onay.taslak.length > 0 ? `${String(onay.taslak.length)} parçada taslak açılsın mı?` : 'Dalın yeri değişsin mi?'}
        onayMetni="Değiştir" vazgec={() => { setOnay(null); kol.current?.odakla(); }} onayla={() => { const o = onay; setOnay(null); if (o) { for (const id of o.ortak) sorulan.current.add(id); isle(o.istek, true); } kol.current?.odakla(); }}>
        {onay && onay.ortak.length > 0 && <><p>Değişiklik, parçanın yeni revizyonu yürürlüğe girince bu ürünlere de geçer:</p><ul>{onay.ortak.map((id) => <li key={id}><b>{kod(id)}</b>: {baskaKullanan(id).map(kod).join(', ')}</li>)}</ul></>}
        {onay && onay.taslak.length > 0 && <p>Yürürlükteki rotalar değişmez; şu parçalar için yeni taslak açılır: {onay.taslak.map(kod).join(', ')}.</p>}
        {onay && onay.farklar.length > 0 && <><p>Dalın çatallandığı ya da birleştiği adım değişir:</p><ul>{onay.farklar.map((f) => <li key={f}>{f}</li>)}</ul></>}
      </OnayPenceresi>
    </div>
  );
}
