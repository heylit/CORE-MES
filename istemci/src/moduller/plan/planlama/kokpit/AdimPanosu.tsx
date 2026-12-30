import { useLayoutEffect, useRef, useState } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { bolunemezNedeni } from './ElleBol.tsx';
import { adimKimligi, adimPaylari, aqlYazisi, durumYazisi, payIlerlemeYazisi, payNedeni, payYazisi, sureYaz, type KokpitEmri, type KokpitIsi, type KokpitModeli } from './kurallar.ts';
import { HazirlikAyrintisi, HazirlikCipi } from './HazirlikPanosu.tsx';
import { isHazirligi, useHazirlik } from './hazirlik.ts';
import { ilerlemeOzeti, komsuOzeti, tezgahSecenekleri, type AdimSayimi, type TasimaTahmini } from './pano.ts';
import { bitisYazisi } from './tablo.ts';
import { baslikAdi } from './yogunluk.ts';

// 3663, 3808: adım bilgi panosu. Seçili adımda çubuğun altında 3 satırlık küçük kart (kip "kart"; "Ayrıntı" ile sağ kenarda tam içerik, kip "kenar"), telefonda alt sayfa (kip "sayfa":
// 3 satırla başlar, "Ayrıntı" ile tam içeriğe genişler), sürüklerken sabit köşede (kip "surukle", fareyi tutmaz). Pano bilgidir: düğmeleri yalnız kartı kapatmak, ayrıntıyı açmak ve
// bölünmüş adımda "Böl" / "Bölmeyi yönet" (3681) ile "Birleştir" (3751) içindir. Sunucu cevabı gelene kadar sürükleme rakamları istemci tahminidir ve "tahmin" etiketi taşır.
export interface AdimPanosuOzellikleri {
  kip: 'kart' | 'kenar' | 'surukle' | 'sayfa';
  m: KokpitModeli; e: KokpitEmri; x: KokpitIsi;
  zaman: (t: number) => string;
  sayim?: AdimSayimi | undefined;
  // Yalnız sürüklerken: hedef tezgâh, tahmin, sunucu cevabı (etki cümlesi sunucudansa dogrulandi true) ve geçersizlik nedeni.
  hedef?: { tezgah: string; S: number; tahmin: TasimaTahmini; etki: string; dogrulandi: boolean; neden: string | null; sira?: string; saate?: true };
  kapat?: () => void;
  // Kartta "Ayrıntı": tam içeriği sağ kenarda açar (telefon sayfasında sayfa yerinde genişler, bu düğme gerekmez).
  ayrintiAc?: (() => void) | undefined;
  // 5518: dar ekranda kart durdukça özetin kapalı başlığı görünmez, özet karttan açılır (geniş ekranda düğme çizilmez).
  ozetAc?: (() => void) | undefined;
  // 3681: bölünmüş adımın payları bölme penceresinden yönetilir; yetkili kişide (bol verilmişse) pano o pencereyi açan düğmeyi taşır (dokunmatikte sağ tık yoktur).
  bolAc?: ((adimId: string) => void) | null;
  // 3751: telefonda (sağ tık ve sürükleme yok) pay kartından birleştirme alt sayfası açılır; verilmezse düğme yok.
  birlestirAc?: ((payId: string) => void) | null;
  // Konum: seçili kipte Tahta çubuğa göre yerleştirir.
  yerlestir?: (el: HTMLElement | null) => void;
}

// Küçük kartta hafta günü kısaltması yazılmaz ("20.10 Sal 08:00" -> "20.10 08:00"); çubuk ipucunda tam yazılır.
const gunsuz = (z: string): string => z.replace(/ \p{L}{2,4} (?=\d)/u, ' ');

// 3681: pano kısa kalsın (1280x800'de çubuğun üstüne binmesin); kalan paylar bölme penceresinde.
const PANO_PAY = 2;

export function AdimPanosu({ kip, m, e, x, zaman, sayim, hedef, kapat, ayrintiAc, ozetAc, yerlestir, bolAc = null, birlestirAc = null }: AdimPanosuOzellikleri) {
  // Telefon sayfası küçük başlar; "Ayrıntı" bugünkü boya genişletir (Birleştir ve Bölmeyi yönet orada). Adım değişince Kokpit `key` ile sıfırlar.
  const [genis, setGenis] = useState(false);
  const sayfa = useRef<HTMLElement | null>(null), bosluk = useRef<HTMLDivElement | null>(null);
  const adimAnahtari = adimKimligi(x);
  // Telefon: sayfa listenin üstüne biner; seçili satır sayfanın üstünde görünsün diye liste yukarı kaydırılır ve sayfa kadar alt boşluk bırakılır.
  useLayoutEffect(() => {
    const el = sayfa.current;
    if (kip !== 'sayfa' || !el) return;
    const boy = el.offsetHeight;
    bosluk.current?.style.setProperty('--sayfa-boy', `${String(boy)}px`);
    const tirnak = (v: string): string => v.replace(/["\\]/g, '\\$&');
    const ara = (oz: string, id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[${oz}="${tirnak(id)}"]`);
    // Önce basılan payın (ya da adımın) satırı, yoksa adımın satırı aranır.
    const satir = [x.id, adimAnahtari].map((id) => ara('data-adim-satiri', id) ?? ara('data-liste-satir', id) ?? [...document.querySelectorAll<HTMLElement>(`button[data-adim="${tirnak(id)}"]`)].find((b) => b.getAttribute('aria-pressed') === 'true') ?? null).find((r) => r !== null) ?? null;
    if (!satir || boy === 0) return;
    const r = satir.getBoundingClientRect(), s = el.getBoundingClientRect(), pay = 8;
    if (r.height === 0) return;
    const dy = r.bottom + pay > s.top ? r.bottom + pay - s.top : r.top < pay ? r.top - pay : 0;
    if (dy === 0) return;
    let kap: HTMLElement | null = satir.parentElement;
    while (kap && kap !== document.body && !(/(auto|scroll)/.test(getComputedStyle(kap).overflowY) && kap.scrollHeight > kap.clientHeight)) kap = kap.parentElement;
    if (kap && kap !== document.body) kap.scrollBy({ top: dy }); else window.scrollBy({ top: dy });
  }, [kip, x.id, adimAnahtari, genis]);
  // 3681: telefon alt sayfasına pay kimliği (S2.a1~2) gelir; paylar ve bölme kaydı adımın kimliğiyle okunur.
  const adimId = adimKimligi(x);
  // 4236 K2: başlamamış adımın hazırlık eksiği (emir düzeyi).
  const hz = isHazirligi(useHazirlik().harita, x);
  const surukle = kip === 'surukle' && hedef !== undefined;
  const kod = (id: string): string => m.tezgahlar.find((t) => t.id === id)?.kod ?? id;
  // 3681: adımın sayımı durum okumasında yoksa ama paylar sayım taşıyorsa ilerleme pay sayılanlarının toplamından gelir ("sayım yok" ile "sayılan 5" aynı panoda çelişmesin).
  const payToplam = adimPaylari(m, adimId).reduce<number | null>((t, y) => (y.pay?.sayilan === undefined && y.sayilan === undefined ? t : (t ?? 0) + (y.pay?.sayilan ?? y.sayilan ?? 0)), null);
  const il = ilerlemeOzeti(x, e.adet, sayim ?? (payToplam !== null ? { say: payToplam, bitti: false } : x.std?.n !== undefined ? { say: x.std.n, bitti: false } : undefined), m.simdi, x.pay ? undefined : { pencere: m.acik[x.m], zaman }), komsu = komsuOzeti(m, e, x.id);
  const secenek = tezgahSecenekleri(m, e, x);
  const ihlal = surukle ? hedef.neden ?? (hedef.sira === undefined ? hedef.tahmin.ihlal : null) : null;
  const adi = e.adimlar.find((a) => a.id === x.id)?.ad ?? x.ad;
  // 4367: AQL kurallı kalite adımında plan süresi numune başınadır; sayı ve sıkılık Kalite Merkezi'nden (paylarda adımınki).
  const aql = e.adimlar.find((a) => a.id === adimId)?.aql ?? null, aqlY = aql ? aqlYazisi(aql) : null;
  const fark = surukle ? hedef.S - x.S : 0;
  // 3681: bölünmüş adımın payları (kaynak, adet, sayılan, süre) ve bölmenin nedeni; bölünemeyen adımda nedeni.
  const paylar = adimPaylari(m, adimId), bolme = paylar.length > 1;
  const bolmeNedeni = bolme ? null : m.bolme?.[adimId]?.metin ?? (x.bitti === true || x.fason ? bolunemezNedeni(x, e.adet) : null);
  const tam = kip === 'kenar' || (kip === 'sayfa' && genis), kart = !tam && !surukle;
  const ref = (el: HTMLElement | null): void => { sayfa.current = el; yerlestir?.(el); };
  if (kart) {
    const dokunma = kip === 'sayfa';
    return (
      <>
        <aside
          className="tc-pyq-pano" data-kip={kip} data-kart="" aria-label={`${adi} bilgisi`} ref={ref} tabIndex={-1}
        >
          <div className="tc-pyq-pano-sat" data-pano="baslik">
            <b title={`${adi} · ${e.no}`}>{adi} · {e.no}</b>
            {komsu.pay !== null && <span className="tc-pyq-pano-pay" data-pano="termin" data-d={e.durum}>{komsu.pay < -0.01 ? `termin ${sureYaz(-komsu.pay)} aşılıyor` : `payı ${sureYaz(komsu.pay)}`}</span>}
            {kapat && <button type="button" className="tc-pyq-simge-dugme tc-pyq-pano-dg" aria-label="Adım bilgisini kapat" onClick={kapat}><Simge ad="x" boyut="k" /></button>}
          </div>
          <div className="tc-pyq-pano-sat" data-pano="zaman">
            <Simge ad="clock" boyut="k" />
            <span>{gunsuz(zaman(x.S))} – {bitisYazisi(zaman, x.S, x.C)}</span>
            <small title={`${sureYaz(x.C - x.S)} · ${kod(x.m)} · ${String(e.adet)} adet`}>{sureYaz(x.C - x.S)}{aqlY && <span data-pano-aql-ici=""> · <b data-pano-aql={aqlY.normal ? undefined : 'siki'}>{aqlY.kisa}</b></span>} · {kod(x.m)} · {e.adet} adet</small>
          </div>
          {aqlY && (
            <div className="tc-pyq-pano-sat" data-pano="aql-kart">
              <Simge ad={aqlY.normal ? 'check' : 'alert'} boyut="k" />
              <span data-pano-aql={aqlY.normal ? undefined : 'siki'}>{aqlY.kart}</span>
            </div>
          )}
          <div className="tc-pyq-pano-sat" data-pano="ilerleme">
            {il.oran !== null ? <span className="tc-pyq-pano-cubuk" role="img" aria-label={`İlerleme %${String(Math.round(il.oran * 100))}`}><i ref={(el) => { el?.style.setProperty('--oran', String(il.oran)); }} />{il.planOran !== null && <u ref={(el) => { el?.style.setProperty('--plan', String(il.planOran)); }} />}</span> : <span className="tc-pyq-pano-cubuk" aria-hidden="true" />}
            <span data-pano="ilerleme-yazi">{il.kisa}</span>
            {hz && <HazirlikCipi hz={hz} kimlik={x.id} ac={ayrintiAc || dokunma ? () => { if (dokunma) setGenis(true); else ayrintiAc?.(); } : null} />}
            {bolme && bolAc && <button type="button" className="tc-pyq-pano-dg tc-pyq-pano-yaz" data-bol-kart={x.id} onClick={() => { bolAc(adimKimligi(x)); }}><Simge ad="layers" boyut="k" />Böl</button>}
            {(ayrintiAc || dokunma) && <button type="button" className="tc-pyq-pano-dg tc-pyq-pano-yaz" data-pano-ayrinti={x.id} onClick={() => { if (dokunma) setGenis(true); else ayrintiAc?.(); }}><Simge ad="list" boyut="k" />Ayrıntı</button>}
            {ozetAc && <button type="button" className="tc-pyq-pano-dg tc-pyq-pano-yaz tc-pyq-pano-ozet" aria-label="Özeti aç" onClick={ozetAc}>Özet</button>}
          </div>
        </aside>
        {dokunma && <div ref={bosluk} className="tc-pyq-sayfa-bosluk" aria-hidden="true" />}
      </>
    );
  }
  return (
    <>
    <aside
      className="tc-pyq-pano" data-kip={kip} data-genis={kip === 'sayfa' ? '' : undefined} data-ihlal={ihlal !== null ? '' : undefined} aria-label={`${adi} bilgisi`} ref={ref}
      {...(surukle ? { 'aria-hidden': true } : {})}
    >
      <header>
        <div><b>{adi}</b><small>{e.no} · {e.adet} adet</small></div>
        <span className="tc-pyq-pano-durum" data-d={ihlal !== null ? 'gec' : surukle ? 'iyi' : undefined}>{ihlal !== null ? 'Bırakılamaz' : surukle ? 'Taşınıyor' : 'Seçili'}</span>
        {!surukle && kapat && <button type="button" className="tc-pyq-simge-dugme" aria-label="Adım bilgisini kapat" onClick={kapat}><Simge ad="x" boyut="k" /></button>}
      </header>
      <dl>
        <div data-pano="zaman">
          <dt>Zaman</dt>
          <dd>
            {surukle && hedef.sira !== undefined ? <span data-pano-sira="">{hedef.sira}</span> : surukle
              ? <>{zaman(hedef.tahmin.yeniS)} – {bitisYazisi(zaman, hedef.tahmin.yeniS, hedef.tahmin.yeniC)} <small>({Math.abs(fark) < 0.01 ? 'aynı saat' : `${sureYaz(fark)} ${fark < 0 ? 'erken' : 'geç'}`})</small>{hedef.saate && <small data-pano-saate=""> · o saate sabitlenir</small>}</>
              : <>{zaman(x.S)} – {bitisYazisi(zaman, x.S, x.C)} <small>({sureYaz(x.C - x.S)} · {kod(x.m)})</small></>}
          </dd>
        </div>
        {aql && aqlY && (
          <div data-pano="aql">
            <dt>Muayene</dt>
            <dd>
              <span data-pano-aql={aqlY.normal ? undefined : 'siki'}>{aqlY.kart}</span>
              <small>{` ${aql.musteri ? 'Müşterinin AQL kuralı' : 'AQL lot kuralı'}${aql.mj ? ` · majör ${aql.mj.replace('.', ',')}` : ''}${aql.seviye ? ` · seviye ${aql.seviye}` : ''}: plan süresi ${String(aql.N)} adet yerine ${String(aql.n)} numune üzerinden. Sıkılık Kalite Merkezi'nin lot geçmişinden.`}</small>
            </dd>
          </div>
        )}
        <div data-pano="etki">
          <dt>Etki</dt>
          <dd>
            {surukle ? (
              <>
                {ihlal !== null ? <span data-pano-ihlal="">{ihlal}</span> : hedef.sira !== undefined ? <span>Bırakınca plan dizilir, sonucunu şerit yazar</span> : hedef.etki !== '' ? <span>{hedef.etki}</span> : <span>Başka işe ya da sonraki adıma etkisi yok</span>}
                {' '}{hedef.sira === undefined && <small className="tc-pyq-pano-etiket" data-dogrulandi={hedef.dogrulandi ? '' : undefined}>{hedef.dogrulandi ? 'sunucu doğruladı' : 'tahmin'}</small>}
              </>
            ) : (
              <>
                {komsu.once ? <>Önce <b>{komsu.once.ad}</b> {bitisYazisi(zaman, x.S, komsu.once.bitis)}'de biter</> : 'İlk adım'}
                {komsu.sonra ? <> · sonra <b>{komsu.sonra.ad}</b> {bitisYazisi(zaman, x.C, komsu.sonra.baslangic)}'de başlar</> : ' · son adım'}
                {komsu.pay !== null && <small data-pano="termin" data-d={e.durum}>{komsu.pay < -0.01 ? `Termin ${sureYaz(-komsu.pay)} aşılıyor` : `Termin payı ${sureYaz(komsu.pay)}`} · {durumYazisi(e)}</small>}
              </>
            )}
          </dd>
        </div>
        <div data-pano="ilerleme">
          <dt>İlerleme</dt>
          <dd>
            {il.oran !== null && <span className="tc-pyq-pano-cubuk" role="img" aria-label={`İlerleme %${String(Math.round(il.oran * 100))}`}><i ref={(el) => { el?.style.setProperty('--oran', String(il.oran)); }} />{il.planOran !== null && <u ref={(el) => { el?.style.setProperty('--plan', String(il.planOran)); }} />}</span>}
            <span>{il.yazi}</span>
            {il.plan !== null && <small data-pano="plan">{il.plan}</small>}
          </dd>
        </div>
        <div data-pano="tezgah">
          <dt>{surukle ? 'Tezgâh (bilgi)' : 'Tezgâh'}</dt>
          <dd>
            {surukle
              ? <span>{baslikAdi(hedef.tezgah) ?? kod(hedef.tezgah)}{hedef.tezgah === x.m ? ' (aynı tezgâh)' : baslikAdi(hedef.tezgah) === null ? ' (hedef)' : ' (başlık)'}</span>
              : secenek.neden !== null ? <span>{secenek.neden}</span>
                : secenek.secenekler.length === 0 ? <span>{x.basladi ? 'Süren adım taşınırsa durdurulmuş sayılır' : 'Bugünkü yerinden erken başka yer yok'}</span>
                  : <ul>{secenek.secenekler.map((s) => <li key={s.tezgah} data-pano-tezgah={s.tezgah}>{kod(s.tezgah)} <small>{zaman(s.baslangic)} · {sureYaz(s.kazanc)} erken</small></li>)}</ul>}
          </dd>
        </div>
        {!surukle && hz && <HazirlikAyrintisi hz={hz} job={x.job} />}
        {!surukle && bolme && (
          <div data-pano="paylar">
            <dt>Paylar</dt>
            <dd>
              <small data-pay-neden="">{payNedeni(x) ?? ''}</small>
              <ul>
                {paylar.slice(0, PANO_PAY).map((y) => (
                  <li key={y.id} data-pay-satiri={y.id}>
                    <b>{payYazisi(y) ?? ''}</b> {kod(y.m)}{payIlerlemeYazisi(y) ? ` · sayılan ${payIlerlemeYazisi(y) ?? ''}` : ''} <small>{sureYaz(y.C - y.S)}</small>
                  </li>
                ))}
                {paylar.length > PANO_PAY && <li data-pay-daha=""><small>+{paylar.length - PANO_PAY} pay · Bölmeyi yönet'te</small></li>}
              </ul>
              {m.bolme?.[x.id] && <small data-pay-uygulanamadi="">Kayıtlı bölme uygulanamadı: {m.bolme[x.id]!.metin}</small>}
            </dd>
          </div>
        )}
        {!surukle && bolmeNedeni !== null && (
          <div data-pano="bolme">
            <dt>Bölme</dt>
            <dd data-bolme-neden="">{m.bolme?.[x.id] ? `Kayıtlı bölme uygulanamadı: ${bolmeNedeni}` : bolmeNedeni}</dd>
          </div>
        )}
      </dl>
      {!surukle && bolme && birlestirAc ? (
        <div className="tc-pyq-pano-dugmeler">
          <Dugme tur="ikincil" simge="fit" data-birlestir-ac={x.id} onClick={() => { birlestirAc(x.id); }}>Birleştir</Dugme>
          {bolAc && <Dugme tur="ikincil" simge="layers" data-bol-yonet={x.id} onClick={() => { bolAc(adimKimligi(x)); }}>Bölmeyi yönet</Dugme>}
        </div>
      ) : !surukle && bolme && bolAc && <Dugme tur="ikincil" simge="layers" data-bol-yonet={x.id} onClick={() => { bolAc(adimKimligi(x)); }}>Bölmeyi yönet</Dugme>}
    </aside>
    {kip === 'sayfa' && <div ref={bosluk} className="tc-pyq-sayfa-bosluk" aria-hidden="true" />}
    </>
  );
}
