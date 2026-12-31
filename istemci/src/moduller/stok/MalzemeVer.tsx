import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  IsMalzemeleriCevabi, IstasyonSepetiCevabi, IstasyonSepetiSatiri, OkutCozCevabi, SonAdimYeri, TeslimCevabi, TeslimGonderGovdesi, TeslimKutusuCevabi, TeslimYeri, YerdekiStokCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { AcilirBolum, DurumKutusu, Dugme, Girdi, KodOkuyucu, Pencere, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { adimSecenegi, EtiketOzeti, onerilenAdim, useEmrinAdimlari, type Adim } from './adima-teslim.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { useAcikEmirler } from './EmirSecici.tsx';
import { birimliMiktar, miktarGirdisi } from './gorunum.ts';
import { isMalzemeleriAnahtari, istasyonSepetiAnahtari, TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { isMetni } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { gelenMiktar, girdininRaflari, isinGirdileri, okutulanRaflar, verilecek, type Aranan, type Raf } from './malzeme-ver-kurallar.ts';
import { turSimgesi } from './malzeme-takibi.ts';
import { ELDEN_NOTU, okutulanHedef, type OkutulanHedef } from './okut-akisi.ts';
import { Adet, durak, Kutucuk, Soz } from './okut-parcalari.tsx';
import { OkutSecici, type OkutSecenegi } from './OkutSecici.tsx';
import { hataMetni, kaliteAdi, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import type { PanelTeslimi } from './panel-olayi.ts';
import { adetGirdisi, adetMetni, stokMiktari, type Olcu } from './parca-adedi.ts';
import { kaliteGovdesi, satirAnahtari, teslimeUygun } from './sepet-kalitesi.ts';
import { kaliteliAd, kapaliIsHali, kapaliIsNotu, yerCoz, yerDegeri } from './sepet-satirlari.tsx';
import { Yol } from './SikSatir.tsx';
import { birakilir, degerinYeri, satirinYerleri, sonAdimSecenekleri, sonAdimYeriAdi } from './son-adim-yeri.ts';
import { urunSatiri, useAraStok } from './statu.ts';
import { TasimaYolu, tasimaYolu } from './TasimaYolu.tsx';
import { binde, bindenMetin } from './teslim-plani.ts';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';
import { sutunAdi } from './yerlesim.ts';

// Malzeme verme (4475, 5768): depocu üretim emrine ya da bir yere, operatör elindekini rotasındaki yer dışında bir yere verir. Üç durak: ne,
// nereye, kaç. Her durak tek okuyucuyla okutulur ya da listeden seçilir; sıra önemli değildir, etiketin ne olduğunu sunucu söyler.
// Yer değeri "i:<id>" istasyon, "k:<id>" stok konumu.
const yerSorgusu = (y: TeslimYeri): Record<string, string> => ('istasyonId' in y ? { istasyonId: String(y.istasyonId) } : { konumId: String(y.konumId) });
function yerAdi(kutu: TeslimKutusuCevabi, y: TeslimYeri, sonYerler: readonly SonAdimYeri[] = []): string {
  if ('istasyonId' in y) return [...kutu.istasyonlar, ...kutu.hedefIstasyonlar].find((i) => i.id === y.istasyonId)?.ad ?? `İstasyon #${y.istasyonId}`;
  const sonYer = sonYerler.find((x) => x.konumId === y.konumId);
  if (sonYer) return sonAdimYeriAdi(sonYer);
  const k = [...kutu.depoKonumlari, ...kutu.araAlanlar].find((x) => x.id === y.konumId);
  return k ? k.ad ?? k.kod : `Konum #${y.konumId}`;
}
const hataliNotu = (h: { ad: string; miktar: string }, x: Olcu): string => `${adetMetni(h.miktar, x)} hatalı: yalnız ${h.ad}`;
// Üretim lotunun etiketi emrini taşır ("LT-1 · Emir X"); aynı emir satırda ikinci kez yazılmaz, başka emrin parçasıysa ikisi de görünür.
const lottaYazili = (s: { partiEtiketi: string | null; emirNo?: string | null | undefined }): boolean =>
  s.emirNo != null && (s.partiEtiketi ?? '').split(' · ').includes(`Emir ${s.emirNo}`);
// Yer okununca seçilecek satır. Lotu bilinmeyen malzemede tek satır varsa o seçilir, çoksa kişi seçer.
type Beklenen = Partial<Aranan> & { yer: string; malzemeId: number; statuId?: number | null; is?: PanelTeslimi['is'] };

export function MalzemeVer({ kutu: gelenKutu, baslangic, buradaki, teslim, bitti }: {
  kutu: TeslimKutusuCevabi; baslangic: OkutulanHedef | null; buradaki: number | null; teslim: PanelTeslimi | null; bitti?: () => void;
}) {
  const araStok = useAraStok();
  // 5812: Depo işlerinden bitmiş işin eksisi için açıldıysa iş, lot, operasyon, istasyon ve miktar seçili gelir. Raf gözü panelin yer listesinde
  // yoktur; işin lotu raftaysa göz yalnız kaynak olarak eklenir.
  const is = teslim?.is ?? null;
  const isinRafi = is === null || teslim === null || [...gelenKutu.depoKonumlari, ...gelenKutu.araAlanlar].some((k) => k.id === teslim.konumId) ? null : { id: teslim.konumId, kod: is.konumKod, ad: null };
  const kutu = isinRafi === null ? gelenKutu : { ...gelenKutu, depoKonumlari: [...gelenKutu.depoKonumlari, isinRafi] };
  const istemci = useQueryClient();
  const isleriTazele = () => { if (is !== null) void istemci.invalidateQueries({ queryKey: anahtarlar.liste('isler', {}) }); };
  // Depodan gönderim depo işlemidir (stok.transfer); sunucu da denetler.
  const depocu = useIslem('stok.transfer');
  // 4475 D3b: malzeme sayfasından gelince kaynak o konumdur, satır yüklenince o malzeme ve parti seçilir.
  // Konum bu panelin kaynakları arasında değilse (ör. istasyon konumu) yer boş açılır, kişi seçer.
  const [kaynak, setKaynak] = useState(() => (teslim
    ? ([...kutu.depoKonumlari, ...kutu.araAlanlar].some((k) => k.id === teslim.konumId) ? yerDegeri({ konumId: teslim.konumId }) : '')
    : buradaki === null ? '' : yerDegeri({ istasyonId: buradaki })));
  // Seçilen ya da okutulan yer. İşe verirken yer operasyonun istasyonudur (sunucu başkasını reddeder), bu değer kullanılmaz.
  const [yer, setYer] = useState(() => (is !== null ? yerDegeri({ istasyonId: is.istasyonId }) : baslangic === null ? '' : yerDegeri(baslangic.yer)));
  const [satir, setSatir] = useState('');
  // null: kişi yazmadı, kutuda önerilen miktar durur.
  const [yazilan, setYazilan] = useState<string | null>(null);
  const [not, setNot] = useState('');
  const [haritaAcik, setHaritaAcik] = useState(false);
  // 4475: depodan emre teslimde emir ve adım seçilir; hedef adımın istasyonudur, etiket "SONRAKİ OP n" yazar.
  const [emreMi, setEmreMi] = useState(depocu);
  const [emir, setEmir] = useState('');
  const [secilenAdim, setSecilenAdim] = useState<Adim | null>(null);
  const emirAdimlari = useEmrinAdimlari(emreMi && emir !== '' ? Number(emir) : null);
  // Okutulan yer ve varsa kişisi (299 b): yer elle değişince düşer; gönderimde sunucu kişi kodunu yeniden doğrular.
  const [okutulan, setOkutulan] = useState<{ yer: string; alici: OkutulanHedef['alici'] } | null>(() => (is !== null ? { yer, alici: null } : baslangic === null ? null : { yer: yerDegeri(baslangic.yer), alici: baslangic.alici }));
  const hedefSec = (deger: string) => { setYer(deger); setOkutulan(null); };
  // Son gönderimin yeri ve sırası: aynı yere yeni gönderim taşıma yolunu yeniden oynatır.
  const [gonderilen, setGonderilen] = useState<{ yer: string; sira: number } | null>(null);
  const [ileti, setIleti] = useState<string | null>(null);
  const [raflar, setRaflar] = useState<{ ne: Aranan; raflar: Raf[] } | null>(null);
  const [beklenen, setBeklenen] = useState<Beklenen | null>(() => (teslim === null ? null : { yer: yerDegeri({ konumId: teslim.konumId }), malzemeId: teslim.malzemeId, partiId: teslim.partiId, statuId: teslim.statuId, is: teslim.is }));
  const [aranan, setAranan] = useState<Omit<Aranan, 'ad'> | null>(null);
  const kaynakYeri = yerCoz(kaynak);
  // İstasyondan gönderimde sepet okunur: satır, emrin rotasındaki sonraki istasyonu da taşır.
  const istasyondan = kaynakYeri !== null && 'istasyonId' in kaynakYeri;
  const yerdeki = useQuery<{ satirlar: (YerdekiStokCevabi['satirlar'][number] & Partial<Pick<IstasyonSepetiSatiri, 'sonraki' | 'sonrakiYok' | 'koken' | 'depoda'>>)[] }>({
    queryKey: istasyondan ? istasyonSepetiAnahtari(kaynakYeri.istasyonId) : [...TESLIM_KUTUSU, 'yerdeki', kaynak],
    queryFn: () => (istasyondan
      ? api.get<IstasyonSepetiCevabi>(`/stok/teslim-kutusu/sepet?istasyonId=${kaynakYeri.istasyonId}`)
      : api.get<YerdekiStokCevabi>(`/stok/teslim-kutusu/yerdeki-stok?${new URLSearchParams(yerSorgusu(kaynakYeri!))}`)),
    enabled: kaynakYeri !== null,
  });
  // Karar bekleyen ve red parça gönderilmez; satırı seçilirse aynı lotun serbest parçası giderdi.
  const satirlar = (yerdeki.data?.satirlar ?? []).filter(teslimeUygun);
  const secili = satirlar.find((s, i) => String(i) === satir);
  // Başka istasyonda ayrılmış hatalı yalnız oraya gider; hedef o istasyonsa sağlamın yanında o da gönderilir.
  const hatalilar = secili?.hatali ?? [];
  // 5000: bitmiş iş yalnız seçili yerde eksiğini kapatacak parçası varken seçilir; satırı ile işi birlikte seçilir ve bırakılır.
  const kapaliIsler = satirlar.flatMap((s, i) => (s.kapaliIs && s.uretimEmriId != null ? [{ satir: String(i), id: s.uretimEmriId, sonraki: s.sonraki ?? null, emirNo: s.emirNo ?? `#${String(s.uretimEmriId)}`, neden: kapaliIsHali(s)! }] : []));
  const emirler = useAcikEmirler(kapaliIsler);
  // Aynı emir yeniden okutulunca kişinin seçtiği operasyon kalır.
  const emirSec = (v: string) => { if (v !== emir) setSecilenAdim(null); setEmir(v); };
  const [kapaliSecili, setKapaliSecili] = useState(false);
  const kapaliyiBirak = () => { if (kapaliSecili) { emirSec(''); setKapaliSecili(false); } };
  const listedenEmir = (v: string) => {
    const k = kapaliIsler.find((x) => String(x.id) === v);
    emirSec(v);
    setKapaliSecili(k !== undefined);
    if (k ? String(secili?.uretimEmriId) !== v : secili?.kapaliIs) { setSatir(k?.satir ?? ''); setYazilan(null); if (k) setRaflar(null); if (k?.sonraki && okutulan === null) hedefSec(yerDegeri({ istasyonId: k.sonraki.istasyonId })); }
  };
  // Hatalı bir operasyona değil istasyonuna döner: iş ve adım seçilmez.
  const hataliHedefi = (istasyonId: number) => { setEmreMi(false); emirSec(''); setKapaliSecili(false); hedefSec(yerDegeri({ istasyonId })); };
  const depoSecenekleri: OkutSecenegi[] = kutu.depoKonumlari.map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Depo', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  const araAlanSecenekleri: OkutSecenegi[] = kutu.araAlanlar.map((k) => ({ deger: yerDegeri({ konumId: k.id }), grup: 'Ara alan', baslik: k.ad ?? k.kod, alt: k.ad ? k.kod : null }));
  const kaynaklar: OkutSecenegi[] = [
    ...kutu.istasyonlar.map((i) => ({ deger: yerDegeri({ istasyonId: i.id }), grup: 'İstasyon', baslik: i.ad, alt: i.kod })),
    ...araAlanSecenekleri,
    ...(depocu ? depoSecenekleri : []),
  ];
  const depoRaflari = new Set(depocu ? kutu.depoKonumlari.map((k) => k.id) : []);
  // Rotası biten parçada depo ve alanlar son adımın yerleridir; mal kabul alanı seçenek değildir (5440).
  const biten = secili?.sonrakiYok === 'son-adim' && secili.koken === 'uretim';
  const sonYerler = biten ? satirinYerleri(kutu, { sonraki: null, sonrakiYok: 'son-adim', koken: 'uretim', ...(secili.kaliteDurumu ? { kaliteDurumu: secili.kaliteDurumu } : {}), ...(secili.depoda ? { depoda: secili.depoda } : {}) }) : [];
  const hedefler: OkutSecenegi[] = [
    ...sonAdimSecenekleri(sonYerler),
    ...kutu.hedefIstasyonlar.map((i) => ({ deger: yerDegeri({ istasyonId: i.id }), grup: 'İstasyon', baslik: i.ad, alt: i.kod })),
    ...(biten ? [] : [...araAlanSecenekleri, ...depoSecenekleri]),
  ].filter((s) => s.deger !== kaynak && (isinRafi === null || s.deger !== yerDegeri({ konumId: isinRafi.id })));
  // Adım kendiliğinden önerilenle gelir, satırdan değişir; istasyonu buradan gönderilemeyen adımı kişi seçer.
  const adimlar = emreMi && emir !== '' ? emirAdimlari.data?.adimlar ?? [] : [];
  // Okutulan yer işin bir operasyonunun istasyonuysa o operasyon önerilir: kişiye verilen malzeme onun operasyonuna gider.
  const okutulanda = adimlar.filter((a) => a.istasyonId !== null && yerDegeri({ istasyonId: a.istasyonId }) === okutulan?.yer);
  const oneri = onerilenAdim(okutulanda.length > 0 ? okutulanda : adimlar, String(secili?.uretimEmriId) === emir ? secili?.sonraki?.opNo ?? null : null) ?? okutulanda[0] ?? null;
  const adim = adimlar.length === 0 ? null : secilenAdim ?? (oneri?.istasyonId != null && hedefler.some((h) => h.deger === yerDegeri({ istasyonId: oneri.istasyonId! })) ? oneri : null);
  const adimIstasyonu = adim?.istasyonId ?? null;
  const hedef = adimIstasyonu === null ? yer : yerDegeri({ istasyonId: adimIstasyonu });
  const alici = okutulan !== null && okutulan.yer === hedef ? okutulan.alici : null;
  const araAlanaMi = kutu.araAlanlar.some((a) => yerDegeri({ konumId: a.id }) === hedef);
  const etiketle = useTeslimEtiketi();
  // 4404: açılan teslimin malzeme etiketi bu cihazda basılır; ara alana bırakma ve elden teslim kendi iletisini önde söyler.
  const gonder = useStokKomutu((g: TeslimGonderGovdesi) => korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g).then((c) => {
    const on = araAlanaMi ? 'Ara alana bırakıldı; stok oraya taşındı.' : alici ? `${alici.ad ?? 'Alıcıya'} elden teslim edildi; stok istasyonuna geçti.` : '';
    etiketle(cevaptakiTeslimler(c), on === '' ? {} : { on });
    return c;
  }, (hata: unknown) => { isleriTazele(); throw hata; }), null, () => {
    setSatir(''); setYazilan(null); setNot(''); setAranan(null);
    // Sıradaki malzeme aynı operasyona gider; kişinin kodu her gönderimde yeniden okutulur.
    if (adim) setSecilenAdim(adim);
    setOkutulan(null); kapaliyiBirak();
    setGonderilen((g) => ({ yer: `${kaynak}>${hedef}`, sira: (g?.sira ?? 0) + 1 }));
    // Satır boşalınca bu yer listede kendi adıyla (mal kabul alanı) görünürdü.
    if (degerinYeri(sonYerler, hedef)?.tur === 'raf') setYer('');
    bitti?.();
  });
  const enCokGiden = secili === undefined ? null : bindenMetin([secili, ...hatalilar.filter((h) => yerDegeri({ istasyonId: h.istasyonId }) === hedef)].reduce((t, x) => t + binde(x.miktar), 0));
  const hedefYeri = yerCoz(hedef);
  const yol = tasimaYolu(kutu.zemin, kaynakYeri, hedefYeri);
  const gitti = gonderilen?.yer === `${kaynak}>${hedef}`;
  // Okutulan kişinin istasyonu buradan gönderilebilecek yerlerde değilse hedef boş sayılır; gerisini sunucu yine denetler.
  const hedefGecerli = hedefler.some((h) => h.deger === hedef);
  // İşin girdileri: ne verileceği listeden seçilir, eksik kadarı kutuya gelir. Kapsam dışındaki istasyonda okunamaz; liste çıkmaz, okutma sürer.
  const girdiler = useQuery({
    queryKey: isMalzemeleriAnahtari(adimIstasyonu ?? 0),
    queryFn: () => api.get<IsMalzemeleriCevabi>(`/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(adimIstasyonu)}`), enabled: adimIstasyonu !== null, retry: false,
  });
  const isinki = adim === null || adimIstasyonu === null ? [] : isinGirdileri(girdiler.data, Number(emir), adim.opNo);
  const olcu: Olcu = { birAdet: secili?.birAdet, birim: secili?.birim };
  const kutuBirimi = olcu.birAdet === undefined ? olcu.birim : 'adet';
  // Yarı işlenmiş parça ham maddesinin numarasını taşır; işin eksiği ham maddenindir, ona önerilmez.
  const girdi = secili?.statuId === null ? isinki.find((m) => m.malzemeId === secili.malzemeId) : undefined;
  const gelen = secili === undefined ? null : gelenMiktar({ duran: enCokGiden!, isinSatiri: emir !== '' && String(secili.uretimEmriId) === emir, ise: emreMi, eksik: girdi ? verilecek(girdi) : null });
  const miktar = yazilan ?? (gelen === null ? '' : adetGirdisi(gelen, olcu));
  const gonderilebilir = kaynakYeri !== null && hedefYeri !== null && hedefGecerli && secili !== undefined && miktar.trim() !== '';
  // Emre teslimde adım seçilmeden gönderilmez; rotası olmayan emirde adım yoktur, yer elle seçilir.
  const rotasiz = emirAdimlari.data !== undefined && emirAdimlari.data.adimlar.length === 0;
  const adimEksik = emreMi && adim === null && (emir === '' || !rotasiz);
  const giden = secili && stokMiktari(miktar, enCokGiden!, olcu);

  const satirSec = (v: string) => {
    // Satır seçilince "hangi raftan?" sorusu biter; yoksa sonra okutulan raf seçileni sessizce değiştirirdi.
    setSatir(v); setYazilan(null); setRaflar(null);
    // Emirli satırda (4494) emre teslim aynı emirle açılır; depocu başka emir seçebilir.
    const x = satirlar[Number(v)];
    if (emreMi && x?.uretimEmriId != null && (emir === '' || kapaliSecili || x.kapaliIs)) { emirSec(String(x.uretimEmriId)); setKapaliSecili(x.kapaliIs !== undefined); } else if (emreMi) kapaliyiBirak();
    // En kolay yol: rotadaki sonraki istasyon hedefe kendiliğinden yazılır; kişi isterse değiştirir. Okutulmuş yer ezilmez.
    const s = x?.sonraki;
    if (s && okutulan === null) hedefSec(yerDegeri({ istasyonId: s.istasyonId }));
    // Satırda yalnız hatalı varsa gideceği tek yer ayrıldığı istasyondur.
    if (x?.hatali?.length === 1 && Number(x.miktar) === 0) hataliHedefi(x.hatali[0]!.istasyonId);
  };
  const kaynakSec = (v: string) => { setKaynak(v); setSatir(''); setYazilan(null); setRaflar(null); setBeklenen(null); setAranan(null); kapaliyiBirak(); };
  useEffect(() => {
    if (beklenen === null || yerdeki.data === undefined || kaynak !== beklenen.yer) return;
    const uyan = satirlar.flatMap((s, i) => (s.malzemeId === beklenen.malzemeId && (beklenen.partiId === undefined || s.partiId === beklenen.partiId)
      && (beklenen.statuId === undefined || (s.statuId === beklenen.statuId && (s.kaliteDurumu ?? 'serbest') === 'serbest'))
      && (beklenen.is === undefined || (s.kapaliIs !== undefined && s.uretimEmriId === beklenen.is.uretimEmriId)) ? [String(i)] : []));
    setBeklenen(null);
    if (beklenen.is) {
      if (uyan.length === 0) { hedefSec(''); setIleti('Bu işin buradan kapatılacak eksiği kalmadı; Depo işleri listesi yenilendi.'); isleriTazele(); return; }
      satirSec(uyan[0]!);
      const lottaki = satirlar[Number(uyan[0])]!.miktar;
      setYazilan(adetGirdisi(Number(beklenen.is.miktar) < Number(lottaki) ? beklenen.is.miktar : lottaki, { birAdet: satirlar[Number(uyan[0])]!.birAdet }));
      return;
    }
    // Malzeme sayfasından gelen satır tamdır; okutulan malzemenin birden çok lotu varsa kişi seçer.
    if (uyan.length > 0 && (uyan.length === 1 || beklenen.statuId !== undefined)) satirSec(uyan[0]!);
    else if (uyan.length > 0) setAranan(beklenen);
    // Listenin okunduğu anla rafın okunduğu an arasında parça başka yere gitmiş olabilir.
    else setIleti(`${beklenen.ad ?? 'Malzeme'} bu yerde kalmamış; başka yer ya da malzeme seçin.`);
  }, [beklenen, yerdeki.data, kaynak]);
  const raftanVer = (ne: Aranan, r: Raf) => { const yer = yerDegeri({ konumId: r.konumId }); kaynakSec(yer); const { partiId, ...malzemesi } = ne; setBeklenen({ yer, ...malzemesi, ...(partiId != null ? { partiId } : {}) }); };
  const yeriniSor = (ne: Aranan, l: Raf[]) => {
    if (l.length === 0) { setRaflar(null); setIleti(depocu ? `${ne.ad} depoda yok.` : kaynakYeri === null ? 'Önce nereden alacağınızı seçin.' : `${yerAdi(kutu, kaynakYeri)} istasyonunda ${ne.ad} yok.`); return; }
    if (l.length === 1) { raftanVer(ne, l[0]!); return; }
    setSatir(''); setYazilan(null); setRaflar({ ne, raflar: l });
  };
  const yerOkundu = (c: Extract<OkutCozCevabi, { tur: 'yer' | 'kisi' }>) => {
    const y = okutulanHedef(c);
    if (typeof y === 'string') { setIleti(y); return; }
    const deger = yerDegeri(y.yer);
    // "Hangi raftan?" sorulurken okutulan raf sorunun cevabıdır; okutulmuş lot unutulmaz.
    const sorulan = raflar?.raflar.find((r) => yerDegeri({ konumId: r.konumId }) === deger);
    if (raflar && sorulan) { raftanVer(raflar.ne, sorulan); return; }
    // Malzeme seçilmemişken okutulan raf malzemenin alındığı yerdir; seçiliyken bırakılacağı yer.
    if (secili === undefined && 'konumId' in y.yer && depoRaflari.has(y.yer.konumId)) { kaynakSec(deger); return; }
    const adi = c.tur === 'yer' ? c.yer.ad ?? c.yer.kod : c.istasyon.ad;
    if (!hedefler.some((h) => h.deger === deger)) { setIleti(`${adi} buradan teslim edilebilecek yerlerde yok; listeden bir yer seçin.`); return; }
    const oradaki = adimlar.filter((a) => a.istasyonId !== null && yerDegeri({ istasyonId: a.istasyonId }) === deger);
    if (oradaki.length === 0 && adimlar.length > 0 && (adim === null || adimIstasyonu !== null)) { setIleti(`${adi} bu emrin operasyonlarında yok. Oraya vermek için "Başka yere"yi seçin.`); return; }
    if (oradaki.length > 0 && hedef !== deger) setSecilenAdim(onerilenAdim(oradaki, null) ?? oradaki[0]!);
    setYer(deger); setOkutulan({ yer: deger, alici: y.alici });
  };
  const coz = useMutation({
    mutationFn: (kod: string) => api.get<OkutCozCevabi>(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`),
    onError: (e) => setIleti(hataMetni(e)),
    onSuccess: (c) => {
      if (c.tur === 'yer' || c.tur === 'kisi') { yerOkundu(c); return; }
      if (c.tur !== 'malzeme') { setIleti(c.tur === 'bilinmiyor' ? `Kod tanınmadı: ${c.kod}` : 'Malzemenin, yerin ya da kişinin etiketini okutun.'); return; }
      const ne: Aranan = { ad: c.malzeme.ad ?? c.malzeme.kod ?? 'Malzeme', malzemeId: c.malzeme.id, birim: c.malzeme.birim, ...(c.parti ? { partiId: c.parti.id } : {}) };
      const burada = satirlar.flatMap((s, i) => (s.malzemeId === ne.malzemeId && (ne.partiId === undefined || s.partiId === ne.partiId) ? [String(i)] : []));
      if (burada.length === 1) { setRaflar(null); satirSec(burada[0]!); return; }
      if (burada.length > 1) { setSatir(''); setYazilan(null); setRaflar(null); setAranan(ne); return; }
      yeriniSor(ne, okutulanRaflar(c, depoRaflari));
    },
  });
  const okundu = (kod: string) => {
    setIleti(null);
    const e = depocu ? emirler.bul(kod) : null;
    if (e === null) coz.mutate(kod);
    else if ('ileti' in e) setIleti(e.ileti);
    else { setEmreMi(true); listedenEmir(String(e.id)); }
  };

  const kontrol = useKontrol({ baslik: 'Gönderiyor musunuz?', dugme: emreMi ? 'Etiket bas ve teslim et' : 'Teslim et', isler: !gonderilebilir || adimEksik ? [] : [{
    anahtar: `f${satirAnahtari(secili)}`, ad: kaliteliAd(secili), imza: secili.miktar,
    is: emreMi && emir !== '' ? isMetni({ emirNo: emirAdimlari.data?.emirNo, urunAd: adim ? `OP ${adim.opNo}` : null }) : secili.emirNo ?? null,
    engel: hatalilar.length > 0 && Number(giden) > Number(enCokGiden) ? `En çok ${adetMetni(enCokGiden!, olcu)} gönderilir. ${hatalilar.map((h) => hataliNotu(h, olcu)).join(', ')}.` : null,
    miktar: adetMetni(giden!, olcu), nereden: yerAdi(kutu, kaynakYeri), nereye: yerAdi(kutu, hedefYeri, sonYerler), not: alici ? ELDEN_NOTU(alici.ad) : null,
    yaz: (kaynakKimligi) => gonder.komut.mutateAsync({
      malzemeId: secili.malzemeId, miktar: giden!, partiId: secili.partiId, statuId: secili.statuId,
      // 4494 D1: satır emirliyse (partinin emri ya da 4481 D2 rezerv payı) gönderim o emirle; sepet ekranıyla aynı kural.
      ...(secili.uretimEmriId != null ? { uretimEmriId: secili.uretimEmriId } : {}), ...kaliteGovdesi(secili),
      kaynak: kaynakYeri, hedef: hedefYeri, not: not.trim() === '' ? null : not, kaynakKimligi, aliciKodu: alici?.kod ?? null,
      ...(emreMi && emir !== '' ? { uretimEmriId: Number(emir), isEmriId: adim?.isEmriId ?? null } : {}),
      ...(birakilir(degerinYeri(sonYerler, hedef)) ? { birak: true } : {}),
    }),
  }] });
  const gonderiliyor = (o: FormEvent) => {
    o.preventDefault();
    if (!gonderilebilir || adimEksik) return;
    kontrol.sor();
  };
  if (kaynaklar.length === 0) {
    return <DurumKutusu durum="bos" mesaj="Gönderebileceğiniz istasyon yok. Depodan malzeme için İste'yi kullanın." />;
  }
  const varisAdi = hedefYeri === null || !hedefGecerli ? null : yerAdi(kutu, hedefYeri, sonYerler);
  const neHali = secili ? 'bitti' as const : !emreMi || emir !== '' ? 'simdi' as const : 'bekliyor' as const;
  const duraklar = emreMi
    ? [durak('Üretim emri', 'clipboard-check', emir !== '' ? 'bitti' : 'simdi'), durak('Malzeme', 'box', neHali), durak(varisAdi ?? 'İstasyon', 'makine', emir !== '' && secili ? 'simdi' : 'bekliyor')]
    : [durak('Malzeme', 'box', neHali), durak(varisAdi ?? 'Nereye', 'pin', varisAdi !== null ? 'bitti' : secili ? 'simdi' : 'bekliyor'), durak('Gönder', 'truck', secili && varisAdi !== null ? 'simdi' : 'bekliyor')];
  const lotNotu = (s: (typeof satirlar)[number]): (string | null)[] => [kaliteAdi(s.kaliteDurumu), lottaYazili(s) ? null : s.emirNo ?? null, ...(s.hatali ?? []).map((h) => hataliNotu(h, s))];
  const hamSecenek = satirlar.map((s, i) => ({
    malzemeId: s.malzemeId, deger: String(i),
    // 4660 (kart 2, b): başlık malzeme; altta biten adım ve hangi ürün için.
    baslik: s.ad ?? s.kod ?? `#${s.malzemeId}`,
    alt: [araStok(s.statuId)?.rozet ?? (s.hatali !== undefined && Number(s.miktar) === 0 ? null : 'Serbest'), ...(araStok(s.statuId) ? [urunSatiri(araStok(s.statuId)!)] : []), s.partiEtiketi, ...lotNotu(s)].filter(Boolean).join(' · ') || null,
    sag: adetMetni(s.miktar, s),
  }));
  // Okutulan malzemenin lotları üstte durur.
  const arananMi = (i: string): boolean => { const s = satirlar[Number(i)]; return aranan !== null && s?.malzemeId === aranan.malzemeId && (aranan.partiId === undefined || s.partiId === aranan.partiId); };
  const satirSecenekleri = aranan === null ? hamSecenek : [...hamSecenek.filter((s) => arananMi(s.deger)), ...hamSecenek.filter((s) => !arananMi(s.deger))];
  // Aynı malzemenin birden çok lotu varsa sıradaki tek soru budur; işin malzeme listesi o sırada gösterilmez.
  const lotlar = secili === undefined && raflar === null ? hamSecenek.filter((s) => arananMi(s.deger)) : [];
  // İşe verirken yer operasyonun istasyonudur; yalnız rotasız emirde ve istasyonsuz operasyonda sorulur.
  const nereyeVar = adimIstasyonu === null && (emreMi && emir !== '' ? rotasiz || adim !== null : yer !== '' || (!emreMi && secili !== undefined));
  const sonrakiAdim = secili !== undefined && String(secili.uretimEmriId) === emir ? adimlar.find((a) => a.opNo === secili.sonraki?.opNo) : undefined;
  const nereye = <OkutSecici simge="pin" etiket="Nereye" bos="Yer seçin" secenekler={hedefler} deger={hedef} sec={hedefSec} ilkAcik={hedef === ''} />;
  const haritaDugmesi = kutu.harita && <Dugme simge="grid" onClick={() => setHaritaAcik(true)}>Haritadan seç</Dugme>;
  return (
    <div className="tc-okp tc-okp-ver">
      {depocu && (
        <div className="tc-okp-izgara tc-okp-yollar" data-sutun="2" role="group" aria-label="Teslim türü">
          <Kutucuk simge="clipboard-check" ad="Üretim emrine" secili={emreMi} tikla={() => { setEmreMi(true); if (secili?.kapaliIs) { emirSec(String(secili.uretimEmriId)); setKapaliSecili(true); } }} />
          <Kutucuk simge="pin" ad="Başka yere" secili={!emreMi} tikla={() => { setYer(hedef); setEmreMi(false); emirSec(''); setKapaliSecili(false); }} />
        </div>
      )}
      <KodOkuyucu sik dokunmatikteOdakYok bekliyor={coz.isPending} okundu={okundu} />
      <Yol d={duraklar} />
      {ileti !== null && <Soz simge="alert" ton="hata">{ileti}</Soz>}
      <form className="tc-okp" aria-label="Malzeme ver" onSubmit={gonderiliyor}>
        <div className="tc-okp-kart">
          {emreMi && (
            <OkutSecici simge="clipboard-check" etiket="Üretim emri" bos="Emir seçin" deger={emir} sec={listedenEmir} ilkAcik={teslim === null && !istasyondan} ipucu={emirler.durum}
              secenekler={[
                ...kapaliIsler.map((x) => ({ deger: String(x.id), baslik: x.emirNo, alt: x.neden })),
                ...emirler.acik.map((x) => ({ deger: String(x.id), baslik: x.emirNo, alt: `${x.parcaNo} ${x.parcaAd}`, sag: `${x.adet} adet` })),
              ]} />
          )}
          {emreMi && emir !== '' && (emirAdimlari.isPending ? <DurumKutusu durum="yukleniyor" /> : emirAdimlari.isError ? <Soz simge="alert" ton="hata">Emrin operasyonları alınamadı.</Soz>
            : rotasiz ? <Soz simge="alert" ton="uyari">Emrin rotası yok; yeri seçin.</Soz>
            : (
              <OkutSecici key={emir} simge="route" etiket="Operasyon" bos="Operasyon seçin" deger={adim === null ? '' : String(adim.isEmriId)} ilkAcik={adim === null} secenekler={adimlar.map((a) => adimSecenegi(a, oneri))}
                sec={(v) => { const a = adimlar.find((x) => String(x.isEmriId) === v)!; setSecilenAdim(a); }} />
            ))}
          {adim?.durum === 'tamam' && !secili?.kapaliIs && <Soz simge="alert" ton="uyari">OP {adim.opNo} bitmiş; teslim yine yapılır, operasyonun doğru olduğuna bakın.</Soz>}
          {raflar === null && lotlar.length === 0 && secili === undefined && isinki.length > 0 && (
            <section aria-label="Bu işin malzemesi">
              <h4>Bu işin malzemesi</h4>
              <ul className="tc-okp-sonuc">
                {isinki.map((m) => {
                  const n = verilecek(m), ad = m.ad ?? m.kod ?? `Malzeme #${String(m.malzemeId)}`, yerleri = girdininRaflari(m, depoRaflari);
                  const satir = <><span className="tc-mty-tur"><Simge ad={turSimgesi(m.tur)} /></span><span className="tc-okp-ne"><strong>{ad}</strong><small>{n > 0 ? `Gereken ${birimliMiktar(String(n), m.birim)}` : 'Tamam'}</small></span></>;
                  return (
                    <li key={m.malzemeId}>
                      {yerleri.length === 0 ? <div>{satir}<b data-yok="">Depoda yok</b></div>
                        : <button type="button" onClick={() => { setIleti(null); yeriniSor({ ad, malzemeId: m.malzemeId, birim: m.birim }, yerleri); }}>{satir}<Simge ad="chev-right" /></button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {raflar !== null && (
            <section aria-label="Hangi raftan?">
              <h4>{raflar.ne.ad}: hangi raftan?</h4>
              <div className="tc-okp-izgara" data-sutun="2">{raflar.raflar.map((r) => <Kutucuk key={r.konumId} simge="depo-rafi" ad={r.ad} alt={birimliMiktar(r.miktar, raflar.ne.birim)} tikla={() => raftanVer(raflar.ne, r)} />)}</div>
            </section>
          )}
          {lotlar.length > 0 && (
            <section aria-label="Hangi lot?">
              <h4>{lotlar[0]!.baslik}: hangi lot?</h4>
              <div className="tc-okp-izgara" data-sutun="2">
                {lotlar.map((l) => {
                  const x = satirlar[Number(l.deger)]!;
                  return <Kutucuk key={l.deger} simge="tag" ad={x.partiEtiketi ?? 'Lotsuz'} tikla={() => satirSec(l.deger)}
                    alt={[adetMetni(x.miktar, { birAdet: x.birAdet, birim: x.birim ?? aranan?.birim ?? undefined }), araStok(x.statuId)?.rozet, ...lotNotu(x)].filter(Boolean).join(' · ')} />;
                })}
              </div>
            </section>
          )}
          {(kaynaklar.length > 1 || kaynak === '') && <OkutSecici simge={istasyondan ? 'makine' : 'depo-rafi'} etiket="Nereden" bos={depocu ? 'Raf ya da istasyon seçin' : 'Yer seçin'} secenekler={kaynaklar} deger={kaynak} sec={kaynakSec} />}
          {kaynakYeri !== null && (yerdeki.isPending ? <DurumKutusu durum="yukleniyor" />
            : yerdeki.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(yerdeki.error)} />
            : satirlar.length === 0 ? <DurumKutusu durum="bos" mesaj="Bu yerde stok görünmüyor" />
            : <OkutSecici key={`${kaynak}:${String(beklenen === null)}:${String(aranan)}`} simge="box" etiket="Malzeme" bos="Malzeme seçin" secenekler={satirSecenekleri} deger={satir} sec={satirSec} ilkAcik={satir === '' && beklenen === null && lotlar.length === 0 && (!emreMi || emir !== '')} />)}
          {secili?.kapaliIs && <Soz simge="clipboard-check">{kapaliIsNotu(secili)}</Soz>}
          {hatalilar.map((h) => (
            <div key={h.istasyonId} className="tc-okp-uyari" role="status">
              <Soz simge="alert" ton="uyari">{hataliNotu(h, olcu)}; kaliteye oradan teslim edilir.</Soz>
              {hedef !== yerDegeri({ istasyonId: h.istasyonId }) && <Dugme onClick={() => hataliHedefi(h.istasyonId)}>Hedef yap</Dugme>}
            </div>
          ))}
          {secili?.sonraki && hedef !== yerDegeri({ istasyonId: secili.sonraki.istasyonId }) && (adimIstasyonu === null || sonrakiAdim !== undefined) && (
            <div className="tc-okp-uyari">
              <Soz simge="route">Rotada sonraki: {secili.sonraki.ad} (OP {secili.sonraki.opNo})</Soz>
              <Dugme onClick={() => { if (sonrakiAdim) setSecilenAdim(sonrakiAdim); hedefSec(yerDegeri({ istasyonId: secili.sonraki!.istasyonId })); }}>Hedef yap</Dugme>
            </div>
          )}
          {adimIstasyonu !== null && !hedefGecerli && <Soz simge="alert" ton="uyari">{hedef === kaynak ? 'Malzeme zaten bu operasyonun istasyonunda; başka operasyon seçin.' : 'Bu operasyonun istasyonuna buradan teslim edilemez; başka operasyon seçin.'}</Soz>}
          {nereyeVar && nereye}
          {nereyeVar && !hedefGecerli && haritaDugmesi}
          {alici && hedefGecerli && <Soz simge="user">{ELDEN_NOTU(alici.ad)}</Soz>}
          {okutulan?.alici && okutulan.yer !== hedef && <Soz simge="alert" ton="uyari">{okutulan.alici.ad ?? 'Okutulan kişi'} bu operasyonun istasyonunda değil; malzeme elden değil, istasyona gider.</Soz>}
          {alici && adimIstasyonu === null && hedef !== '' && !hedefGecerli && <Soz simge="alert" ton="uyari">{alici.ad ?? 'Okutulan kişi'} buradan teslim edilebilecek bir istasyonda değil; listeden bir yer seçin.</Soz>}
          {secili && (
            <>
              <div className="tc-okp-son">
                <span className="tc-okp-son-ne">{kaliteliAd(secili)}</span>
                <Adet etiket={kutuBirimi === undefined ? 'Miktar' : `Miktar (${kutuBirimi})`} birim={kutuBirimi} deger={miktar} yaz={setYazilan} enCok={Number(miktarGirdisi(adetGirdisi(enCokGiden!, olcu)))} />
                <Dugme tur="birincil" simge={emreMi ? 'tag' : 'truck'} type="submit" disabled={!gonderilebilir || adimEksik} yukleniyor={gonder.komut.isPending}>{emreMi ? 'Etiket bas ve teslim et' : 'Teslim et'}</Dugme>
              </div>
              <small>{hatalilar.length > 0 ? `Buradan ${hedefYeri === null ? '' : 'bu yere '}en çok ${adetMetni(enCokGiden!, olcu)} gönderilir` : `${miktar.trim() === '' ? 'Kaç verilecek? ' : ''}Burada ${adetMetni(secili.miktar, olcu)} var`}</small>
            </>
          )}
        </div>
        {(secili || gitti) && (
          <AcilirBolum baslik={emreMi ? 'Not ve etiket' : kutu.harita ? 'Not ve harita' : yol ? 'Not ve yol' : 'Not'} simge="edit">
            {nereyeVar && hedefGecerli && haritaDugmesi}
            <Girdi etiket="Not" maxLength={200} value={not} onChange={(o) => setNot(o.target.value)} />
            {emreMi && (
              <EtiketOzeti emirNo={emirAdimlari.data?.emirNo ?? null} adim={adim} adet={miktarGirdisi(miktar)} malzeme={secili ? (secili.ad ?? secili.kod ?? null) : null}
                kaynak={kaynakYeri ? `DEPO · ${yerAdi(kutu, kaynakYeri)}` : '—'} />
            )}
            {yol && kaynakYeri && hedefYeri && (
              <TasimaYolu key={`${kaynak}>${hedef}>${gitti ? gonderilen?.sira : 0}`} yol={yol} kaynakAd={yerAdi(kutu, kaynakYeri)} hedefAd={yerAdi(kutu, hedefYeri, sonYerler)}
                etiket={!gitti ? 'taşıma yolu' : araAlanaMi ? 'bırakıldı' : 'gönderildi; teslim alınınca sepette görünür'} />
            )}
          </AcilirBolum>
        )}
      </form>
      {haritaAcik && kutu.harita && <HaritaSecici kutu={kutu} haritasi={kutu.harita} kapat={() => setHaritaAcik(false)} sec={(konumId) => { hedefSec(yerDegeri({ konumId })); setHaritaAcik(false); }} />}
      {kontrol.pencere}
      {gonder.onayPenceresi}
    </div>
  );
}

// Depo zemini dama tahtası: konum olarak açılmış kare seçilir.
function HaritaSecici({ kutu, haritasi, kapat, sec }: { kutu: TeslimKutusuCevabi; haritasi: NonNullable<TeslimKutusuCevabi['harita']>; kapat: () => void; sec: (konumId: number) => void }) {
  const { bina, kareBoyu } = haritasi;
  const nSut = Math.ceil((bina.x1 - bina.x0) / kareBoyu - 0.01), nSat = Math.ceil((bina.z1 - bina.z0) / kareBoyu - 0.01);
  const konumlar = new Map(kutu.depoKonumlari.map((k) => [k.kod, k]));
  return (
    <Pencere acik kapat={kapat} baslik="Haritadan seç">
      <div className="tc-stok-kaydir">
        <table className="tc-stok-dama">
          <tbody>
            {Array.from({ length: nSat }, (_, jj) => nSat - 1 - jj).map((j) => (
              <tr key={j}>
                <th scope="row">{j + 1}</th>
                {Array.from({ length: nSut }, (_, i) => {
                  const kare = `${sutunAdi(i)}${j + 1}`, kn = konumlar.get(`D-${kare}`);
                  return (
                    <td key={i}>
                      <button type="button" className={`tc-stok-kare ${kn ? 'tc-stok-kare-konum' : ''}`} disabled={!kn} onClick={() => kn && sec(kn.id)}
                        aria-label={`Kare ${kare}${kn ? '' : ', konum değil'}`}>
                        <span className="tc-stok-mono">{kare}</span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr><th />{Array.from({ length: nSut }, (_, i) => <th key={i} scope="col">{sutunAdi(i)}</th>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="tc-stok-not">Harfler giriş kenarı boyunca, numaralar içeri. Yalnız konum olarak açılmış kare seçilir.</p>
    </Pencere>
  );
}
