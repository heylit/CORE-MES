import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { SartnameKopyasi } from '#paylasilan/sozlesme/rota.ts';
import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { useYururlukOnayi, yururlukEngeli } from '../../../../ortak/yururluk/YururlukUyarisi.tsx';
import { anahtarlar as sartnameAnahtarlari } from '../sartnameler/veri.ts';
import { anahtarlar, RrHatasi, useRrKomutu, type KomutGovdesi, type RrDurumu, type RrVerisi } from '../veri.ts';
import type { RrYetkisi } from '../yetki.ts';
import {
  acikDallar, acikDalMetni, acikMi, acikRevizyon, adimSil, ayniIcerik, catalFarki, islemSuresiEksik, kaydetGovdesi, muayeneOperasyonuMu, revizyonlari, rotaEksikleri, rotaHataMetni, sirali, statuNo, topluSil, yenidenNumarala, yururlukteki,
  type Adim, type IsMerkezi, type Istasyon, type Makine, type Malzeme, type Operasyon, type Revizyon, type SartnameKaynagi,
} from './kurallar.ts';
import { BOS_BEKLEYEN, bekleyenBos, bekleyenSayisi, bekleyeniCevir, bekleyeniOnar, gecerliBekleyen, type Bekleyen } from './bekleyen.ts';
import { gecmisiSil, islemYaz, siradaki, siradakiUrun, type Gecmisler } from './gecmis.ts';
import { bekleyenYazilari, type TabloYazisi } from './rotaTablosu.ts';
import { kapaliyiCikar, sablonAdimlari, sablonuYerlestir, sureNotu, urundenAdimlar, type AcikKaynaklar, type EklemeKonumu, type RotaSablonu } from './sablonSecimi.ts';

// Rota düzenlemesi bugünkü bağlı ekranın yoludur (208 a): değişiklik yerel taslakta tutulur, 800 ms sonra sırayla rota modülüne yazılır
// (açık revizyon yoksa önce taslak açılır; onaydaki revizyon kilitlidir, kayıt onu geri çekmez). Eski sürümde yerel taslak atılır, ekran sunucudakini gösterir.
export const KAYIT_GECIKMESI = 800;
export const ESKI_SURUM_EKI = 'Rota başka yerde değişti; ekran güncellendi, değişikliğini yeniden yap.';

// baz ve bazNot: ilk değişiklikten önceki içerik. otomatik: taslağı kullanıcı bilerek değil, ilk alan değişikliği açar; yalnız öyle açılan
// taslağı geri alma siler. acikRevId: değişiklik başlarken açık olan revizyon; sonradan başkasının açtığı taslağın üstüne yazılmaz.
interface Taslak {
  adimlar: Adim[]; not: string; kaynakRevId: string | null; baz: Adim[]; bazNot: string; otomatik: boolean; geriDonus: boolean; acikRevId: string | null;
  taban: Taban | null;
}
// Değişikliğin üstüne kurulduğu açık revizyon. Kayıt bütün adımları yazar: ekran bu arada başkasının yazdığını okuduysa güncel sürümle
// göndermek onun işini silerdi. Ekipman ve şartname de sürümü ilerletir ama kaydın yazdığı içeriğe dokunmaz; bu yüzden içeriğe bakılır.
interface Taban { surum: number; adimlar: Adim[]; not: string }
const tabani = (r: Revizyon | null | undefined): Taban | null => (r ? { surum: r.surum, adimlar: r.data.steps, not: r.note } : null);
const ayniAdimlar = (a: readonly Adim[], b: readonly Adim[], op: (id: string) => Operasyon | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b) || ayniIcerik(a, b, op);
// Bu ekranın ilk değişiklikle açtığı taslak. surum bu ekranın son yazdığıdır; null ise taslakta rota adımı dışında ya da başkasının işi
// vardır, geri alma taslağı silmez. Sayfa yenilenince kayıt düşer: taslak artık önceden var sayılır (iş kaybına karşı güvenli taraf).
interface Acilan { baz: Adim[]; bazNot: string; kaynakRevId: string | null; surum: number | null }
// Alınan adımlarla gelmeyen şartnameler: ekrandaki kutu (kapatılınca gizli) ve sunucunun revizyon notuna eklediği cümle (oncekiNot -> not).
interface EksikKopya { revId: string; gizli: boolean; satirlar: { adimId: string; metin: string }[]; oncekiNot: string; not: string }

export type RevEylemi = 'gonder' | 'onayla' | 'yalnizOnayla' | 'geriGonder' | 'yururlugeAl' | 'sil';
const EYLEMLER: Readonly<Record<RevEylemi, { ad: string; ek?: KomutGovdesi; baslik: string }>> = {
  gonder: { ad: 'rota-onaya-gonder', baslik: 'Onaya gönderilemedi' },
  geriGonder: { ad: 'rota-geri-gonder', baslik: 'Taslağa döndürülemedi' },
  onayla: { ad: 'rota-onayla', ek: { yururlugeAl: true }, baslik: 'Onaylanamadı' },
  yalnizOnayla: { ad: 'rota-onayla', ek: { yururlugeAl: false }, baslik: 'Onaylanamadı' },
  yururlugeAl: { ad: 'rota-yururluge-al', baslik: 'Yürürlüğe alınamadı' },
  sil: { ad: 'rota-iptal', baslik: 'Taslak silinemedi' },
};
const EKSIK_ILETISI: Partial<Record<RevEylemi, string>> = {
  gonder: 'onaya gönderilmedi', onayla: 'onaylanmadı', yalnizOnayla: 'onaylanmadı', yururlugeAl: 'yürürlüğe alınmadı',
};
function basariMetni(e: RevEylemi, kod: string, no: string): string {
  switch (e) {
    case 'gonder': return `${kod} Rev ${no} onaya gönderildi.`;
    case 'geriGonder': return `${kod} Rev ${no} taslağa döndü.`;
    case 'onayla': return `${kod} Rev ${no} yürürlüğe girdi. Plan ve Kanban bu revizyonla hesaplanıyor.`;
    case 'yalnizOnayla': return `Rev ${no} onaylandı (yürürlüğe alınmadı). Emirlere sabitleyebilir ya da istediğinde yürürlüğe alabilirsin.`;
    case 'yururlugeAl': return `${kod} Rev ${no} yürürlüğe alındı. Önceki revizyon "Onaylı" olarak duruyor; istediğinde ona geri geçebilirsin.`;
    case 'sil': return 'Taslak revizyon silindi; yürürlükteki rota gösteriliyor.';
  }
}

const revSonucu = (v: unknown): { id: string; surum: number } => {
  const o = (v ?? {}) as { id?: unknown; surum?: unknown };
  if ((typeof o.id !== 'number' && typeof o.id !== 'string') || typeof o.surum !== 'number') throw new Error('Rota modülünün cevabı okunamadı.');
  return { id: String(o.id), surum: o.surum };
};

let sayac = 0;
// Yeni adımın ekrandaki geçici kimliği; sunucu kaydette `o<OP no>` verir.
export const yeniKimlik = (): string => `y-${String(++sayac)}`;

export interface Haritalar {
  malzeme: ReadonlyMap<string, Malzeme>;
  op: ReadonlyMap<string, Operasyon>;
  istasyon: ReadonlyMap<string, Istasyon>;
  isMerkezi: ReadonlyMap<string, IsMerkezi>;
  makineler: (istasyonId: string | null) => Makine[];
  makineIstasyonu: (makineId: string) => string | null;
  acik: AcikKaynaklar;
}

export function haritalarKur(d: RrDurumu): Haritalar {
  const makineler = d.machines ?? [];
  const kimlikler = (l: readonly { id: string }[] | null | undefined) => (l === null || l === undefined ? null : new Set(l.map((x) => x.id)));
  return {
    malzeme: new Map((d.items ?? []).map((m) => [m.id, m])),
    op: new Map((d.opdefs ?? []).map((o) => [o.id, o])),
    istasyon: new Map((d.stations ?? []).map((s) => [s.id, s])),
    isMerkezi: new Map((d.wcs ?? []).map((w) => [w.id, w])),
    makineler: (sid) => (sid === null ? [] : makineler.filter((m) => m.stationId === sid)),
    makineIstasyonu: (id) => makineler.find((m) => m.id === id)?.stationId ?? null,
    // Durum makine, kişi, firma, malzeme ve yerin yalnız kullanımdakini verir; istasyonu hepsini verir. Kesik malzeme listesinde olmayan
    // kart kapalı sayılmaz.
    acik: {
      istasyon: kimlikler(d.stations?.filter((x) => x.aktif)), makine: kimlikler(d.machines), kisi: kimlikler(d.people), firma: kimlikler(d.fasonFirms),
      malzeme: d.malzemeKesildi === true ? null : kimlikler(d.items), yer: kimlikler(d.adimYerleri),
    },
  };
}

export function useRotaDuzeni(
  veri: RrVerisi, yetki: RrYetkisi, adimaGit: (urunId: string, adimId: string) => void,
  kimlikDegisti: (urunId: string, yeniKimligi: (adimId: string) => string) => void,
) {
  const komut = useRrKomutu();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yururlukOnayi = useYururlukOnayi((x) => (x instanceof RrHatasi ? x.cevap : null));
  const [, ciz] = useReducer((x: number) => x + 1, 0);
  // Komutun getirdiği durum, sorgu onu ekrana verene dek buradan okunur: yerel taslak silinince bir an eski rota çizilir, yeni eklenen
  // satır kaybolup geri gelir ve içindeki imleç düşerdi.
  const [taze, setTaze] = useState<{ onceki: RrDurumu; durum: RrDurumu } | null>(null);
  const d = taze?.onceki === veri.durum ? taze.durum : veri.durum;
  const verilen = useRef(veri.durum);
  useEffect(() => { verilen.current = veri.durum; }, [veri.durum]);
  const h = useMemo(() => haritalarKur(d), [d]);
  // Zamanlayıcı ve kayıt sırası eski çizimin kapanışından çalışır: güncel durum buradan okunur (komut sonrası önbellek de buraya yazılır).
  const durumRef = useRef(d);
  useEffect(() => { durumRef.current = d; }, [d]);
  const taslaklar = useRef(new Map<string, Taslak>());
  const gecmisler = useRef<Gecmisler>(new Map());
  // Geri alma geçmişinin dayandığı kayıtlı adımlar: bu ekranın son okuduğu ya da yazdığı.
  const gecmisTabani = useRef(new Map<string, readonly Adim[]>());
  // Cevabı gelmeyen son kaydın içeriği: sunucuda o duruyorsa yazan bu ekrandır.
  const cevapsizKayit = useRef(new Map<string, Pick<Taban, 'adimlar' | 'not'>>());
  // Son kaydı başkasının değişikliğiyle çakışan ürünler.
  const cakisanlar = useRef(new Set<string>());
  const islemSayaci = useRef(0);
  const bekleyenler = useRef(new Map<string, Bekleyen>());
  // Bekleyenlerin ait olduğu adımlar. Rota bu ekran dışında değişince aynı numarada başka adım durabilir; yer buna bakılarak bulunur.
  const bekleyenTabani = useRef(new Map<string, readonly Adim[]>());
  // Tablodan yazılıp henüz kaydedilmeyenler; kayıt sürüm çakışmasıyla düşerse `dusenler`e geçer ve kişi güncel rotaya yeniden uygulayabilir.
  const tabloYazilari = useRef(new Map<string, { islem: number; yazilar: TabloYazisi[] }[]>());
  const dusenler = useRef(new Map<string, TabloYazisi[]>());
  // Son toplu yazma: kaç parçası kaydedildi satırı bundan okunur.
  const sonToplu = useRef<readonly string[]>([]);
  const hatalar = useRef(new Map<string, string>());
  const revSecimi = useRef(new Map<string, string>());
  // 3247 a: ürünün sekmesi seçili Standart dışı rotası; yoksa Standart.
  const rotaSecimi = useRef(new Map<string, string>());
  const acilanlar = useRef(new Map<string, Acilan>());
  const silinen = useRef(new Set<string>());
  // Yeni adımın geçici kimliği kayıtta `o<OP no>` olur. Tablo satırı eski kimliğiyle anılır; yoksa kayıt gelince satır yeniden kurulur ve
  // içinde yazılan alanın imleci ile yazılanı kaybolur.
  const satirKimlikleri = useRef(new Map<string, { revId: string | null; adlar: ReadonlyMap<string, string> }>());
  // Alınan adımın şartname kaynağı kayıttan sonra da bilinir: geri alınıp yinelenen adım şartnamesini yeniden getirir.
  const sartnameKaynaklari = useRef(new Map<string, { revId: string; adimlar: ReadonlyMap<string, SartnameKaynagi> }>());
  const eksikKopyalar = useRef(new Map<string, EksikKopya[]>());
  const kopyaIletileri = useRef(new Map<string, (k: SartnameKopyasi | null) => void>());
  const zamanlar = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const kuyruk = useRef<Promise<void>>(Promise.resolve());
  const [sonDegisiklik, setSonDegisiklik] = useState<{ urunId: string; metin: string; zaman: number } | null>(null);
  const [mesgul, setMesgul] = useState(false);
  // 2542 E: taşıma bir dalın çatal ya da birleşme yerini değiştirecekse önce onay istenir; ekran tasimaOnayi'nı pencereyle gösterir.
  const [tasimaOnayi, setTasimaOnayi] = useState<{ id: string; once: Adim[]; yeni: Adim[]; metin: string; farklar: string[] } | null>(null);

  // Ekrandan çıkarken bekleyen değişiklik gönderilir; sekme kapanırken gönderim yetişmeyebilir, tarayıcı sorar.
  const bekleyeniGonder = useRef<() => void>(() => undefined);
  useEffect(() => {
    const sor = (e: BeforeUnloadEvent) => { if (taslaklar.current.size > 0 || dusenler.current.size > 0 || [...bekleyenler.current.values()].some((b) => bekleyenSayisi(b) > 0)) e.preventDefault(); };
    window.addEventListener('beforeunload', sor);
    return () => { window.removeEventListener('beforeunload', sor); bekleyeniGonder.current(); };
  }, []);

  const opAdi = (id: string): string | null => h.op.get(id)?.name ?? null;
  const muayeneTipi = (id: string): boolean => muayeneOperasyonuMu(h.op.get(id));
  const malzemeVar = (id: string): boolean => h.malzeme.has(id);
  const aktifRota = (id: string): string | null => rotaSecimi.current.get(id) ?? null;
  const revler = (id: string, durum: RrDurumu = d): Revizyon[] => revizyonlari(durum.routeRevs, id, aktifRota(id));
  const rotaGovdesi = (id: string): KomutGovdesi => { const r = aktifRota(id); return r === null ? {} : { rotaId: Number(r) }; };
  const seciliRev = (id: string): Revizyon | null => {
    const s = revSecimi.current.get(id);
    return s === undefined ? null : revler(id).find((r) => r.id === s) ?? null;
  };
  // Gösterilen revizyon: seçilen, yoksa açık revizyon, yoksa yürürlükteki.
  const gorulen = (id: string): Revizyon | null => {
    const rs = revler(id);
    return seciliRev(id) ?? acikRevizyon(rs) ?? yururlukteki(rs);
  };
  // Seçilen kapalı revizyon (onaylı, yürürlükte) salt gösterilir; öteki durumda yerel taslak önce gelir.
  const adimlar = (id: string): Adim[] => {
    const s = seciliRev(id);
    if (s && !acikMi(s.status)) return s.data.steps;
    return taslaklar.current.get(id)?.adimlar ?? gorulen(id)?.data.steps ?? (aktifRota(id) === null ? d.routes?.[id]?.steps : undefined) ?? [];
  };
  const taslakVar = (id: string): boolean => taslaklar.current.has(id);
  const bekleyen = (id: string): Bekleyen => gecerliBekleyen(bekleyenler.current.get(id) ?? BOS_BEKLEYEN, adimlar(id));
  const bekleyenYaz = (id: string, b: Bekleyen) => { if (bekleyenBos(b)) bekleyenler.current.delete(id); else bekleyenler.current.set(id, b); };
  const gecmisYaz = (id: string, once: Adim[]) => { islemYaz(gecmisler.current, ++islemSayaci.current, [{ id, adimlar: once, bekleyen: bekleyen(id) }]); };
  const duzenlenebilir = (id: string): boolean => {
    const m = h.malzeme.get(id);
    if (!yetki.rotaYaz || !m || m.type === 'ham') return false;
    // Açık revizyonu olmayan üründe ilk düzenleme taslak açar (3165 a): taslak açma eylemi de gerekir.
    const acik = acikRevizyon(revler(id));
    if (!yetki.rotaTaslakAc && acik === null) return false;
    if (acik?.status === 'onay') return false;
    const s = seciliRev(id);
    return !(s && !acikMi(s.status) && (acik !== null || taslakVar(id)));
  };
  // Alanlar neden kapalı; açıksa null.
  const kilitNedeni = (id: string): string | null => {
    if (duzenlenebilir(id)) return null;
    const acik = acikRevizyon(revler(id));
    if (!yetki.rotaYaz || (!yetki.rotaTaslakAc && acik === null)) return 'Rota yalnız gösteriliyor; değiştirme yetkin yok.';
    if (acik?.status === 'onay') return `Rev ${acik.no} onay bekliyor; onaylanana ya da düzeltmeye geri gönderilene dek değişmez.`;
    return 'Bu revizyon salt gösteriliyor; değiştirmek için açık taslağı seç.';
  };
  // Bu ekranın ilk değişiklikle açtığı taslağın bandı: açılan, kaynak ve yürürlükteki revizyon.
  const acilanTaslak = (id: string): { rev: Revizyon; kaynakNo: string | null; yururlukteNo: string | null } | null => {
    const rs = revler(id);
    const rev = acikRevizyon(rs);
    const k = rev?.status === 'taslak' ? acilanlar.current.get(rev.id) : undefined;
    if (!rev || !k) return null;
    return { rev, kaynakNo: rs.find((x) => x.id === k.kaynakRevId)?.no ?? null, yururlukteNo: yururlukteki(rs)?.no ?? null };
  };

  const gonder = async (ad: string, govde: KomutGovdesi) => {
    const c = await komut.mutateAsync({ ad, govde });
    if (c.durum) { durumRef.current = c.durum; setTaze({ onceki: verilen.current, durum: c.durum }); }
    return c;
  };

  // Kayıt sonucu tek adımda işlenir ve hemen çizilir. Yerel taslak silinip ekran eski rotada kalsaydı arada basılan tuş eski adımların üstüne
  // yazardı: ya yeni yazılan düşer ya da az önce kaydedilen eskiye dönerdi.
  const sonucuCiz = (isle: () => void) => {
    flushSync(() => {
      setTaze({ onceki: verilen.current, durum: durumRef.current });
      isle();
      setMesgul(false);
      ciz();
    });
  };

  const hataYaz = (id: string, metin: string) => { hatalar.current.set(id, metin); bildir('hata', metin); };

  // Yerel değişiklik bırakılır, değişiklikten önce gösterilen revizyona dönülür.
  const yereliBirak = (id: string, kaynakRevId: string | null) => {
    taslaklar.current.delete(id);
    hatalar.current.delete(id);
    const rs = revler(id, durumRef.current);
    if (kaynakRevId !== null && acikRevizyon(rs) === null && yururlukteki(rs)?.id !== kaynakRevId && rs.some((r) => r.id === kaynakRevId)) {
      revSecimi.current.set(id, kaynakRevId);
    }
    setSonDegisiklik(null);
  };

  // Satır adları revizyonundur: başka revizyonda aynı kimlik başka adımdır.
  const satirAdi = (id: string, revId: string | null, adimId: string): string => {
    const k = satirKimlikleri.current.get(id);
    return k?.revId === revId ? k.adlar.get(adimId) ?? adimId : adimId;
  };
  // Adım kimliği revizyonun içindedir: başka revizyonun kaynağı okunmaz.
  const sartnameKaynagiOku = (id: string, revId: string | null): ReadonlyMap<string, SartnameKaynagi> | undefined => {
    const k = sartnameKaynaklari.current.get(id);
    return k?.revId === revId ? k.adimlar : undefined;
  };
  // Sunucu her kayıtta OP numarasını ve onunla kimliği sıradan yeniden dizer (3252 b): eski numara artık başka adımın olabilir. Geri alma
  // geçmişi, kayıt sürerken değişen taslak, onay bekleyen taşıma ve seçim yeni numaraya çevrilir. Yazılanda olmayan adım yeni adım sayılır.
  const numaralariTasi = (id: string, eskiRev: string | null, eski: readonly Adim[], yeniRev: string | null, yazilan: readonly Adim[]) => {
    if (eski.length !== yazilan.length) return;
    if (bekleyenTabani.current.has(id)) bekleyenTabani.current.set(id, yazilan);
    const eskiKaynaklar = sartnameKaynagiOku(id, eskiRev);
    const kaynaklar = new Map(eski.flatMap((e, i) => { const k = e.sartnameKaynagi ?? eskiKaynaklar?.get(e.id); const y = yazilan[i]; return k && y ? [[y.id, k] as const] : []; }));
    if (kaynaklar.size > 0 && yeniRev !== null) sartnameKaynaklari.current.set(id, { revId: yeniRev, adimlar: kaynaklar }); else sartnameKaynaklari.current.delete(id);
    satirKimlikleri.current.set(id, { revId: yeniRev, adlar: new Map(yazilan.map((y, i) => { const e = eski[i]?.id ?? y.id; return [y.id, satirAdi(id, eskiRev, e)]; })) });
    if (eski.every((e, i) => e.id === yazilan[i]?.id)) return;
    const yeni = new Map(eski.map((e, i) => [e.id, yazilan[i]]));
    const silinenler = new Map<string, string>();
    const cevir = (l: readonly Adim[]): Adim[] => l.map((a) => {
      const y = yeni.get(a.id);
      if (y) return { ...a, id: y.id, opNo: y.opNo, ...(y.operasyonId === undefined ? {} : { operasyonId: y.operasyonId }) };
      if (a.opNo === null) return a;
      const ad = silinenler.get(a.id) ?? yeniKimlik();
      silinenler.set(a.id, ad);
      return { ...a, id: ad, opNo: null };
    });
    const adCevir = (a: string) => yeni.get(a)?.id ?? silinenler.get(a) ?? a;
    const g = gecmisler.current.get(id);
    if (g) {
      const kayit = (k: (typeof g.u)[number]) => ({ ...k, adimlar: cevir(k.adimlar), bekleyen: bekleyeniCevir(k.bekleyen, adCevir) });
      gecmisler.current.set(id, { u: g.u.map(kayit), r: g.r.map(kayit) });
    }
    const t = taslaklar.current.get(id);
    if (t) t.adimlar = cevir(t.adimlar);
    const b = bekleyenler.current.get(id);
    if (b) bekleyenler.current.set(id, bekleyeniCevir(b, adCevir));
    for (const k of eksikKopyalar.current.get(id) ?? []) k.satirlar = k.satirlar.map((x) => ({ ...x, adimId: yeni.get(x.adimId)?.id ?? x.adimId }));
    setTasimaOnayi((x) => (x?.id === id ? { ...x, yeni: cevir(x.yeni) } : x));
    kimlikDegisti(id, (a) => yeni.get(a)?.id ?? a);
  };

  const dusenlereKat = (id: string, l: readonly TabloYazisi[]) => { if (l.length > 0) dusenler.current.set(id, [...(dusenler.current.get(id) ?? []), ...l]); };
  // Yerel değişikliği olmayan rota başka yerde değişip adımları kaydıysa bekleyen hücreler eski yerinde durmaz: kaydolmayan yazılar arasına geçer.
  useEffect(() => {
    let dustu = false;
    for (const [id, b] of bekleyenler.current) {
      const s = seciliRev(id);
      if (s && !acikMi(s.status)) continue;
      const simdi = adimlar(id);
      const taban = bekleyenTabani.current.get(id);
      const imza = (l: readonly Adim[]) => JSON.stringify(sirali(l).map((a) => [a.id, a.opId]));
      if (taslakVar(id) || taban === undefined || imza(taban) === imza(simdi)) { bekleyenTabani.current.set(id, simdi); continue; }
      dusenlereKat(id, bekleyenYazilari({ adimlar: taban, bekleyen: b }));
      bekleyenler.current.delete(id);
      bekleyenTabani.current.delete(id);
      gecmisiSil(gecmisler.current, id);
      dustu = true;
    }
    if (dustu) { bildir('uyari', 'Rota başka yerde değişti; tabloda yazılmayan hücreler listeye alındı.'); ciz(); }
  });

  // Başkasının değiştirdiği taslakta eski adımlara dönmek onun işini silerdi: geçmiş onunla birlikte düşer.
  useEffect(() => {
    let dustu = false;
    for (const id of [...gecmisler.current.keys()]) {
      const taban = gecmisTabani.current.get(id);
      const acik = acikRevizyon(revler(id));
      if (taslakVar(id) || taban === undefined || acik === null || ayniAdimlar(taban, acik.data.steps, (o) => h.op.get(o))) continue;
      gecmisiSil(gecmisler.current, id);
      dustu = true;
    }
    if (dustu) { bildir('uyari', 'Rota başka yerde değişti; önceki değişikliklerin artık geri alınamaz.'); ciz(); }
  });

  const kaynakliAdimlar = (id: string): Adim[] => {
    const k = sartnameKaynagiOku(id, gorulen(id)?.id ?? null);
    return k === undefined ? adimlar(id) : adimlar(id).map((a) => { const s = a.sartnameKaynagi ?? k.get(a.id); return s ? { ...a, sartnameKaynagi: s } : a; });
  };

  // Kaydedilen adımların şartname sonucu: gelmeyenler kutuya yazılır, kopyanın bekleyen bildirimi sonuçla verilir.
  const sartnameSonucu = (id: string, t: Taslak, rev: Revizyon | undefined, kopya: SartnameKopyasi | null) => {
    const gelmeyen = kopya?.gelmeyen ?? [];
    if (gelmeyen.length > 0 && rev) {
      const not = rev.note;
      eksikKopyalar.current.set(id, [...(eksikKopyalar.current.get(id) ?? []), {
        revId: rev.id, gizli: false, oncekiNot: t.not, not, satirlar: gelmeyen.map((g) => ({
          adimId: rev.data.steps.find((s) => s.opNo === g.opNo)?.id ?? '', metin: `OP ${String(g.opNo)} ${g.adim}: Şartname: ${g.sartname ?? 'okunamadı'} (${g.neden})`,
        })),
      }]);
      const yeni = taslaklar.current.get(id);
      if (yeni && yeni !== t && yeni.not === t.not) yeni.not = not;
    }
    const ileti = kopyaIletileri.current.get(id);
    kopyaIletileri.current.delete(id);
    if (ileti) ileti(kopya);
    else if (gelmeyen.length > 0) bildir('uyari', `${String(gelmeyen.length)} şartname adımıyla gelmedi; nedeni rotanın üstünde yazıyor.`);
  };
  const kopyayiUnut = (id: string) => { eksikKopyalar.current.delete(id); kopyaIletileri.current.delete(id); sartnameKaynaklari.current.delete(id); };

  // Yerel değişiklik başkasının kaydettiğinin üstüne yazılmaz: bırakılır, tabloya yazılan yeniden uygulanmak üzere listeye geçer.
  const cakismayiIsle = (id: string, t: Taslak, acikId: string | null, metin: string) => {
    cakisanlar.current.add(id);
    cevapsizKayit.current.delete(id);
    sonucuCiz(() => {
      // Geri alınmış yazma düşen sayılmaz.
      const duran = new Set(gecmisler.current.get(id)?.u.map((x) => x.islem));
      const b = bekleyen(id);
      // Bekleyen satırın son hâli bekleyenlerdedir; adımın yeni yazılmış hücresi ise yazıda durur.
      const yazilan = (tabloYazilari.current.get(id) ?? []).filter((x) => duran.has(x.islem)).flatMap((x) => x.yazilar)
        .filter((y) => !b.satirlar.some((s) => s.kimlik === (y.girenSatiri ?? y.adimId)));
      const dusen = [...yazilan, ...bekleyenYazilari({ adimlar: (taslaklar.current.get(id) ?? t).adimlar, bekleyen: b }).filter((y) => y.tur === 'yeni' || y.girenSatiri !== null
        || !yazilan.some((x) => x.adimId === y.adimId && x.giren === y.giren && Object.keys(y.hucreler).every((s) => x.hucreler[s] === y.hucreler[s])))];
      dusenlereKat(id, dusen);
      tabloYazilari.current.delete(id);
      taslaklar.current.delete(id);
      bekleyenler.current.delete(id);
      bekleyenTabani.current.delete(id);
      gecmisiSil(gecmisler.current, id);
      hatalar.current.delete(id);
      if (acikId !== null) acilanlar.current.delete(acikId);
      bildir('hata', `${metin} ${ESKI_SURUM_EKI}`);
    });
  };

  async function kaydetBir(id: string): Promise<void> {
    const t = taslaklar.current.get(id);
    if (!t) return;
    // Kayıt sürerken gelen yeni yazılar bu kaydın değildir; başarıda yalnız gönderilenler düşer, yoksa sonraki çakışma kaydedilmiş satırı yeniden eklerdi.
    const gonderilen = new Set((tabloYazilari.current.get(id) ?? []).map((x) => x.islem));
    const durum = durumRef.current;
    const opBul = (o: string) => (durum.opdefs ?? []).find((x) => x.id === o);
    try {
      kaydetGovdesi(t.adimlar, [], opBul);
    } catch (e) {
      hataYaz(id, (e as Error).message);
      ciz();
      return;
    }
    const rs = revler(id, durum);
    const acik = acikRevizyon(rs);
    if (!acik && t.otomatik && t.not.trim() === t.bazNot.trim() && ayniIcerik(t.adimlar, t.baz, opBul)) {
      yereliBirak(id, t.kaynakRevId);
      ciz();
      return;
    }
    const kayit = acik ? acilanlar.current.get(acik.id) : undefined;
    if (acik?.status === 'onay') {
      hataYaz(id, `Rev ${acik.no} onaya gönderilmiş; son değişikliğin kaydedilmedi. Düzeltmeye geri gönderilince yeniden dene ya da değişikliği bırak.`);
      ciz();
      return;
    }
    if (acik && !kayit && acik.id !== t.acikRevId) {
      hataYaz(id, `Bu rotaya başka biri Rev ${acik.no} taslağını açmış; değişikliğin onun üstüne yazılmadı. Değişikliği bırakıp o taslakta sürdür.`);
      ciz();
      return;
    }
    // Sunucudaki, bu ekranın yazacağıyla aynıysa silinecek iş yoktur (cevabı kaybolan kayıt böyle okunur).
    const cevapsiz = cevapsizKayit.current.get(id);
    const kendiYazdigi = (r: Revizyon) => cevapsiz !== undefined && r.note.trim() === cevapsiz.not.trim() && ayniAdimlar(cevapsiz.adimlar, r.data.steps, opBul);
    const degismis = (taban: Taban, r: Revizyon) => !kendiYazdigi(r) && ((r.note.trim() !== taban.not.trim() && r.note.trim() !== t.not.trim())
      || (!ayniAdimlar(taban.adimlar, r.data.steps, opBul) && !ayniAdimlar(t.adimlar, r.data.steps, opBul)));
    if (acik && t.taban && acik.surum !== t.taban.surum && degismis(t.taban, acik)) {
      cakismayiIsle(id, t, acik.id, 'Değişikliğin kaydedilmedi.');
      return;
    }
    // Taslağa bu ekran dışında yazıldıysa (ekipman, şartname, başka kişi) sürüm ilerlemiştir: geri alma eski değerleri yazar, taslağı silmez.
    if (acik && kayit && acik.surum !== kayit.surum) kayit.surum = null;
    const silinir = acik && kayit?.surum != null && t.geriDonus && t.not.trim() === kayit.bazNot.trim() && ayniIcerik(t.adimlar, kayit.baz, opBul);
    // Yarım kalan dal sunucuya gitmez: birleşeceği adım seçilince planlanan kayıt hepsini yazar.
    if (!silinir && acikDallar(t.adimlar).length > 0) { ciz(); return; }
    setMesgul(true);
    try {
      if (silinir) {
        await gonder('rota-iptal', { revizyonId: Number(acik.id), surum: kayit.surum });
        sonucuCiz(() => {
          acilanlar.current.delete(acik.id);
          gecmisTabani.current.set(id, kayit.baz);
          // Yineleme yeni taslağı yürürlüktekinden açar: geçmiş onun numaralarına döner.
          if (kayit) numaralariTasi(id, acik.id, sirali(t.adimlar), kayit.kaynakRevId, sirali(kayit.baz));
          // Silme sürerken yinelenen değişiklik kalır; sıradaki kayıt yeni taslak açar.
          if (taslaklar.current.get(id) === t) yereliBirak(id, kayit.kaynakRevId);
          bildir('tamam', `Değişiklikler geri alındı, Rev ${acik.no} taslağı silindi.`);
        });
        return;
      }
      let revId: string; let surum: number; let opNolar: number[];
      if (!acik) {
        const kaynak = rs.find((r) => r.id === t.kaynakRevId && !acikMi(r.status)) ?? yururlukteki(rs);
        const c = await gonder('rota-taslak-ac', {
          urunId: Number(id), kaynak: kaynak ? { tur: 'revizyon', revizyonId: Number(kaynak.id) } : { tur: 'bos' }, ...rotaGovdesi(id),
        });
        const s = revSonucu(c.sonuc);
        revId = s.id; surum = s.surum; opNolar = kaynak ? kaynak.data.steps.map((x) => x.opNo) : [];
        if (t.otomatik) acilanlar.current.set(revId, { baz: t.baz, bazNot: t.bazNot, kaynakRevId: kaynak?.id ?? null, surum });
        t.acikRevId = revId;
        t.taban = tabani(revler(id, durumRef.current).find((r) => r.id === revId));
        const adlar = satirKimlikleri.current.get(id);
        if (adlar && adlar.revId === (kaynak?.id ?? null)) adlar.revId = revId;
        const yeni = taslaklar.current.get(id);
        if (yeni) { yeni.acikRevId = revId; yeni.taban = t.taban; }
      } else {
        revId = acik.id; surum = acik.surum; opNolar = acik.data.steps.map((x) => x.opNo);
      }
      cevapsizKayit.current.set(id, { adimlar: t.adimlar, not: t.not });
      const k = await gonder('rota-kaydet', { revizyonId: Number(revId), surum, aciklama: t.not.trim() || null, adimlar: kaydetGovdesi(t.adimlar, opNolar, opBul) });
      cevapsizKayit.current.delete(id);
      sonucuCiz(() => {
        const acilan = acilanlar.current.get(revId);
        if (acilan?.surum != null) acilan.surum = revSonucu(k.sonuc).surum;
        const yazilanRev = revler(id, durumRef.current).find((r) => r.id === revId);
        const yazilan = yazilanRev ? sirali(yazilanRev.data.steps) : [];
        // Okunan sürüm bu kaydınki değilse araya başkası yazmıştır: sıradaki değişiklik bu ekranın yazdığına dayanır.
        const yazilanSurum = revSonucu(k.sonuc).surum;
        const taban = yazilanRev?.surum === yazilanSurum ? tabani(yazilanRev) : { surum: yazilanSurum, adimlar: t.adimlar, not: t.not };
        gecmisTabani.current.set(id, taban?.adimlar ?? t.adimlar);
        const sonraki = taslaklar.current.get(id);
        if (sonraki && sonraki !== t) sonraki.taban = taban;
        if (yazilanRev) numaralariTasi(id, revId, sirali(t.adimlar), revId, yazilan);
        // Şartnameler OP numarasıyla okunur: numarası değişen ya da yeni adım varsa eski okuma başka adımı gösterirdi.
        if (sirali(t.adimlar).some((a, i) => a.opNo !== yazilan[i]?.opNo)) void istemci.invalidateQueries({ queryKey: sartnameAnahtarlari.revizyon(Number(revId)) });
        sartnameSonucu(id, t, yazilanRev, (k.sonuc as { sartnameKopyasi?: SartnameKopyasi } | null)?.sartnameKopyasi ?? null);
        // Kayıt sürerken yeni değişiklik geldiyse taslak kalır; sıradaki kayıt onu yazar.
        if (taslaklar.current.get(id) === t) taslaklar.current.delete(id);
        const kalanYazilar = (tabloYazilari.current.get(id) ?? []).filter((x) => !gonderilen.has(x.islem));
        if (kalanYazilar.length === 0) tabloYazilari.current.delete(id); else tabloYazilari.current.set(id, kalanYazilar);
        hatalar.current.delete(id);
      });
    } catch (e) {
      const k = e instanceof RrHatasi ? e : null;
      const metin = `${silinir ? 'Taslak silinemedi: ' : ''}${rotaHataMetni(k?.message ?? (e as Error).message, k?.alan ?? null, t.adimlar, opAdi)}`;
      if (k?.eskiSurum) {
        // Yerel hâl güncel rota gelene dek durur: arada yazılan eski adımların üstüne kurulup yeni sürümle giderse başkasının işi silinirdi.
        await istemci.invalidateQueries({ queryKey: anahtarlar.veri });
        durumRef.current = istemci.getQueryData<RrVerisi>(anahtarlar.veri)?.durum ?? durumRef.current;
        cakismayiIsle(id, t, acik?.id ?? null, metin);
      } else {
        hataYaz(id, metin);
      }
    } finally {
      setMesgul(false);
      ciz();
    }
  }

  // Kaydı bekleten dallar: yalnız yerel değişiklik varken.
  const dalBekleyen = (id: string): string[] => acikDallar(taslaklar.current.get(id)?.adimlar ?? []);
  const kaydetSirala = (id: string): Promise<void> => {
    kuyruk.current = kuyruk.current.then(() => kaydetBir(id));
    return kuyruk.current;
  };
  useEffect(() => {
    bekleyeniGonder.current = () => {
      zamanlar.current.forEach((z) => { clearTimeout(z); });
      zamanlar.current.clear();
      // Zamanlayıcısı bitmiş ama yazılamamış değişiklik de gönderilir.
      for (const id of taslaklar.current.keys()) void kaydetSirala(id);
    };
  });
  const planla = (id: string) => {
    const z = zamanlar.current.get(id);
    if (z !== undefined) clearTimeout(z);
    zamanlar.current.set(id, setTimeout(() => { zamanlar.current.delete(id); void kaydetSirala(id); }, KAYIT_GECIKMESI));
  };
  // Bekleyen kayıt hemen gönderilir ve sıranın bitmesi beklenir (onay eylemlerinden önce).
  const hemenKaydet = (id: string): Promise<void> => {
    const z = zamanlar.current.get(id);
    if (z !== undefined) { clearTimeout(z); zamanlar.current.delete(id); }
    return taslaklar.current.has(id) ? kaydetSirala(id) : kuyruk.current;
  };

  const taslakYaz = (id: string, yeni: Adim[], ek: { not?: string; kaynakRevId?: string | null; bilerek?: boolean; geriDonus?: boolean } = {}) => {
    const V = gorulen(id);
    const acik = acikRevizyon(revler(id));
    const eski = taslaklar.current.get(id);
    const kayit = acik ? acilanlar.current.get(acik.id) : undefined;
    const bazNot = eski?.bazNot ?? kayit?.bazNot ?? V?.note ?? '';
    taslaklar.current.set(id, {
      adimlar: yeni, not: ek.not ?? eski?.not ?? V?.note ?? '', bazNot, baz: eski?.baz ?? kayit?.baz ?? adimlar(id),
      kaynakRevId: ek.kaynakRevId !== undefined ? ek.kaynakRevId : eski?.kaynakRevId ?? kayit?.kaynakRevId ?? V?.id ?? null,
      otomatik: ek.bilerek ? false : eski?.otomatik ?? (acik === null || kayit !== undefined),
      geriDonus: ek.geriDonus === true, acikRevId: eski ? eski.acikRevId : acik?.id ?? null,
      taban: eski ? eski.taban : tabani(acik),
    });
    if (!eski) gecmisTabani.current.set(id, V?.data.steps ?? []);
    if (V && !acikMi(V.status)) revSecimi.current.delete(id);
    hatalar.current.delete(id);
    planla(id);
    ciz();
  };

  const degistir = (id: string, f: (a: Adim[]) => Adim[], metin: string): boolean => {
    if (!duzenlenebilir(id) || silinen.current.has(id)) return false;
    const once = kaynakliAdimlar(id);
    const yeni = f(once);
    if (JSON.stringify(yeni) === JSON.stringify(once)) return false;
    const b = bekleyen(id);
    gecmisYaz(id, once);
    bekleyenYaz(id, bekleyeniOnar(b, once, yeni));
    taslakYaz(id, yeni);
    setSonDegisiklik({ urunId: id, metin, zaman: Date.now() });
    return true;
  };
  // Rota tablosunun bir hareketi: birden çok ürünün adımları ve bekleyen hücreleri tek işlem olarak yazılır, tek geri almayla döner.
  const topluYaz = (isler: readonly { id: string; adimlar: Adim[]; bekleyen: Bekleyen; yazilar: TabloYazisi[] }[], metin: string): { yazildi: boolean; yazilamayan: string[] } => {
    const yazilir = (id: string) => duzenlenebilir(id) && !silinen.current.has(id);
    const yazilamayan = isler.filter((x) => !yazilir(x.id)).map((x) => x.id);
    const olan = isler.filter((x) => yazilir(x.id)).map((x) => {
      const once = kaynakliAdimlar(x.id);
      return { ...x, once, adimDegisti: JSON.stringify(x.adimlar) !== JSON.stringify(once) };
    }).filter((x) => x.adimDegisti || JSON.stringify(x.bekleyen) !== JSON.stringify(bekleyen(x.id)));
    const ilk = olan[0];
    if (!ilk) return { yazildi: false, yazilamayan };
    const islem = ++islemSayaci.current;
    islemYaz(gecmisler.current, islem, olan.map((x) => ({ id: x.id, adimlar: x.once, bekleyen: bekleyen(x.id) })));
    for (const x of olan) {
      bekleyenYaz(x.id, x.bekleyen);
      if (x.yazilar.length > 0) tabloYazilari.current.set(x.id, [...(tabloYazilari.current.get(x.id) ?? []), { islem, yazilar: x.yazilar }]);
      if (x.adimDegisti) taslakYaz(x.id, x.adimlar);
    }
    sonToplu.current = olan.filter((x) => x.adimDegisti).map((x) => x.id);
    setSonDegisiklik({ urunId: ilk.id, metin, zaman: Date.now() });
    return { yazildi: true, yazilamayan };
  };

  // 4878: silme ve taşıma yürürlükteki rotada yanlış dokunuşla taslak açmasın; önce taslak açılır. Alan değişikliği ve ekleme kendisi açar.
  const yapiDegisir = (id: string): boolean => {
    if (!duzenlenebilir(id)) return false;
    if (acikRevizyon(revler(id)) !== null || taslakVar(id)) return true;
    const V = gorulen(id);
    bildir('bilgi', 'Adım silmek ve taşımak için önce taslak aç; yürürlükteki rota değişmedi.',
      V ? { eylem: { etiket: 'Taslak aç', yap: () => { void yeniTaslak(id, V); } } } : undefined);
    return false;
  };
  const adimiSil = (id: string, a: Adim): boolean => yapiDegisir(id) && degistir(id, (l) => adimSil(l, a.id), `OP ${String(statuNo(a))} silindi`);

  const adimlariSil = (id: string, idler: ReadonlySet<string>): boolean =>
    yapiDegisir(id) && degistir(id, (l) => topluSil(l, idler), `${String(idler.size)} adım silindi`);
  const tasi = (id: string, f: (a: Adim[]) => Adim[], metin: string): boolean => {
    if (!yapiDegisir(id)) return false;
    const yeni = f(adimlar(id));
    const farklar = catalFarki(adimlar(id), yeni);
    if (farklar.length === 0) return degistir(id, () => yeni, metin);
    setTasimaOnayi({ id, once: adimlar(id), yeni, metin, farklar });
    return false;
  };
  const tasimaKarari = (evet: boolean) => {
    const t = tasimaOnayi;
    setTasimaOnayi(null);
    if (!evet || !t) return;
    if (!ayniAdimlar(t.once, adimlar(t.id), (o) => h.op.get(o))) { bildir('hata', 'Adım taşınmadı: rota bu arada başka yerde değişti. Güncel rotada yeniden taşı.'); return; }
    degistir(t.id, () => t.yeni, t.metin);
  };

  const kodlari = (l: readonly string[]): string => l.map((x) => h.malzeme.get(x)?.code ?? x).join(', ');
  const geriAlSimdi = (id: string, yon: 'geri' | 'ileri') => {
    const s = siradaki(gecmisler.current, id, yon);
    if (!s || !duzenlenebilir(id) || silinen.current.has(id)) return;
    if (s.once.length > 0) {
      bildir('uyari', `Bu değişiklik ${kodlari(s.once)} ile birlikte yapıldı; önce orada sonradan yapılanı ${yon === 'geri' ? 'geri al' : 'yinele'}.`);
      return;
    }
    const donen = s.donen.filter((x) => duzenlenebilir(x) && !silinen.current.has(x));
    for (const x of donen) urunuDondur(x, yon);
    const donmeyen = [...s.donen.filter((x) => !donen.includes(x)), ...(yon === 'geri' ? s.yok : [])];
    if (donmeyen.length > 0) bildir('uyari', `${kodlari(donmeyen)} ${yon === 'geri' ? 'geri alınamadı' : 'yinelenemedi'}: rota başka yerde değişti ya da onaya gitti. Ötekiler ${yon === 'geri' ? 'geri alındı' : 'yinelendi'}.`);
  };
  const urunuDondur = (id: string, yon: 'geri' | 'ileri') => {
    const g = gecmisler.current.get(id);
    const kayit = yon === 'geri' ? g?.u.at(-1) : g?.r.at(-1);
    if (!g || !kayit) return;
    const once = kaynakliAdimlar(id);
    const simdi = { ...kayit, adimlar: once, bekleyen: bekleyen(id) };
    gecmisler.current.set(id, yon === 'geri' ? { u: g.u.slice(0, -1), r: [...g.r, simdi] } : { u: [...g.u, simdi], r: g.r.slice(0, -1) });
    bekleyenYaz(id, kayit.bekleyen);
    const hedef = kayit.adimlar;
    if (JSON.stringify(hedef) === JSON.stringify(once)) { ciz(); return; }
    // Alınan adımlar geri alınınca onların gelmeyen şartnamesi de konu olmaktan çıkar: kutu ve nota eklenen cümle birlikte gider.
    const kopyalar = (eksikKopyalar.current.get(id) ?? []).filter((k) => k.revId === gorulen(id)?.id);
    const son = kopyalar.at(-1);
    const kopyaGitti = yon === 'geri' && son !== undefined && !son.satirlar.some((x) => hedef.some((a) => a.id === x.adimId));
    const simdikiNot = taslaklar.current.get(id)?.not ?? gorulen(id)?.note ?? '';
    if (kopyaGitti) eksikKopyalar.current.set(id, kopyalar.slice(0, -1));
    taslakYaz(id, hedef, { geriDonus: yon === 'geri', ...(kopyaGitti && simdikiNot === son.not ? { not: son.oncekiNot } : {}) });
    setSonDegisiklik({ urunId: id, metin: yon === 'geri' ? 'Son değişiklik geri alındı' : 'Değişiklik yinelendi', zaman: Date.now() });
    // İlk hâle dönüldüyse beklenmez: açılmamış taslak hiç açılmaz, bu ekranın açtığı taslak silinir.
    const t = taslaklar.current.get(id);
    if (yon === 'geri' && t?.otomatik && ayniIcerik(t.adimlar, t.baz, (o) => h.op.get(o))) void hemenKaydet(id);
  };
  // Bildirimdeki "Geri al" eski çizimin kapanışından çalışır: işlem güncel çizimdekiyle yapılır, yoksa arada açılan taslağı görmez.
  const guncelGeriAl = useRef(geriAlSimdi);
  useEffect(() => { guncelGeriAl.current = geriAlSimdi; });
  const geriAl = (id: string, yon: 'geri' | 'ileri') => { guncelGeriAl.current(id, yon); };
  const geriAlinabilir = (id: string) => (gecmisler.current.get(id)?.u.length ?? 0) > 0;
  const tabloyuUnut = (id: string) => { for (const m of [bekleyenler, bekleyenTabani, tabloYazilari, dusenler]) m.current.delete(id); };
  // Eski bir revizyona bakılırken de sayılır: bekleyen, gösterilenin değil düzenlenen rotanındır.
  const yazilmayanSayisi = (id: string) => bekleyenSayisi(bekleyenler.current.get(id) ?? BOS_BEKLEYEN);
  const yazilmayanNedeni = (id: string): string | null => {
    const n = yazilmayanSayisi(id);
    if (n > 0) return `Tabloda yazılmayan ${String(n)} hücre var`;
    const m = dusenler.current.get(id)?.length ?? 0;
    return m > 0 ? `Tabloya yazılıp kaydolmayan ${String(m)} satır var` : null;
  };
  // Yazılamayan değişiklik ekranda durur: kullanıcı yeniden dener ya da bırakır.
  const yenidenDene = (id: string) => { void hemenKaydet(id); };
  const vazgec = (id: string) => {
    const z = zamanlar.current.get(id);
    if (z !== undefined) { clearTimeout(z); zamanlar.current.delete(id); }
    const t = taslaklar.current.get(id);
    gecmisiSil(gecmisler.current, id);
    tabloyuUnut(id);
    kopyaIletileri.current.delete(id);
    if (t) yereliBirak(id, t.kaynakRevId);
    ciz();
  };
  const yinelenebilir = (id: string) => (gecmisler.current.get(id)?.r.length ?? 0) > 0;

  // Sekme değişince gösterilen revizyon ve geri alma geçmişi o rotanındır. Yerelde kaydedilmemiş değişiklik varken sekme değişmez.
  const rotaSec = (id: string, rotaId: string | null): boolean => {
    if (aktifRota(id) === rotaId) return true;
    if (dalBekleyen(id).length > 0) { bildir('hata', `${acikDalMetni(dalBekleyen(id))}. Rotayı değiştirmeden önce dalı birleştirin ya da değişikliği bırakın.`); return false; }
    if (taslaklar.current.has(id)) { bildir('hata', 'Değişiklik henüz kaydediliyor; birkaç saniye sonra rotayı değiştir.'); return false; }
    const yazilmayan = yazilmayanNedeni(id);
    if (yazilmayan !== null) { bildir('hata', `${yazilmayan}; rotayı değiştirmeden önce düzelt, yeniden uygula ya da bırak.`); return false; }
    tabloyuUnut(id);
    if (rotaId === null) rotaSecimi.current.delete(id); else rotaSecimi.current.set(id, rotaId);
    revSecimi.current.delete(id);
    gecmisiSil(gecmisler.current, id);
    hatalar.current.delete(id);
    ciz();
    return true;
  };

  const revSec = (id: string, revId: string | null) => {
    if (revId === null) revSecimi.current.delete(id); else revSecimi.current.set(id, revId);
    ciz();
  };

  // `metin` onaya gönderirken revizyon notu, geri gönderirken onaylayanın nedenidir (ROT-3); neden revizyon notunun yerine yazılmaz.
  async function revEylemi(e: RevEylemi, urunId: string, revId: string | null, metin?: string): Promise<boolean> {
    if (e !== 'sil') return revEylemiYap(e, urunId, revId, metin);
    // Silme sürerken geri alma ya da yeni değişiklik silinen taslağın yerine yenisini açmasın.
    if (silinen.current.has(urunId)) return false;
    silinen.current.add(urunId);
    try { return await revEylemiYap(e, urunId, revId, metin); } finally { silinen.current.delete(urunId); }
  }

  async function revEylemiYap(e: RevEylemi, urunId: string, revId: string | null, metin?: string): Promise<boolean> {
    const kod = h.malzeme.get(urunId)?.code ?? '';
    const not = e === 'geriGonder' ? undefined : metin;
    if (e === 'geriGonder' && (metin === undefined || metin.trim() === '')) {
      bildir('hata', 'Taslağa döndürülemedi: geri gönderme nedenini yaz.');
      return false;
    }
    if (not !== undefined) {
      const t = taslaklar.current.get(urunId);
      const V = gorulen(urunId);
      if (t) t.not = not;
      else if (V && acikMi(V.status) && not.trim() !== V.note.trim()) taslakYaz(urunId, V.data.steps, { not });
    }
    // Yalnız yerelde duran taslak (sunucuda revizyonu yok) silinince sunucuya gidilmez.
    if (e === 'sil' && revId === null) {
      taslaklar.current.delete(urunId);
      gecmisiSil(gecmisler.current, urunId);
      tabloyuUnut(urunId);
      hatalar.current.delete(urunId);
      kopyayiUnut(urunId);
      bildir('tamam', basariMetni('sil', kod, ''));
      ciz();
      return true;
    }
    if (e === 'sil') {
      // Silinecek taslağın bekleyen değişikliği yazılmaz.
      const z = zamanlar.current.get(urunId);
      if (z !== undefined) { clearTimeout(z); zamanlar.current.delete(urunId); }
      taslaklar.current.delete(urunId);
    }
    // Kayıt sırasında çakışan yazılar kaydolmayanlara geçer: denetim kayıttan sonra yinelenir.
    const tabloDurdurur = () => {
      const n = EKSIK_ILETISI[e] ? yazilmayanNedeni(urunId) : null;
      if (n !== null) bildir('hata', `${n}, ${EKSIK_ILETISI[e] ?? ''}: düzelt, yeniden uygula ya da bırak.`);
      return n !== null;
    };
    if (tabloDurdurur()) return false;
    cakisanlar.current.delete(urunId);
    await hemenKaydet(urunId);
    // Çakışan değişiklik bırakıldı: görülmemiş rota onaya gitmesin.
    if (cakisanlar.current.has(urunId)) return false;
    if (tabloDurdurur()) return false;
    const rs = revler(urunId, durumRef.current);
    const g = revId === null ? acikRevizyon(rs) : rs.find((r) => r.id === revId) ?? null;
    if (e === 'sil' && !g) { ciz(); return true; }
    const neden = EKSIK_ILETISI[e];
    // Sunucudaki rota dal açılmadan öncekidir; eksikler ona bakılarak söylenirse ekranda dolu olan alan boş denir.
    const dallar = dalBekleyen(urunId);
    if (dallar.length > 0) { bildir('hata', `${e === 'gonder' ? 'Onaya gönderilmedi: ' : ''}${acikDalMetni(dallar)}.`); return false; }
    if (neden) {
      const ss = g?.data.steps ?? adimlar(urunId);
      const eksik = islemSuresiEksik(ss);
      if (eksik) {
        adimaGit(urunId, eksik.id);
        const ad = opAdi(eksik.opId);
        bildir('hata', `OP ${String(eksik.seq)}${ad ? ` ${ad}` : ''}: işlem süresi girilmeli. Hazırlık ve değişim 0 olabilir.`);
        return false;
      }
      const gc = rotaEksikleri(ss, malzemeVar, opAdi, muayeneTipi);
      const ilk = gc[0];
      if (ilk) {
        adimaGit(urunId, ilk.adimId);
        bildir('hata', `Rota eksik, ${neden}: ${gc.map((x) => x.metin).join('; ')}.`);
        return false;
      }
    }
    if (taslaklar.current.has(urunId) || !g) {
      const n = hatalar.current.get(urunId);
      bildir('hata', n ? `Taslak rota modülüne kaydedilemedi: ${n}` : 'Taslak rota modülüne kaydedilemedi; değişiklik henüz gönderilmedi, biraz sonra yeniden dene.');
      return false;
    }
    const tanim = EYLEMLER[e];
    setMesgul(true);
    try {
      const sonuc = await yururlukOnayi.sor((emirsizOnay) => gonder(tanim.ad, {
        revizyonId: Number(g.id), surum: g.surum, ...tanim.ek, ...(e === 'geriGonder' ? { neden: metin } : {}), ...(emirsizOnay ? { emirsizOnay } : {}),
      }));
      if (sonuc === null) return false;
      const engel = yururlukEngeli(sonuc.sonuc);
      if (engel !== null) {
        yururlukOnayi.onaylandiAmaDurdu(engel);
        ciz();
        return true;
      }
    } catch (x) {
      const k = x instanceof RrHatasi ? x : null;
      const metin = `${tanim.baslik}: ${rotaHataMetni(k?.message ?? (x as Error).message, k?.alan ?? null, g.data.steps, opAdi)}`;
      bildir('hata', k?.eskiSurum ? `${metin} ${ESKI_SURUM_EKI}` : metin);
      return false;
    } finally {
      setMesgul(false);
    }
    if (e === 'sil' || e === 'onayla' || e === 'yururlugeAl') revSecimi.current.delete(urunId);
    if (e === 'sil') { gecmisiSil(gecmisler.current, urunId); tabloyuUnut(urunId); kopyayiUnut(urunId); setSonDegisiklik(null); }
    // Onay akışına giren ya da silinen taslak artık bu ekranın geri almayla sileceği taslak değildir.
    acilanlar.current.delete(g.id);
    bildir('tamam', basariMetni(e, kod, g.no));
    ciz();
    return true;
  }

  // Onaylı ya da yürürlükteki revizyondan yeni taslak (sunucuda kopyalanır).
  async function yeniTaslak(urunId: string, kaynak: Revizyon): Promise<void> {
    setMesgul(true);
    try {
      const c = await gonder('rota-taslak-ac', { urunId: Number(urunId), kaynak: { tur: 'revizyon', revizyonId: Number(kaynak.id) }, ...rotaGovdesi(urunId) });
      const s = revSonucu(c.sonuc);
      const no = revler(urunId, durumRef.current).find((r) => r.id === s.id)?.no ?? '';
      // Kişi içeriği bilerek değiştirdi: önceki adımlar bu taslağa ait değildir.
      gecmisiSil(gecmisler.current, urunId);
      revSecimi.current.delete(urunId);
      bildir('tamam', `Rev ${kaynak.no} içeriğiyle Rev ${no} taslağı açıldı.`);
    } catch (x) {
      bildir('hata', `Taslak açılamadı: ${(x as Error).message}`);
    } finally {
      setMesgul(false);
      ciz();
    }
  }

  const ilkRevizyonaCevir = (urunId: string) => {
    const ilk = revler(urunId)[0];
    if (!ilk) return;
    if (degistir(urunId, () => ilk.data.steps, `Taslak Rev ${ilk.no} içeriğine çevrildi`)) {
      bildir('tamam', `Taslak Rev ${ilk.no} içeriğine çevrildi. "Geri al" ile vazgeçebilirsin.`);
    }
  };

  // Gösterilen rota başka ürüne taslak olarak kopyalanır; adımlar yeni adım olur (OP numarasını sunucu verir).
  const kopyala = (
    kaynakId: string, hedefId: string, alinan: { adimlar: Adim[]; revId: string | null } = { adimlar: sirali(adimlar(kaynakId)), revId: gorulen(kaynakId)?.id ?? null },
  ): boolean => {
    const ss = alinan.adimlar;
    const hedef = h.malzeme.get(hedefId);
    const kaynak = h.malzeme.get(kaynakId);
    if (!hedef || !kaynak) { bildir('hata', 'Hedef ürünü seç.'); return false; }
    if (!yetki.rotaYaz || !yetki.rotaTaslakAc) return false;
    if (acikRevizyon(revler(hedefId)) || taslakVar(hedefId)) {
      bildir('hata', `${hedef.code} için zaten açık bir taslak var; önce onu onayla ya da sil.`);
      return false;
    }
    if (ss.length === 0) { bildir('hata', 'Kopyalanacak rota yok.'); return false; }
    const yazilmayan = yazilmayanNedeni(hedefId);
    if (yazilmayan !== null) { bildir('hata', `${hedef.code}: ${yazilmayan}; kopyalamadan önce düzelt, yeniden uygula ya da bırak.`); return false; }
    const yeni = urundenAdimlar(ss, null, { hedefId, malzeme: true, dallar: true, acik: h.acik, revId: alinan.revId }, yeniKimlik);
    gecmisiSil(gecmisler.current, hedefId);
    tabloyuUnut(hedefId);
    gecmisYaz(hedefId, adimlar(hedefId));
    revSecimi.current.delete(hedefId);
    kopyayiUnut(hedefId);
    taslakYaz(hedefId, yeni, { not: `${kaynak.code} rotasından kopyalandı`, kaynakRevId: null, bilerek: true });
    const gelen = ss.map((a) => ({ a, ...kapaliyiCikar(a, h.acik) }));
    const eksilen = gelen.filter((x) => x.notlar.length > 0).length;
    const kart = gelen.reduce((t, x) => t + x.a.ins.length + x.a.outs.length - x.adim.ins.length - x.adim.outs.length, 0);
    const eksikler = [
      ...(eksilen > 0 ? [`${String(eksilen)} adımda kapalı istasyon, makine ya da firma boş geldi`] : []),
      ...(kart > 0 ? [`${String(kart)} kapalı malzeme kartı gelmedi`] : []),
    ];
    // Şartnameleri sunucu getirir: bildirim kayıttan sonra, kaçının geldiği bilinince verilir.
    const sonuIle = `${eksikler.length > 0 ? `${eksikler.join(', ')}; tamamla` : 'Değiştir'} ve onayla.`;
    kopyaIletileri.current.set(hedefId, (k) => {
      const gelmeyen = k?.gelmeyen.length ?? 0;
      if (gelmeyen > 0) { bildir('uyari', `${hedef.code} taslağı kopyalandı, ${String(gelmeyen)} şartname gelmedi.${eksikler.length > 0 ? ` ${eksikler.join(', ')}.` : ''}`); return; }
      const gelen = k?.gelen ?? 0;
      bildir('tamam', `${hedef.code} taslağı ${kaynak.code} rotasından kopyalandı.${gelen > 0 ? ` ${String(gelen)} şartname adımlarıyla geldi.` : ''} ${sonuIle}`);
    });
    void hemenKaydet(hedefId);
    return true;
  };

  // Adımın alınacağı rota, o üründe o an hangi rotaya bakıldığından bağımsız olarak Standart rotanın yürürlükteki revizyonudur; hiç
  // yürürlüğe girmemiş üründe taslağıdır.
  const kaynakRev = (id: string): Revizyon | null => yururlukteki(revizyonlari(d.routeRevs, id, null));
  const kaynakAdimlari = (id: string): Adim[] => kaynakRev(id)?.data.steps
    ?? (aktifRota(id) === null ? adimlar(id) : acikRevizyon(revizyonlari(d.routeRevs, id, null))?.data.steps ?? []);
  // Bu adımların OP numaraları hangi revizyonundur: şartnameleri oradan gelir.
  const kaynakRevId = (id: string): string | null => (kaynakRev(id) ?? (aktifRota(id) === null ? gorulen(id) : acikRevizyon(revizyonlari(d.routeRevs, id, null))))?.id ?? null;
  const urundenAl = (urunId: string, kaynakId: string, idler: ReadonlySet<string>, o: { malzeme: boolean; konum: EklemeKonumu; seciliId: string | null }): boolean => {
    const ss = kaynakAdimlari(kaynakId);
    const bos = adimlar(urunId).length === 0;
    const yeni = urundenAdimlar(ss, idler, { hedefId: urunId, malzeme: o.malzeme, dallar: bos && idler.size === ss.length, acik: h.acik, revId: kaynakRevId(kaynakId) }, yeniKimlik);
    const kod = h.malzeme.get(kaynakId)?.code ?? '';
    const metin = `${kod} rotasından ${String(yeni.length)} adım alındı`;
    if (yeni.length === 0 || !degistir(urunId, (l) => (bos ? yenidenNumarala(yeni) : sablonuYerlestir(l, yeni, o.konum, o.seciliId)), metin)) return false;
    bildir('tamam', `${metin}. Süreleri gözden geçir.`, { eylem: { etiket: 'Geri al', yap: () => { geriAl(urunId, 'geri'); } } });
    return true;
  };

  // 5089: Excel dosyasından okunan adımlar; yerel düzenlemedir, tek Geri al ile döner.
  const dosyadanAl = (urunId: string, yeni: Adim[], konum: EklemeKonumu, seciliId: string | null): boolean => {
    const metin = `Excel'den ${String(yeni.length)} adım alındı`;
    if (!degistir(urunId, (l) => (l.length === 0 ? yeni : sablonuYerlestir(l, yeni, konum, seciliId)), metin)) return false;
    bildir('tamam', `${metin}. Gözden geçirip onaya gönder.`, { eylem: { etiket: 'Geri al', yap: () => { geriAl(urunId, 'geri'); } } });
    return true;
  };

  // 3273 a: dolu taslağa şablon eklemek yerel düzenlemedir (Geri al ile döner).
  const sablonEkle = (urunId: string, s: RotaSablonu, konum: EklemeKonumu, seciliId: string | null): boolean => {
    const { adimlar: yeni, eksik, kapali } = sablonAdimlari(s, (x) => h.op.get(x), yeniKimlik, h);
    if (yeni.length === 0) { bildir('hata', `${s.ad} şablonunun operasyonları katalogda yok; eklenmedi.`); return false; }
    if (!degistir(urunId, (l) => sablonuYerlestir(l, yeni, konum, seciliId), `${s.ad} şablonundan ${String(yeni.length)} adım eklendi`)) return false;
    bildir('tamam', `${s.ad} şablonundan ${String(yeni.length)} adım eklendi; ${sureNotu(s, kapali)}${eksik.length ? ` Katalogda olmadığı için eklenmeyen: ${eksik.join(', ')}.` : ''}`,
      { eylem: { etiket: 'Geri al', yap: () => { geriAl(urunId, 'geri'); } } });
    return true;
  };

  // 3273 a: boş rotada şablonla başlama taslağı sunucuda açar; kaynak şablon bağını yalnız sunucu yazar (Risk K3). Açık taslak ya da yerel
  // taslak varsa adımlar yerelde yerine yazılır (bağ yazılmaz). Geri al taslağı boş adımlara döndürür.
  async function sablondanBasla(urunId: string, s: RotaSablonu): Promise<boolean> {
    if (!yetki.rotaYaz) return false;
    if (acikRevizyon(revler(urunId)) !== null || taslakVar(urunId)) return sablonEkle(urunId, s, 'yerine', null);
    if (!yetki.rotaTaslakAc) return false;
    setMesgul(true);
    try {
      await gonder('rota-taslak-ac', { urunId: Number(urunId), kaynak: { tur: 'sablon', sablonId: s.id }, ...rotaGovdesi(urunId) });
    } catch (x) {
      bildir('hata', `Şablondan rota açılamadı: ${(x as Error).message}`);
      return false;
    } finally {
      setMesgul(false);
      ciz();
    }
    revSecimi.current.delete(urunId);
    gecmisiSil(gecmisler.current, urunId);
    gecmisYaz(urunId, []);
    setSonDegisiklik({ urunId, metin: `${s.ad} şablonuyla başlandı`, zaman: Date.now() });
    bildir('tamam', `${s.ad} şablonuyla taslak açıldı; ${sureNotu(s, sablonAdimlari(s, (x) => h.op.get(x), yeniKimlik, h).kapali)}`, { eylem: { etiket: 'Geri al', yap: () => { geriAl(urunId, 'geri'); } } });
    return true;
  }

  return {
    h, durum: d, mesgul, sonDegisiklik,
    revler: (id: string) => revler(id), gorulen, seciliRev, adimlar, taslakVar, duzenlenebilir, kilitNedeni, acilanTaslak,
    kayitHatasi: (id: string) => hatalar.current.get(id) ?? null, dalBekleyen,
    gelmeyenSartnameler: (id: string): string[] => (eksikKopyalar.current.get(id) ?? []).flatMap((k) => (k.gizli || k.revId !== gorulen(id)?.id ? [] : k.satirlar.map((x) => x.metin))),
    // Kayıt silinmez: kutu kapatıldıktan sonra da geri alma nottaki cümleyi kaldırır.
    gelmeyenleriKapat: (id: string) => { for (const k of eksikKopyalar.current.get(id) ?? []) k.gizli = true; ciz(); },
    yururlukPenceresi: yururlukOnayi.pencere,
    satirKimligi: (id: string, adimId: string) => satirAdi(id, gorulen(id)?.id ?? null, adimId),
    // Rota tablosu (toplu giriş): bekleyen hücreler, çok ürünlü tek işlem ve çakışmada düşen yazılar.
    bekleyen, topluYaz, tabloAdimlari: kaynakliAdimlar,
    bekleyenSayisi: yazilmayanSayisi, yazilmayanNedeni,
    bekleyeniBirak: (l: readonly string[]) => { for (const id of l) tabloyuUnut(id); ciz(); },
    yapisiAcik: (id: string) => duzenlenebilir(id) && (acikRevizyon(revler(id)) !== null || taslakVar(id)),
    dusenYazilar: (id: string): readonly TabloYazisi[] => dusenler.current.get(id) ?? [],
    dusenleriBirak: (id: string, kalan: readonly TabloYazisi[] = []) => { if (kalan.length === 0) dusenler.current.delete(id); else dusenler.current.set(id, [...kalan]); ciz(); },
    topluKayit: (): { toplam: number; kalan: number } => ({ toplam: sonToplu.current.length, kalan: sonToplu.current.filter(taslakVar).length }),
    geriAlSon: (l: readonly string[], yon: 'geri' | 'ileri') => { const id = siradakiUrun(gecmisler.current, l, yon); if (id !== null) geriAl(id, yon); },
    donebilir: (l: readonly string[], yon: 'geri' | 'ileri') => siradakiUrun(gecmisler.current, l, yon) !== null,
    kullananlar: (id: string): string[] => [...new Set((d.routeRevs ?? []).filter((r) => r.status !== 'onayli' && r.itemId !== id && r.data.steps.some((x) => x.ins.some((g) => g.itemId === id))).map((r) => r.itemId))],
    degistir, adimiSil, adimlariSil, yenidenDene, vazgec, tasi, tasimaOnayi, tasimaKarari, geriAl, geriAlinabilir, yinelenebilir, revSec, revEylemi, yeniTaslak, ilkRevizyonaCevir, kopyala, kaynakAdimlari, kaynakRev, kaynakRevId, urundenAl, dosyadanAl, sablonEkle, sablondanBasla,
    aktifRota, rotaSec,
    // Sekmedeki rotanın revizyonları (null: Standart); sekme özeti ve yeni rotanın kaynağı için.
    rotaRevleri: (id: string, rotaId: string | null) => revizyonlari(d.routeRevs, id, rotaId),
    opAdi, malzemeVar, muayeneTipi,
    // 2685: istasyonun kapasite kaynağı yalnız istasyonda saklanan değerdir; boş istasyon planda makine sayılır (kapasite-insan.md madde 1).
    insanli: (istasyonId: string | null) => istasyonId !== null && veri.ek.kapasiteKaynagi?.[istasyonId] === 'insan',
    // Birleşmeyi bekleyen dalı olan taslak yalnız ekrandadır; sayfadan çıkınca silinir.
    dalBekleyenVar: [...taslaklar.current.keys()].some((id) => dalBekleyen(id).length > 0),
    // Taslağın notu (onaya gönderirken yazılır).
    taslakNotu: (id: string) => taslaklar.current.get(id)?.not ?? null,
  };
}

export type RotaDuzeni = ReturnType<typeof useRotaDuzeni>;
