import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ArtanOnayiIsteGovdesi, GelecekSepetCevabi, IsMalzemeleriCevabi, IsMalzemesiIsteGovdesi, IstasyonSepetiCevabi, IstasyonSepetiSatiri, OkutCozCevabi, Teslim, TeslimCevabi, TeslimGonderGovdesi, TeslimKutusuCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { AcilirBolum, Dugme, DurumKutusu, okutmaSesi, Rozet, useBildirim, useMiktardaOkutma } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { FasonBirakma, FasonBirakmaPenceresi, type FasonIslemi } from './FasonBirakma.tsx';
import { useHataliBekleyen } from './HataliBekleyen.tsx';
import { gelecekSepetAnahtari, istasyonSepetiAnahtari, isMalzemeleriAnahtari, TESLIM_KUTUSU, yerdenAlinacak } from './is-malzeme-durumu.ts';
import { isimKur, malzemeIsleri, okutulanParcalar, topluya, type GirdiBasligi, type IsimGorunumu, type MalzemeEylemi, type Parca, type ParcaEylemi } from './isim-kurallar.ts';
import { malzemeIsiMetni, parcaAdi, parcaEtiketi, parcaIsi, parcaMiktari, parcaNotu } from './isim-metinleri.ts';
import { depodanIsteIsi, isKalemi, isteYolla } from './iste-isi.ts';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import { isMetni, type KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { onayIpucu } from './kutu-okutma-kurallar.ts';
import { useKutuOkutmasi, useOkutmaSirasi, useSerit, type Serit } from './kutu-okutma.tsx';
import { hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { adetGirdisi, adetMetni, adetSayisi, girdiOlcusu } from './parca-adedi.ts';
import { SayiKutusu } from './SayiKutusu.tsx';
import { cekIsi, gonderIsi, TeslimYeriSecimi, useIstasyonAdi, useOncekiCek, yerAdi, yerCoz, yerDegeri } from './sepet-satirlari.tsx';
import { fasonAdimi, kaliteGovdesi } from './sepet-kalitesi.ts';
import { birakilir, degerinYeri, satirinYerleri, sonAdimMi, tekYer, YER_YOK } from './son-adim-yeri.ts';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';
import { tasinanSayi, type TeslimSonucu } from './teslim-onayi-kurallar.ts';
import { siraCevabi, useTeslimOnayi, type OkutmaCevabi } from './teslim-onayi.tsx';

// `al` teslim onayının kutusunu açar, `bildir` stok yazmadığından sorulmadan gider; ötekiler aşağıdaki tek kutudan sorulur.
type KutuEylemi = Exclude<ParcaEylemi, 'al' | 'bildir'>;
const DUGME: Record<ParcaEylemi, { ad: string; simge: SimgeAdi; ikincil?: true }> = {
  al: { ad: 'Teslim al', simge: 'check' },
  cek: { ad: 'Teslim al', simge: 'check' },
  iste: { ad: 'İste', simge: 'plus' },
  gonder: { ad: 'Teslim et', simge: 'tag' },
  geri: { ad: 'Geri ver', simge: 'back', ikincil: true },
  'geri-cek': { ad: 'Geri çek', simge: 'back', ikincil: true },
  bildir: { ad: 'Planlamaya bildir', simge: 'bell', ikincil: true },
  sevkiyata: { ad: 'Sevkiyat alanına taşı', simge: 'pallet', ikincil: true },
  'geri-al': { ad: 'Geri al', simge: 'back', ikincil: true },
};
const KUTU: Record<KutuEylemi, { baslik: string; dugme: string }> = {
  cek: { baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al' },
  iste: { baslik: 'Depodan istiyor musunuz?', dugme: 'İste' },
  gonder: { baslik: 'Teslim ediyor musunuz?', dugme: 'Teslim et ve etiket bas' },
  geri: { baslik: 'Geri veriyor musunuz?', dugme: 'Geri ver ve etiket bas' },
  'geri-cek': { baslik: 'Geri çekiyor musunuz?', dugme: 'Geri çek' },
  sevkiyata: { baslik: 'Sevkiyat alanına taşıyor musunuz?', dugme: 'Taşı ve etiket bas' },
  'geri-al': { baslik: 'Geri alıyor musunuz?', dugme: 'Geri al' },
};
const ILK = 6;
// Bundan uzun yazılı düğme dar yerde satırın altına iner.
const UZUN_DUGME = 10;

// Terminalin "Şimdi" satırına verilen malzeme işleri. Okunamadıysa ayrı hâldir; "eksik yok" sayılmaz.
export type SiradakiMalzeme = { hal: 'bekliyor' | 'okunamadi' | 'yetki-yok' } | { hal: 'var'; isler: { eylem: MalzemeEylemi; n: number; metin: string }[] };

type Okuma =
  | { hal: 'yetki-yok' | 'kapsam-disi' | 'bekliyor'; gorunum: null }
  // Okunamayan listede eski satır gösterilmez; açık kutu son okunanla kapanmadan kalır.
  | { hal: 'okunamadi'; hata: unknown; yenile: () => void; gorunum: IsimGorunumu | null }
  | { hal: 'var'; gorunum: IsimGorunumu };
function useOkuma(istasyonKodu: string | null, uretimEmriId: number | null, opNo: number | null): Okuma & { istasyonId: number | null; kutu: TeslimKutusuCevabi | undefined } {
  const yetkili = useIslem('stok.istek');
  const ortak = { refetchInterval: 60_000, retry: false } as const;
  const kutu = useQuery({ queryKey: TESLIM_KUTUSU, queryFn: () => api.get<TeslimKutusuCevabi>('/stok/teslim-kutusu'), enabled: yetkili && istasyonKodu !== null, ...ortak });
  const istasyonId = kutu.data?.istasyonlar.find((i) => i.kod === istasyonKodu)?.id ?? null;
  const sorgu = `istasyonId=${String(istasyonId)}`, enabled = istasyonId !== null, id = istasyonId ?? 0;
  const isler = useQuery({ queryKey: isMalzemeleriAnahtari(id), queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?${sorgu}`), enabled, ...ortak });
  const sepet = useQuery({ queryKey: istasyonSepetiAnahtari(id), queryFn: () => api.get<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?${sorgu}`), enabled, ...ortak });
  const gelecek = useQuery({ queryKey: gelecekSepetAnahtari(id), queryFn: () => api.get<GelecekSepetCevabi>(`/stok/teslim-kutusu/sepet/gelecek?${sorgu}`), enabled, ...ortak });
  const yer = { istasyonId, kutu: kutu.data };
  if (!yetkili) return { hal: 'yetki-yok', gorunum: null, ...yer };
  const gorunum = istasyonId !== null && kutu.data && isler.data && sepet.data && gelecek.data ? isimKur({
    istasyonId, uretimEmriId, opNo, isler: isler.data.isler, gelenler: kutu.data.gelenler, gelecek: gelecek.data.satirlar, sepet: sepet.data, gonderdiklerim: kutu.data.gonderdiklerim, simdi: Date.now(),
  }) : null;
  const bozuk = [kutu, isler, sepet, gelecek].filter((s) => s.isError);
  if (bozuk[0]) return { hal: 'okunamadi', hata: bozuk[0].error, yenile: () => { for (const s of bozuk) void s.refetch(); }, gorunum, ...yer };
  if (kutu.data && istasyonKodu !== null && istasyonId === null) return { hal: 'kapsam-disi', gorunum: null, ...yer };
  return gorunum === null ? { hal: 'bekliyor', gorunum, ...yer } : { hal: 'var', gorunum, ...yer };
}

export interface IsimIstemi {
  istasyonKodu: string | null; uretimEmriId: number | null; opNo: number | null;
  // Okutulan teslim alınınca bir kez; satırın düğmesiyle alınan kendi iletisini verir, iş değiştirmez.
  bitti: (s: TeslimSonucu) => void;
}
// İşim ekranının malzeme tarafı (4868). Terminal tek kez çağırır: bölümleri istediği yere koyar, `pencere`yi bir kez çizer, okutulan kodu `okut`a
// verir. `acik`: bir onay kutusu açık; o sırada okutulan etiket yeni kutu açmaz.
export function useIsim({ istasyonKodu, uretimEmriId, opNo, bitti }: IsimIstemi): {
  okut: (kod: string) => Promise<OkutmaCevabi>; siradaki: SiradakiMalzeme; yap: (e: MalzemeEylemi) => void; tazele: () => void; digerSayisi: number | null; malzeme: ReactNode; gonder: ReactNode; digerGelen: ReactNode; digerGiden: ReactNode; pencere: ReactNode; acik: boolean; kapat: () => void;
} {
  const okuma = useOkuma(istasyonKodu, uretimEmriId, opNo);
  const { istasyonId, kutu, gorunum } = okuma;
  const id = istasyonId ?? 0;
  const { bildir } = useBildirim();
  const buradaki = useIstasyonAdi(id);
  const kartGeliyor = useAcilanKartBildirimi('geliyor'), kartGidiyor = useAcilanKartBildirimi('gidiyor');
  const etiketle = useTeslimEtiketi();
  const teslim = useTeslimOnayi({
    istasyonKodu, bitti: (s, kaynak) => {
      if (kaynak === 'okutma') { bitti(s); return; }
      bildir(s.hatalar.length > 0 ? 'uyari' : 'tamam', [`${s.alinanMiktar ?? ''} teslim alındı.`, ...s.hatalar].join(' '));
    },
  });

  const [eylem, setEylem] = useState<KutuEylemi>('gonder');
  const [sayilar, setSayilar] = useState<Readonly<Record<string, string>>>({});
  const [yerler, setYerler] = useState<Readonly<Record<string, string>>>({});
  const [fasonIslemi, setFasonIslemi] = useState<FasonIslemi | null>(null);
  const fasonIslemiRef = useRef(fasonIslemi);
  fasonIslemiRef.current = fasonIslemi;
  const hatali = useHataliBekleyen(istasyonId);
  const hataliRef = useRef(hatali);
  hataliRef.current = hatali;
  const { serit, soyle } = useSerit();
  // Tek satırın iletisi komutun kendisindedir (ikinci onay isteyebilir); çok satırda tek toplu ileti verilir.
  const toplu = useRef(false);
  const gidenler = useRef<Teslim[]>([]);
  const sessiz = () => toplu.current;
  const { cek, cekYaz } = useOncekiCek(id);
  const iste = useStokKomutu(async (g: IsMalzemesiIsteGovdesi) => { const c = await isteYolla(g); kartGeliyor(c.acilanKartlar); return c; }, 'Malzeme istendi.', undefined, sessiz);
  const kabulden = useStokKomutu(async (g: IsMalzemesiIsteGovdesi) => { const c = await isteYolla(g); kartGeliyor(c.acilanKartlar); return c; }, 'Malzeme teslim alındı.', undefined, sessiz);
  const gonderim = useStokKomutu(async (g: TeslimGonderGovdesi) => {
    const c = await korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g);
    kartGidiyor(c.acilanKartlar);
    if (toplu.current) gidenler.current.push(...cevaptakiTeslimler(c)); else etiketle(cevaptakiTeslimler(c));
    return c;
  }, null, undefined, sessiz);
  const iptal = useStokKomutu((g: { teslimId: number; surum: number }) => korumaliPost(`/stok/teslimler/${String(g.teslimId)}/iptal-et`, { surum: g.surum }), 'Teslim geri çekildi.', undefined, sessiz);
  const geriAl = useStokKomutu((g: { teslimId: number; surum: number }) => korumaliPost(`/stok/teslimler/${String(g.teslimId)}/geri-al`, { surum: g.surum }), 'Bırakılan geri alındı; parça yine burada.', undefined, sessiz);

  const bildirim = useStokKomutu((g: ArtanOnayiIsteGovdesi) => korumaliPost<IsMalzemeleriCevabi>('/stok/artan-parcalar/onay-iste', g), 'Planlamaya bildirildi.');

  // Tek depo varsa geri verilen oraya gider; birden çoksa kişi seçer.
  const tekDepo = kutu?.depoKonumlari.length === 1 ? yerDegeri({ konumId: kutu.depoKonumlari[0]!.id }) : '';
  // 'geri' dışındaki gönderim rotadaki yere ya da son adımın yerlerine gider.
  const hedefi = (x: IstasyonSepetiSatiri, e: ParcaEylemi, secilen: string | undefined): string => secilen
    ?? (e === 'geri' ? tekDepo : x.sonraki ? yerDegeri({ istasyonId: x.sonraki.istasyonId }) : tekYer(satirinYerleri(kutu, x)));
  // Kutunun satırı: kişinin yazdığı sayı ve seçtiği yerle. Gösterilen, yazılacak olandır.
  const isi = (p: Parca, girdi: string | undefined, secilenYer: string | undefined): KontrolIsi | null => {
    const k = p.kaynak;
    if (p.eylem === null || k.tur === 'artan' || p.eylem === 'al' || p.eylem === 'bildir') return null;
    const burasi = { istasyonId: id };
    if (k.tur === 'girdi') return { ...depodanIsteIsi(id, buradaki, k.is, k.m, (g) => iste.komut.mutateAsync(g)), anahtar: p.anahtar, hedefYer: burasi };
    if (k.tur === 'kabul') {
      const miktar = yerdenAlinacak(k.m, k.konumId, null);
      return {
        ...isKalemi(k.is, k.m), anahtar: p.anahtar, miktar: parcaMiktari(p), nereden: k.konum, nereye: buradaki, hedefYer: burasi,
        yaz: (kaynakKimligi) => kabulden.komut.mutateAsync({ istasyonId: id, uretimEmriId: k.is.uretimEmriId, opNo: k.is.opNo, malzemeId: k.m.malzemeId, kaynakKonumId: k.konumId, buEmrin: null, beklenenMiktar: miktar, kaynakKimligi }),
      };
    }
    if (k.tur === 'teslim') {
      const { t } = k;
      return { anahtar: p.anahtar, ad: parcaAdi(p), is: isMetni(t), miktar: parcaMiktari(p), nereden: t.hedef.ad ?? t.hedef.kod, nereye: buradaki, hedefYer: burasi, yaz: () => (p.eylem === 'geri-al' ? geriAl : iptal).komut.mutateAsync({ teslimId: t.id, surum: t.surum }) };
    }
    const { x } = k;
    const s = tasinanSayi(girdi ?? adetGirdisi(x.miktar, x), x, k.tur === 'onceki' ? 'Orada' : 'Burada');
    if (k.tur === 'onceki') return { ...cekIsi(k.x, s.miktar, buradaki, (kimlik) => cekYaz(k.x, s.miktar, kimlik)), anahtar: p.anahtar, hedefYer: burasi, engel: s.engel, ...(s.engel === null ? {} : { not: null }) };
    const deger = hedefi(x, p.eylem, secilenYer), hedef = yerCoz(deger), giden = p.eylem === 'geri' ? null : x, yerler = giden === null ? [] : satirinYerleri(kutu, x);
    const yersiz = giden !== null && sonAdimMi(x) && kutu !== undefined && yerler.length === 0;
    return {
      ...gonderIsi(x, s.miktar, buradaki, hedef === null ? 'Yer seçilmedi' : yerAdi(kutu, deger, giden)), anahtar: p.anahtar, hedefYer: hedef,
      ...(s.engel === null ? {} : { not: null }), engel: s.engel ?? (yersiz ? YER_YOK : hedef === null ? 'Nereye gideceğini seç.' : null),
      // Geri verilen artan malzeme emirsiz gider; biten parça emriyle, sonraki istasyon onu emrinden bulur.
      yaz: (kaynakKimligi) => gonderim.komut.mutateAsync({
        malzemeId: x.malzemeId, miktar: s.miktar, partiId: x.partiId, statuId: x.statuId, kaynak: { istasyonId: id }, hedef: hedef!, not: null, kaynakKimligi,
        ...(giden !== null || x.rezervPayi === true ? { uretimEmriId: x.uretimEmriId } : {}), ...kaliteGovdesi(x), ...(birakilir(degerinYeri(yerler, deger)) ? { birak: true } : {}),
      }),
    };
  };
  const parcalar = gorunum === null ? [] : [...gorunum.girdiler.flatMap((g) => g.parcalar), ...gorunum.girdisiz, ...gorunum.gonder, ...gorunum.oteki, ...gorunum.artan, ...gorunum.ayrilan, ...gorunum.belirsiz, ...gorunum.alinmadi, ...gorunum.birakilan];
  const satir = (y: KontrolIsi, kilitli: boolean, satirSayisi: number) => {
    const p = parcalar.find((z) => z.anahtar === y.anahtar);
    // Kalan tek satır tek gönderim gibi yazılır: ikinci onay isteyebilir, iletisi komutundadır.
    const cikar = satirSayisi > 1 && !kilitli && (
      <Dugme aria-label={`${y.ad}: Listeden çıkar`} onClick={() => { if (satirSayisi === 2) toplu.current = false; kontrol.cikar(y.anahtar); }}>Listeden çıkar</Dugme>
    );
    if (!p || p.eylem === null || (p.kaynak.tur !== 'sepet' && p.kaynak.tur !== 'onceki')) return { sayi: null, alt: cikar && <span className="tc-stok-onay-alt">{cikar}</span> };
    const { x } = p.kaynak, girdi = sayilar[p.anahtar] ?? adetGirdisi(x.miktar, x), e = p.eylem;
    const yaz = (g: string | undefined, s: string | undefined) => { const yeni = isi(p, g, s); if (yeni) kontrol.guncelle(yeni); };
    return {
      sayi: <SayiKutusu ad={`${y.ad}, sayı`} on={e === 'cek' ? 'Alınan' : 'Giden'} x={x} girdi={girdi} kapali={kilitli} yaz={(g) => { soyle(null); setSayilar((l) => ({ ...l, [p.anahtar]: g })); yaz(g, yerler[p.anahtar]); }} />,
      alt: kilitli || (p.kaynak.tur === 'onceki' && !cikar) ? null : (
        <span className="tc-stok-onay-alt">
          {p.kaynak.tur === 'sepet' && (e === 'geri' || !sonAdimMi(x) || satirinYerleri(kutu, x).length > 0) && <TeslimYeriSecimi istasyonId={id} x={e === 'geri' ? null : x} value={hedefi(x, e, yerler[p.anahtar])} onChange={(s) => { setYerler((l) => ({ ...l, [p.anahtar]: s })); yaz(sayilar[p.anahtar], s); }} />}
          {cikar}
        </span>
      ),
    };
  };
  const kontrol = useKontrol({
    ...KUTU[eylem], satir, isler: parcalar.flatMap((p) => { const y = p.eylem === eylem ? isi(p, sayilar[p.anahtar], yerler[p.anahtar]) : null; return y === null ? [] : [y]; }),
    ust: serit, ipucu: onayIpucu,
    kapandi: () => { setSayilar({}); setYerler({}); soyle(null); },
    yarida: ({ yazilan, yazilmayan, belirsiz }) => {
      bildir('uyari', `Kutu kapandı: ${[`${String(yazilan)} yazıldı`, yazilmayan > 0 ? `${String(yazilmayan)} yazılmadı` : null, belirsiz > 0 ? `${String(belirsiz)} satırın sonucu bilinmiyor` : null].filter(Boolean).join(', ')}.`);
    },
    bitti: (n, kalan) => {
      if (!toplu.current) return;
      if (eylem === 'gonder' || eylem === 'geri' || eylem === 'sevkiyata') { etiketle(gidenler.current, { on: `${String(n)} satır teslim edildi.` }); gidenler.current = []; } else if (eylem !== 'cek') bildir('tamam', `${String(n)} malzeme istendi.`);
      // Bir kısmı kendi yer etiketiyle gittiyse kalanlar yine tek iletiyle gider.
      toplu.current = kalan > 1;
    },
  });
  // Kutu açıkken istasyon, kişi ya da iş değişirse kayıt yeni kişinin ya da işin adına yazılmaz.
  const kisiId = useOturum().data?.id ?? null;
  const kim = `${istasyonKodu ?? ''}|${String(kisiId)}|${String(uretimEmriId)}|${String(opNo)}`;
  const kapatRef = useRef(kontrol.kapat);
  kapatRef.current = kontrol.kapat;
  useEffect(() => () => { kapatRef.current(); hataliRef.current.kapat(); setFasonIslemi(null); }, [kim]);

  // Yazılan kayıt satırlara yansıyana kadar yeni kutu açılmaz; eski miktarla ikinci kez gönderilirdi.
  const eski = kontrol.yenileniyor || teslim.yenileniyor || hatali.suruyor || [cek, iste, kabulden, gonderim, iptal, geriAl].some((k) => k.komut.isPending);
  const bas = (l: readonly Parca[]) => {
    const e = l[0]?.eylem ?? null;
    if (e === null || eski) return;
    if (e === 'al') { teslim.sor(l.flatMap((p) => (p.kaynak.tur === 'teslim' ? [p.kaynak.t] : []))); return; }
    if (e === 'bildir') {
      const k = l[0]!.kaynak;
      if (k.tur === 'artan' && !bildirim.komut.isPending) bildirim.komut.mutate({ istasyonId: id, uretimEmriId: k.is.uretimEmriId, opNo: k.is.opNo, malzemeId: k.m.malzemeId });
      return;
    }
    toplu.current = l.length > 1;
    gidenler.current = [];
    setEylem(e);
    kontrol.sor(l.flatMap((p) => { const y = isi(p, undefined, undefined); return y === null ? [] : [y]; }));
  };
  // Kutu açıkken okutulan malzeme aynı işin satırıysa ve aynı yere gidiyorsa listeye girer.
  const ekle = (c: OkutCozCevabi): Serit => {
    const kutuda = kontrol.satirlar();
    const adaylar = okutulanParcalar(c, parcalar.filter((p) => p.eylem === eylem));
    const p = adaylar[0];
    if (p === undefined) return { ton: 'hata', metin: 'Kaydedilmedi: bu etiket bu kutuya ait değil. Önce kutudakini onayla ya da vazgeç.' };
    if (adaylar.length > 1) return { ton: 'uyari', metin: `${parcaAdi(p)} birden çok satırda duruyor; kutuyu kapatıp satırından seç.` };
    if (kutuda.some((x) => x.anahtar === p.anahtar)) return { ton: 'uyari', metin: `${parcaAdi(p)} zaten listede; sayısı değişmedi.` };
    const y = isi(p, undefined, undefined)!;
    if (!kutuda.some((x) => JSON.stringify(x.hedefYer) === JSON.stringify(y.hedefYer))) return { ton: 'hata', metin: `${parcaAdi(p)} listeye girmedi: ${y.nereye} yerine gidiyor.` };
    let girdi = false;
    flushSync(() => { girdi = kontrol.ekle([y]); });
    if (!girdi) return { ton: 'uyari', metin: 'Kaydediliyor; bitince yeniden okut.' };
    toplu.current = true;
    return { ton: 'tamam', metin: `${parcaAdi(p)} listeye eklendi.` };
  };
  const ekleRef = useRef(ekle);
  ekleRef.current = ekle;
  const kutudaOku = useKutuOkutmasi({ kontrol, istasyonId, ekle: (c) => ekleRef.current(c), soyle });
  const teslimRef = useRef(teslim);
  teslimRef.current = teslim;
  const sirala = useOkutmaSirasi({
    acikNo: () => kontrol.acikNo() ?? teslimRef.current.acikNo(), yazilarakKapandi: (no) => kontrol.yazilarakKapandi(no) || teslimRef.current.yazilarakKapandi(no), kim: `${istasyonKodu ?? ''}|${String(kisiId)}`,
  });
  // Bu pencereler etiket okumaz; açıkken okutulan etiket işlenmez, neden söylenir.
  const onunde = (): OkutmaCevabi | null => {
    const ad = hataliRef.current.acik ? 'hatalı parça teslimi penceresini' : fasonIslemiRef.current !== null ? 'açık pencereyi' : null;
    return ad === null ? null : { hal: 'once-malzeme', ileti: `Etiket işlenmedi: önce ${ad} bitir ya da kapat.` };
  };
  const okut = (kod: string): Promise<OkutmaCevabi> => sirala(kod, async (k) => onunde() ?? siraCevabi(k) ?? (kontrol.acikNo() === null ? teslimRef.current.okut(kod) : { hal: 'kutu', ton: await kutudaOku(kod) }));
  // Kutudaki sayı ya da neden alanı odaktayken okutulan etiket alana yazılmaz, kutuya gelir. Öteki tuşları terminalin okuyucusu dinler.
  useMiktardaOkutma((kod) => {
    if (!teslim.acik && !kontrol.acik && !hatali.acik && fasonIslemi === null) return false;
    void okut(kod).then((c) => { if (c.hal === 'kutu') okutmaSesi(c.ton); else if (c.hal === 'once-malzeme' && onunde() !== null) { okutmaSesi('hata'); bildir('uyari', c.ileti); } });
    return true;
  });
  // Okumalar terminal açık kaldıkça sürer; bölüm ya da kutu açılınca bayatlayan liste yeniden okunur ki eski sayıyla eksik gönderilmesin. Kutu
  // açıkken değişen sayıyı kutu kendisi söyler.
  const istemci = useQueryClient();
  const tazele = () => { void istemci.refetchQueries({ queryKey: TESLIM_KUTUSU, type: 'active', stale: true }); };
  const govde = (ciz: (g: IsimGorunumu) => ReactNode): ReactNode => {
    switch (okuma.hal) {
      case 'yetki-yok': return <p className="tc-stok-not">Malzeme teslim alma ve teslim etme yetkin yok.</p>;
      case 'kapsam-disi': return <p className="tc-stok-not">Bu istasyon senin istasyonların arasında değil; malzemesi burada görünmez.</p>;
      case 'bekliyor': return istasyonKodu === null ? <p className="tc-stok-not">İstasyon seçilmedi; malzemesi burada görünmez.</p> : <DurumKutusu durum="yukleniyor" />;
      case 'okunamadi': return <DurumKutusu durum="hata" mesaj={`Malzeme okunamadı. ${hataMetni(okuma.hata)}`} yenile={okuma.yenile} />;
      case 'var': return ciz(okuma.gorunum);
    }
  };
  const fason: FasonAc = { istasyonId: id, ac: setFasonIslemi };
  const isler = okuma.hal === 'var' && !eski ? malzemeIsleri(okuma.gorunum) : [];
  return {
    okut, acik: teslim.acik || kontrol.acik || hatali.acik || fasonIslemi !== null, kapat: () => { teslim.kapat(); kontrol.kapat(); hatali.kapat(); setFasonIslemi(null); },
    siradaki: okuma.hal !== 'var' ? { hal: okuma.hal === 'kapsam-disi' ? 'yetki-yok' : okuma.hal }
      : eski ? { hal: 'bekliyor' } : { hal: 'var', isler: isler.map((x) => ({ eylem: x.eylem, n: x.parcalar.length, metin: malzemeIsiMetni(x) })) },
    yap: (e) => { const x = isler.find((y) => y.eylem === e); if (x && !teslim.acik && !kontrol.acik && !hatali.acik && fasonIslemi === null) { bas(x.parcalar); tazele(); } }, tazele,
    // "Diğer" bölümünde bekleyen satırlar; liste okunamadıysa null.
    digerSayisi: okuma.hal === 'var' ? okuma.gorunum.belirsiz.length + okuma.gorunum.oteki.length + okuma.gorunum.artan.length + (hatali.bekleyen ?? 0) : null,
    malzeme: govde((g) => <Malzeme girdiler={g.girdiler} girdisiz={g.girdisiz} isVar={uretimEmriId !== null} bas={bas} kapali={eski} fason={fason} />),
    gonder: govde((g) => <Gonder parcalar={g.gonder} isVar={uretimEmriId !== null} bas={bas} kapali={eski} fason={fason} />),
    // Okunamadıysa nedeni yukarıdaki bölümde yazar.
    digerGelen: okuma.hal === 'var' ? <>{hatali.bolum}<Diger bolumler={digerBolumleri(okuma.gorunum).gelen} bas={bas} kapali={eski} fason={fason} /></> : null,
    digerGiden: okuma.hal === 'var' ? <Diger bolumler={digerBolumleri(okuma.gorunum).giden} bas={bas} kapali={eski} fason={fason} /> : null,
    pencere: <>{fasonIslemi !== null && <FasonBirakmaPenceresi islem={fasonIslemi} kapat={() => { setFasonIslemi(null); }} />}{teslim.pencere}{kontrol.pencere}{hatali.pencere}{cek.onayPenceresi}{iste.onayPenceresi}{kabulden.onayPenceresi}{gonderim.onayPenceresi}{iptal.onayPenceresi}</>,
  };
}

type Bas = (l: readonly Parca[]) => void;
interface Basma { bas: Bas; kapali: boolean; fason: FasonAc }
// Fasona gidecek satırın düğmelerinin açtığı pencere ve satırın istasyonu.
interface FasonAc { istasyonId: number; ac: (i: FasonIslemi) => void }
// Satır üç sütundur: kaç, ne durumda, tek düğme. Ad malzeme başlığında yazıyorsa yinelenmez.
function Satir({ p, ad, bas, kapali, fason, isli = false }: Basma & { p: Parca; ad: boolean; isli?: boolean }) {
  const miktar = parcaMiktari(p), [sayi, ...birim] = miktar.split(' ');
  // Ürün adı başlıkta yazıyorsa iş yalnız numarasıyla söylenir.
  const isAdi = isli ? parcaIsi(p, ad ? parcaAdi(p) : null) : null;
  const d = p.eylem === null ? null : DUGME[p.eylem], etiket = parcaEtiketi(p);
  const f = p.kaynak.tur === 'sepet' ? fasonAdimi(p.kaynak.x) : null;
  return (
    <li className="tc-isim-satir" data-ton={p.ton} data-uzun={d !== null && d.ad.length > UZUN_DUGME ? '' : undefined}>
      <span className="tc-isim-kac"><b>{sayi}</b> <small>{birim.join(' ')}</small></span>
      <span className="tc-isim-ne">
        {ad && <strong>{parcaAdi(p)}</strong>}
        <span><b className="tc-isim-hal" data-ton={p.ton}>{p.durum}</b> <small>{parcaNotu(p)}</small></span>
        {etiket !== null && etiket !== parcaAdi(p) && <small>Etiket: {etiket}</small>}
        {isAdi !== null && <small>İş: {isAdi}</small>}
      </span>
      {d && <Dugme tur={d.ikincil ? 'ikincil' : 'birincil'} simge={d.simge} disabled={kapali} aria-label={`${d.ad}: ${parcaAdi(p)}, ${miktar}`} onClick={() => bas([p])}>{d.ad}</Dugme>}
      {f !== null && p.kaynak.tur === 'sepet' && <FasonBirakma istasyonId={fason.istasyonId} x={p.kaynak.x} f={f} kilitli={kapali} ac={fason.ac} kim={`${parcaAdi(p)}, ${miktar}`} />}
    </li>
  );
}
const TOPLU: readonly { eylem: ParcaEylemi; metin: string; simge: SimgeAdi }[] = [
  { eylem: 'al', metin: 'Gelenlerin hepsini al', simge: 'check' },
  { eylem: 'iste', metin: 'Eksiklerin hepsini iste', simge: 'plus' },
  { eylem: 'gonder', metin: 'Sonraki istasyona teslim et', simge: 'tag' },
];
function Toplu({ parcalar, bas, kapali }: Omit<Basma, 'fason'> & { parcalar: readonly Parca[] }) {
  const l = TOPLU.map((t) => ({ ...t, parcalar: parcalar.filter((p) => p.eylem === t.eylem && topluya(p)) })).filter((t) => t.parcalar.length > 1);
  return l.length === 0 ? null : <div className="tc-isim-toplu">{l.map((t) => <Dugme key={t.eylem} simge={t.simge} disabled={kapali} onClick={() => bas(t.parcalar)}>{t.metin} ({t.parcalar.length})</Dugme>)}</div>;
}
function Malzeme({ girdiler, girdisiz, isVar, bas, kapali, fason }: Basma & { girdiler: readonly GirdiBasligi[]; girdisiz: readonly Parca[]; isVar: boolean }) {
  if (!isVar) return <p className="tc-stok-not">Başlamış iş yok.</p>;
  return (
    <div className="tc-isim">
      {girdiler.length === 0 && <p className="tc-stok-not">Bu işin bu istasyonda malzeme girdisi yok.</p>}
      {girdiler.length > 0 && <ul className="tc-isim-liste" aria-label="İşin malzemesi">
        {girdiler.map((g) => (
          <li key={g.anahtar} className="tc-isim-girdi">
            <span className="tc-isim-ust">
              <strong>{g.m.ad ?? g.m.kod ?? `Malzeme #${String(g.m.malzemeId)}`}</strong>
              <span>burada <b>{adetSayisi(g.burada, girdiOlcusu(g.m))}</b> / {adetMetni(g.m.gereken, girdiOlcusu(g.m))} {g.parcalar.length === 0 && <Rozet ton="tamam">Tamam</Rozet>}</span>
            </span>
            {g.parcalar.length > 0 && <ul className="tc-isim-liste">{g.parcalar.map((p) => <Satir key={p.anahtar} p={p} ad={false} bas={bas} kapali={kapali} fason={fason} />)}</ul>}
          </li>
        ))}
      </ul>}
      {girdisiz.length > 0 && <Bolum ad="Bu işe gelen, girdisi olmayan" l={girdisiz} bas={bas} kapali={kapali} fason={fason} />}
      <Toplu parcalar={[...girdiler.flatMap((g) => g.parcalar), ...girdisiz]} bas={bas} kapali={kapali} />
    </div>
  );
}
function Gonder({ parcalar, isVar, bas, kapali, fason }: Basma & { parcalar: readonly Parca[]; isVar: boolean }) {
  if (!isVar) return <p className="tc-stok-not">Başlamış iş yok.</p>;
  if (parcalar.length === 0) return <p className="tc-stok-not">Bu işten teslim edilecek parça yok.</p>;
  return <div className="tc-isim"><ul className="tc-isim-liste" aria-label="Teslim edilecek parça">{parcalar.map((p) => <Satir key={p.anahtar} p={p} ad bas={bas} kapali={kapali} fason={fason} />)}</ul><Toplu parcalar={parcalar} bas={bas} kapali={kapali} /></div>;
}
// Seçili işin olmayan her şey sayısıyla, kapalı satırda; boş bölüm yazılmaz. Sahibi belli olmayan gelen açık durur, karar ister.
interface DigerBolumu { ad: string; l: readonly Parca[]; simge: SimgeAdi; acik?: true }
const digerBolumleri = (g: IsimGorunumu): { gelen: DigerBolumu[]; giden: DigerBolumu[] } => ({
  gelen: [
    { ad: 'İşi belli olmayan gelen', l: g.belirsiz, simge: 'help', acik: true },
    { ad: 'Öteki işler', l: g.oteki.filter((p) => p.kaynak.tur !== 'sepet'), simge: 'layers' },
    { ad: 'Artan malzeme', l: g.artan, simge: 'back' },
    { ad: 'Red ya da karar bekleyen', l: g.ayrilan, simge: 'lock' },
  ],
  giden: [
    { ad: 'Öteki işler', l: g.oteki.filter((p) => p.kaynak.tur === 'sepet'), simge: 'layers' },
    { ad: 'Gönderdim, alınmadı', l: g.alinmadi, simge: 'truck' },
    { ad: 'Bıraktım', l: g.birakilan, simge: 'pallet' },
  ],
});
function Diger({ bolumler, bas, kapali, fason }: Basma & { bolumler: readonly DigerBolumu[] }) {
  const dolu = bolumler.filter((b) => b.l.length > 0);
  if (dolu.length === 0) return null;
  return (
    <div className="tc-isim">
      {dolu.map((b) => (b.acik ? <Bolum key={b.ad} ad={b.ad} l={b.l} isli bas={bas} kapali={kapali} fason={fason} />
        : <AcilirBolum key={b.ad} baslik={b.ad} sayi={b.l.length} simge={b.simge}><Liste ad={b.ad} l={b.l} isli bas={bas} kapali={kapali} fason={fason} /></AcilirBolum>))}
    </div>
  );
}
function Liste({ ad, l, bas, kapali, fason, isli = false }: Basma & { ad: string; l: readonly Parca[]; isli?: boolean }) {
  const [hepsi, setHepsi] = useState(false);
  return (
    <>
      <ul className="tc-isim-liste" aria-label={ad}>{(hepsi ? l : l.slice(0, ILK)).map((p) => <Satir key={p.anahtar} p={p} ad isli={isli} bas={bas} kapali={kapali} fason={fason} />)}</ul>
      {!hepsi && l.length > ILK && <Dugme simge="down" onClick={() => setHepsi(true)}>{l.length - ILK} satır daha</Dugme>}
    </>
  );
}
function Bolum({ ad, l, bas, kapali, fason, isli = false }: Basma & { ad: string; l: readonly Parca[]; isli?: boolean }) {
  return (
    <section aria-label={ad} className="tc-isim-bolum">
      <h4>{ad} <span className="tc-stok-elimde-sayi">{l.length}</span></h4>
      <Liste ad={ad} l={l} isli={isli} bas={bas} kapali={kapali} fason={fason} />
    </section>
  );
}
