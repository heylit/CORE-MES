import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, Menu, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { ADIM_DURUMU_YAZ, STATU } from './adim-durumu.ts';
import {
  OBEK, OBEKLER, ACIK, elleDegeri, erisilebilirAd, gecerliStatu, maddeGorunumu as cipGorunumu, type Adim, type Obek,
} from './adim-tablosu.ts';
import { AdimAcilimi } from './AdimAcilimi.tsx';
import { useAdimSatirEki } from './AdimSatiri.tsx';
import { MADDE, halGorunumu } from './hazirlik-bilgisi.ts';
import { maddeGorunumu, useHazirlikMaddeleri } from './hazirlik-maddeleri.ts';
import { HazirlikProjesiDugmesi } from './HazirlikProjesi.tsx';
import { SmartesAdimRozeti, SMARTES_DURUM_TONU } from './SmartesRozeti.tsx';
import { FasonGkkOzeti, OtomatikKontrolRozeti, dalMetni, fasonMu, yerMetni } from './UretimYerleri.tsx';
import './uretim-emirleri.css';
import './adim-tablosu.css';

// Adımlar ve hazırlık, tek tablo (3581): her adım tek satır (OP, adım, makine · istasyon, başlangıç, durum, hazırlık, SmartES, sabit yuvalar);
// ayrıntı satırın hemen altında açılır. Emir sayfası (Reçete ve Rota'nın adım listesiyle) ve Adım Durumu sayfası aynı bileşeni çizer:
// satırları ilki verir (alt emir, ek adım, plan saati onda), ikincisi vermezse adım durumundan türer.
export interface TabloSatiri {
  opNo: number;
  ad: ReactNode;
  // Erişilebilir ad ve satırın düz yazısı (dal etiketi ve rozet olmadan).
  adMetni: string;
  fason: boolean;
  // Ek adımın türü ("Rework" gibi); rotadaki adımda null.
  ekEtiketi: string | null;
  // "Makine · istasyon" ve başlangıç; planı yoksa null ("–" yazılır).
  yer: string | null;
  baslangic: string | null;
  // Adım durumu okunamayan satırın kendi durum rozeti.
  yedek: ReactNode;
  // Bu satırın önüne ek adım girebilir mi (başlamamış adım); yer önceki adımın op numarasıdır (emrin başı 0).
  ekle: { yer: number; baslik: string } | null;
  // Satırın kendi yuvası (başlamamış ek adımı kaldır) ve ayrıntıya eklenecek süre özeti.
  kaldir?: ReactNode;
  alt?: ReactNode;
}
// Ek adım kipi: "Adım ekle" ile etiketli yerler belirir; seçilen yerin altında form açılır.
export interface EklemeYuvasi { acik: number | null; ac: (yer: number) => void; panel: ReactNode }
// ustKayit (4282): partilere dağıtılmış ana emir; adımları partilerde yürür, satırlar hazırlık ve durum yerine "Partilerde" yazar.
export type AdimTablosuYuvasi = (girdi: { satirlar: readonly TabloSatiri[]; ekleme?: EklemeYuvasi; ustKayit?: boolean }) => ReactNode;

const SUTUN = 8;
const kisaZaman = (iso: string): string => new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function AdimTablosu({ emirId, malzemeNo, satirlar: dis, ekleme, ustKayit = false }: {
  emirId: number; malzemeNo?: number | null; satirlar?: readonly TabloSatiri[]; ekleme?: EklemeYuvasi; ustKayit?: boolean;
}) {
  const eki = useAdimSatirEki(emirId, malzemeNo);
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const [adres] = useSearchParams();
  const kimlik = useId();
  const mg = maddeGorunumu(useHazirlikMaddeleri().data?.maddeler);
  const [filtre, filtreYaz] = useState<Obek | null>(null);
  const [kip, kipYaz] = useState(false);
  // Açık satırlar op numarasıyla; değer çipe basılan madde (odak). Adres `op` ile bir satır açık gelir (Arkon özeti buraya gider).
  const [acik, acikYaz] = useState<ReadonlyMap<number, HazirlikMaddesi | null>>(() => {
    const op = Number(adres.get('op'));
    return Number.isInteger(op) && op > 0 ? new Map([[op, null]]) : new Map();
  });
  const v = eki.durum.data;
  const yazilir = islemler.includes(ADIM_DURUMU_YAZ) && v !== undefined && ACIK.has(v.durum);
  const emirAcik = v !== undefined && ACIK.has(v.durum);
  const muafVerir = islemler.includes('uretim-emirleri.hazirlik-muaf') && emirAcik;
  const dagitir = islemler.includes('projeler.hazirlik-dagit') && emirAcik;
  const sutun = eki.adimliOkur ? SUTUN : SUTUN - 1;
  const okunuyor = eki.durumOkur && eki.durum.isPending;
  const hata = eki.durumOkur && eki.durum.isError;

  const adimlar = v?.adimlar ?? [];
  const turetilen: TabloSatiri[] = adimlar.map((a) => {
    const is = eki.satir(a.opNo).isEmri;
    return {
      opNo: a.opNo, adMetni: a.ad, fason: a.fason, ekEtiketi: null,
      // Çok katmanlı emirde alt parçanın adımı dal etiketiyle (1787c); fasonun arkasına sunucunun koyduğu GKK adımı etiketiyle (1208).
      ad: (
        <>
          {a.ad}
          {is !== null && <OtomatikKontrolRozeti adim={is} />}
          {is?.dal != null && <> <Rozet ton="bilgi">{is.dal.ad}</Rozet> <small>{dalMetni(is.dal)}</small></>}
        </>
      ),
      yer: [is?.kaynak?.ad ?? null, is?.istasyon?.ad ?? null].filter((x) => x !== null).join(' · ') || null,
      baslangic: is?.baslama != null ? kisaZaman(is.baslama) : null, yedek: null, ekle: null,
    };
  });
  const satirlar = dis ?? turetilen;
  const adimBul = (opNo: number): Adim | null => adimlar.find((x) => x.opNo === opNo) ?? null;
  const sayac = (o: Obek) => adimlar.filter((a) => OBEK[gecerliStatu(a)] === o).length;
  const gorunen = filtre === null ? satirlar : satirlar.filter((s) => { const a = adimBul(s.opNo); return a !== null && OBEK[gecerliStatu(a)] === filtre; });
  const eklemeAcik = ekleme !== undefined && (kip || ekleme.acik !== null) && filtre === null;
  const eklenebilir = ekleme !== undefined && satirlar.some((s) => s.ekle !== null);
  const acimId = (opNo: number) => `${kimlik}-acilim-${String(opNo)}`;
  // Panel açılınca görünür olsun ve odak oraya geçsin (dar ekranda panel satırın altında kalır).
  const odakIste = useRef<number | null>(null);
  useEffect(() => {
    const op = odakIste.current; if (op === null) return;
    odakIste.current = null;
    const kok = document.getElementById(`${kimlik}-acilim-${String(op)}`); const bolge = kok?.querySelector<HTMLElement>('[role="region"]');
    bolge?.scrollIntoView?.({ block: 'nearest' }); bolge?.focus({ preventScroll: true });
  }, [acik, kimlik]);
  const ac = (opNo: number, madde: HazirlikMaddesi | null) => acikYaz((o) => {
    if (!(o.has(opNo) && o.get(opNo) === madde)) odakIste.current = opNo;
    const y = new Map(o);
    if (y.has(opNo) && y.get(opNo) === madde) y.delete(opNo); else y.set(opNo, madde);
    return y;
  });
  const genel = v === undefined ? [] : v.hazirlik.maddeler.filter((m) => !m.isEmriDuzeyi && mg.acik(m.madde) && ['tamam', 'eksik', 'muaf'].includes(m.durum));

  // 4285: satırda yalnız o adımda gereken maddeler sayılır; "gerekmez" maddeler satırda yer tutmaz (adım başına 28 maddeden çoğu gerekmez).
  // Sorunlu madde adıyla çip olur ve ayrıntıyı o maddeye odaklı açar; bitmiş adımın hazırlığı artık iş bekletmez, satırda sorun sayılmaz.
  const matris = (a: Adim, opNo: number, statu: ReturnType<typeof gecerliStatu> | null) => {
    const l = a.maddeler.filter((m) => mg.acik(m.madde) && (m.hal !== 'gerekmez' || elleDegeri(a, m.madde) !== null));
    const sorunlu = l.filter((m) => m.hal === 'eksik' || elleDegeri(a, m.madde) !== null && cipGorunumu(a, m).ton !== 'tamam');
    const hazir = l.length - sorunlu.length;
    // Durum sütunu "Terminale gönderilmedi" diyorsa aynı eksik çip olarak yinelenmez; sayıda kalır.
    const cipler = statu === 'yayin' ? sorunlu.filter((m) => m.madde !== 'yayin') : sorunlu;
    if (statu === 'bitti') return <span className="tc-at-hz-bitti"><Simge ad="check" boyut="k" />Adım bitti</span>;
    // 4479 D3: iptal edilen adımın eksik hazırlığı artık iş bekletmez; çip gürültü olur.
    if (statu === 'iptal') return <span className="tc-at-hz-bitti"><Simge ad="x" boyut="k" />Adım iptal edildi</span>;
    if (l.length === 0) return <span className="tc-at-hz-bitti">Bu adımda madde yok</span>;
    return (
      <span className="tc-at-hz">
        <span className="tc-at-hz-sayi" data-ton={sorunlu.length === 0 ? 'tamam' : 'hata'}>
          <Simge ad={sorunlu.length === 0 ? 'check' : 'alert'} boyut="k" />{String(hazir)}/{String(l.length)} hazır
        </span>
        {cipler.length > 0 && (
          <span className="tc-at-cipler" role="group" aria-label={`OP ${String(opNo)} eksik hazırlık`}>
            {cipler.map((m) => {
              const g = cipGorunumu(a, m);
              return (
                <button key={m.madde} type="button" className="tc-at-cip" data-ton={g.ton} data-elle={g.elle === null ? undefined : ''}
                  aria-expanded={acik.get(opNo) === m.madde} aria-controls={acimId(opNo)} title={`${MADDE[m.madde].ad}: ${g.ad}`}
                  aria-label={`OP ${String(opNo)} ${erisilebilirAd(a, m)}. Ayrıntıyı aç`} onClick={() => ac(opNo, m.madde)}>
                  <Simge ad={g.simge} boyut="k" />{mg.kisa(m.madde, MADDE[m.madde].kisa)}
                </button>
              );
            })}
          </span>
        )}
      </span>
    );
  };

  const satirCiz = (s: TabloSatiri, i: number) => {
    const a = adimBul(s.opNo);
    const bilgi = eki.satir(s.opNo);
    // Üretim yerini değiştirme emrin ana yerinde (Reçete ve Rota köprüsü) açılır (3003 a); Adım Durumu sayfasında ve köprüsüz emir sayfasında yoktur.
    // Üst kayıt üretmez: adımının yeri ya da fasonu partilerde değişir.
    const menu = dis === undefined || ustKayit ? [] : bilgi.menu;
    const acikMi = !ustKayit && a !== null && acik.has(s.opNo);
    const statu = a === null ? null : gecerliStatu(a);
    const sm = bilgi.smartes;
    const smartesDar = sm !== null && (sm.durum === 'durdu' || sm.durum === 'yeniden-denenecek' || sm.durum === 'guncelleme-bekliyor');
    const ekleYeri = s.ekle;
    return (
      <Fragment key={`${String(i)}-${String(s.opNo)}`}>
        {eklemeAcik && ekleme && ekleYeri !== null && ekleme.acik !== ekleYeri.yer && (
          <tr className="tc-at-ekle">
            <td colSpan={sutun}>
              <Dugme className="tc-at-ekle-dugme" simge="plus" aria-label={`Buraya ekle: ${ekleYeri.baslik}`} onClick={() => ekleme.ac(ekleYeri.yer)}>Buraya ekle · {ekleYeri.baslik}</Dugme>
            </td>
          </tr>
        )}
        {ekleme && ekleYeri !== null && ekleme.acik === ekleYeri.yer && <tr className="tc-at-ekle-panel"><td colSpan={sutun}>{ekleme.panel}</td></tr>}
        <tr className="tc-at-satir" data-obek={statu === null ? undefined : OBEK[statu]} data-acik={acikMi || undefined}>
          <th scope="row" className="tc-at-op"><span className="tc-emir-kod">{s.opNo}</span></th>
          <td className="tc-at-adim">
            <span className="tc-at-adim-ad">{s.ad}</span>
            {/* 4298: köprünün satırı rotadan gelir; dış kontrol adımının türü emrin adımından okunur. */}
            {dis !== undefined && bilgi.isEmri !== null && <OtomatikKontrolRozeti adim={bilgi.isEmri} />}
            {(s.yer !== null || s.baslangic !== null) && <small className="tc-at-adim-alt">{[s.yer, s.baslangic].filter((x) => x !== null).join(' · ')}</small>}
            {(s.fason || a?.fason === true) && <Rozet ton="pasif" gorunum="cizgi">Fason</Rozet>}
            {s.ekEtiketi !== null && <Rozet ton="bilgi" gorunum="cizgi">{s.ekEtiketi}</Rozet>}
          </td>
          <td className="tc-at-yer">{s.yer ?? '–'}</td>
          <td className="tc-at-bas">{s.baslangic ?? '–'}</td>
          <td className="tc-at-durum">
            {ustKayit ? <Rozet ton="pasif" gorunum="cizgi"><Simge ad="layers" boyut="k" />Partilerde</Rozet> : a !== null && statu !== null ? (
              <>
                <Rozet ton={STATU[statu].ton}><Simge ad={STATU[statu].simge} boyut="k" />{STATU[statu].ad}</Rozet>
                {a.elle !== null && <b className="tc-at-elle-e" role="img" aria-label={`Elle yazıldı: ${a.elle.kisiAdi ?? 'kişi'}`} title={`Elle: ${a.elle.kisiAdi ?? 'kişi'}`}>E</b>}
                {smartesDar && sm?.durum != null && <span className="tc-at-smartes-dar"><Rozet ton={SMARTES_DURUM_TONU[sm.durum]}>SmartES: {sm.durum === 'durdu' ? 'Durdu' : 'Yeniden denenecek'}</Rozet></span>}
              </>
            ) : s.yedek}
            {bilgi.isEmri !== null && (fasonMu(bilgi.isEmri) || bilgi.isEmri.kontrolDisi === true) && (
              <small className="tc-at-alt">{yerMetni(bilgi.isEmri)}{bilgi.isEmri.kontrolDisi === true && bilgi.isEmri.terminGun !== null ? ` · bekleme ${String(bilgi.isEmri.terminGun)} gün` : ''}</small>
            )}
            {/* 4477: GKK'ya dönen fasonda karar bekleyen ve karar özeti. */}
            {bilgi.isEmri?.karantinaGkk === true && (bilgi.isEmri.fason?.gonderilen ?? 0) > 0 && <FasonGkkOzeti isEmriId={bilgi.isEmri.id} />}
            {/* 1787c ve K21 a: ilk parça kararı bekleyen sayım ve eksik alt parça adımın yanında görünür; alt parça engel değil uyarıdır. */}
            {bilgi.isEmri?.kararBekliyor ? <small className="tc-at-alt">Karar bekleyen {bilgi.isEmri.kararBekliyor}</small> : null}
            {/* 4366 a: önceki adımın beklemesi sürüyorsa bitişi; adım bitmeden başlatma terminal kuralıyla sorulur. */}
            {bilgi.isEmri?.beklemeBitisi ? <Rozet ton="bilgi" gorunum="cizgi"><Simge ad="clock" boyut="k" />{`Bekleme bitişi ${zamanMetni(bilgi.isEmri.beklemeBitisi)}`}</Rozet> : null}
            {(bilgi.isEmri?.eksikAltParcalar ?? []).map((p) => (
              <Rozet key={p.ad} ton="uyari">{`Alt parça bekleniyor: ${p.ad} ${p.malzeme.kod ?? p.malzeme.ad}`}</Rozet>
            ))}
          </td>
          <td className="tc-at-hazirlik">
            {ustKayit ? <span className="tc-at-hz-bitti">Hazırlık partilerde</span> : a !== null ? matris(a, s.opNo, statu)
              : okunuyor ? <span className="tc-at-bekle" aria-busy="true" role="status">Okunuyor…</span>
                : hata ? <span className="tc-at-bekle">Okunamadı</span> : '–'}
          </td>
          {eki.adimliOkur && <td className="tc-at-smartes"><SmartesAdimRozeti adim={sm} hata={eki.smartes.hata} /></td>}
          <td className="tc-at-yuva">
            <span className="tc-at-yuvalar">
              <span className="tc-at-yuva-kaldir">{s.kaldir}</span>
              <span className="tc-at-yuva-menu">{menu.length > 0 && <Menu etiket={`OP ${String(s.opNo)} ${s.adMetni} işlemleri`} ogeler={menu} />}</span>
              <span className="tc-at-yuva-ac">
                {a !== null && !ustKayit && (
                  <Dugme simge={acikMi ? 'down' : 'chev-right'} aria-expanded={acikMi} aria-controls={acimId(s.opNo)}
                    aria-label={`OP ${String(s.opNo)} ${s.adMetni} ayrıntısı`} onClick={() => ac(s.opNo, null)} />
                )}
              </span>
            </span>
          </td>
        </tr>
        {acikMi && a !== null && v !== undefined && (
          <tr className="tc-at-acilim" id={acimId(s.opNo)}>
            <td colSpan={sutun}>
              <div role="region" tabIndex={-1} aria-label={`OP ${String(s.opNo)} ${s.adMetni} ayrıntısı`}>
                <AdimAcilimi emirId={emirId} v={v} adim={a} bilgi={bilgi} yer={s.yer} baslangic={s.baslangic} ek={s.alt} odak={acik.get(s.opNo) ?? null}
                  yazilir={yazilir} muafVerir={muafVerir} islemler={islemler} mg={mg} smartesOkunamadi={eki.smartes.hata} />
              </div>
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <section className="tc-at" aria-label="Adımlar ve hazırlık">
      {hata && <DurumKutusu durum="hata" mesaj="Adım durumu alınamadı." yenile={eki.durum.refetch} />}
      {v !== undefined && !ustKayit && (
        <div className="tc-at-ust">
          <ul className="tc-at-sayaclar" aria-label="Adım özeti">
            {OBEKLER.filter((o) => sayac(o.obek) > 0 || filtre === o.obek).map((o) => (
              <li key={o.obek}>
                <button type="button" className="tc-at-sayac" aria-pressed={filtre === o.obek} disabled={sayac(o.obek) === 0 && filtre !== o.obek}
                  onClick={() => filtreYaz(filtre === o.obek ? null : o.obek)}>
                  <Rozet ton={sayac(o.obek) === 0 ? 'pasif' : o.ton} gorunum={o.cizgi ? 'cizgi' : 'dolu'}><Simge ad={o.simge} boyut="k" />{o.ad}</Rozet><b>{sayac(o.obek)}</b>
                </button>
              </li>
            ))}
            {filtre !== null && <li><Dugme simge="x" onClick={() => filtreYaz(null)}>Süzgeci kaldır</Dugme></li>}
          </ul>
          {eklenebilir && <Dugme simge={kip ? 'check' : 'plus'} aria-pressed={kip} onClick={() => kipYaz(!kip)}>{kip ? 'Eklemeyi bitir' : 'Adım ekle'}</Dugme>}
        </div>
      )}
      {v === undefined && eklenebilir && <div className="tc-at-ust"><Dugme simge={kip ? 'check' : 'plus'} aria-pressed={kip} onClick={() => kipYaz(!kip)}>{kip ? 'Eklemeyi bitir' : 'Adım ekle'}</Dugme></div>}
      {v !== undefined && !ustKayit && (genel.length > 0 || dagitir) && (
        <div className="tc-at-genel" role="group" aria-label="Emir geneli hazırlık">
          <b>Emir geneli</b>
          {genel.map((m) => {
            const g = halGorunumu(m.madde, m.durum);
            return (
              <span key={m.madde} className="tc-at-genel-madde">
                <Rozet ton={g.ton}><Simge ad={g.simge} boyut="k" />{mg.kisa(m.madde, MADDE[m.madde].kisa)}</Rozet>
                <small>{MADDE[m.madde].sahip}</small>
              </span>
            );
          })}
          {dagitir && <span className="tc-at-genel-sag"><HazirlikProjesiDugmesi emirId={emirId} /></span>}
        </div>
      )}
      {dis === undefined && okunuyor && <DurumKutusu durum="yukleniyor" />}
      {satirlar.length === 0 && !okunuyor ? <DurumKutusu durum="bos" mesaj="Bu emrin adımı yok." /> : (
        gorunen.length === 0 && satirlar.length > 0
          ? <p className="tc-emir-not">Bu süzgece uyan adım yok.</p>
          : (
            <>
            <div className="tc-at-kap">
              <table className="tc-at-tablo">
                <caption className="tc-gizli-etiket">Adımlar ve hazırlık</caption>
                <thead>
                  <tr>
                    <th scope="col">OP</th><th scope="col">Adım</th><th scope="col" className="tc-at-yer">Makine · istasyon</th><th scope="col" className="tc-at-bas">Başlangıç</th>
                    <th scope="col">Durum</th><th scope="col">Hazırlık</th>{eki.adimliOkur && <th scope="col" className="tc-at-smartes">SmartES</th>}<th scope="col"><span className="tc-gizli-etiket">İşlemler</span></th>
                  </tr>
                </thead>
                <tbody>{gorunen.map(satirCiz)}</tbody>
              </table>
            </div>
            </>
          )
      )}
      {eki.pencere}
    </section>
  );
}
