import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import type { BaskaIsOnayi, GoturulecekCevabi, GoturulecekIstek, SepetCevabi, SepetEkleGovdesi, SepetSatiri, SepetTeslimEtCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AcilirBolum, AramaKutusu, Dugme, DurumKutusu, KodOkuyucu, okutmaSesi, Pencere, Rozet, Simge, useBildirim, useOkutmaGecmisi, type KomutIsleyici, type OkutmaTonu, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { AgHatasi, ApiHatasi, api } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { fasonaGidecekIletisi } from './fason-isi-kurallar.ts';
import { arabaSayisi, bosaKalanlar, isteksizler, istekHali, istekNedeni, istekUyar, okutulanIstek, sirayiKoru, yerlereAyir, type Alinacak, type Arabadaki, type YerGrubu } from './depocu-kurallar.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { IstekTeslimi } from './Hazirlik.tsx';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { useAcilanKartBildirimi } from './kart-bildirimi.tsx';
import { isMetni, type KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { kutuyaGirmez, onayIpucu, yerEtiketi } from './kutu-okutma-kurallar.ts';
import { kodCoz, useKutudaElOkuyucu, useKutuOkutmasi, useOkutmaSirasi, useSerit } from './kutu-okutma.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { adetGirdisi, adetMetni } from './parca-adedi.ts';
import { SayiKutusu } from './SayiKutusu.tsx';
import { useTasimaSepeti } from './TasimaSepeti.tsx';
import { tasinanSayi } from './teslim-onayi-kurallar.ts';
import { useTeslimOnayi } from './teslim-onayi.tsx';
import { miktarli } from './malzeme-takibi.ts';
import { MalzemeSatiri } from './MalzemeSatiri.tsx';
import { SikSatir } from './SikSatir.tsx';

export const GOTURULECEKLER = [...TESLIM_KUTUSU, 'goturulecekler'] as const;
export const useGoturulecekler = (acik: boolean) =>
  useQuery({ queryKey: GOTURULECEKLER, queryFn: () => api.get<GoturulecekCevabi>('/stok/goturulecekler'), enabled: acik, refetchInterval: 60_000 });

type KutuEylemi = 'birak' | 'degistir' | 'devral';
const KUTU: Record<KutuEylemi, { baslik: string; dugme: string }> = {
  birak: { baslik: 'Buraya bırakıyor musunuz?', dugme: 'Bırak' },
  degistir: { baslik: 'Sepetindeki sayı', dugme: 'Sayıyı kaydet' },
  devral: { baslik: 'Sen mi götürüyorsun?', dugme: 'Ben götüreyim' },
};
const istekAdi = (i: Pick<GoturulecekIstek, 'malzemeAd' | 'malzemeId'>): string => i.malzemeAd ?? `Malzeme #${String(i.malzemeId)}`;
const gozMetni = (x: { konumKod: string | null; partiEtiketi: string | null }): string => [x.konumKod ?? 'Yeri tanımsız', x.partiEtiketi ?? 'lotu bilinmiyor'].join(' · ');
const kimde = (a: Arabadaki): string => a.kisiAd ?? 'Başka depocu';
type Satir = { istek: GoturulecekIstek; a: Arabadaki };
const anahtari = (e: KutuEylemi, a: Arabadaki): string => `${e}${String(a.satirId)}`;

// Depocunun iki listesi (4868): Götürülecek ve Gelecek. Okutma ikisinde de aynıdır, ekran seçtirmez: malzemeyi sepete alır, istasyon etiketi
// sepettekini bıraktırır, bana gelen teslimin etiketi teslim alma kutusunu açar. Yazan her şey onay kutusundan geçer; sepete alma stok
// taşımaz ve geri alınır, kutu sormaz.
export function DepoIsleri({ gorunum, kutu, komut, alt }: { gorunum: 'goturulecek' | 'gelecek'; kutu: TeslimKutusuCevabi; komut: KomutIsleyici; alt?: ReactNode }) {
  const liste = useGoturulecekler(true);
  const sepet = useTasimaSepeti();
  const kisiId = useOturum().data?.id ?? null;
  const { bildir } = useBildirim();
  const gecmis = useOkutmaGecmisi();
  const { serit, soyle } = useSerit();
  const kartGidiyor = useAcilanKartBildirimi('gidiyor');
  const istekler = useMemo(() => liste.data?.istekler ?? [], [liste.data]);

  // Yenilenen listede satır yerinden oynamaz; sonradan gelen sona eklenir ve sayısı söylenir.
  const sira = useRef<number[]>([]);
  const ilk = useRef<ReadonlySet<number> | null>(null);
  const idler = istekler.map((i) => i.id);
  sira.current = sirayiKoru(sira.current, idler);
  if (ilk.current === null && liste.data) ilk.current = new Set(idler);
  const yeniler = new Set(idler.filter((id) => ilk.current?.has(id) === false));

  const [ara, setAra] = useState('');
  const [secim, setSecim] = useState<{ baslik: string; secenekler: Alinacak[] } | null>(null);
  const [verilen, setVerilen] = useState<GoturulecekIstek | null>(null);
  const [eylem, setEylem] = useState<KutuEylemi>('birak');
  const [sayilar, setSayilar] = useState<Readonly<Record<string, string>>>({});
  const teslim = useTeslimOnayi({
    istasyonKodu: null, bitti: (s) => bildir(s.hatalar.length > 0 ? 'uyari' : 'tamam', [`${s.alinanMiktar ?? ''} teslim alındı.`, ...s.hatalar].join(' ')),
  });

  const sessiz = () => true;
  const al = useStokKomutu((g: SepetEkleGovdesi) => korumaliPost<SepetCevabi>('/stok/sepet/satir-ekle', g), null, undefined, sessiz);
  const cikar = useStokKomutu((g: { id: number }) => api.post<SepetCevabi>(`/stok/sepet/satirlar/${String(g.id)}/sil`, {}), 'Sepetten çıkarıldı.');
  const birak = useStokKomutu(async ({ satirId, miktar, kaynakKimligi, baskaIsOnayi }: { satirId: number; miktar: string; kaynakKimligi: string; baskaIsOnayi?: BaskaIsOnayi }) => {
    const c = await korumaliPost<SepetTeslimEtCevabi>('/stok/sepet/gonder', { satirlar: [{ satirId, miktar, ...(baskaIsOnayi === undefined ? {} : { baskaIsOnayi }) }], kaynakKimligi });
    const kalan = c.kalanlar[0];
    if (kalan) throw new ApiHatasi(409, kalan.baskaIs === undefined ? { kod: 'CAKISMA', mesaj: kalan.neden } : { kod: 'ONAY_GEREKLI', mesaj: kalan.neden, ayrinti: { eylem: 'gonder', baskaIs: kalan.baskaIs } });
    kartGidiyor(c.acilanKartlar);
    // Onay penceresinden gönderilende kutu kapanmıştır; sonucu söyleyecek başka yer yoktur.
    if (baskaIsOnayi !== undefined) bildir('tamam', '1 kalem bırakıldı, yolda.');
  }, null, undefined, sessiz);
  const degistir = useStokKomutu((g: { id: number; miktar: string }) => api.post(`/stok/sepet/satirlar/${String(g.id)}/degistir`, { miktar: g.miktar }), null, undefined, sessiz);
  const devral = useStokKomutu((g: { id: number; kisiId: number }) => korumaliPost<SepetCevabi>(`/stok/sepet/satirlar/${String(g.id)}/devral`, { kisiId: g.kisiId }), null, undefined, sessiz);

  const devralindi = useRef<string | null>(null);
  const satirlar: Satir[] = istekler.flatMap((istek) => istek.arabadakiler.map((a) => ({ istek, a })));
  const isi = (e: KutuEylemi, { istek, a }: Satir, girdi: string | undefined): KontrolIsi => {
    const g = girdi ?? adetGirdisi(a.miktar, {});
    const ortak = { anahtar: anahtari(e, a), ad: istekAdi(istek), is: isMetni(istek) };
    const nereye = istek.istasyonAd ?? 'istasyonsuz';
    if (e === 'devral') {
      return { ...ortak, miktar: miktarMetni(a.miktar), nereden: `${kimde(a)} (sepeti)`, nereye: 'Sepetin', not: `${gozMetni(a)}. ${kimde(a)} bildirim alır.`, imza: String(a.kisiId), yaz: async () => {
        // İsteğe başka yoldan gittiyse sunucu satırı kalana indirir; elindeki fazlayı geri koyması gerekir.
        const alinan = (await devral.komut.mutateAsync({ id: a.satirId, kisiId: a.kisiId }) as SepetCevabi).satirlar.find((x) => x.id === a.satirId)?.miktar;
        const artan = alinan === undefined ? 0 : Math.round((Number(a.miktar) - Number(alinan)) * 1000) / 1000;
        devralindi.current = artan > 0 ? `${miktarMetni(alinan!)} artık senin sepetinde. ${miktarMetni(String(artan))} başka yoldan gitti; depoya geri koy.` : null;
      } };
    }
    if (e === 'degistir') {
      const s = arabaSayisi(g, { miktar: a.miktar }), fazla = Number(s.miktar) > Number(istek.miktar);
      return {
        ...ortak, miktar: miktarMetni(s.miktar), nereden: a.konumKod ?? 'Yeri tanımsız', nereye: 'Sepetin', engel: s.engel, uyari: fazla, not: fazla ? `İstenen ${miktarMetni(istek.miktar)}; fazlasını götürüyorsun.` : a.partiEtiketi,
        yaz: () => degistir.komut.mutateAsync({ id: a.satirId, miktar: s.miktar }),
      };
    }
    const s = tasinanSayi(g, { miktar: a.miktar }, 'Sepetinde');
    const az = s.engel === null && Number(s.miktar) < Number(a.miktar);
    return {
      ...ortak, miktar: miktarMetni(s.miktar), nereden: a.konumKod ?? 'Yeri tanımsız', nereye, hedefYer: istek.istasyonId === null ? null : { istasyonId: istek.istasyonId }, engel: s.engel,
      not: az ? `${miktarMetni(String((Math.round(Number(a.miktar) * 1000) - Math.round(Number(s.miktar) * 1000)) / 1000))} sepetinde kalır.` : a.partiEtiketi,
      yaz: (kaynakKimligi) => birak.komut.mutateAsync({ satirId: a.satirId, miktar: s.miktar, kaynakKimligi }),
    };
  };
  // Kutuyu açan yer etiketi: kamera onu yeniden okur, tekrarı onay sayılmaz. EVET kartı ise yeri doğrulanmış kutuyu onaylar.
  const acan = useRef<{ kod: string; istasyonId: number | null } | null>(null);
  const kontrol = useKontrol({
    ...KUTU[eylem], isler: satirlar.filter((x) => (eylem === 'devral') !== x.a.benim).map((x) => isi(eylem, x, sayilar[anahtari(eylem, x.a)])),
    ust: serit, ipucu: eylem !== 'birak' ? () => null : acan.current === null ? onayIpucu : () => 'Onay: düğmeye bas ya da EVET kartını okut.',
    satir: (y, kilitli, satirSayisi) => {
      const x = satirlar.find((z) => anahtari(eylem, z.a) === y.anahtar);
      if (!x || eylem === 'devral') return { sayi: null, alt: null };
      return {
        sayi: <SayiKutusu ad={`${y.ad}, sayı`} on={eylem === 'birak' ? 'Bırakılan' : 'Sepette'} x={{ miktar: eylem === 'birak' || Number(x.a.miktar) > Number(x.istek.miktar) ? x.a.miktar : x.istek.miktar }} girdi={sayilar[y.anahtar] ?? adetGirdisi(x.a.miktar, {})} kapali={kilitli}
          yaz={(g) => { soyle(null); setSayilar((l) => ({ ...l, [y.anahtar]: g })); kontrol.guncelle(isi(eylem, x, g)); }} />,
        alt: kilitli ? null : (
          <span className="tc-stok-onay-alt">
            {eylem === 'degistir' && <Dugme simge="back" onClick={() => { kontrol.kapat(); cikar.komut.mutate({ id: x.a.satirId }); }}>Sepetten çıkar</Dugme>}
            {eylem === 'birak' && satirSayisi > 1 && <Dugme aria-label={`${y.ad}: Listeden çıkar`} onClick={() => kontrol.cikar(y.anahtar)}>Listeden çıkar</Dugme>}
          </span>
        ),
      };
    },
    kapandi: () => { setSayilar({}); soyle(null); },
    bitti: (n, kalan) => {
      if (eylem === 'devral') bildir(devralindi.current === null ? 'tamam' : 'uyari', devralindi.current ?? 'Artık senin sepetinde.');
      else if (eylem === 'degistir') bildir('tamam', 'Sepetindeki sayı değişti.');
      else bildir(kalan > 0 ? 'uyari' : 'tamam', kalan > 0 ? `${String(n + kalan)} kalemden ${String(n)} bırakıldı; kalanı sepetinde.` : `${String(n)} kalem bırakıldı, yolda.`);
    },
  });
  const sor = (e: KutuEylemi, l: readonly Satir[], yer: { kod: string; istasyonId: number | null } | null = null) => {
    acan.current = yer;
    setSayilar({});
    setEylem(e);
    kontrol.sor(l.map((x) => isi(e, x, undefined)));
  };
  const kapat = useRef(kontrol.kapat);
  kapat.current = kontrol.kapat;
  useEffect(() => () => { kapat.current(); }, [kisiId]);

  const arabayaAl = async (x: Alinacak): Promise<string | null> => {
    try {
      await al.komut.mutateAsync({
        malzemeId: x.istek.malzemeId, miktar: x.miktar, kaynakKonumId: x.konumId, partiId: x.partiId, istekId: x.istek.id, ...(x.refakatPartisiId === undefined ? {} : { refakatPartisiId: x.refakatPartisiId }),
      });
      return null;
    } catch (h) { return h instanceof AgHatasi ? 'Bağlantı yok: sepete alınmadı.' : hataMetni(h); }
  };
  const alSoyle = async (kod: string, x: Alinacak): Promise<OkutmaTonu> => {
    const hata = await arabayaAl(x);
    const ton = hata === null ? 'tamam' : 'hata';
    gecmis.bildir(kod, ton, hata ?? `Sepette: ${istekAdi(x.istek)} ${miktarMetni(x.miktar)} → ${x.istek.istasyonAd ?? ''}`);
    return ton;
  };
  const kutudaOku = useKutuOkutmasi({ kontrol, istasyonId: acan.current?.istasyonId ?? null, ekle: () => ({ ton: 'hata', metin: 'Kaydedilmedi: önce kutudakini onayla ya da vazgeç.' }), soyle });
  const kapaliyken = async (kod: string): Promise<OkutmaTonu> => {
    const de = (ton: OkutmaTonu, metin: string): OkutmaTonu => { gecmis.bildir(kod, ton, metin); return ton; };
    const t = kodTuru(kod);
    if (t.tur === 'komut') { const s = komut(t.komut); return de(s?.ton ?? 'uyari', s?.metin ?? 'Önce malzeme ya da istasyon etiketini okut.'); }
    if (secim !== null || verilen !== null) return de('uyari', 'İşlenmedi: önce açık pencereyi bitir.');
    try {
      const c = await kodCoz(kod);
      if (c.tur === 'teslim') {
        const gelen = kutu.gelenler.find((g) => g.id === c.teslim.id);
        if (gelen === undefined) return de('uyari', fasonaGidecekIletisi(c.teslim.no, c) ?? `${c.teslim.no}: sana gelen açık bir teslim değil.`);
        teslim.sor([gelen]);
        return de('uyari', `${gelen.no}: soruldu, onaylayınca alınır`);
      }
      if ((c.tur === 'yer' || c.tur === 'malzeme') && !liste.data) return de('hata', 'İstek listesi okunamadı; okutma işlenmedi.');
      if (c.tur === 'yer' && c.yer.istasyonId !== null) {
        const { istasyonId } = c.yer;
        const l = satirlar.filter((x) => x.a.benim && x.istek.istasyonId === istasyonId);
        if (l.length === 0) return de('uyari', `${yerEtiketi(c.yer)}: sepetinde bu istasyona malzeme yok.`);
        sor('birak', l, { kod, istasyonId });
        return de('uyari', `${yerEtiketi(c.yer)}: ${String(l.length)} kalem soruldu, onaylayınca bırakılır`);
      }
      if (c.tur !== 'malzeme' && c.tur !== 'yer') return de(c.tur === 'raf' ? 'uyari' : 'hata', c.tur === 'raf' ? 'Raf değil, gözün etiketini okut.' : c.tur === 'bilinmiyor' ? 'Bu kod tanınmadı; işlenmedi.' : kutuyaGirmez(c));
      const o = okutulanIstek(c, istekler);
      if (o.tur === 'yok') return de(o.ton, o.ileti);
      if (o.tur === 'sec') { setSecim(o); return de('uyari', o.baslik); }
      return await alSoyle(kod, o.alinacak);
    } catch (h) { return de('hata', h instanceof AgHatasi ? 'Bağlantı yok: okutma işlenmedi.' : hataMetni(h)); }
  };
  const okuRef = useRef(kapaliyken);
  okuRef.current = kapaliyken;
  const sirala = useOkutmaSirasi({
    acikNo: () => kontrol.acikNo() ?? teslim.acikNo(), yazilarakKapandi: (no) => kontrol.yazilarakKapandi(no) || teslim.yazilarakKapandi(no), kim: String(kisiId),
  });
  const okut = (kod: string): void => {
    void sirala(kod, async (k): Promise<OkutmaTonu | null> => {
      if (k === 'sus') return null;
      if (k !== 'isle') { gecmis.bildir(kod, 'uyari', 'Kutu kapandı, etiket işlenmedi; yeniden okut.'); return null; }
      if (kontrol.acikNo() !== null) {
        if (acan.current?.kod === kod) { soyle({ ton: 'uyari', metin: 'Kutuyu bu etiket açtı. Onay için düğmeye bas ya da EVET kartını okut.' }); return 'uyari'; }
        return kutudaOku(kod);
      }
      if (teslim.acikNo() !== null) { const c = await teslim.okut(kod); return c.hal === 'kutu' ? c.ton : 'hata'; }
      await okuRef.current(kod);
      return null;
    }).then((ton) => { if (ton !== null) okutmaSesi(ton); });
  };
  useKutudaElOkuyucu(kontrol.acik || teslim.acik, okut);

  const gruplar = yerlereAyir(istekler.filter((i) => istekUyar(i, ara)), sira.current);
  // Okunamayan ya da sınırda kesilen listede olmayan istek kapanmış sayılmaz.
  const bosta = liste.data?.gizli === 0 ? bosaKalanlar(sepet.data?.satirlar ?? [], istekler) : [], isteksiz = isteksizler(sepet.data?.satirlar ?? []).length;
  return (
    <>
      <div className="tc-depo-okuyucu">
        <KodOkuyucu sik dokunmatikteOdakYok okundu={okut} geribildirim={gecmis} ipucu={gorunum === 'goturulecek' ? 'Lotu okut, sepete girer; istasyonu okut, bırakılır.' : 'Gelen malzemenin etiketini okut.'} />
      </div>
      {gorunum === 'gelecek' ? <Gelecek gelenler={kutu.gelenler} al={(l) => teslim.sor(l)} /> : (
        <div className="tc-isim" role="region" aria-label="Götürülecek">
          {liste.isPending && <DurumKutusu durum="yukleniyor" />}
          {liste.isError && <DurumKutusu durum="hata" mesaj={`Liste okunamadı. ${hataMetni(liste.error)}`} yenile={() => { void liste.refetch(); }} />}
          {(istekler.length > 1 || ara !== '') && <AramaKutusu className="tc-mi-ara" etiket="Ara" yerTutucu="Malzeme, iş, raf ya da istasyon" deger={ara} degistir={setAra} />}
          {yeniler.size > 0 && <p className="tc-stok-not" role="status">{yeniler.size} yeni istek geldi; sona eklendi.</p>}
          {bosta.length > 0 && <BostaKalanlar l={bosta} acik={istekler.length === 0} cikar={(id) => cikar.komut.mutate({ id })} />}
          {liste.isSuccess && gruplar.length === 0 && <DurumKutusu durum="bos" mesaj={ara === '' ? 'Götürülecek malzeme yok.' : `"${ara.trim()}" bulunamadı`} />}
          {gruplar.map((g) => (
            <Yer key={g.anahtar} g={g} yeniler={yeniler} birak={() => sor('birak', g.arabam)} bekliyor={al.komut.isPending} alinan={al.komut.variables?.istekId ?? null}
              al={(x) => { void arabayaAl(x).then((h) => { if (h !== null) bildir('hata', h); }); }} degistir={(x) => sor('degistir', [x])} devral={(x) => sor('devral', [x])} ver={setVerilen} />
          ))}
          <p className="tc-stok-not">
            {[liste.data && liste.data.yolda > 0 ? `${String(liste.data.yolda)} isteğin tamamı yolda.` : null, liste.data && liste.data.gizli > 0 ? `En eski istekler gösteriliyor; ${String(liste.data.gizli)} istek daha var.` : null,
              isteksiz > 0 ? `Sepetinde isteksiz ${String(isteksiz)} kalem daha var; Okut'ta bırakılır.` : null].filter(Boolean).join(' ')}
          </p>
        </div>
      )}
      {alt}
      {secim && (
        <Pencere acik kapat={() => setSecim(null)} baslik={secim.baslik}>
          <ul className="tc-isim-liste tc-depo-secim" aria-label="Seçenekler">
            {secim.secenekler.map((x) => (
              <li key={`${String(x.istek.id)}-${String(x.konumId)}-${String(x.partiId)}`}>
                <Dugme onClick={() => { setSecim(null); void alSoyle(x.istek.no, x); }}>{`${x.istek.istasyonAd ?? 'İstasyonsuz'} · ${miktarMetni(x.miktar)} · ${x.konumKod}`}</Dugme>
                <small>{[x.partiEtiketi ?? 'lotu bilinmiyor', isMetni(x.istek), x.istek.no, zamanMetni(x.istek.acilis)].filter(Boolean).join(' · ')}</small>
              </li>
            ))}
          </ul>
        </Pencere>
      )}
      {verilen && <IstekTeslimi istek={verilen} kapat={() => setVerilen(null)} />}
      {kontrol.pencere}{teslim.pencere}{al.onayPenceresi}{birak.onayPenceresi}{degistir.onayPenceresi}{devral.onayPenceresi}{cikar.onayPenceresi}
    </>
  );
}

function Yer({ g, yeniler, birak, bekliyor, alinan, al, degistir, devral, ver }: {
  g: YerGrubu; yeniler: ReadonlySet<number>; birak: () => void; bekliyor: boolean; alinan: number | null; al: (x: Alinacak) => void; degistir: (x: Satir) => void; devral: (x: Satir) => void; ver: (i: GoturulecekIstek) => void;
}) {
  const n = g.arabam.length;
  return (
    <section aria-label={g.ad} className="tc-isim-bolum tc-depo-yer">
      <div className="tc-depo-yer-bas">
        <h4>{g.ad} <span className="tc-stok-elimde-sayi">{g.istekler.length}</span></h4>
        {n > 0 && <Dugme tur="birincil" simge="check" aria-label={`${g.ad}: sepetteki ${String(n)} kalemi bırak`} onClick={birak}>Bırak ({n})</Dugme>}
      </div>
      <ul className="tc-isim-liste">
        {g.istekler.map((i) => <Istek key={i.id} i={i} yeni={yeniler.has(i.id)} bekliyor={bekliyor && alinan === i.id} al={al} degistir={degistir} devral={devral} ver={ver} />)}
      </ul>
    </section>
  );
}

// Bir istek: üstte yolu, altında rafta ve sepette duran her parçası en çok bir düğmesiyle.
function Istek({ i, yeni, bekliyor, al, degistir, devral, ver }: {
  i: GoturulecekIstek; yeni: boolean; bekliyor: boolean; al: (x: Alinacak) => void; degistir: (x: Satir) => void; devral: (x: Satir) => void; ver: (i: GoturulecekIstek) => void;
}) {
  const hal = istekHali(i), ad = istekAdi(i), { t } = i.takip;
  const parcalar: { anahtar: string; simge: 'cart' | 'depo-rafi'; miktar: string; yer: string; dugme: ReactNode }[] = [
    ...i.arabadakiler.map((a) => ({
      anahtar: `a${String(a.satirId)}`, simge: 'cart' as const, miktar: a.miktar, yer: a.benim ? `Sepetinizde, ${gozMetni(a)}` : `${kimde(a)} sepetine aldı`,
      dugme: a.benim ? <Dugme tur="ikincil" aria-label={`Değiştir: ${ad}, ${miktarMetni(a.miktar)}`} onClick={() => degistir({ istek: i, a })}>Değiştir</Dugme>
        : <Dugme tur="ikincil" aria-label={`Ben götüreyim: ${ad}, ${miktarMetni(a.miktar)}`} onClick={() => devral({ istek: i, a })}>Ben götüreyim</Dugme>,
    })),
    ...(hal === 'al' ? i.oneriler : []).map((o) => ({
      anahtar: `o${String(o.konumId)}-${String(o.partiId)}`, simge: 'depo-rafi' as const, miktar: o.miktar, yer: `Raf ${o.konumKod}, ${o.partiEtiketi ?? 'lotu bilinmiyor'}`,
      dugme: <Dugme tur="birincil" yukleniyor={bekliyor} aria-label={`Sepete al: ${ad}, ${miktarMetni(o.miktar)}, ${o.konumKod}`} onClick={() => al({ istek: i, ...o })}>{Number(o.miktar) < Number(i.kalan) && i.oneriler.length === 1 ? `${miktarli(t, o.miktar)} sepete al` : 'Sepete al'}</Dugme>,
    })),
    ...(hal === 'al' || hal === 'arabada' || (hal === 'stok-yok' && t.stokYok) ? [] : [{
      anahtar: 'hal', simge: 'depo-rafi' as const, miktar: i.kalan, yer: istekNedeni(i),
      dugme: hal === 'kisiye' ? <Dugme tur="birincil" aria-label={`Teslim et: ${ad}`} onClick={() => ver(i)}>Teslim et</Dugme> : hal === 'listede' ? <Link to={`/stok/hazirlik/${String(i.toplamaId)}`}>Listeyi aç</Link> : null,
    }]),
  ];
  // Tek parçada düğme satırın kendisindedir, ayrı sıra açılmaz.
  const tek = parcalar.length === 1 ? parcalar[0]! : null;
  return (
    <SikSatir t={t} sizde={hal === 'al' ? 'hazirla' : null} etiket={yeni ? <Rozet ton="bilgi">Yeni</Rozet> : undefined} eylem={tek?.dugme}
      alti={parcalar.length === 0 && !i.red ? undefined : (
        <>
          {i.red && <small data-ton="hata"><b>Geri geldi{i.red.neden ? ` (${i.red.neden})` : ''}:</b> {miktarli(t, i.red.miktar)} malzemeyi {i.red.konumKod} gözüne koyun.</small>}
          {tek ? <span className="tc-mty-raf"><Simge ad={tek.simge} boyut="k" /><span>{tek.yer}</span></span>
            : parcalar.map((x) => <div key={x.anahtar} className="tc-mty-parti"><span className="tc-mty-raf"><Simge ad={x.simge} boyut="k" /><span><b>{miktarli(t, x.miktar)}</b> {x.yer}</span></span>{x.dugme}</div>)}
          {i.aciklama && <small>{i.aciklama}</small>}
        </>
      )} />
  );
}
function Parca({ ad, miktar, ton, durum, not, children }: { ad?: string; miktar: string; ton: RozetTonu; durum: string; not: string | null; children?: ReactNode }) {
  return (
    <li className="tc-isim-satir" data-ton={ton}>
      <span className="tc-isim-ne">
        {ad !== undefined && <strong>{ad}</strong>}
        <span className="tc-isim-hal"><b>{miktarMetni(miktar)}</b> <Rozet ton={ton}>{durum}</Rozet></span>
        {not !== null && <small>{not}</small>}
      </span>
      {children}
    </li>
  );
}

// İsteği kapanan ya da başka yoldan karşılanan satır: mal sepettedir ama gidecek yeri kalmamıştır. Götürülecek iş varken tek satıra katlanır ki
// telefonda ilk iş görünsün.
function BostaKalanlar({ l, acik, cikar }: { l: readonly SepetSatiri[]; acik: boolean; cikar: (id: number) => void }) {
  return (
    <section aria-label="Depoya geri koy">
      <AcilirBolum baslik="İsteği kapandı, depoya geri koy" sayi={l.length} simge="back" ilkAcik={acik}>
        <ul className="tc-isim-liste">
          {l.map((s) => (
            <Parca key={s.id} miktar={s.miktar} ton="uyari" durum="İstek kapandı" ad={s.malzemeAd ?? s.malzemeKod ?? `Malzeme #${String(s.malzemeId)}`} not={`${gozMetni({ konumKod: s.kaynakKonumKod, partiEtiketi: s.partiEtiketi })} yerine geri koy.`}>
              <Dugme tur="ikincil" simge="back" aria-label={`Sepetten çıkar: ${s.malzemeAd ?? String(s.malzemeId)}`} onClick={() => cikar(s.id)}>Sepetten çıkar</Dugme>
            </Parca>
          ))}
        </ul>
      </AcilirBolum>
    </section>
  );
}

function Gelecek({ gelenler, al }: { gelenler: readonly Teslim[]; al: (l: readonly Teslim[]) => void }) {
  if (gelenler.length === 0) return <DurumKutusu durum="bos" mesaj="Depoya gelen malzeme yok." />;
  return (
    <div className="tc-isim" role="region" aria-label="Gelecek">
      <ul className="tc-isim-liste" aria-label="Gelen teslimler">
        {gelenler.map((t) => {
          const ad = t.malzemeAd ?? t.no, miktar = adetMetni(t.miktar, t);
          if (t.takip) return <MalzemeSatiri key={t.id} ek={t.takip}><Dugme tur="birincil" aria-label={`Teslim al: ${ad}, ${miktar}`} onClick={() => al([t])}>Teslim al</Dugme></MalzemeSatiri>;
          return (
            <li key={t.id} className="tc-isim-satir" data-ton="uyari">
              <span className="tc-isim-ne">
                <strong>{ad}</strong>
                <span className="tc-isim-hal"><b>{miktar}</b> <Rozet ton="uyari">Yolda</Rozet></span>
                <small>{[`${t.kaynak.ad ?? t.kaynak.kod} → ${t.hedef.ad ?? t.hedef.kod}`, isMetni(t), t.no].filter(Boolean).join(' · ')}</small>
              </span>
              <Dugme tur="birincil" simge="check" aria-label={`Teslim al: ${ad}, ${miktar}`} onClick={() => al([t])}>Teslim al</Dugme>
            </li>
          );
        })}
      </ul>
      {gelenler.length > 1 && <div className="tc-isim-toplu"><Dugme simge="check" onClick={() => al(gelenler)}>Gelenlerin hepsini al ({gelenler.length})</Dugme></div>}
    </div>
  );
}
