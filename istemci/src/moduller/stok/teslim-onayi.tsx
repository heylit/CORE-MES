import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import type { BaslatmaKartiCevabi, OkutCozCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Girdi, useBildirim, type OkutmaTonu } from '../../ortak/arayuz/index.ts';
import { AgHatasi, api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import type { KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol, type KalanSatir } from './kontrol.tsx';
import { onayIpucu, ONCE_MALZEME } from './kutu-okutma-kurallar.ts';
import { kodCoz, useKutuOkutmasi, useOkutmaSirasi, useSerit, type Serit, type SiraKarari } from './kutu-okutma.tsx';
import { hataliAdi, hataMetni, korumaliPost, useIslem } from './ortak.tsx';
import { adetGirdisi } from './parca-adedi.ts';
import { SayiKutusu } from './SayiKutusu.tsx';
import { teslimAlIsi } from './sepet-satirlari.tsx';
import { kutuSayisi, okutmaKarari, teslimSonucu, type EtiketAnahtari, type OkunanIs, type OkutmaKarari, type TeslimSonucu } from './teslim-onayi-kurallar.ts';

// Okutulan etiketin cevabı. `kutu`: okutma kutununkidir (açtı, ekledi, onayladı ya da nedenini kutuda yazdı); terminal yalnız `ton`un sesini
// çalar. Ötekilerde kayıt yazılmaz ve kutu açılmaz.
export type OkutmaCevabi =
  | { hal: 'kutu'; ton: OkutmaTonu }
  // Yer etiketi ya da komut kartı kutu kapalıyken okutuldu.
  | { hal: 'once-malzeme'; ileti: string }
  // Bu istasyona yolda teslimi yok: iş bugünkü gibi açılır (`is`), açılamıyorsa `ileti` nedenini söyler.
  | { hal: 'yolda-yok'; is: OkunanIs | null; ileti: string | null }
  | { hal: 'baglanti-yok' }
  | { hal: 'yetki-yok' }
  | { hal: 'benim-degil' }
  // Sunucu cevap verdi ama okuyamadı; bağlantı yokluğu sayılmaz. `sunucu`: kodu sunucu reddetti, yeniden okutmak yetmeyebilir.
  | { hal: 'okunamadi'; ileti: string; sunucu?: true };

type KutuKarari = Extract<OkutmaKarari, { tur: 'kutu' }>;
// `okumalar`: kutuya giren her okutma. İş, teslimi alınan ilk okutmanındır. `okundu`: teslimin okunduğu an; daha eski liste onu eksik gösterebilir.
interface Kutu { okumalar: KutuKarari[]; okundu: Readonly<Record<number, number>>; dokunma: boolean }
const okunma = (k: KutuKarari, an: number): Record<number, number> => Object.fromEntries(k.teslimler.map((t) => [t.id, an]));
const kutudakiler = (k: Kutu | null): Teslim[] => k?.okumalar.flatMap((o) => o.teslimler) ?? [];
// Sırası gelen okutma kutusunu bulamadıysa ya da kişi değiştiyse cevabı; işlenecekse null.
export function siraCevabi(k: SiraKarari): OkutmaCevabi | null {
  switch (k) {
    case 'isle': return null;
    case 'sus': return { hal: 'kutu', ton: 'tamam' };
    case 'kapandi': return { hal: 'okunamadi', ileti: 'Kutu kapandı, etiket işlenmedi; yeniden okut.' };
    case 'kisi-degisti': return { hal: 'okunamadi', ileti: 'İstasyon ya da kişi değişti; etiketi yeniden okut.' };
  }
}
// Teslim kutusu en çok bu kadar gelen okur; dolu listede olmayan teslim kapanmış sayılmaz.
const GELEN_SINIRI = 100;
const anahtari = (t: Teslim): string => `t${String(t.id)}`;

// Terminalde okutulan malzeme kartı ya da teslim etiketi kendiliğinden teslim almaz (4868, kullanıcı): bu istasyona yoldaki teslimler sayısıyla
// gösterilir, kişi sayıyı düzeltir, almayacağını nedeniyle geri çevirir ve onaylar. `bitti` yalnız bir şey alındıysa, kutu kapanınca bir kez
// çağrılır ve gerçekten alınanları taşır. `dokunma`: kutuyu etiket değil satırın düğmesi açtı; terminal başka işe geçmez.
export function useTeslimOnayi({ istasyonKodu, bitti }: { istasyonKodu: string | null; bitti: (s: TeslimSonucu, kaynak: 'okutma' | 'dokunma') => void }): {
  okut: (kod: string) => Promise<OkutmaCevabi>; sor: (teslimler: readonly Teslim[]) => void; acik: boolean; pencere: ReactNode; kapat: () => void;
  acikNo: () => number | null; yazilarakKapandi: (no: number) => boolean; yenileniyor: boolean;
} {
  const yetkili = useIslem('stok.istek');
  const kisiId = useOturum().data?.id ?? null;
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const kutuOku = () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu');
  const teslimKutusu = useQuery({ queryKey: TESLIM_KUTUSU, queryFn: kutuOku, enabled: yetkili && istasyonKodu !== null, refetchInterval: 60_000, retry: false });
  const istasyonId = teslimKutusu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const [kutu, setKutu] = useState<Kutu | null>(null);
  const [sayilar, setSayilar] = useState<Readonly<Record<number, string>>>({});
  const [red, setRed] = useState<{ id: number; neden: string; hata: string | null; gidiyor: boolean } | null>(null);
  const { serit, soyle } = useSerit();
  const alinanlar = useRef<{ t: Teslim; miktar: string }[]>([]);
  const kesildi = useRef(false);
  const bittiRef = useRef(bitti);
  bittiRef.current = bitti;
  const kutuRef = useRef(kutu);

  // Kutu açıldıktan sonra okunan liste teslimin yeni sayısını ya da artık yolda olmadığını söyler; gösterilen sayı sessizce değişmez (useKontrol).
  const teslimler = kutudakiler(kutu);
  const guncel = teslimler.flatMap((t) => {
    const gelenler = kutu !== null && teslimKutusu.data && teslimKutusu.dataUpdatedAt > kutu.okundu[t.id]! ? teslimKutusu.data.gelenler : null;
    const y = gelenler?.find((x) => x.id === t.id);
    return y ? [y] : gelenler === null || gelenler.length >= GELEN_SINIRI ? [t] : [];
  });
  const teslimi = (id: number): Teslim | undefined => guncel.find((t) => t.id === id) ?? teslimler.find((t) => t.id === id);
  const girdisi = (t: Teslim, s = sayilar): string => s[t.id] ?? adetGirdisi(t.miktar, t);
  const satiri = (t: Teslim, girdi: string, redde: number | null): KontrolIsi => {
    const k = kutuSayisi(girdi, t);
    return {
      ...teslimAlIsi(t, k.miktar, async (g) => {
        await korumaliPost(`/stok/teslimler/${String(t.id)}/teslim-al`, { ...g, ...(k.fazla ? { fazlaOnayi: true as const } : {}) });
        alinanlar.current.push({ t, miktar: k.miktar });
      }),
      not: k.not, uyari: k.fazla, engel: redde === t.id ? 'Neden almadığını yaz ve gönder; alacaksan Alıyorum de.' : k.engel,
    };
  };
  const kartiBul = (a: EtiketAnahtari): Promise<{ id: number; etiket: string } | null> =>
    api.get<BaslatmaKartiCevabi>(`/stok/teslimler/baslatma-karti?${new URLSearchParams({ kod: a.kod, uretimEmriId: String(a.uretimEmriId), isEmriId: String(a.isEmriId) }).toString()}`)
      .then((k) => ({ id: k.refakatPartisiId, etiket: k.etiket }), () => null);
  // Etiketin kartı bulunamazsa iş yine açılır, kartı değişmez.
  const kartli = async (is: OkunanIs, a: EtiketAnahtari | null): Promise<OkunanIs> => {
    const k = a === null ? null : await kartiBul(a);
    return k === null ? is : { ...is, kart: { ...is.kart, ...k } };
  };
  const kapandi = (kalanlar: KalanSatir[]) => {
    const k = kutuRef.current, alinan = alinanlar.current, yarida = kesildi.current;
    kutuRef.current = null;
    alinanlar.current = [];
    kesildi.current = false;
    setKutu(null); setSayilar({}); setRed(null); soyle(null);
    if (k === null || alinan.length === 0) return;
    const hepsi = kutudakiler(k);
    const o = k.okumalar.find((x) => x.teslimler.some((t) => alinan.some((a) => a.t.id === t.id)))!;
    const sonuc = teslimSonucu({ is: o.is, teslimler: hepsi, gelmeyen: k.okumalar.reduce((n, x) => n + x.gelmeyen, 0) }, alinan, kalanlar.map((x) => `${hepsi.find((t) => anahtari(t) === x.anahtar)?.no ?? x.ad}: ${x.metin}`), yarida);
    void kartli(o.is, o.anahtar).then((is) => { bittiRef.current({ ...sonuc, kart: is.kart }, k.dokunma ? 'dokunma' : 'okutma'); });
  };

  const redGonder = async (t: Teslim, neden: string) => {
    setRed({ id: t.id, neden, hata: null, gidiyor: true });
    try {
      await korumaliPost(`/stok/teslimler/${String(t.id)}/reddet`, { surum: t.surum, neden });
      bildir('tamam', `${t.no} alınmadı; gönderene nedeniyle döndü.`);
      setRed(null);
      kontrol.cikar(anahtari(t));
    } catch (h) { setRed((r) => (r === null ? r : { ...r, hata: hataMetni(h), gidiyor: false })); }
    void istemci.invalidateQueries({ queryKey: TESLIM_KUTUSU });
  };
  const yaz = (t: Teslim, girdi: string) => { soyle(null); setSayilar((s) => ({ ...s, [t.id]: girdi })); kontrol.guncelle(satiri(t, girdi, red?.id ?? null)); };
  const redAc = (t: Teslim, ac: boolean) => {
    soyle(null);
    // Tek satır reddedilir; öteki satırın açık nedeni kapanır ve satırı yeniden onaylanır olur.
    if (red !== null) { const o = teslimi(red.id); if (o) kontrol.guncelle(satiri(o, girdisi(o), null)); }
    setRed(ac ? { id: t.id, neden: '', hata: null, gidiyor: false } : null);
    kontrol.guncelle(satiri(t, girdisi(t), ac ? t.id : null));
  };
  const satir = (x: KontrolIsi, kilitli: boolean, satirSayisi: number) => {
    const t = teslimler.map((y) => teslimi(y.id)!).find((y) => anahtari(y) === x.anahtar);
    if (!t) return { sayi: null, alt: null };
    const ad = hataliAdi(t) ?? t.malzemeAd ?? t.no, girdi = girdisi(t);
    const redde = red?.id === t.id ? red : null;
    const kapali = kilitli || redde !== null;
    return {
      sayi: <SayiKutusu ad={`${ad}, alınan sayı`} on="Gelen" x={t} girdi={girdi} kapali={kapali} yaz={(g) => yaz(t, g)} />,
      alt: redde === null ? (
        <span className="tc-stok-onay-alt">
          <Dugme simge="x" disabled={kilitli} aria-label={`${ad}: Almıyorum`} onClick={() => redAc(t, true)}>Almıyorum</Dugme>
          {satirSayisi > 1 && <Dugme disabled={kilitli} aria-label={`${ad}: Listeden çıkar`} onClick={() => kontrol.cikar(x.anahtar)}>Listeden çıkar</Dugme>}
        </span>
      ) : (
        <span className="tc-stok-onay-alt">
          <Girdi etiket="Neden almıyorsun" data-okutma-ayir maxLength={200} autoComplete="off" disabled={redde.gidiyor} value={redde.neden} onChange={(o) => setRed({ ...redde, neden: o.target.value })} />
          <Dugme tur="tehlike" yukleniyor={redde.gidiyor} disabled={redde.neden.trim() === ''} onClick={() => { void redGonder(t, redde.neden.trim()); }}>Almıyorum, gönder</Dugme>
          <Dugme disabled={redde.gidiyor} onClick={() => redAc(t, false)}>Alıyorum</Dugme>
          {redde.hata !== null && <span className="tc-stok-kontrol-not tc-stok-bilgi-uyari" role="alert">{redde.hata}</span>}
        </span>
      ),
    };
  };
  const fazlaVar = guncel.some((t) => kutuSayisi(girdisi(t), t).fazla);
  const kontrol = useKontrol({
    baslik: 'Teslim alıyor musunuz?', dugme: fazlaVar ? 'Fazlayla al' : 'Teslim al', isler: guncel.map((t) => satiri(t, girdisi(t), red?.id ?? null)), kapandi, satir,
    ust: serit, ipucu: onayIpucu,
  });
  const { kapat, sor } = kontrol;
  const kapatRef = useRef(kapat);
  kapatRef.current = kapat;
  const zorlaKapat = () => { if (kutuRef.current !== null) { kesildi.current = true; kapatRef.current(); } };

  // Kutu açıkken istasyon ya da kişi değişirse onay yeni kişinin adına yazılmaz: kutu kayıtsız kapanır.
  const kim = `${istasyonKodu ?? ''}|${String(kisiId)}`;
  const kimRef = useRef(kim);
  kimRef.current = kim;
  useEffect(() => zorlaKapat, [kim]);

  const kutuyuAc = (yeni: Kutu) => {
    kutuRef.current = yeni;
    setKutu(yeni);
    sor(kutudakiler(yeni).map((t) => satiri(t, adetGirdisi(t.miktar, t), null)));
  };
  // Satırın düğmesi okutmayla aynı kutuyu açar.
  const dokun = (teslimler: readonly Teslim[]) => {
    const ilk = teslimler[0];
    if (ilk === undefined || kutuRef.current !== null) return;
    const k: KutuKarari = { tur: 'kutu', teslimler: [...teslimler], gelmeyen: 0, is: { kart: { id: null, etiket: ilk.no, uretimEmriId: ilk.uretimEmriId }, buradakiMalzemeler: [] }, anahtar: null };
    kutuyuAc({ okumalar: [k], okundu: okunma(k, Date.now()), dokunma: true });
  };

  // Kutu açıkken okutulan ikinci malzeme de buraya geliyorsa listeye girer; tek onay hepsini kaydeder.
  const ekle = (c: OkutCozCevabi): Serit => {
    const k = kutuRef.current;
    if (k === null) return { ton: 'uyari', metin: 'Kutu kapandı, etiket işlenmedi.' };
    const karar = okutmaKarari(c, istasyonId);
    if (karar.tur === 'benim-degil') return { ton: 'hata', metin: 'Bu etiket teslim alınmaz; listeye girmedi.' };
    if (karar.tur === 'yolda-yok') return { ton: 'hata', metin: `Listeye girmedi. ${karar.ileti ?? 'Bu istasyona yolda böyle bir teslim yok.'}` };
    const kutuda = kontrol.satirlar();
    const yeni = karar.teslimler.filter((t) => !kutuda.some((x) => x.anahtar === anahtari(t)));
    const ad = [...new Set((yeni.length === 0 ? karar.teslimler : yeni).map((t) => hataliAdi(t) ?? t.malzemeAd ?? t.no))].join(', ');
    if (yeni.length === 0) return { ton: 'uyari', metin: `${ad} zaten listede; sayısı değişmedi.` };
    const eklenen = { ...karar, teslimler: yeni }, idler = new Set(yeni.map((t) => t.id));
    // Listeden çıkarılıp yeniden okutulan teslim iki kez durmasın.
    const sonraki: Kutu = { ...k, okumalar: [...k.okumalar.map((o) => ({ ...o, teslimler: o.teslimler.filter((t) => !idler.has(t.id)) })), eklenen], okundu: { ...k.okundu, ...okunma(eklenen, Date.now()) } };
    let girdi = false;
    flushSync(() => {
      girdi = kontrol.ekle(yeni.map((t) => satiri(t, adetGirdisi(t.miktar, t), null)));
      if (!girdi) return;
      kutuRef.current = sonraki;
      setKutu(sonraki);
      setSayilar((s) => ({ ...s, ...Object.fromEntries(yeni.map((t) => [t.id, adetGirdisi(t.miktar, t)])) }));
    });
    return girdi ? { ton: 'tamam', metin: `${ad} listeye eklendi.` } : { ton: 'uyari', metin: 'Kaydediliyor; bitince yeniden okut.' };
  };
  const ekleRef = useRef(ekle);
  ekleRef.current = ekle;
  const kutudaOku = useKutuOkutmasi({ kontrol, istasyonId, ekle: (c) => ekleRef.current(c), soyle });

  const oku = async (kod: string): Promise<OkutmaCevabi> => {
    if (kutuRef.current !== null) return { hal: 'kutu', ton: await kutudaOku(kod) };
    if (kodTuru(kod).tur === 'komut') return { hal: 'once-malzeme', ileti: ONCE_MALZEME };
    const basla = kimRef.current;
    try {
      const acildi = Date.now();
      const [c, k] = await Promise.all([
        kodCoz(kod),
        teslimKutusu.data ?? istemci.fetchQuery({ queryKey: TESLIM_KUTUSU, queryFn: kutuOku }),
      ]);
      if (kimRef.current !== basla) return { hal: 'okunamadi', ileti: 'İstasyon ya da kişi değişti; etiketi yeniden okut.' };
      if (c.tur === 'yer') return { hal: 'once-malzeme', ileti: ONCE_MALZEME };
      const karar = okutmaKarari(c, k.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null);
      if (karar.tur === 'benim-degil') return { hal: 'benim-degil' };
      if (karar.tur === 'yolda-yok') return { hal: 'yolda-yok', is: karar.is === null ? null : await kartli(karar.is, karar.anahtar), ileti: karar.ileti };
      flushSync(() => { kutuyuAc({ okumalar: [karar], okundu: okunma(karar, acildi), dokunma: false }); });
      return { hal: 'kutu', ton: 'tamam' };
    } catch (h) { return h instanceof AgHatasi ? { hal: 'baglanti-yok' } : { hal: 'okunamadi', ileti: hataMetni(h), sunucu: true }; }
  };
  const okuRef = useRef(oku);
  okuRef.current = oku;
  const { acikNo, yazilarakKapandi } = kontrol;
  const sirala = useOkutmaSirasi({ acikNo, yazilarakKapandi, kim });
  const okut = (kod: string): Promise<OkutmaCevabi> => {
    if (!yetkili) return Promise.resolve({ hal: 'yetki-yok' });
    return sirala(kod, async (k) => siraCevabi(k) ?? okuRef.current(kod));
  };
  return { okut, sor: dokun, acik: kontrol.acik, pencere: kontrol.pencere, kapat: zorlaKapat, acikNo, yazilarakKapandi, yenileniyor: kontrol.yenileniyor };
}
