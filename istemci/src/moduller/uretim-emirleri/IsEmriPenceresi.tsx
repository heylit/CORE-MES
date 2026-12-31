import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { Dugme, Menu, Pencere, Sekmeler, Simge, YaziSorusu, panelKimligi, sekmeKimligi, useTelefon, useYaziIzi, type MenuOgesi } from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/kaydedilmemis-is.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { tarihMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { STATU } from './adim-durumu.ts';
import { HazirlikBolumu, type AcilimGirdisi as HazirlikGirdisi } from './AdimAcilimi.tsx';
import { gecerliStatu, gecmisMetni, hazirlikOzeti, type Adim } from './adim-tablosu.ts';
import { AdimMuayenesi } from './EmrinMuayeneleri.tsx';
import { Bekleyen, Bilgi, Bolum, FasonBolumu, MalzemeBolumu, MalzemeOzeti, gosterilen, type Satirlar } from './IsBolumleri.tsx';
import { Adetler, Duruslar, HareketKonusu, HareketListesi, KaliteKayitlari, Olcum, PlanGercek, SureDagilimi, UretimKayitlari } from './IsKonulari.tsx';
import { isSimdi, type Simdi as SimdiCumlesi } from './is-simdi.ts';
import { okunamadi, sayi, simdiGirdisi, sureYaz, useIsVerisi, type IsGirdisi, type IsVerisi } from './is-verisi.ts';
import { KontrolListesi } from './KontrolListesi.tsx';
import './kayit-refakat.css';
import './is-emri-penceresi.css';

// 5767: iş emrinin bütün bilgisi tek pencerede. Üstte iş, durum ve şimdi ne gerektiği; ortada adetler, süre ve plan; altta konular.
export type IsKonusu = 'ozet' | 'malzeme' | 'uretim' | 'fason' | 'kalite' | 'hazirlik' | 'hareketler' | 'bilgi';
export interface PencereGirdisi {
  g: IsGirdisi; hazirlik: HazirlikGirdisi; ad: string; emirNo: string; parca: { kod: string | null; ad: string } | null; adet: number; teslim: string | null;
  // Bandın durum rozeti, son durum notu (yoksa null), satırın işlem menüsü, iş paketinin adresi (terminale gitmeyen ya da açamayan için null).
  durum: ReactNode; not: ReactNode; menu: MenuOgesi[]; paket: string | null; smartes: string | null;
  // Emir geneli hazırlık maddeleri.
  genelHazirlik: ReactNode;
  // Üretim emri okunmadan önceki iş ve adetler bilinmez; cümle beklenir.
  isBekliyor: boolean;
}
export interface OpGrubu { anahtar: string; baslik: ReactNode; isler: readonly { opNo: number; no: number; ad: string; a: Adim | null }[] }

const KIMLIK = 'tc-ip';
const GIT_ADI = { malzeme: 'Malzemeye bak', hazirlik: 'Hazırlığı aç', kalite: 'Kaliteye bak' } as const;

function Simdi({ s, durum, git }: { s: SimdiCumlesi | null; durum: ReactNode; git: (() => void) | null }) {
  // Okuma bitmeden cümle kesinleşmez: sonradan değişen cümle yerine yer tutucu durur.
  if (s === null) return <div className="tc-ip-simdi" data-ton="notr" role="group" aria-label="Şimdi" aria-busy="true"><span className="tc-ip-durum">{durum}</span><p>Okunuyor…</p></div>;
  return (
    <div className="tc-ip-simdi" data-ton={s.ton} role="group" aria-label="Şimdi">
      <span className="tc-ip-durum">{durum}</span><p><b>{s.baslik}</b>{s.ek !== null && <span>{s.ek}</span>}</p>
      {s.git !== null && git !== null && <Dugme onClick={git}>{GIT_ADI[s.git]}</Dugme>}
    </div>
  );
}

const TUR_ADI = { bekleyen: 'Önceki bitince başlar', akisli: 'Önceki sürerken başlar', bagimsiz: 'Öncekini beklemez' } as const;
function BilgiKonusu({ p }: { p: PencereGirdisi }) {
  const { a, is } = p.g;
  const dolu = (s: Satirlar): Satirlar => s.filter((x) => x !== null && x[1] !== null && x[1] !== '');
  const bolumler: readonly (readonly [string, Satirlar])[] = [
    ['İş', dolu([
      ['Emir', p.emirNo], ['Parça', p.parca === null ? null : [p.parca.kod, p.parca.ad].filter((x) => x !== null).join(' ')], ['Emrin adedi', sayi(p.adet)], ['Teslim', p.teslim === null ? null : tarihMetni(p.teslim)],
      ['Operasyon', p.ad], ['Operasyon tipi', is?.tip.ad ?? null], ['Açıklama', is?.ekAciklama ?? null],
      ['Bağlılık', is === null ? null : TUR_ADI[is.bagimlilik]], ['Devir adedi', is?.devirAdedi == null ? null : sayi(is.devirAdedi)], ['İşten sonra bekleme', is?.beklemeDk == null ? null : sureYaz(Number(is.beklemeDk))],
    ])],
    ['Makine ve süre', dolu([
      ['İstasyon', is?.istasyon?.ad ?? null], ['Seçilen', is?.kaynak?.ad ?? null], ['Planlanan', is?.planPaylari !== undefined ? is.planPaylari.map((x) => `${x.kaynak.ad}: ${sayi(x.adet)}`).join(', ') : is?.planlanan?.ad ?? null],
      ['Yerine geçebilir', is === null || is.adaylar.length === 0 ? null : is.adaylar.map((x) => x.kaynak.ad).join(', ')],
      ['Ayar', is?.ayarSuresiDk == null ? null : `${sayi(is.ayarSuresiDk)} dk`], ['Adet başı', is?.birimSureDk == null ? null : `${sayi(is.birimSureDk)} dk`], ['Termin', is?.terminGun == null ? null : `${sayi(is.terminGun)} gün`],
      ['Plan', is?.planBaslangic == null ? null : `${zamanMetni(is.planBaslangic) ?? ''}${is.planBitis == null ? '' : ` – ${zamanMetni(is.planBitis) ?? ''}`}`],
      ['Yer değişimi', is?.uretimYeriDegisimi == null ? null : `${is.uretimYeriDegisimi.kisi.ad}, ${zamanMetni(is.uretimYeriDegisimi.zaman) ?? ''}`],
    ])],
    ['Terminal ve belgeler', dolu([
      ['Terminal', a.terminal == null ? null : a.terminal === 'gonderildi' ? 'Gönderildi' : 'Gönderilmedi'], ['Talimat sürümü', is?.talimatSurumu == null ? null : String(is.talimatSurumu)], ['SmartES', p.smartes],
      ['Geçmiş giriş', is?.gecmisGiris == null ? null : `${is.gecmisGiris.giren.ad}, ${zamanMetni(is.gecmisGiris.zaman) ?? ''}`],
    ])],
  ];
  return (
    <div className="tc-ip-izgara">
      {bolumler.map(([ad, s]) => s.length > 0 && <Bolum key={ad} ad={ad}><Bilgi satirlar={s} /></Bolum>)}
      {p.paket !== null && <Bolum ad="İş paketi"><p className="tc-ip-paket">Takım listesi, NC programı ve çizim iş paketindedir.</p><Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={p.paket}><Simge ad="box" boyut="k" />İş paketini aç</Link></Bolum>}
      {a.gecmis.length > 0 && <Bolum ad="Elle değişiklikler"><ul className="tc-ip-lotlar">{a.gecmis.map((x, i) => <li key={`${x.zaman}-${String(i)}`}>{gecmisMetni(x)} <small>{x.kisiAdi ?? 'Kişi'}, {zamanMetni(x.zaman)}{x.not === null ? '' : `, ${x.not}`}</small></li>)}</ul></Bolum>}
    </div>
  );
}

function OzetKonusu({ p, v, banttaHazirlik, git }: { p: PencereGirdisi; v: IsVerisi; banttaHazirlik: boolean; git: (k: IsKonusu) => void }) {
  const { g } = p;
  const telefon = useTelefon();
  return (
    <div className="tc-ip-iki">
      <div className="tc-ip-sutun">
        {g.a.durum !== 'tamam' && g.a.durum !== 'iptal' && <Bekleyen g={g} v={v} hazirlikAc={banttaHazirlik ? null : () => { git('hazirlik'); }} />}
        {g.a.fason && g.is !== null && <FasonBolumu is={g.is} a={g.a} />}
        {g.a.durum === 'tamam' ? <MalzemeBolumu g={g} v={v} /> : <MalzemeOzeti v={v} ac={() => { git('malzeme'); }} />}
        <SureDagilimi g={g} v={v} />
        {p.not !== null && <Bolum ad="Son durum notu"><div className="tc-ip-not">{p.not}</div></Bolum>}
      </div>
      {v.emriOkur && <Bolum ad="Son hareketler" sinif="tc-ip-hareketler"><HareketListesi g={g} v={v} ilk={telefon ? 3 : 5} hepsi={() => { git('hareketler'); }} /></Bolum>}
    </div>
  );
}

// Konu değişince içindeki yazı kaybolur; yazılıp kaydedilmemişse pencere önce buradan sorar. Kendi pencerelerinde yazılanı o pencereler sorar.
function KonuKabi({ konu, ad, bekci, children }: { konu: string; ad: string; bekci: { current: () => boolean }; children: ReactNode }) {
  const kutu = useRef<HTMLDivElement>(null);
  const { yazildi, bak } = useYaziIzi(kutu, true, true, true);
  useAyrilmaUyarisi(ad, yazildi);
  useEffect(() => { bekci.current = bak; return () => { bekci.current = () => false; }; }, [bak, bekci]);
  // Vazgeç alanı kaldırır ama bu kabı yeniden çizdirmez; basıştan sonra yeniden bakılır.
  const sonraBak = () => { setTimeout(() => { if (kutu.current !== null) bak(); }, 0); };
  return <div ref={kutu} className="tc-ip-konu" onClickCapture={sonraBak} role="tabpanel" id={panelKimligi(KIMLIK, konu)} aria-labelledby={sekmeKimligi(KIMLIK, konu)}>{children}</div>;
}

const malzemeHareketi = (s: UretimAkisiSatiri): boolean => s.asama === 'malzeme' || s.asama === 'stok';
interface Konu { anahtar: IsKonusu; baslik: string; simge: SimgeAdi; sayi?: number; icerik: ReactNode }
function konulari(p: PencereGirdisi, v: IsVerisi, s: SimdiCumlesi | null, git: (k: IsKonusu) => void): Konu[] {
  const { g, hazirlik: h } = p;
  const { a, is } = g;
  const hz = hazirlikOzeti(a, g.mg.acik);
  const bekliyor = a.durum === 'bekliyor';
  const malzemeHareketleri = v.satirlar.some(malzemeHareketi);
  const malzemeVar = !a.fason && (gosterilen(v.bu).length > 0 || okunamadi(v.malzeme) || malzemeHareketleri);
  // Yazabilen kişi boş listeye madde ekler; konu ona hep açıktır.
  const kaliteVar = (v.kalite?.balonlar.length ?? 0) > 0 || a.liste.length > 0 || h.yazilir || v.bekleyen > 0 || v.hurda > 0 || a.muayene === true || v.satirlar.some((x) => x.asama === 'kalite');
  const uretimVar = is !== null && !a.fason && a.durum !== 'bekliyor' && (is.baslama !== null || a.durum === 'calisiyor');
  const konu = (ad: Konu | false): Konu[] => (ad === false ? [] : [ad]);
  return [
    { anahtar: 'ozet', baslik: 'Özet', simge: 'home', icerik: <OzetKonusu p={p} v={v} banttaHazirlik={s?.git === 'hazirlik'} git={git} /> },
    ...konu(malzemeVar && { anahtar: 'malzeme', baslik: 'Malzeme', simge: 'box', sayi: v.eksik.length, icerik: (
      <div className="tc-ip-iki"><div className="tc-ip-sutun"><MalzemeBolumu g={g} v={v} /></div>
        {malzemeHareketleri && <Bolum ad="Malzeme hareketleri" sinif="tc-ip-hareketler"><HareketListesi g={g} v={v} uyar={malzemeHareketi} /></Bolum>}</div>
    ) }),
    ...konu(a.fason && is !== null && (is.fason?.gonderilen ?? 0) > 0 && { anahtar: 'fason', baslik: 'Fason', simge: 'truck', icerik: (
      <div className="tc-ip-iki"><div className="tc-ip-sutun"><FasonBolumu is={is} a={a} /></div><Bolum ad="Gidiş ve dönüşler" sinif="tc-ip-hareketler"><HareketListesi g={g} v={v} uyar={(x) => x.asama === 'fason'} /></Bolum></div>
    ) }),
    ...konu(uretimVar && { anahtar: 'uretim', baslik: 'Üretim', simge: 'gauge', icerik: (
      <div className="tc-ip-iki"><div className="tc-ip-sutun"><PlanGercek is={is} v={v} /><SureDagilimi g={g} v={v} /></div>
        <div className="tc-ip-sutun">{v.kayitBekliyor || okunamadi(v.kayit) ? <Bolum ad="Üretim kayıtları"><HareketListesi g={g} v={v} /></Bolum> : <><UretimKayitlari is={is} v={v} /><Duruslar g={g} v={v} /></>}</div></div>
    ) }),
    ...konu(kaliteVar && { anahtar: 'kalite', baslik: 'Kalite', simge: 'ruler', sayi: v.bekleyen, icerik: (
      <div className="tc-ip-iki"><div className="tc-ip-sutun"><Olcum v={v} /><KaliteKayitlari v={v} /></div>
        <div className="tc-ip-sutun"><KontrolListesi emirId={g.emirId} adim={a} yazar={h.yazilir} sablonVar={h.v.yetki.sablon} />{a.muayene === true && <AdimMuayenesi emirId={g.emirId} isEmriId={a.isEmriId} opNo={a.opNo} bitti={a.durum === 'tamam'} />}</div></div>
    ) }),
    { anahtar: 'hazirlik', baslik: 'Hazırlık', simge: 'clipboard-check', sayi: hz.surer && bekliyor ? hz.sorunlu.filter((m) => m.madde !== 'malzeme').length : 0, icerik: <>{p.genelHazirlik}<HazirlikBolumu g={h} /></> },
    ...konu(v.emriOkur && { anahtar: 'hareketler', baslik: 'Hareketler', simge: 'list', icerik: <HareketKonusu g={g} v={v} /> }),
    { anahtar: 'bilgi', baslik: 'Bilgi', simge: 'file', icerik: <BilgiKonusu p={p} /> },
  ];
}

export function IsEmriPenceresi({ p, gruplar, sec, konu, konuDegistir, kapat }: {
  p: PencereGirdisi;
  // Emrin operasyonları, alt parçalı emirde parçalarına göre; süzgeç listeyi daraltmaz.
  gruplar: readonly OpGrubu[];
  sec: (opNo: number) => void; konu: IsKonusu; konuDegistir: (k: IsKonusu) => void; kapat: () => void;
}) {
  const { g } = p;
  const { a, is } = g;
  const v = useIsVerisi(g);
  const telefon = useTelefon();
  const kap = useRef<HTMLDivElement>(null);
  const sekmeler = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLElement>(null);
  const bekci = useRef<() => boolean>(() => false);
  const [bekleyen, bekleyenYaz] = useState<{ yap: () => void } | null>(null);
  const sor = (yap: () => void) => { if (bekci.current()) bekleyenYaz({ yap }); else yap(); };

  const git = (k: IsKonusu) => {
    if (k === acik.anahtar) return;
    sor(() => {
      konuDegistir(k);
      const govde = kap.current; const s = sekmeler.current;
      // Aşağıdayken konu değişince şerit üstte, içerik başından görünür.
      if (govde !== null && s?.nextElementSibling instanceof HTMLElement) { const ust = s.nextElementSibling.offsetTop - s.offsetHeight; if (govde.scrollTop > ust) govde.scrollTo({ top: ust }); }
    });
  };
  const s = p.isBekliyor || v.cumleBekliyor ? null : isSimdi(simdiGirdisi(g, v));
  const konular = konulari(p, v, s, (k) => { git(k); });
  // Öteki işte olmayan konudan gelindiyse özet açılır; seçim durur ki dönünce aynı konu gelsin.
  const acik = konular.find((k) => k.anahtar === konu) ?? konular[0]!;
  useEffect(() => {
    kap.current?.scrollTo?.({ top: 0 });
    liste.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [a.opNo]);

  const sirali = gruplar.flatMap((x) => x.isler);
  const sira = sirali.findIndex((x) => x.opNo === a.opNo);
  const gec = (opNo: number | undefined) => { if (opNo !== undefined && opNo !== a.opNo) sor(() => { sec(opNo); }); };
  const makine = is?.kaynak?.ad ?? is?.istasyon?.ad ?? null;
  const hedefKonu = s?.git == null || s.git === acik.anahtar || !konular.some((k) => k.anahtar === s.git) ? null : s.git;
  const alt = telefon ? [p.parca?.ad ?? null, makine] : [p.emirNo, p.parca === null ? null : [p.parca.kod, p.parca.ad].filter((x) => x !== null).join(' '), makine];
  const kapatSor = () => { sor(kapat); };
  return (
    <>
      <Pencere acik tur="yan" kapat={kapatSor} baslik={p.ad} yaziSorusu={false} ust={(
        <header className="tc-pencere-ust tc-ip-ust">
          <div className="tc-pencere-ad"><h2 className="tc-pencere-baslik">{p.ad}</h2><p className="tc-pencere-altbaslik">{alt.filter((x) => x !== null).join(' · ')}</p></div>
          <span className="tc-ip-eylem">
            {p.paket !== null && !telefon && <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={p.paket} title="Takım listesi, NC programı ve çizim"><Simge ad="box" boyut="k" />İş paketi</Link>}
            <button type="button" className="tc-pencere-kapat" data-gezi="" aria-label="Önceki operasyon" title="Önceki operasyon" disabled={sira <= 0} onClick={() => { gec(sirali[sira - 1]?.opNo); }}><Simge ad="chev-left" /></button>
            <button type="button" className="tc-pencere-kapat" data-gezi="" aria-label="Sonraki operasyon" title="Sonraki operasyon" disabled={sira >= sirali.length - 1} onClick={() => { gec(sirali[sira + 1]?.opNo); }}><Simge ad="chev-right" /></button>
            {p.menu.length > 0 && <Menu etiket={`${p.ad} işlemleri`} ogeler={p.menu} />}
            <button type="button" className="tc-pencere-kapat" aria-label="Kapat" onClick={kapatSor}><Simge ad="x" /></button>
          </span>
        </header>
      )}>
        <div className="tc-ip">
          <nav className="tc-ip-isler" aria-label="Emrin operasyonları" ref={liste}>
            {gruplar.map((x) => (
              <div key={x.anahtar} className="tc-ip-grup">
                {x.baslik !== null && <div className="tc-ip-grup-bas">{x.baslik}</div>}
                <ol>{x.isler.map((o) => {
                  const st = o.a === null ? null : STATU[gecerliStatu(o.a)];
                  return (
                    <li key={o.opNo}><button type="button" aria-current={o.opNo === a.opNo ? 'true' : undefined} data-ton={st?.ton} title={o.ad} onClick={() => { gec(o.opNo); }}>
                      <b>{o.no}</b><span>{o.ad}</span>{st !== null && <small><Simge ad={st.simge} boyut="k" />{o.a!.yapilan > 0 ? `${sayi(o.a!.yapilan)} / ${sayi(o.a!.hedef)}` : st.ad}</small>}
                    </button></li>
                  );
                })}</ol>
              </div>
            ))}
          </nav>
          <div className="tc-ip-ana" ref={kap}>
            <div className="tc-ip-bas">
              <Simdi s={s} durum={p.durum} git={hedefKonu === null ? null : () => { git(hedefKonu); }} />
              <Adetler g={g} v={v} />
            </div>
            <div className="tc-ip-sekmeler" ref={sekmeler}><Sekmeler etiket="İş emri konuları" kimlik={KIMLIK} secili={acik.anahtar} sec={git} sekmeler={konular.map(({ icerik: _, ...k }) => k)} /></div>
            <KonuKabi key={`${String(a.isEmriId)}-${acik.anahtar}`} konu={acik.anahtar} ad={p.ad} bekci={bekci}>{acik.icerik}</KonuKabi>
          </div>
        </div>
      </Pencere>
      {bekleyen !== null && <YaziSorusu don={() => { bekleyenYaz(null); }} cik={() => { bekleyenYaz(null); bekleyen.yap(); }} />}
    </>
  );
}
