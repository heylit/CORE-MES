import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import type {
  FihristBicimi, FihristCevabi, FihristDosyalarCevabi, FihristDosyasi, FihristListeCevabi, FihristSirasi, Klasor, OrtakDosya, SurumlerCevabi,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import {
  FIHRIST_ARAMA_SINIRI, FIHRIST_KELIME_ILETISI, FIHRIST_KELIME_SINIRI, FIHRIST_KLASOR_DOSYA_SINIRI, FIHRIST_KLASOR_SINIRI, FIHRIST_SAYFA_BOYU, fihristKelimeleri,
} from '#paylasilan/sozlesme/ortak-dosyalar-sabitleri.ts';
import {
  AramaKutusu, Dugme, DurumKutusu, FiltreCipleri, Kart, Sekmeler, Simge, Tablo, useGenisEkran, useTelefon, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { tarihMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DosyaPaneli, boyutMetni, dosyaYolu, indir } from './DosyaPaneli.tsx';
import {
  FIHRIST_BICIM_SECENEKLERI, agacKur, dolu, hepsiniAc, hepsiniKapat, istenenKlasorler, kendiligindenAcik, satirlar, yolu,
  type Dal, type DalDurumu, type Dugum, type Satir,
} from './fihrist-agaci.ts';
import { HazirMenu } from './HazirListeler.tsx';
import { TurEtiketi } from './Onizleme.tsx';
import './fihrist.css';

type Gor = 'agac' | 'liste';
type Bicim = FihristBicimi | '';
interface Dallar { dallar: ReadonlyMap<number, boolean>; tamami: ReadonlySet<string> }
const DOKUNULMAMIS: Dallar = { dallar: new Map(), tamami: new Set() };
// Klasöre girip dönünce fihrist bırakıldığı gibi dursun diye üst ekranda tutulur. Süzgeçliyken açılan dallar ayrıdır: süzgeç silinince
// önceki açık dallar geri gelir.
export interface FihristDurumu { ara: string; bicim: Bicim; gor: Gor; genel: Dallar; suzulen: Dallar & { suzgec: string } }
export const fihristDurumu = (): FihristDurumu => ({ ara: '', bicim: '', gor: 'agac', genel: DOKUNULMAMIS, suzulen: { ...DOKUNULMAMIS, suzgec: '' } });

// Sayfa bundan darsa yan panel listenin yanına sığmaz (ortak-dosyalar.css'in 899 sınırı ile aynı); menü açıkken 1024'lük ekran da böyledir.
const PANEL_SIGAR = 900;
const ARAMA_BEKLEME_MS = 250;
const YUKLENEMEDI = 'Yüklenemedi';
const say = (n: number): string => n.toLocaleString('tr-TR');
const ozet = (d: Dugum): string => [...(d.klasor > 0 ? [`${say(d.klasor)} klasör`] : []), `${say(d.dosya)} dosya`].join(', ');
const bosMu = (d: Dugum): boolean => d.dosya === 0 && d.klasor === 0;
const bicimAdi = (b: Bicim): string => FIHRIST_BICIM_SECENEKLERI.find((s) => s.deger === b)?.baslik ?? '';

function aramaHatasi(ara: string): string | null {
  if (ara.trim().length > FIHRIST_ARAMA_SINIRI) return `Aramaya en çok ${String(FIHRIST_ARAMA_SINIRI)} karakter yazılır.`;
  return fihristKelimeleri(ara).length > FIHRIST_KELIME_SINIRI ? FIHRIST_KELIME_ILETISI : null;
}

// Sunucuya giden arama: yazarken beklenir; sınırı aşan arama gönderilmez, ekranda son geçerli sonuç kalır.
function useGidenArama(ara: string, ilk: string): string {
  const [giden, gidenYaz] = useState(() => (aramaHatasi(ilk) === null ? ilk.trim() : ''));
  useEffect(() => {
    if (aramaHatasi(ara) !== null) return undefined;
    const t = setTimeout(() => { gidenYaz(ara.trim()); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(t); };
  }, [ara]);
  return giden;
}

// Sadeleştirme harf sayısını değiştirmez; bulunan yer asıl metinde de aynıdır.
function Vurgu({ metin, ara }: { metin: string; ara: string }): ReactNode {
  const sade = aramaSade(metin);
  const kelime = fihristKelimeleri(ara).find((k) => sade.includes(k));
  if (kelime === undefined) return metin;
  const i = sade.indexOf(kelime);
  return <>{metin.slice(0, i)}<mark>{metin.slice(i, i + kelime.length)}</mark>{metin.slice(i + kelime.length)}</>;
}

// Açık dalların dosyaları gruplar halinde gelir: yeni açılan dal yalnız kendisi istenir, gelmiş olanlar yeniden sorulmaz.
function useDalDosyalari(ara: string, bicim: Bicim, istenen: readonly number[], tazeleniyor: boolean) {
  const istemci = useQueryClient();
  const suzgec = JSON.stringify([ara, bicim]);
  const [durum, durumYaz] = useState<{ suzgec: string; gruplar: readonly (readonly number[])[] }>({ suzgec, gruplar: [] });
  const gruplar = durum.suzgec === suzgec ? durum.gruplar : [];
  const kapsanan = new Set(gruplar.flat());
  const eksik = istenen.filter((id) => !kapsanan.has(id));
  const eksikMetni = eksik.join(',');
  useEffect(() => {
    if (eksikMetni === '') return;
    const idler = eksikMetni.split(',').map(Number);
    const parcalar: number[][] = [];
    for (let i = 0; i < idler.length; i += FIHRIST_KLASOR_SINIRI) parcalar.push(idler.slice(i, i + FIHRIST_KLASOR_SINIRI));
    durumYaz((d) => ({ suzgec, gruplar: [...(d.suzgec === suzgec ? d.gruplar : []), ...parcalar] }));
  }, [eksikMetni, suzgec]);

  const gereken = new Set(istenen);
  const sorulan = gruplar.filter((g) => g.some((id) => gereken.has(id)));
  const cevaplar = useQueries({
    queries: sorulan.map((g) => ({
      queryKey: anahtarlar.fihristDosyalari(ara, bicim, g.join(',')),
      queryFn: () => api.get<FihristDosyalarCevabi>(`/ortak-dosyalar/fihrist/dosyalar${sorguMetni({ klasorler: g.join(','), ara, bicim })}`),
    })),
  });

  // Aynı klasör iki grupta olabilir (kesilen dal ayrıca istenir): en çok dosya taşıyan cevap geçerlidir.
  const gelen = new Map<number, readonly FihristDosyasi[]>();
  for (const c of cevaplar) {
    for (const k of c.data?.klasorler ?? []) if ((gelen.get(k.id)?.length ?? -1) < k.dosyalar.length) gelen.set(k.id, k.dosyalar);
  }
  const grupDurumu = (id: number) => cevaplar.filter((_c, i) => sorulan[i]?.includes(id));

  // Cevapta olmayan klasör artık görülmüyordur (yetki kalktı ya da arşivlendi): ağaç bir kez tazelenir ve dal düşer.
  const kayip = istenen.filter((id) => { const g = grupDurumu(id); return g.length > 0 && !gelen.has(id) && g.every((c) => c.isSuccess && !c.isFetching); });
  const kayipMetni = kayip.join(',');
  useEffect(() => {
    if (kayipMetni === '') return;
    void istemci.invalidateQueries({ queryKey: anahtarlar.klasorler });
    void istemci.invalidateQueries({ queryKey: anahtarlar.fihristKok });
  }, [istemci, kayipMetni]);

  const dal = (id: number): Dal => {
    const dosyalar = gelen.get(id);
    if (dosyalar !== undefined) return { tur: 'var', dosyalar };
    const g = grupDurumu(id);
    return g.length > 0 && !tazeleniyor && g.every((c) => !c.isPending && !c.isFetching) ? { tur: 'hata' } : { tur: 'bekliyor' };
  };
  return {
    dal,
    yeniden: (id: number) => { for (const c of grupDurumu(id)) void c.refetch(); },
    // İsteğin toplam sınırında kesilen dal tek başına yeniden istenir.
    kalaniIste: (id: number, kendi: number) => {
      const tekBasina = gruplar.some((g) => g.length === 1 && g[0] === id);
      if (tekBasina || (gelen.get(id)?.length ?? 0) >= Math.min(kendi, FIHRIST_KLASOR_DOSYA_SINIRI)) return;
      durumYaz({ suzgec, gruplar: [...gruplar, [id]] });
    },
  };
}

export function Fihrist({ klasorler, yonetici, durum, durumYaz, bulunamadi, klasoreGit, klasorAc }: {
  klasorler: readonly Klasor[]; yonetici: boolean;
  durum: FihristDurumu; durumYaz: (degistir: (d: FihristDurumu) => FihristDurumu) => void;
  // Adreste istenen klasör görülmüyor ya da yok; ikisi aynı iletiyi verir.
  bulunamadi: boolean;
  klasoreGit: (id: number) => void; klasorAc: () => void;
}) {
  const telefon = useTelefon();
  // Yan panele yer kalmayan ende dosya ortak pencerede açılır.
  const genis = useGenisEkran();
  const sayfa = useRef<HTMLDivElement>(null);
  const [sigmaz, sigmazYaz] = useState(false);
  const [ara, araYaz] = useAdresAramasi();
  const giden = useGidenArama(ara, ara === '' ? durum.ara : ara);
  // Klasörden dönüşte adreste arama yoktur; bırakılan arama geri yazılır.
  const donus = useRef(durum.ara);
  useEffect(() => {
    const onceki = donus.current;
    donus.current = '';
    if (ara === '' && onceki !== '') { araYaz(onceki); return; }
    durumYaz((d) => (d.ara === ara ? d : { ...d, ara }));
  }, [ara, araYaz, durumYaz]);
  const { bicim, gor } = durum;
  const [secili, seciliYaz] = useState<FihristDosyasi | null>(null);
  const [dosyasizAcik, dosyasizAcikYaz] = useState(false);
  // Cevap hangi süzgeçle geldiyse ekran o süzgeçle çizilir: yeni arama beklenirken eski sonuç yeni aramanın sonucu gibi görünmez.
  const q = useQuery({
    queryKey: anahtarlar.fihrist(giden, bicim),
    queryFn: async () => ({ cevap: await api.get<FihristCevabi>(`/ortak-dosyalar/fihrist${sorguMetni({ ara: giden, bicim })}`), ara: giden, bicim }),
    placeholderData: keepPreviousData,
  });
  const cizilen = q.data ?? { cevap: { klasorler: [], toplam: 0 }, ara: giden, bicim };
  const suzulu = cizilen.ara !== '' || cizilen.bicim !== '';
  const suzgec = JSON.stringify([cizilen.ara, cizilen.bicim]);
  const agac = useMemo(() => agacKur(klasorler, q.data?.cevap.klasorler ?? []), [klasorler, q.data]);
  const dallar: Dallar = !suzulu ? durum.genel : durum.suzulen.suzgec === suzgec ? durum.suzulen : DOKUNULMAMIS;
  const dallariYaz = (yeni: Partial<Dallar>) => {
    durumYaz((d) => (suzulu ? { ...d, suzulen: { ...dallar, ...yeni, suzgec } } : { ...d, genel: { ...dallar, ...yeni } }));
  };
  const kendiliginden = kendiligindenAcik(agac, suzulu, cizilen.cevap.toplam);
  const dalDurumu: DalDurumu = { acik: (d, derinlik) => dallar.dallar.get(d.id) ?? kendiliginden(d, derinlik), tamami: dallar.tamami };
  const agacta = gor === 'agac' && !q.isError;
  const dosyalar = useDalDosyalari(cizilen.ara, cizilen.bicim, agacta ? istenenKlasorler(agac, dalDurumu) : [], q.isFetching);
  const liste = agacta ? satirlar(agac, dalDurumu, dosyalar.dal) : [];

  const cok = cizilen.cevap.klasorler.length > FIHRIST_KLASOR_SINIRI;
  const hepsiAcik = liste.every((s) => s.tur !== 'klasor' || s.acik || !dolu(s.d) || (cok && s.d.altlar.length === 0));
  const hata = aramaHatasi(ara);
  const suzgeciTemizle = () => { araYaz(''); durumYaz((d) => ({ ...d, bicim: '' })); };
  const bosMesaj = suzulu
    ? `${[...(cizilen.ara === '' ? [] : [`"${cizilen.ara}" aramasına`]), ...(cizilen.bicim === '' ? [] : [`${bicimAdi(cizilen.bicim)} biçimine`])].join(' ve ')} uyan klasör ya da dosya yok.`
    : gor === 'liste' && klasorler.length > 0 ? 'Klasörlerde dosya yok.' : 'Görebileceğiniz klasör yok.';
  const bosEylem = suzulu ? <Dugme simge="x" onClick={suzgeciTemizle}>Süzgeci temizle</Dugme>
    : yonetici && klasorler.length === 0 ? <Dugme simge="plus" onClick={klasorAc}>Klasör aç</Dugme> : undefined;
  const dosyaSec = (d: FihristDosyasi) => {
    const en = sayfa.current?.clientWidth ?? 0;
    sigmazYaz(en > 0 && en < PANEL_SIGAR);
    seciliYaz((s) => (s?.id === d.id ? null : d));
  };
  const cevir = (d: Dugum, acik: boolean) => { if (dolu(d)) dallariYaz({ dallar: new Map(dallar.dallar).set(d.id, !acik) }); };
  const satirSec = (s: Satir) => {
    if (s.tur === 'klasor') cevir(s.d, s.acik);
    else if (s.tur === 'dosya') dosyaSec(s.d);
    else if (s.tur === 'hata') dosyalar.yeniden(s.klasorId);
    else if (s.tur === 'daha') {
      if (s.klasorde && s.klasorId !== null) { klasoreGit(s.klasorId); return; }
      dallariYaz({ tamami: new Set(dallar.tamami).add(s.kume) });
      if (s.ne === 'dosya' && s.klasorId !== null) dosyalar.kalaniIste(s.klasorId, cizilen.cevap.klasorler.find((k) => k.id === s.klasorId)?.kendi ?? 0);
    }
  };
  const hepsiniYaz = (ac: boolean) => {
    const yeni = ac ? hepsiniAc(agac) : { dallar: hepsiniKapat(agac), dosyasiz: false };
    dosyasizAcikYaz(yeni.dosyasiz);
    dallariYaz({ dallar: yeni.dallar });
  };

  return (
    <div ref={sayfa} className="tc-od-sayfa tc-of">
      <div className="tc-od-bas">
        <h1><Simge ad="book" />Ortak Dosyalar</h1>
        <p className="tc-of-ozet" role="status">
          {q.isError || q.data === undefined ? '' : `${say(cizilen.cevap.klasorler.length)} klasör, ${say(cizilen.cevap.toplam)} dosya${suzulu ? ' uyuyor' : ''}`}
        </p>
        <AramaKutusu className="tc-od-ara tc-of-ara" etiket="Bütün klasörlerde ara" yerTutucu="Dosya, klasör, sipariş no ara" deger={ara} degistir={araYaz} />
        {yonetici && <Dugme simge="plus" aria-label="Klasör aç" title="Üst düzeyde klasör aç" onClick={klasorAc}>{telefon ? null : 'Klasör aç'}</Dugme>}
      </div>
      {bulunamadi && <p className="tc-od-hata" role="alert">Klasör bulunamadı ya da görme yetkiniz yok.</p>}
      {hata !== null && <p className="tc-od-hata" role="alert">{hata}</p>}
      <Kart>
        <div className="tc-of-arac">
          <Sekmeler<Gor>
            etiket="Görünüm" secili={gor} sec={(g) => { seciliYaz(null); durumYaz((d) => ({ ...d, gor: g })); }}
            sekmeler={[{ anahtar: 'agac', baslik: 'Ağaç', simge: 'layers' }, { anahtar: 'liste', baslik: 'Bütün dosyalar', simge: 'list' }]}
          />
          <FiltreCipleri<Bicim> etiket="Dosya biçimi" secenekler={FIHRIST_BICIM_SECENEKLERI} secili={bicim} sec={(b) => { durumYaz((d) => ({ ...d, bicim: b })); }} />
          {gor === 'agac' && (
            <span className="tc-of-katla">
              {(!telefon || !hepsiAcik) && <Dugme simge="plus" onClick={() => { hepsiniYaz(true); }}>Hepsini aç</Dugme>}
              {(!telefon || hepsiAcik) && <Dugme simge="minus" onClick={() => { hepsiniYaz(false); }}>Hepsini kapat</Dugme>}
            </span>
          )}
        </div>
        {gor === 'agac' && dosyasizAcik && cok && <p className="tc-od-ipucu tc-of-not">Klasör çok olduğu için yalnız klasörler açıldı; dosyalar klasöre basınca gelir.</p>}
        <div className="tc-od-dosya-kap tc-of-kap">
          <div className="tc-of-tablo" data-gor={gor}>
            {q.isError ? <DurumKutusu durum="hata" mesaj={YUKLENEMEDI} yenile={() => { void q.refetch(); }} />
              : gor === 'agac' ? (
                <Tablo<Satir>
                  etiket="Fihrist" sabitSira kip="kaydir" satirlar={liste} satirAnahtari={(s) => s.id} satirTuru={(s) => s.tur} satirSec={satirSec}
                  sutunlar={agacSutunlari({ telefon, ara: cizilen.ara, seciliId: secili?.id ?? null, cevir, klasoreGit })}
                  yukleniyor={q.isPending} mesgul={q.isPlaceholderData} bosMesaj={bosMesaj} bosEylem={bosEylem}
                />
              ) : (
                <ButunDosyalar
                  key={JSON.stringify([giden, bicim])} klasorler={klasorler} ara={giden} bicim={bicim} telefon={telefon} seciliId={secili?.id ?? null} sec={dosyaSec}
                  bosMesaj={bosMesaj} bosEylem={bosEylem}
                />
              )}
          </div>
          {secili !== null && (
            <SeciliDosya key={secili.id} satir={secili} klasorler={klasorler} pencerede={!genis || sigmaz} kapat={() => { seciliYaz(null); }} klasoreGit={klasoreGit} />
          )}
        </div>
      </Kart>
      <div className="tc-of-hazir"><HazirMenu secili={null} /></div>
    </div>
  );
}

function agacSutunlari({ telefon, ara, seciliId, cevir, klasoreGit }: {
  telefon: boolean; ara: string; seciliId: number | null; cevir: (d: Dugum, acik: boolean) => void; klasoreGit: (id: number) => void;
}): Sutun<Satir>[] {
  const islem = (s: Satir): ReactNode => {
    if (s.tur !== 'klasor' && s.tur !== 'dosya') return null;
    return (
      <span className="tc-of-is" onClick={(o) => { o.stopPropagation(); }}>
        {s.tur === 'dosya'
          ? <Dugme simge="download" title="İndir" aria-label={`${s.d.ad} indir`} onClick={() => { indir(s.d, s.d.surumSirasi); }} />
          : (
            <button type="button" className="tc-od-baglanti tc-of-git" aria-label={`${s.d.ad} klasörüne git`} onClick={() => { klasoreGit(s.d.id); }}>
              {telefon ? 'Git' : <><span className="tc-of-uzun">Klasöre git</span><span className="tc-of-kisa">Git</span></>}
            </button>
          )}
      </span>
    );
  };
  const icerik = (s: Satir): ReactNode => {
    if (s.tur === 'daha') {
      return <span className="tc-of-daha"><Simge ad={s.klasorde ? 'layers' : 'plus'} boyut="k" />{`${say(s.kalan)} ${s.ne} daha${s.klasorde ? ', klasöre git' : ' göster'}`}</span>;
    }
    if (s.tur === 'dosya') return <DosyaAdi d={s.d} ara={ara} secili={seciliId === s.d.id} alt={telefon ? `${boyutMetni(s.d.boyut)} · ${tarihMetni(s.d.zaman.slice(0, 10))}` : null} />;
    if (s.tur !== 'klasor') return s.tur === 'bekliyor' ? <span className="tc-od-ipucu">Dosyalar yükleniyor</span> : <span className="tc-of-daha">{`${YUKLENEMEDI}, yeniden dene`}</span>;
    const { d } = s;
    return (
      <span className="tc-of-ad tc-of-klasor">
        {dolu(d) ? (
          <button
            type="button" className="tc-od-katla" aria-expanded={s.acik} aria-label={`${d.ad}: ${s.acik ? 'kapat' : 'aç'}`}
            onClick={(o) => { o.stopPropagation(); cevir(d, s.acik); }}
          >
            <Simge ad="chev-right" boyut="k" />
          </button>
        ) : <span className="tc-od-katla" aria-hidden="true" />}
        <Simge ad="layers" boyut="k" />
        <span className="tc-of-metin">
          <span>{s.derinlik > 0 && <span className="tc-gizli-etiket">{`${String(s.derinlik + 1)}. düzey `}</span>}<Vurgu metin={d.ad} ara={ara} /></span>
          {telefon && <small>{bosMu(d) ? 'Boş' : ozet(d)}</small>}
        </span>
      </span>
    );
  };
  return [
    {
      anahtar: 'ad', baslik: 'Klasör ve dosya',
      hucre: (s) => <span className="tc-of-girinti" data-derinlik={Math.min(s.derinlik, 5)}>{icerik(s)}{telefon && s.tur === 'klasor' && islem(s)}</span>,
    },
    ...(telefon ? [] : [
      {
        anahtar: 'icerik', baslik: 'İçinde',
        hucre: (s: Satir) => {
          if (s.tur === 'dosya') return <span className="mono">{`s${String(s.d.surumSirasi)} · ${boyutMetni(s.d.boyut)}`}</span>;
          if (s.tur !== 'klasor') return '';
          return bosMu(s.d) ? <span className="tc-od-ipucu">Boş</span> : <span className="tc-of-icerik">{ozet(s.d)}</span>;
        },
      },
      {
        anahtar: 'son', baslik: 'Son yükleme', mono: true, kirilmaz: true,
        hucre: (s: Satir) => (s.tur === 'dosya' ? zamanMetni(s.d.zaman) : s.tur === 'klasor' && s.d.son !== null ? zamanMetni(s.d.son) : ''),
      },
      { anahtar: 'yukleyen', baslik: 'Yükleyen', hucre: (s: Satir) => (s.tur === 'dosya' ? s.d.yukleyenAd ?? '' : '') },
      { anahtar: 'is', baslik: '', csv: false as const, eylem: true, hucre: islem },
    ]),
  ];
}

function DosyaAdi({ d, ara, secili, alt }: { d: FihristDosyasi; ara: string; secili: boolean; alt: string | null }) {
  return (
    <span className={`tc-of-ad${secili ? ' tc-od-secili' : ''}`}>
      <TurEtiketi ad={d.ad} />
      <span className="tc-of-metin"><span><Vurgu metin={d.ad} ara={ara} /></span>{alt !== null && <small>{alt}</small>}</span>
    </span>
  );
}

const ILK_SIRA = { alan: 'tarih', yon: 'azalan' } as const;
const SIRA_ALANLARI: readonly string[] = ['ad', 'boyut', 'tarih'] satisfies FihristSirasi[];

// Klasör ayrımı olmadan bütün dosyalar; süzme, sıralama ve sayfalama sunucudadır.
function ButunDosyalar({ klasorler, ara, bicim, telefon, seciliId, sec, bosMesaj, bosEylem }: {
  klasorler: readonly Klasor[]; ara: string; bicim: Bicim; telefon: boolean; seciliId: number | null; sec: (d: FihristDosyasi) => void;
  bosMesaj: string; bosEylem: ReactNode;
}) {
  const [sira, siraYaz] = useState<{ alan: string; yon: 'artan' | 'azalan' }>(ILK_SIRA);
  const [sayfa, sayfaYaz] = useState(1);
  const q = useQuery({
    queryKey: anahtarlar.fihristListesi(ara, bicim, sira.alan, sira.yon, sayfa),
    queryFn: () => api.get<FihristListeCevabi>(`/ortak-dosyalar/fihrist/liste${sorguMetni({ ara, bicim, sira: sira.alan, yon: sira.yon, sayfa })}`),
    placeholderData: keepPreviousData,
  });
  const yollar = useMemo(() => new Map(klasorler.map((k) => [k.id, yolu(klasorler, k.id).map((x) => x.ad).join(' / ')])), [klasorler]);
  // Son sayfa boşaldıysa sunucu bir öncekini verir; sayfa çubuğu da onu gösterir.
  const gelen = q.isPlaceholderData ? undefined : q.data?.sayfa;
  useEffect(() => { if (gelen !== undefined && gelen < sayfa) sayfaYaz(gelen); }, [gelen, sayfa]);
  if (q.isError) return <DurumKutusu durum="hata" mesaj={YUKLENEMEDI} yenile={() => { void q.refetch(); }} />;
  const yol = (d: FihristDosyasi): string => yollar.get(d.klasorId) ?? '';
  const sutunlar: Sutun<FihristDosyasi>[] = [
    { anahtar: 'ad', baslik: 'Dosya', sirala: true, hucre: (d) => <DosyaAdi d={d} ara={ara} secili={seciliId === d.id} alt={telefon ? yol(d) : null} /> },
    ...(telefon ? [] : [
      { anahtar: 'klasor', baslik: 'Klasör', hucre: (d: FihristDosyasi) => <span className="tc-of-yol"><Vurgu metin={yol(d)} ara={ara} /></span> },
      { anahtar: 'boyut', baslik: 'Boyut', mono: true, sirala: true, hizala: 'sag' as const, hucre: (d: FihristDosyasi) => boyutMetni(d.boyut) },
      { anahtar: 'tarih', baslik: 'Yüklendi', mono: true, sirala: true, kirilmaz: true, hucre: (d: FihristDosyasi) => zamanMetni(d.zaman) },
      { anahtar: 'yukleyen', baslik: 'Yükleyen', hucre: (d: FihristDosyasi) => d.yukleyenAd ?? '' },
      {
        anahtar: 'is', baslik: '', csv: false as const, eylem: true,
        hucre: (d: FihristDosyasi) => (
          <span onClick={(o) => { o.stopPropagation(); }}>
            <Dugme simge="download" title="İndir" aria-label={`${d.ad} indir`} onClick={() => { indir(d, d.surumSirasi); }} />
          </span>
        ),
      },
    ]),
  ];
  return (
    <Tablo<FihristDosyasi>
      etiket="Bütün dosyalar" kip="kaydir" sutunlar={sutunlar} satirlar={q.data?.dosyalar ?? []} satirAnahtari={(d) => d.id} satirSec={sec}
      siralama={sira} siralamaDegistir={(s) => { siraYaz(s !== null && SIRA_ALANLARI.includes(s.alan) ? s : ILK_SIRA); sayfaYaz(1); }}
      sayfalama={{ sayfa, sayfaBoyu: FIHRIST_SAYFA_BOYU, toplam: q.data?.toplam ?? 0, degistir: sayfaYaz }}
      yukleniyor={q.isPending} mesgul={q.isPlaceholderData} bosMesaj={bosMesaj} bosEylem={bosEylem}
    />
  );
}

// Panel satırdaki bilgiyle hemen açılır, dosyanın bugünkü hali gelince onunla çizilir: arada yüklenen sürüm varsa indirilen odur.
function SeciliDosya({ satir, klasorler, pencerede, kapat, klasoreGit }: {
  satir: FihristDosyasi; klasorler: readonly Klasor[]; pencerede: boolean; kapat: () => void; klasoreGit: (id: number) => void;
}) {
  const q = useQuery({
    queryKey: anahtarlar.surumler(satir.id),
    queryFn: () => api.get<SurumlerCevabi>(`${dosyaYolu(satir)}/surumler`),
    refetchOnMount: 'always',
  });
  const dosya: OrtakDosya = q.data?.dosya ?? {
    ...satir, klasorYolu: yolu(klasorler, satir.klasorId).map((k) => k.ad), arsiv: false, surum: 1,
    firma: null, proje: null, silmeIstegi: null, belgeTuru: null, bilgiler: [],
  };
  return (
    <DosyaPaneli
      dosya={dosya} klasorSutunu duzey="gorur" kapat={kapat} pencerede={pencerede}
      ek={<Dugme simge="layers" onClick={() => { klasoreGit(dosya.klasorId); }}>Klasörüne git</Dugme>}
    />
  );
}
