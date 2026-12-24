import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import type { TakvimCevabi, TakvimGecikenCevabi, TakvimKaydi, TakvimKaynagi } from '#paylasilan/sozlesme/takvim.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, OzetSeridi, Pencere, Rozet, SayiKarti, Sekmeler, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KAYNAK_BILGISI, adliMi, aramayaUyar, gecikti, gorunenGun, kalanMetni, kutuMetni, ozeteUyar, turkceKarsilastir, type OzetSuzgeci } from './kaynaklar.ts';
import {
  GUN_ADLARI, ayBasi, ayBasligi, ayEkle, ayIzgarasi, gunEkle, gunler, gunNo, haftaBasi, haftaBasligi, haftaGunu, tarihMetni,
} from './tarih.ts';
import './takvim.css';

// Görünümü kabuğun ikinci menüsü seçer (paylasilan/sayfalar/takvim.ts).
type Gorunum = 'takvim' | 'tablo' | 'kanban';
type Kip = 'ay' | 'hafta' | 'gundem';

// Özet, gündem, tablo ve kanban tek okumadır: son 61 gün ve gelecek 31 gün (sunucu sınırı 93 gün). Daha eskisi ay görünümünde gezilerek görülür;
// yalnız pencereden eski kapanmamış kayıtlar ayrı okumayla (/takvim/gecikenler) eklenir, "Geciken" onları da sayar (1816).
const GERI_GUN = 61;
const ILERI_GUN = 31;
const AY_GUNDE_GOSTERILEN = 3;

function useTakvim(baslangic: string, bitis: string) {
  return useQuery({
    queryKey: anahtarlar.takvim(baslangic, bitis),
    queryFn: () => api.get<TakvimCevabi>(`/takvim?baslangic=${baslangic}&bitis=${bitis}`),
  });
}

// Pencereden eski gecikmeler pencere kayıtlarına eklenir; pencerede olan kayıt ikinci kez gelmez.
function gecikenleriEkle(pencere: readonly TakvimKaydi[], gecikenler: readonly TakvimKaydi[], pencereBasi: string): TakvimKaydi[] {
  return [...gecikenler.filter((k) => k.tarih < pencereBasi), ...pencere];
}

const siraliTarih = (a: TakvimKaydi, b: TakvimKaydi): number => (a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : 0);
const kayitAnahtari = (k: TakvimKaydi): string => `${k.kaynak}:${k.kimlik}:${k.tarih}`;
const tarihAraligi = (k: TakvimKaydi, bugun: string): string => (k.bitis ? `${tarihMetni(k.tarih, bugun)} – ${tarihMetni(k.bitis, bugun)}` : tarihMetni(k.tarih, bugun));

function KalanRozeti({ kayit, bugun }: { kayit: TakvimKaydi; bugun: string }) {
  const k = kalanMetni(kayit, bugun);
  return <Rozet ton={k.ton}>{k.metin}</Rozet>;
}

function Ozet({ kayitlar, bugun, secili, sec }: { kayitlar: TakvimKaydi[]; bugun: string; secili: OzetSuzgeci | null; sec: (s: OzetSuzgeci | null) => void }) {
  const say = (s: OzetSuzgeci) => kayitlar.filter((k) => ozeteUyar(k, s, bugun)).length;
  const kartlar: { s: OzetSuzgeci; baslik: string; alt: string; simge: SimgeAdi; ton?: 'hata' | 'uyari' }[] = [
    { s: 'gec', baslik: 'Geciken', alt: 'Tarihi geçmiş, kapanmamış', simge: 'alert', ton: 'hata' },
    { s: 'bugun', baslik: 'Bugün', alt: tarihMetni(bugun, bugun), simge: 'clock', ton: 'uyari' },
    { s: 'hafta', baslik: '7 gün içinde', alt: 'Bugün dahil', simge: 'calendar' },
    { s: 'ay', baslik: '30 gün içinde', alt: 'Açık kayıtlar', simge: 'flag' },
  ];
  return (
    <OzetSeridi>
      {kartlar.map((k) => (
        <SayiKarti key={k.s} baslik={k.baslik} simge={k.simge} sayi={say(k.s)} altMetin={k.alt} ton={k.ton}
          secili={secili === k.s} sec={() => sec(secili === k.s ? null : k.s)} />
      ))}
    </OzetSeridi>
  );
}

function KaynakSeridi({ veri, kapali, degistir }: { veri: TakvimCevabi; kapali: ReadonlySet<TakvimKaynagi>; degistir: (k: TakvimKaynagi) => void }) {
  // Sayı açık kayıtlardır; özet, gündem ve kanbanla aynı sayılır (TKV-4). Bitenler tabloda "Bitenleri göster" ile görülür.
  const sayilar = new Map<TakvimKaynagi, number>();
  for (const k of veri.kayitlar) if (!k.bitti) sayilar.set(k.kaynak, (sayilar.get(k.kaynak) ?? 0) + 1);
  return (
    <div className="tc-takvim-kaynaklar" role="group" aria-label="Kaynaklar">
      {veri.kaynaklar.map((k) => (
        <button key={k} type="button" className="tc-takvim-cip" data-kaynak={k} aria-pressed={!kapali.has(k)} title={`${KAYNAK_BILGISI[k].ad}: açık kayıt sayısı`} onClick={() => degistir(k)}>
          <span className="tc-takvim-nokta" aria-hidden="true" />{KAYNAK_BILGISI[k].ad}<span className="mono">{sayilar.get(k) ?? 0}</span>
        </button>
      ))}
      {veri.bekleyenler.length > 0 && (
        <span title={veri.bekleyenler.map((k) => KAYNAK_BILGISI[k].ad).join(', ')}>
          <Rozet ton="pasif" gorunum="cizgi">{`${veri.bekleyenler.length} kaynak henüz bağlanmadı`}</Rozet>
        </span>
      )}
    </div>
  );
}

function OlayDugmesi({ kayit, bugun, ac }: { kayit: TakvimKaydi; bugun: string; ac: (k: TakvimKaydi) => void }) {
  const b = KAYNAK_BILGISI[kayit.kaynak];
  // Emrin başlangıcı ve teslimi aynı emir numarasını taşır; ızgarada simgeyle ayrılır (TKV-4).
  const simgeli = kayit.kaynak === 'emir-plan' || kayit.kaynak === 'emir-bitis';
  return (
    <button type="button" className="tc-takvim-olay" data-kaynak={kayit.kaynak} data-gec={gecikti(kayit, bugun) || undefined} data-bitti={kayit.bitti || undefined}
      title={`${b.ad}: ${kayit.baslik}${kayit.ilgili ? ` · ${kayit.ilgili}` : ''}`} aria-label={`${b.ad}: ${adliMi(kayit) ? kutuMetni(kayit) : kayit.no ?? kayit.baslik}`} onClick={() => ac(kayit)}>
      {simgeli ? <Simge ad={b.simge} boyut="k" /> : <span className="tc-takvim-nokta" aria-hidden="true" />}
      <span className="tc-takvim-olay-metin">{kutuMetni(kayit)}</span>
    </button>
  );
}

interface IzgaraOzellikleri {
  gunListesi: string[];
  ay: string | null;
  kayitlar: TakvimKaydi[];
  tatiller: Map<string, string | null>;
  bugun: string;
  ac: (k: TakvimKaydi) => void;
  haftayaGec: (gun: string) => void;
}

function Izgara({ gunListesi, ay, kayitlar, tatiller, bugun, ac, haftayaGec }: IzgaraOzellikleri) {
  // Çok günlük kayıt (izin) ızgarada her gününde görünür.
  const gunun = new Map<string, TakvimKaydi[]>();
  for (const k of kayitlar) {
    for (const g of k.bitis ? gunler(k.tarih, k.bitis) : [k.tarih]) gunun.set(g, [...(gunun.get(g) ?? []), k]);
  }
  return (
    <div className="tc-takvim-izgara" data-kip={ay ? 'ay' : 'hafta'}>
      {ay && GUN_ADLARI.map((g) => <div key={g} className="tc-takvim-gb" aria-hidden="true">{g}</div>)}
      {gunListesi.map((g) => {
        const l = gunun.get(g) ?? [];
        const gosterilen = ay ? l.slice(0, AY_GUNDE_GOSTERILEN) : l;
        const tatil = tatiller.get(g);
        return (
          <div key={g} className="tc-takvim-gun" data-disi={(ay !== null && ayBasi(g) !== ay) || undefined} data-hs={haftaGunu(g) >= 5 || undefined}
            data-bugun={g === bugun || undefined} aria-label={tarihMetni(g, bugun)}>
            <div className="tc-takvim-gun-no"><span>{gunNo(g)}</span>{!ay && <span>{GUN_ADLARI[haftaGunu(g)]}</span>}</div>
            {tatil !== undefined && <div className="tc-takvim-tatil">{tatil ?? 'Resmi tatil'}</div>}
            <div className="tc-takvim-olaylar">{gosterilen.map((k) => <OlayDugmesi key={kayitAnahtari(k)} kayit={k} bugun={bugun} ac={ac} />)}</div>
            {ay && l.length > AY_GUNDE_GOSTERILEN && (
              <button type="button" className="tc-takvim-fazla" onClick={() => haftayaGec(g)}>{`+${l.length - AY_GUNDE_GOSTERILEN} daha`}</button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Satir({ kayit, bugun, ac }: { kayit: TakvimKaydi; bugun: string; ac: (k: TakvimKaydi) => void }) {
  const b = KAYNAK_BILGISI[kayit.kaynak];
  const alt = [b.ad, kayit.ilgili, kayit.durum, gecikti(kayit, bugun) ? tarihMetni(kayit.tarih, bugun) : null].filter(Boolean).join(' · ');
  return (
    <li>
      <button type="button" className="tc-takvim-satir" data-kaynak={kayit.kaynak} onClick={() => ac(kayit)}>
        <span className="tc-takvim-satir-simge"><Simge ad={b.simge} /></span>
        <span className="tc-takvim-satir-metin"><b>{kayit.baslik}</b><small>{alt}</small></span>
        <KalanRozeti kayit={kayit} bugun={bugun} />
      </button>
    </li>
  );
}

const BosDurum = () => (
  <div className="tc-takvim-bos"><Simge ad="calendar" /><b>Bu süzgeçte kayıt yok</b><span>Kaynak seçimini ya da aramayı değiştirin.</span></div>
);

function Gundem({ kayitlar, bugun, ac }: { kayitlar: TakvimKaydi[]; bugun: string; ac: (k: TakvimKaydi) => void }) {
  const acik = kayitlar.filter((k) => !k.bitti);
  if (acik.length === 0) return <BosDurum />;
  const gruplar = new Map<string, TakvimKaydi[]>();
  for (const k of acik) {
    const g = gecikti(k, bugun) ? 'gec' : gorunenGun(k, bugun);
    gruplar.set(g, [...(gruplar.get(g) ?? []), k]);
  }
  const sira = [...gruplar.keys()].sort((a, b) => (a === 'gec' ? -1 : b === 'gec' ? 1 : a < b ? -1 : 1));
  return (
    <ul className="tc-takvim-gundem">
      {sira.map((g) => (
        <li key={g}>
          <div className="tc-takvim-gundem-bas" data-gec={g === 'gec' || undefined} data-bugun={g === bugun || undefined}>
            <span>{g === 'gec' ? 'Geciken' : `${tarihMetni(g, bugun)}${g === bugun ? ' · Bugün' : ''}`}</span>
            <span className="mono">{gruplar.get(g)!.length}</span>
          </div>
          <ul>{gruplar.get(g)!.map((k) => <Satir key={kayitAnahtari(k)} kayit={k} bugun={bugun} ac={ac} />)}</ul>
        </li>
      ))}
    </ul>
  );
}

type SiralamaAlani = 'tarih' | 'kaynak' | 'no' | 'ilgili' | 'durum' | 'kalan';
const KAYNAK_SIRASI = Object.keys(KAYNAK_BILGISI);
// "Kayıt" sütunu başlığı gösterir, başlığa göre sıralanır; metinler Türkçe harf sırasıyla (TKV-4).
const SIRALAMA_DEGERI: Record<SiralamaAlani, (k: TakvimKaydi) => string | number> = {
  tarih: (k) => k.tarih,
  kaynak: (k) => KAYNAK_SIRASI.indexOf(k.kaynak),
  no: (k) => k.baslik,
  ilgili: (k) => k.ilgili ?? '',
  durum: (k) => k.durum,
  kalan: (k) => k.tarih,
};
const karsilastir = (x: string | number, y: string | number): number =>
  (typeof x === 'string' && typeof y === 'string' ? turkceKarsilastir(x, y) : x < y ? -1 : x > y ? 1 : 0);

function TabloGorunumu({ kayitlar, bugun, ac, ara, araYaz }: { kayitlar: TakvimKaydi[]; bugun: string; ac: (k: TakvimKaydi) => void; ara: string; araYaz: (a: string) => void }) {
  const [bitenler, bitenlerYaz] = useState(false);
  const [siralama, siralamaYaz] = useState<Siralama | null>({ alan: 'tarih', yon: 'artan' });
  const satirlar = useMemo(() => {
    const l = kayitlar.filter((k) => bitenler || !k.bitti);
    const s = siralama ?? { alan: 'tarih', yon: 'artan' as const };
    const deger = SIRALAMA_DEGERI[s.alan as SiralamaAlani] ?? SIRALAMA_DEGERI.tarih;
    const yon = s.yon === 'artan' ? 1 : -1;
    return [...l].sort((a, b) => {
      return (karsilastir(deger(a), deger(b)) || siraliTarih(a, b)) * yon;
    });
  }, [kayitlar, bitenler, siralama]);
  const sutunlar: Sutun<TakvimKaydi>[] = [
    { anahtar: 'tarih', baslik: 'Tarih', mono: true, kirilmaz: true, sirala: true, hucre: (k) => tarihAraligi(k, bugun), csv: (k) => k.tarih },
    {
      anahtar: 'kaynak', baslik: 'Kaynak', sirala: true, csv: (k) => KAYNAK_BILGISI[k.kaynak].ad,
      hucre: (k) => <span className="tc-takvim-kaynak" data-kaynak={k.kaynak}><span className="tc-takvim-nokta" aria-hidden="true" />{KAYNAK_BILGISI[k.kaynak].ad}</span>,
    },
    { anahtar: 'no', baslik: 'Kayıt', sirala: true, hucre: (k) => k.baslik, csv: (k) => k.baslik },
    { anahtar: 'ilgili', baslik: 'İlgili', sirala: true, hucre: (k) => k.ilgili ?? '—', csv: (k) => k.ilgili },
    { anahtar: 'durum', baslik: 'Durum', sirala: true, hucre: (k) => k.durum },
    { anahtar: 'kalan', baslik: 'Kalan', kirilmaz: true, sirala: true, hucre: (k) => <KalanRozeti kayit={k} bugun={bugun} />, csv: (k) => kalanMetni(k, bugun).metin },
  ];
  return (
    <Tablo etiket="Takvim kayıtları" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={kayitAnahtari} satirSec={ac}
      siralama={siralama} siralamaDegistir={siralamaYaz} bosMesaj="Bu süzgeçte kayıt yok"
      arac={{
        arama: { deger: ara, degistir: araYaz, etiket: 'Ara', yerTutucu: 'No, firma, kişi ara' },
        csv: { ad: 'takvim', satirlar },
        sag: <IsaretKutusu etiket="Bitenleri göster" checked={bitenler} onChange={(o) => bitenlerYaz(o.target.checked)} />,
      }} />
  );
}

type KanbanGrubu = 'zaman' | 'kaynak';

function Kanban({ kayitlar, kaynaklar, bugun, ac }: { kayitlar: TakvimKaydi[]; kaynaklar: TakvimKaynagi[]; bugun: string; ac: (k: TakvimKaydi) => void }) {
  const [grup, grupYaz] = useState<KanbanGrubu>('zaman');
  const acik = kayitlar.filter((k) => !k.bitti);
  const pzt = haftaBasi(bugun);
  const sutunlar: { anahtar: string; ad: string; kaynak?: TakvimKaynagi; gec?: boolean; uyar: (k: TakvimKaydi) => boolean }[] = grup === 'zaman'
    ? [
      { anahtar: 'gec', ad: 'Geciken', gec: true, uyar: (k) => gecikti(k, bugun) },
      { anahtar: 'bugun', ad: 'Bugün', uyar: (k) => !gecikti(k, bugun) && gorunenGun(k, bugun) === bugun },
      { anahtar: 'hafta', ad: 'Bu hafta', uyar: (k) => k.tarih > bugun && k.tarih < gunEkle(pzt, 7) },
      { anahtar: 'gelecek', ad: 'Gelecek hafta', uyar: (k) => k.tarih > bugun && k.tarih >= gunEkle(pzt, 7) && k.tarih < gunEkle(pzt, 14) },
      { anahtar: 'sonra', ad: 'Sonra', uyar: (k) => k.tarih > bugun && k.tarih >= gunEkle(pzt, 14) },
    ]
    : kaynaklar.map((k) => ({ anahtar: k, ad: KAYNAK_BILGISI[k].ad, kaynak: k, uyar: (x: TakvimKaydi) => x.kaynak === k }));
  return (
    <div className="tc-takvim-kanban-kap">
      <Sekmeler etiket="Grupla" sekmeler={[{ anahtar: 'zaman', baslik: 'Zamana göre' }, { anahtar: 'kaynak', baslik: 'Kaynağa göre' }]} secili={grup} sec={grupYaz} />
      {sutunlar.length === 0 ? <BosDurum /> : (
        <div className="tc-takvim-kanban">
          {sutunlar.map((s) => {
            const l = acik.filter(s.uyar);
            return (
              <section key={s.anahtar} className="tc-takvim-sutun" data-kaynak={s.kaynak} data-gec={s.gec || undefined} aria-label={s.ad}>
                <header>
                  {s.kaynak ? <Simge ad={KAYNAK_BILGISI[s.kaynak].simge} /> : s.gec ? <Simge ad="alert" /> : null}
                  <span>{s.ad}</span><span className="mono">{l.length}</span>
                </header>
                <div className="tc-takvim-sutun-govde">
                  {l.length === 0 ? <div className="tc-takvim-sutun-bos">Kayıt yok</div> : l.map((k) => (
                    <button key={kayitAnahtari(k)} type="button" className="tc-takvim-kk" data-kaynak={k.kaynak} onClick={() => ac(k)}>
                      <span className="tc-takvim-kk-ust"><Simge ad={KAYNAK_BILGISI[k.kaynak].simge} />{KAYNAK_BILGISI[k.kaynak].ad}<span className="mono">{tarihMetni(k.tarih, bugun)}</span></span>
                      <b>{k.baslik}</b>
                      <small>{[k.ilgili, k.durum].filter(Boolean).join(' · ')}</small>
                      <span><KalanRozeti kayit={k} bugun={bugun} /></span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Ayrinti({ kayit, bugun, kapat }: { kayit: TakvimKaydi | null; bugun: string; kapat: () => void }) {
  const gezin = useNavigate();
  if (!kayit) return null;
  const b = KAYNAK_BILGISI[kayit.kaynak];
  const satirlar: [string, string][] = [['Kaynak', b.ad], ['Tarih', tarihAraligi(kayit, bugun)], ['Durum', kayit.durum]];
  if (kayit.no) satirlar.push(['No', kayit.no]);
  if (kayit.ilgili) satirlar.push(['İlgili', kayit.ilgili]);
  return (
    <Pencere acik kapat={kapat} baslik={kayit.baslik} tur="yan"
      alt={(
        <>
          <Dugme tur="birincil" simge="expand" onClick={() => { kapat(); void gezin(b.yol(kayit)); }}>{`${b.modul} ekranında aç`}</Dugme>
          <Dugme onClick={kapat}>Kapat</Dugme>
        </>
      )}>
      <div className="tc-takvim-ayrinti" data-kaynak={kayit.kaynak}>
        <div><KalanRozeti kayit={kayit} bugun={bugun} /></div>
        <dl>{satirlar.map(([a, d]) => <div key={a}><dt>{a}</dt><dd>{d}</dd></div>)}</dl>
        <p className="tc-takvim-not">{`Bu tarih ${b.modul} modülünden okunur. Takvim tarihi değiştirmez; değişiklik kaydın kendi ekranında yapılır.`}</p>
      </div>
    </Pencere>
  );
}

const KIPLER = [{ anahtar: 'ay', baslik: 'Ay' }, { anahtar: 'hafta', baslik: 'Hafta' }, { anahtar: 'gundem', baslik: 'Gündem' }] as const;
const ilkKip = (): Kip => (typeof window !== 'undefined' && window.innerWidth < 768 ? 'gundem' : 'ay');
// Kip, dönem, arama ve gizlenen kaynaklar adreste durur (`?kip=hafta&donem=2026-11-02&gizle=vergi,izin`): kaydın ekranından geri gelince
// ve sayfa yenilenince takvim aynı süzgeçle açılır (TKV-4, TAK-3).
const adrestenKip = (d: string | null): Kip | null => (d === 'ay' || d === 'hafta' || d === 'gundem' ? d : null);
const adrestenGun = (d: string | null): string | null => (d !== null && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) ? d : null);

const kaynakMi = (d: string): d is TakvimKaynagi => Object.hasOwn(KAYNAK_BILGISI, d);
const adrestenKaynaklar = (d: string | null): TakvimKaynagi[] => (d ?? '').split(',').filter(kaynakMi);

export function Takvim({ gorunum = 'takvim' }: { gorunum?: Gorunum }) {
  const bugun = tesisGunu(Date.now());
  const [adres, adresYaz] = useSearchParams();
  const kip = adrestenKip(adres.get('kip')) ?? ilkKip();
  const donem = adrestenGun(adres.get('donem')) ?? bugun;
  const ay = ayBasi(donem);
  const hafta = haftaBasi(donem);
  const adresiDegistir = (yeniKip: Kip, yeniDonem: string) => {
    adresYaz((onceki) => {
      const a = new URLSearchParams(onceki);
      a.set('kip', yeniKip);
      if (yeniDonem === bugun) a.delete('donem'); else a.set('donem', yeniDonem);
      return a;
    }, { replace: true });
  };
  const adreseYaz = (alan: 'ara' | 'gizle', deger: string) => {
    adresYaz((onceki) => {
      const a = new URLSearchParams(onceki);
      if (deger === '') a.delete(alan); else a.set(alan, deger);
      return a;
    }, { replace: true });
  };
  const kipYaz = (k: Kip) => { adresiDegistir(k, donem); };

  const kapali: ReadonlySet<TakvimKaynagi> = new Set(adrestenKaynaklar(adres.get('gizle')));
  // Kutu yerel değerden okur: adres gecikmeli işlenir, doğrudan adresten okunan kutu hızlı yazılan harfleri yutar ve imleci sona atar.
  // Adres dışarıdan değişince (menü bağı, geri tuşu) kutu adresi izler; buradaki yazmalar hep REPLACE'tir.
  const adrestekiAra = adres.get('ara') ?? '';
  const [ara, araYerelYaz] = useState(adrestekiAra);
  const konumAnahtari = useLocation().key;
  const gecisTuru = useNavigationType();
  useEffect(() => { if (gecisTuru !== 'REPLACE') araYerelYaz(adrestekiAra); }, [konumAnahtari]);
  const araYaz = (a: string) => { araYerelYaz(a); adreseYaz('ara', a); };
  const [ozet, ozetYaz] = useState<OzetSuzgeci | null>(null);
  const [secili, seciliYaz] = useState<TakvimKaydi | null>(null);

  const pencereBasi = gunEkle(bugun, -GERI_GUN);
  const pencere = useTakvim(pencereBasi, gunEkle(bugun, ILERI_GUN));
  const eskiGecikenler = useQuery({
    queryKey: anahtarlar.gecikenler(bugun),
    queryFn: () => api.get<TakvimGecikenCevabi>('/takvim/gecikenler'),
  });
  const izgaraAraligi = kip === 'hafta' ? { baslangic: hafta, bitis: gunEkle(hafta, 6) } : ayIzgarasi(ay);
  const izgaraAcik = gorunum === 'takvim' && kip !== 'gundem';
  const izgara = useQuery({
    queryKey: anahtarlar.takvim(izgaraAraligi.baslangic, izgaraAraligi.bitis),
    queryFn: () => api.get<TakvimCevabi>(`/takvim?baslangic=${izgaraAraligi.baslangic}&bitis=${izgaraAraligi.bitis}`),
    enabled: izgaraAcik,
  });

  const suz = (l: TakvimKaydi[], ozetle: boolean) =>
    l.filter((k) => !kapali.has(k.kaynak) && aramayaUyar(k, ara) && (!ozetle || ozet === null || ozeteUyar(k, ozet, bugun)));
  const kaynakDegistir = (k: TakvimKaynagi) => {
    adreseYaz('gizle', (kapali.has(k) ? [...kapali].filter((x) => x !== k) : [...kapali, k]).join(','));
  };
  const ozetSec = (s: OzetSuzgeci | null) => {
    ozetYaz(s);
    if (s !== null && gorunum === 'takvim') kipYaz('gundem');
  };
  const git = (n: number) => {
    adresiDegistir(kip, n === 0 ? bugun : kip === 'ay' ? ayEkle(ay, n) : gunEkle(hafta, 7 * n));
  };
  const haftayaGec = (g: string) => { adresiDegistir('hafta', haftaBasi(g)); };

  if (pencere.isPending || eskiGecikenler.isPending) return <Kart baslik="Takvim"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (pencere.isError || eskiGecikenler.isError) {
    return <Kart baslik="Takvim"><DurumKutusu durum="hata" yenile={() => { void pencere.refetch(); void eskiGecikenler.refetch(); }} /></Kart>;
  }
  const veri: TakvimCevabi = { ...pencere.data, kayitlar: gecikenleriEkle(pencere.data.kayitlar, eskiGecikenler.data.kayitlar, pencereBasi) };
  const tumu = suz(veri.kayitlar, false);
  const gosterilen = suz(veri.kayitlar, true).sort(siraliTarih);

  let icerik;
  if (gorunum === 'tablo') {
    icerik = <TabloGorunumu kayitlar={gosterilen} bugun={bugun} ac={seciliYaz} ara={ara} araYaz={araYaz} />;
  } else if (gorunum === 'kanban') {
    icerik = <Kanban kayitlar={gosterilen} kaynaklar={veri.kaynaklar.filter((k) => !kapali.has(k))} bugun={bugun} ac={seciliYaz} />;
  } else if (kip === 'gundem') {
    icerik = <Gundem kayitlar={gosterilen} bugun={bugun} ac={seciliYaz} />;
  } else if (izgara.isPending) {
    icerik = <DurumKutusu durum="yukleniyor" />;
  } else if (izgara.isError) {
    icerik = <DurumKutusu durum="hata" yenile={() => { void izgara.refetch(); }} />;
  } else {
    icerik = (
      <Izgara gunListesi={gunler(izgaraAraligi.baslangic, izgaraAraligi.bitis)} ay={kip === 'ay' ? ay : null} kayitlar={suz(izgara.data.kayitlar, true)}
        tatiller={new Map(izgara.data.tatiller.map((t) => [t.tarih, t.ad]))} bugun={bugun} ac={seciliYaz} haftayaGec={haftayaGec} />
    );
  }

  return (
    <Kart baslik="Takvim" simge="calendar">
      <div className="tc-takvim">
        <p className="tc-takvim-not">Siparişlerin, üretim emirlerinin, sevklerin, satın alma siparişlerinin, ölçü aletlerinin, denetimlerin, izinlerin, toplantıların, vergi beyanlarının, planlı duruşların, projelerin ve kilometre taşlarının tarihleri tek yerde. Yalnız okuma yetkiniz olan kaynaklar görünür.</p>
        <Ozet kayitlar={tumu} bugun={bugun} secili={ozet} sec={ozetSec} />
        <KaynakSeridi veri={veri} kapali={kapali} degistir={kaynakDegistir} />
        {gorunum !== 'tablo' && (
          <div className="tc-takvim-arac">
            <Girdi etiket="Ara" type="search" placeholder="No, firma, kişi ara" value={ara} onChange={(o) => araYaz(o.target.value)} />
            {gorunum === 'takvim' && (
              <div className="tc-takvim-gezinti">
                {kip !== 'gundem' && (
                  <>
                    <Dugme simge="chev-left" aria-label="Önceki" onClick={() => git(-1)} />
                    <Dugme onClick={() => git(0)}>Bugün</Dugme>
                    <Dugme simge="chev-right" aria-label="Sonraki" onClick={() => git(1)} />
                    <b className="tc-takvim-donem">{kip === 'ay' ? ayBasligi(ay) : haftaBasligi(hafta)}</b>
                  </>
                )}
                <Sekmeler etiket="Görünüm" sekmeler={KIPLER} secili={kip} sec={kipYaz} />
              </div>
            )}
          </div>
        )}
        {ozet !== null && (
          <div><Dugme simge="x" onClick={() => ozetYaz(null)}>Özet süzgecini kaldır</Dugme></div>
        )}
        {icerik}
      </div>
      <Ayrinti kayit={secili} bugun={bugun} kapat={() => seciliYaz(null)} />
    </Kart>
  );
}

export const TakvimTablo = () => <Takvim gorunum="tablo" />;
export const TakvimKanban = () => <Takvim gorunum="kanban" />;
