import { useEffect, useState, type ReactNode } from 'react';
import { useQueries } from '@tanstack/react-query';
import type { AdimliEmirAyrintisi, AdimliEmirCevabi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { IS_EMRI_DURUMU, isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { DurumKutusu, Dugme, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { kalemKur, type Kalem, type MatrisEmri } from './adim-matrisi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { isAdi, kisaIsAdi, parcaGruplari, type ParcaGrubu } from './dal-gruplari.ts';
import { SonDurumHucresi, StatuHucresi } from './DurumHucreleri.tsx';
import './is-emirleri-acilimi.css';
import { adimBekleyeni, adimHatalisi, adimHurdasi, adimSaglami, sureOzeti } from './is-emri-sayimi.ts';
import { dalRozeti, parcaDurumu } from './ParcaBasligi.tsx';

export type IsEmri = AdimliEmirAyrintisi['isEmirleri'][number];
// 4659: emir satırının alt satırı iş emridir; aynı sütunlarda çizilir. `ie` yalnız alt satırda vardır.
// 5765: alt parçalı emirde parçanın işleri kendi başlık satırının (`parca`) altındadır.
export type EmirSatiri = IzlemeEmri & { ie?: { i: IsEmri; emir: AdimliEmirAyrintisi }; altParca?: ParcaGrubu };
const YOK = '—';
// Emir satırında iş emrine ait sütun boş kalır (çizgi "değer yok" demektir, burada değer bu satırın değildir).
const BOS = <span className="tc-ie-emirde-bos" />;
// Parçanın satırı alt satırdır: boş hücresi telefon kartında başlığıyla da çizilmez.
const bos = (e: EmirSatiri): ReactNode => (e.altParca ? null : BOS);

// 4669: planda bölünmüş iş salt okunur gösterilir (pay başına kaynak ve adet); bölme ve düzenleme planda.
function planPaylari(paylar: NonNullable<IsEmri['planPaylari']>): ReactNode {
  // Kaynak adı sayıyla bitebilir; adet ayrı satırda ve birimiyle yazılır.
  const satirlar = paylar.map((p) => `${p.kaynak.ad}: ${String(p.adet)} adet`);
  return (
    <span className="tc-emir-yigin" title={`Planda ${String(paylar.length)} paya bölündü: ${satirlar.join(', ')}`}>
      <span className="tc-ie-kaynak-bos">Planda {paylar.length} paya bölündü</span>
      {satirlar.map((x, n) => <span key={n}>{x}</span>)}
    </span>
  );
}

// Emir satırı açılınca iş emirleri okunur (liste hızlı kalır); açılan emirler bu oturumda bellekte kalır.
export function useIsEmriAltSatirlari() {
  const [acilan, setAcilan] = useState<readonly number[]>([]);
  const sorgular = useQueries({
    queries: acilan.map((id) => ({ queryKey: anahtarlar.adimli(id), queryFn: () => api.get<AdimliEmirCevabi>(`/adimli-emirler/${String(id)}`) })),
  });
  const veri = new Map(acilan.flatMap((id, k) => { const d = sorgular[k]?.data; return d ? [[id, d.emir] as const] : []; }));
  const hata = new Map(acilan.flatMap((id, k) => { const s = sorgular[k]; return s?.isError ? [[id, s.error] as const] : []; }));
  const ac = (id: number) => { setAcilan((l) => (l.includes(id) ? l : [...l, id])); };
  const altSatirlar = (e: EmirSatiri): EmirSatiri[] | null => {
    if (e.ie || e.altParca) return null;
    const d = veri.get(e.id);
    if (!d) return null;
    const is = (i: IsEmri): EmirSatiri => ({ ...e, ie: { i, emir: d } });
    return parcaGruplari(d.isEmirleri)?.flatMap((g) => [{ ...e, altParca: g }, ...g.isler.map(is)]) ?? d.isEmirleri.map(is);
  };
  // Veri gelene kadar açılan satırın altında yükleniyor; gelince yalnız emir düğmesi (varsa) kalır.
  const ayrinti = (e: EmirSatiri, ust: (emir: AdimliEmirAyrintisi) => ReactNode): ReactNode => {
    if (e.ie || e.altParca) return null;
    const d = veri.get(e.id);
    if (d) return d.isEmirleri.length === 0 ? <p className="tc-ie-acilim-bos">Bu emrin iş emri yok.</p> : ust(d);
    const h = hata.get(e.id);
    return h !== undefined ? <DurumKutusu durum="hata" mesaj={hataIletisi(h, 'İş emirleri alınamadı.')} /> : <Yukleyici ac={() => { ac(e.id); }} />;
  };
  // Pencereler kimlikle tutulur: kayıttan sonra okunan güncel emir gösterilir.
  return { altSatirlar, ayrinti, emir: (id: number) => veri.get(id) ?? null };
}

function Yukleyici({ ac }: { ac: () => void }) {
  useEffect(ac, [ac]);
  return <DurumKutusu durum="yukleniyor" />;
}

export function kaynakMetni(i: IsEmri): string | null {
  if (i.kaynak === null) return null;
  return [i.kaynak.ad, ...i.adaylar.map((a) => a.kaynak.ad)].join(', ');
}

// İş emrinin değer hücreleri: emir listesinin alt satırı ve emir sayfasının adım tablosu (4678) aynısını çizer.
export function saglamHucresi(i: IsEmri): ReactNode {
  const kb = i.kararBekliyor ?? 0;
  return <span className="tc-ie-adim-sayisi">{adimSaglami(i) ?? YOK}{kb > 0 && <span title="İlk parça kararı bekleyen sağlam sayım"><Rozet ton="uyari" gorunum="cizgi">+{kb} karar</Rozet></span>}</span>;
}
export function hurdaHucresi(i: IsEmri): ReactNode {
  const n = adimHurdasi(i);
  return n === null ? YOK : n > 0 ? <span className="tc-emir-hurda-sayi">{n}</span> : n;
}
export function kalitedeRozeti(i: IsEmri): ReactNode {
  const kalitede = i.sayim?.kalitede ?? 0;
  return kalitede > 0 && <span title="Kalite kararı bekleyen hatalı parça; sonraki adımların hedefinde yok"><Rozet ton="uyari" gorunum="cizgi">{kalitede} kalitede</Rozet></span>;
}
export function hataliHucresi(i: IsEmri): ReactNode {
  return <span className="tc-ie-adim-sayisi">{adimHatalisi(i) ?? YOK}{kalitedeRozeti(i)}</span>;
}
// 4695 D5: sayım düzeltilince kendiliğinden kalkar.
export const girenAsimiRozeti = (a: { giren: number; sayilan: number }): ReactNode => (
  <Rozet ton="uyari" gorunum="cizgi"><span title="Adıma girenden fazla sayıldı; sayım düzeltilince uyarı kalkar">Giren {a.giren}, sayılan {a.sayilan}</span></Rozet>
);
export function bekleyenHucresi(i: IsEmri): ReactNode {
  const n = adimBekleyeni(i);
  if (i.girenAsimi) return girenAsimiRozeti(i.girenAsimi);
  return n === null ? YOK : <span title={n < 0 ? 'Önceki adımın teslim etmediği parça sayıldı' : 'Önceki adımdan gelmiş, işlenmemiş parça'}>{n}</span>;
}
// Dış iş (fason, dış kontrol) ve iptal edilen iş canlı plana yazılmaz: "Planlanmadı" eksik iş gibi okunurdu.
export const disIs = (i: IsEmri): boolean => i.fason !== null || i.kontrolDisi === true;
// Listede başlangıç ve bitiş ayrı sütunlardır; dış işte gidiş ile dönüştür, bilinmeyeni çizgidir.
export function planAniHucresi(i: IsEmri, an: 'planBaslangic' | 'planBitis'): ReactNode {
  const zaman = i[an];
  if (i.durum === 'iptal' || zaman === undefined) return YOK;
  if (disIs(i)) return zaman === null ? YOK : `${an === 'planBaslangic' ? 'Gidiş' : 'Dönüş'} ${zamanMetni(zaman)}`;
  return zaman === null ? <span className="tc-ie-kaynak-bos">Planlanmadı</span> : zamanMetni(zaman);
}
export function planlananHucresi(i: IsEmri): ReactNode {
  if (i.fason !== null) return <span className="tc-ie-kaynak-bos">Fason</span>;
  if (i.planPaylari !== undefined) return planPaylari(i.planPaylari);
  return i.planlanan === undefined ? YOK : i.planlanan === null ? <span className="tc-ie-kaynak-bos">Planlanmadı</span> : i.planlanan.ad;
}
export function secilenHucresi(i: IsEmri, ek: ReactNode = null): ReactNode {
  const yazi = kaynakMetni(i);
  if (i.fason !== null) return <span className="tc-ie-kaynak-bos">Fason</span>;
  // Makinesi seçilmemiş iş istasyonun bütün makinelerinde görünür; istasyonsuz işte yazacak kaynak yoktur.
  if (yazi === null && i.istasyon === null) return null;
  // Bölünmüş işte seçilen paylardan biriyse plana uyar.
  const plandaki = i.planPaylari?.map((p) => p.kaynak) ?? (i.planlanan == null ? [] : [i.planlanan]);
  const farkli = plandaki.length > 0 && !plandaki.some((k) => k.tur === i.kaynak?.tur && k.id === i.kaynak.id);
  return (
    <span className="tc-ie-kaynaklar">
      <span className="tc-emir-yigin">
        {yazi === null ? <span className="tc-ie-kaynak-bos" title="Makine seçilmedi; istasyonun bütün makinelerinde görünür">Bütün istasyon</span> : <span>{yazi}</span>}
        {farkli && <Rozet ton="uyari" gorunum="cizgi">plandan farklı</Rozet>}
      </span>
      {ek}
    </span>
  );
}

// Emir sütunlarına iş emri hücresi yazar; sütunu olmayan değer boş kalır. Sıralama, süzgeç ve CSV emir satırınındır.
export function isEmriSutunlari(
  emirSutunlari: Sutun<IzlemeEmri>[],
  // 5656: adımın statüsü ve notu Adım Durumu matrisindedir; okunamıyorsa (yetki yok, henüz gelmedi) iş emrinin kendi durumu yazılır.
  durumlar: {
    matris: ReadonlyMap<number, MatrisEmri> | null; yazar: boolean;
    // Bekleyen işler gösterilirken işin düğmeleri kaydırmadan görünsün diye sütun malzemenin yanındadır.
    bekleyenOnde: boolean;
    // Toplu yazmada hazırlık maddesi seçiliyken dokunulacak hücre de öyle.
    hazirlikOnde: boolean;
    // 5655: adımın hazırlık hücresi ve adım süzgecine uyup uymadığı (süzgeç yoksa null).
    hazirlik: (k: Kalem) => ReactNode; uyar: ((k: Kalem) => boolean) | null;
  },
  duzenle: ((s: { i: IsEmri; emir: AdimliEmirAyrintisi; emirNo: string }) => void) | null,
): Sutun<EmirSatiri>[] {
  const kalem = (e: EmirSatiri, i: IsEmri): Kalem | null => {
    const m = durumlar.matris?.get(e.id);
    const a = m?.adimlar.find((x) => x.isEmriId === i.id);
    return m === undefined || a === undefined ? null : kalemKur(m, a);
  };
  const matrisAdimi = (e: EmirSatiri, i: IsEmri) => kalem(e, i)?.adim;
  const isHucresi: Record<string, (x: { i: IsEmri; emir: AdimliEmirAyrintisi }, e: EmirSatiri) => ReactNode> = {
    emirNo: ({ i }, e) => <span className="tc-emir-kod tc-emir-no">{isEmriNumarasi(e.emirNo, i.opNo)}</span>,
    // Malzeme sütununun iki satırı iş emrinde operasyon numarası ve operasyondur.
    parca: ({ i }) => <span className="tc-emir-yigin"><span className="tc-emir-kod">{i.dal?.kaynakOpNo == null ? kisaIsAdi({ opNo: i.opNo }) : `OP ${String(i.dal.kaynakOpNo)}`}</span><span>{`${i.tip.kod} ${i.ad}`}</span></span>,
    // 4607 a: SmartES emrinde adımın sayımı SmartES'ten mi CORE terminalinden mi gelir; durumun yanında yazılır.
    durum: ({ i, emir }, e) => {
      const adim = matrisAdimi(e, i);
      return (
        <span className="tc-ie-durum">
        {adim === undefined ? <Rozet ton={IS_EMRI_DURUMU[i.durum].ton}>{IS_EMRI_DURUMU[i.durum].etiket}</Rozet>
          : <StatuHucresi emirId={e.id} emirNo={e.emirNo} emirDurumu={e.durum} adim={adim} yazilir={durumlar.yazar} />}
        {emir.smartesKaynakli === true && (i.smartesBagli === true
          ? <span title="Sayım SmartES'ten gelir"><Rozet ton="bilgi" gorunum="cizgi">Sayım SmartES</Rozet></span>
          : <span title="Sayım CORE terminalinden girilir"><Rozet ton="tamam" gorunum="cizgi">Sayım CORE</Rozet></span>)}
      </span>
      );
    },
    sonDurum: ({ i }, e) => {
      const adim = matrisAdimi(e, i);
      return adim === undefined ? null
        : <SonDurumHucresi emirId={e.id} emirNo={e.emirNo} isEmriId={i.id} baslik={`${e.emirNo} · ${isAdi(i, i.ad)}`} sonDurum={adim.sonDurum} yazilir={durumlar.yazar} />;
    },
    adimDurumu: ({ i }, e) => { const k = kalem(e, i); return k !== null && durumlar.uyar?.(k) === true ? <span className="tc-as-uyan">Süzgece uyuyor</span> : null; },
    hazirlik: ({ i }, e) => { const k = kalem(e, i); return k === null ? null : durumlar.hazirlik(k); },
    saglam: ({ i }) => saglamHucresi(i),
    hurda: ({ i }) => hurdaHucresi(i),
    hatali: ({ i }) => hataliHucresi(i),
    istasyon: ({ i }) => i.istasyon?.ad ?? null,
    planBaslangic: ({ i }) => planAniHucresi(i, 'planBaslangic'),
    planBitis: ({ i }) => planAniHucresi(i, 'planBitis'),
    baslama: ({ i }) => zamanMetni(i.baslama),
    bitis: ({ i }) => zamanMetni(i.bitis),
  };
  // Parçanın satırı: hangi parça, kaç adet, ne durumda. Adet ilk işin hedefidir: sonraki işlerin hedefi önceki kayıplar kadar düşer.
  const parcaHucresi: Record<string, (g: ParcaGrubu, e: EmirSatiri) => ReactNode> = {
    emirNo: (g) => dalRozeti(g.dal),
    parca: (g, e) => { const m = g.malzeme ?? { kod: e.parcaNo, ad: e.parcaAd }; return <span className="tc-emir-yigin"><b className="tc-emir-kod">{m.kod}</b><span>{m.ad}</span></span>; },
    adet: (g, e) => { const n = g.dal === null ? e.adet : g.isler[0] === undefined ? null : matrisAdimi(e, g.isler[0])?.hedef ?? null; return n === null ? null : <span className="tc-parca-satir-adet">{n}</span>; },
    durum: (g) => parcaDurumu(g.isler),
  };
  // Başlık iki satır türünü birlikte adlandırır (emir ve iş emri aynı sütunda).
  const ortakBaslik: Record<string, string> = { emirNo: 'Emir / iş emri no', parca: 'Malzeme / operasyon' };
  const sarili = emirSutunlari.map((s): Sutun<EmirSatiri> => {
    const is = isHucresi[s.anahtar];
    return { ...s, baslik: ortakBaslik[s.anahtar] ?? s.baslik, ...(s.anahtar === 'durum' ? { kirilmaz: true } : {}), hucre: (e: EmirSatiri) => (e.altParca ? parcaHucresi[s.anahtar]?.(e.altParca, e) ?? null : e.ie ? (is ? is(e.ie, e) : null) : s.hucre(e)) };
  });
  const secilen = (x: { i: IsEmri; emir: AdimliEmirAyrintisi }, emirNo: string): ReactNode => {
    const { i } = x;
    const kalemli = duzenle !== null && x.emir.smartesKaynakli !== true && (i.durum === 'bekliyor' || i.durum === 'calisiyor') && i.fason === null
      && (i.kaynak !== null || i.istasyon !== null);
    // Satıra basmak emri açar; kalem yalnız pencereyi açar.
    return secilenHucresi(i, kalemli && (
      <Dugme simge="edit" className="tc-ie-kaynak-dugme" onClick={(o) => { o.stopPropagation(); duzenle({ ...x, emirNo }); }} aria-label={`${isEmriNumarasi(emirNo, i.opNo)} düzenle`} title="İş emrini düzenle" />
    ));
  };
  const planlanan: Sutun<EmirSatiri> = {
    anahtar: 'planlanan', baslik: 'Planlanan makine / kişi', kartta: true, kartTamSatir: true, suzgecsiz: true, csv: false,
    hucre: (e) => (e.ie ? planlananHucresi(e.ie.i) : bos(e)),
  };
  const secilenSutun: Sutun<EmirSatiri> = {
    anahtar: 'secilen', baslik: 'Seçilen makine / kişi', kirilmaz: true, kartta: true, kartTamSatir: true, suzgecsiz: true, csv: false, hucre: (e) => (e.ie ? secilen(e.ie, e.emirNo) : bos(e)),
  };
  const ekler: Sutun<EmirSatiri>[] = [planlanan, secilenSutun];
  const isEk: Sutun<EmirSatiri>[] = [
    { anahtar: 'bekleyen', baslik: 'Bekleyen', hizala: 'sag', mono: true, suzgecsiz: true, csv: false, hucre: (e) => (e.ie ? bekleyenHucresi(e.ie.i) : bos(e)) },
    { anahtar: 'sure', baslik: 'Süre (ayar + adet)', kirilmaz: true, suzgecsiz: true, csv: false, hucre: (e) => (e.ie ? sureOzeti(e.ie.i) ?? YOK : bos(e)) },
  ];
  const sonra = (anahtar: string, yeni: Sutun<EmirSatiri>[], l: Sutun<EmirSatiri>[]) => {
    const k = l.findIndex((s) => s.anahtar === anahtar);
    return k < 0 ? [...l, ...yeni] : [...l.slice(0, k + 1), ...yeni, ...l.slice(k + 1)];
  };
  // Arayüz 4659, 5655: kimlik, malzeme/operasyon, Durum, Son durum, Adımlar, Planlanan, Seçilen, Hazırlık önde; Rota ve Parça rev. onlardan sonra.
  const al = (l: Sutun<EmirSatiri>[], a: string) => l.filter((x) => x.anahtar === a);
  const sira = (l: Sutun<EmirSatiri>[]) => {
    const onde = [...(durumlar.hazirlikOnde ? al(l, 'hazirlik') : []), ...(durumlar.bekleyenOnde ? al(l, 'bekleyenIs') : [])];
    const tasinan = [...onde.map((x) => x.anahtar), 'rota', 'parcaRev', 'durum', 'sonDurum', 'adimDurumu', 'hazirlik'];
    const kalan = l.filter((x) => !tasinan.includes(x.anahtar));
    return sonra('parca', [...onde, ...al(l, 'durum'), ...al(l, 'sonDurum'), ...al(l, 'adimDurumu'), ...ekler, ...(durumlar.hazirlikOnde ? [] : al(l, 'hazirlik')), ...al(l, 'rota'), ...al(l, 'parcaRev')], kalan);
  };
  return sonra('hatali', isEk.slice(0, 1), sonra('bitis', isEk.slice(1), sira(sarili)));
}
