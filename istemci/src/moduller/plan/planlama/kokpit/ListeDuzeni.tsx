import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Dugme, Rozet, Simge, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import type { OkunanPlan } from '../motor/kurallar.ts';
import { bolunemezNedeni } from './ElleBol.tsx';
import { ElleYerlestir } from './ElleYerlestir.tsx';
import { Hamleler, type HamleOzellikleri } from './Hamleler.tsx';
import { CIKARILMA_ADI, DURDURMA_BEKLIYOR, DURUS_OKUNMADI, adimBeklemeYazisi, adimPaylari, adimUzamaYazisi, cikarilma, payYazisi, durumYazisi as emirDurumYazisi, durusOkunmadi, eksikNedeni, engelleyenAdim, sureYaz, type AdimBeklemesi, type EmirDurumu, type KokpitModeli, type KolNotlari } from './kurallar.ts';
import { adimYeri, type SiraKarti } from './yerlestirme.ts';
import type { YerlestirmeHedefi } from './Yerlestirme.tsx';
import { kartSonucu, listeSirasi } from './yol.ts';
import { kisaGecikme } from './gecikme-kuyrugu.ts';
import { CIKAR_NOTU } from './plandan-cikar.ts';
import { useEmirKisa } from '../ortak/emir-no.ts';

// Liste ortada düzeni (3414 b): tek sipariş tablosu. Satırda siparişin durumu ve tek düğme durur; satır açılınca o siparişin sonucu
// (bitiş, termin, geçse neden), adımları ve tezgâhlardaki yeri görünür. Bütün tezgâhlar istenince açılır.
const TON: Record<EmirDurumu, RozetTonu> = { gec: 'hata', risk: 'uyari', plansiz: 'uyari', iyi: 'tamam' };
const DUGME: Record<EmirDurumu, string> = { plansiz: 'Planla', gec: 'Düzelt', risk: 'Düzelt', iyi: 'Aç' };

export interface ListeDuzeniOzellikleri {
  m: KokpitModeli; p: OkunanPlan | null;
  kartlar: readonly SiraKarti[];
  // Açık satırın kartı; null ise hiçbiri.
  acik: string | null; ac: (kok: string | null) => void;
  zaman: (t: number) => string;
  mesgul: boolean;
  // Yazamayan kişide null: satır açılır, plan değiştiren düğmeler çıkmaz.
  planla: ((k: SiraKarti) => void) | null;
  yenidenPlanla: ((k: SiraKarti) => void) | null;
  // 5388: siparişin çıkarılabilen emirlerini plandan çıkarır; yazamayan kişide ve turda null.
  cikar?: { emirler: ReadonlySet<string>; yap: (emirler: readonly string[]) => void } | null;
  hamle: HamleOzellikleri['uygula']; surum: number | null;
  malzemeBekleyen?: Readonly<Record<string, number>>;
  kolPartileri?: ReadonlySet<string>;
  // Adım ortasından bölünen partinin notları (kurallar.ts kolNotlari): partinin öbeğinde bağ yazısı, üst emrin katılma adımında bekleme.
  kol?: Pick<KolNotlari, 'emir' | 'adim'>;
  // Sahadan bildirilen bekleme (adım → ne zamana kadar, neden) ve uzama (adım → ek saat): adımın neden o saatte durduğunu söyler.
  adimBekle?: Readonly<Record<string, AdimBeklemesi>>;
  adimEk?: Readonly<Record<string, number>>;
  // Adıma sorun bildir (uzadı, malzeme yok, kişi yok): planda yeri olan, fason olmayan adımın satırının sonundaki düğme paneli o adımla açar.
  // Yazamayan kişide ve turda null.
  adimSorunu?: ((isId: string) => void) | null;
  // Açık siparişin tezgâhlardaki yeri (tahta ve telefondaki listesi); sayfa çizer, işleri vurgular.
  tahta: ReactNode;
  // Sayfada tek birincil düğme olur (2155-9 a): Canlıya al birincilken açık satırın düğmesi ikincil çizilir.
  satirBirincil: boolean;
  // Planda yeri olan adıma basınca iş seçilir ve tezgâhlarda görünür; seçili adıma yeniden basmak bırakır.
  adimSec: (emirId: string, isId: string) => void; seciliIs: string | null;
  // 3488: yerleşmeyen adımı elle yerleştirme (taşıma komutu, adım o yerde kilitlenir) ve elle bölme. Yazamayan kişide ve turda null.
  tasi?: ((isId: string, tezgah: string, baslangic: number) => void) | null;
  bol?: ((isId: string) => void) | null;
  // Planda böl (3661): açık bölme panelinin adımı ve kayıtlı bölmelerin parça sayısı (adım kimliği -> sayı).
  bolAcik?: string | null;
  bolunmus?: Readonly<Record<string, number>>;
  // Elle yerleştirmede tahtada yanan yerler; seçili iş varsa elle yerleştirme açılınca seçim bırakılır (tahta seçili işin yerlerini çizer).
  hedef?: (h: YerlestirmeHedefi | null) => void;
  secimiBirak?: () => void;
  // 3488: adım → malzemesinin hazır anı (malzeme.ts adimMalzemeAnlari).
  malzemeAni?: Readonly<Record<string, number>>;
}

// Açık satırın kendi birincil düğmesi var mı: plansızda Planla, geç ya da riskli siparişte Seçenekleri göster.
export const satirBirincilIster = (k: SiraKarti | undefined): boolean => k !== undefined && k.durum !== 'iyi';

// Çok emirli satırda emir ve parti ayrı sayılır: partinin numarası "<emir no>/<n>" biçimindedir.
const emirSayisi = (k: SiraKarti): string => {
  const parti = k.emirler.filter((e) => /\/\d+$/.test(e.no)).length, emir = k.emirler.length - parti;
  return [emir > 0 ? `${String(emir)} emir` : '', parti > 0 ? `${String(parti)} parti` : ''].filter(Boolean).join(', ');
};

const durumYazisi = (k: SiraKarti): string => {
  const cikma = k.durum === 'plansiz' ? cikarilma(k.emirler) : null;
  if (cikma !== null) return CIKARILMA_ADI[cikma];
  if (k.durum === 'plansiz') return k.yerlesen > 0 ? `${String(k.yerlesen)} / ${String(k.adim)} planda` : 'Plansız';
  if (k.durum === 'risk') return 'Riskli';
  if (k.durum === 'iyi') return 'Zamanında';
  const g = Math.max(0, ...k.emirler.map((e) => e.gecikme ?? 0));
  // 4233 D1: telefonda rozet kısa; tam süre satır açılınca ayrıntıda.
  return kisaGecikme(g);
};

export function ListeDuzeni({ m, p, kartlar, acik, ac, zaman, mesgul, planla, yenidenPlanla, cikar = null, hamle, surum, malzemeBekleyen, kolPartileri, kol, adimBekle, adimEk, adimSorunu = null, tahta, satirBirincil, adimSec, seciliIs, tasi = null, bol = null, bolAcik = null, bolunmus, hedef, secimiBirak, malzemeAni }: ListeDuzeniOzellikleri) {
  const emirKuyrugu = useEmirKisa();
  // Elle yerleştirilen adım (3488 a); satır kapanınca ya da başka iş seçilince düşer.
  const [elle, setElle] = useState<string | null>(null);
  useEffect(() => { setElle(null); }, [acik]);
  useEffect(() => { if (seciliIs !== null) setElle(null); }, [seciliIs]);
  const elleKapat = useCallback(() => { setElle(null); }, []);
  const bosHedef = useCallback(() => undefined, []);
  const [secenekAcik, setSecenekAcik] = useState(false);
  useEffect(() => { setSecenekAcik(false); }, [acik]);
  // Basılan Planla düğmesi iş sürerken döner; iş bitince (mesgul düşünce) bırakılır.
  const [basilan, setBasilan] = useState<string | null>(null);
  useEffect(() => { if (!mesgul) setBasilan(null); }, [mesgul]);
  const sirali = listeSirasi(kartlar);
  if (sirali.length === 0) return <p className="tc-pyq-not">Bu süzgeçle eşleşen sipariş ya da emir yok.</p>;
  const kod = (id: string): string => m.tezgahlar.find((t) => t.id === id)?.kod ?? id;
  return (
    <div className="tc-pyq-ld" role="table" aria-label="Siparişler">
      <div className="tc-pyq-ld-bas" role="row">
        {['Sipariş', 'Ürün', 'Termin', 'Bitiş', 'Durum', ''].map((x) => <span key={x} role="columnheader">{x}</span>)}
      </div>
      {sirali.map((k) => {
        const bas = k.emirler[0], ad = k.siparis?.no ?? bas?.no ?? k.kok, secili = acik === k.kok;
        const bitisler = k.emirler.flatMap((e) => (e.bitis === null ? [] : [e.bitis]));
        const bitis = k.durum === 'plansiz' || bitisler.length === 0 ? null : Math.max(...bitisler);
        const sonuc = secili && k.durum !== 'plansiz' ? kartSonucu(m, p, k, zaman, malzemeBekleyen, kolPartileri) : null;
        const bekleyen = k.emirler.filter((e) => e.durum === 'plansiz').length;
        // Kısmen planlı sipariş: tezgâh adımlarından planda yeri olmayanlar.
        const eksik = k.adim - k.yerlesen;
        const cikma = k.durum === 'plansiz' ? cikarilma(k.emirler) : null, cikacak = k.emirler.filter((e) => cikar?.emirler.has(e.id) === true).map((e) => e.id);
        const cikarDugmesi = cikar !== null && cikacak.length > 0 && <Dugme simge="minus" disabled={mesgul} title={CIKAR_NOTU} data-ld-cikar="" onClick={() => { cikar.yap(cikacak); }}>Plandan çıkar</Dugme>;
        return (
          <div className="tc-pyq-ld-kart" key={k.kok} data-d={k.durum} data-acik={secili ? '' : undefined}>
            <div className="tc-pyq-ld-satir" role="row" data-kart={k.kok}>
              <b role="cell" className="tc-pyq-mono" title={ad}>{k.siparis ? ad : emirKuyrugu(ad)}</b>
              <span role="cell">{bas?.urun ?? ''}{k.emirler.length > 1 ? ` · ${emirSayisi(k)}` : bas ? ` · ${String(bas.adet)} adet` : ''}</span>
              <span role="cell" data-ad="Termin">{k.termin === null ? 'yok' : zaman(k.termin)}</span>
              <span role="cell" data-ad="Bitiş">{bitis === null ? '—' : zaman(bitis)}</span>
              <span role="cell"><Rozet ton={TON[k.durum]} gorunum="cizgi">{durumYazisi(k)}</Rozet></span>
              <span role="cell">
                <Dugme aria-expanded={secili} onClick={() => { ac(secili ? null : k.kok); }}>{secili ? 'Kapat' : DUGME[k.durum]}</Dugme>
              </span>
            </div>
            {secili && (
              <div className="tc-pyq-ld-ayrinti">
                <div className="tc-pyq-ld-panel">
                  {k.durum === 'plansiz' ? (
                    <div className="tc-pyq-yol-govde" data-tur="risk">
                      {cikma !== null
                        ? <p role="status"><b>{cikma === 'tam' ? 'Bu sipariş plandan çıkarıldı.' : 'Siparişin kalanı plandan çıkarıldı.'}</b><small>Siz yerleştirene kadar dışarıda kalır; plan güncellenince geri gelmez. Planla yeniden yer bulur.</small></p>
                        : eksik > 0 && k.yerlesen > 0
                        ? <p role="status" data-kismi=""><b>{String(eksik)} adımın planda yeri yok; {String(k.yerlesen)} adım planda.</b><small>Planla eksik adımlara yer bulur; bu siparişin planda olan adımları da yeniden dizilebilir; öteki siparişlerin sırası korunur, saatleri kayabilir. Geri al ile alınır.</small></p>
                        : <p role="status"><b>{bekleyen > 1 ? `${String(bekleyen)} emrin planda yeri yok.` : 'Planda yeri yok.'}</b><small>Sistem tezgâhları ve saatleri seçer; sonucu burada görürsünüz. Canlıya almadan atölye görmez; Geri al ile alınır.</small></p>}
                      {(planla !== null || cikarDugmesi !== false) && (
                        <div className="tc-pyq-ld-eylem">
                          {planla && <Dugme tur={satirBirincil ? 'birincil' : 'ikincil'} simge="play" disabled={mesgul} yukleniyor={mesgul && basilan === k.kok} onClick={() => { setBasilan(k.kok); planla(k); }}>{mesgul && basilan === k.kok ? 'Planlanıyor' : 'Planla'}</Dugme>}
                          {cikarDugmesi}
                        </div>
                      )}
                    </div>
                  ) : sonuc && (
                    <div className="tc-pyq-yol-govde" data-tur={sonuc.tur}>
                      <p role="status"><b>{sonuc.baslik}</b>{sonuc.neden !== null && <small>Neden: {sonuc.neden}</small>}</p>
                      {sonuc.emir && hamle && !secenekAcik && <Dugme tur={satirBirincil ? 'birincil' : 'ikincil'} simge="route" onClick={() => { setSecenekAcik(true); }}>Seçenekleri göster</Dugme>}
                      {(yenidenPlanla !== null || cikarDugmesi !== false) && (
                        <div className="tc-pyq-ld-eylem">
                          {yenidenPlanla && <Dugme simge="play" disabled={mesgul} title="Sistem bu siparişin işlerini yeniden dizer; başlamış ve kilitli iş yerinde kalır" yukleniyor={mesgul && basilan === k.kok} onClick={() => { setBasilan(k.kok); yenidenPlanla(k); }}>{mesgul && basilan === k.kok ? 'Planlanıyor' : 'Planla'}</Dugme>}
                          {cikarDugmesi}
                        </div>
                      )}
                      {sonuc.emir && secenekAcik && (
                        <div className="tc-pyq-yol-secenek" role="group" aria-label="Düzeltme seçenekleri">
                          <small>Her seçeneğin sonucu basmadan önce yazılıdır</small>
                          <Hamleler m={m} e={sonuc.emir} isId={null} zaman={zaman} uygula={hamle} surum={surum} bekle={mesgul} />
                        </div>
                      )}
                    </div>
                  )}
                  {k.emirler.map((e) => {
                    // Çok emirli siparişte her emir (ana emir ve partileri) kendi başlığıyla ayrı öbektir; adım satırı emir no taşımaz.
                    const ayri = k.emirler.length > 1;
                    const adimlar = (
                      <ol className="tc-pyq-ld-adimlar" aria-label={ayri ? `${e.no} adımları` : 'Adımlar'}>
                        {e.adimlar.map((a, i) => {
                          const x = m.isler[a.id], paylar = adimPaylari(m, a.id);
                          // Yerleşmeyen adımı tutan adım planda varsa (ör. ufka taşan önceki adım) basınca o gösterilir.
                          const engel = x ? null : engelleyenAdim(p, m.isler, a.id);
                          const gosterilen = x ? a.id : engel;
                          const govde = (
                            <>
                              <span>{String(i + 1)}. {a.ad}</span>
                              <small data-yeri-yok={x ? undefined : a.id}>{x ? `${paylar.length > 1 ? paylar.map((y) => `${payYazisi(y, true) ?? ''} ${kod(y.m)}`).join(' + ') : x.fason ? 'Fason' : kod(x.m)} · ${zaman(Math.min(...paylar.map((y) => y.S)))} → ${zaman(Math.max(...paylar.map((y) => y.C))).slice(6)}${x.ufukDisi ? ` · ufuk sonrasında ${sureYaz(x.ufukDisi)} çalışma` : ''}` : `yeri yok: ${eksikNedeni(p, a.id)}`}</small>
                              {paylar.length > 1 && <small data-pay-ozet={a.id}><Simge ad="layers" boyut="k" />{paylar.map((y) => `${payYazisi(y) ?? ''}${y.pay?.sayilan !== undefined ? ` · sayılan ${String(y.pay.sayilan)}` : ''}`).join(' · ')}</small>}
                              {m.bolme?.[a.id] && <small data-bolme-neden={a.id}>Kayıtlı bölme uygulanamadı: {m.bolme[a.id]!.metin}</small>}
                              {x?.kilitli && <small className="tc-pyq-ld-kilit" data-elle-kilit={a.id}><Simge ad="lock" boyut="k" />elle · kilitli</small>}
                              {x?.durdurmaBekliyor && <small data-durdurma-bekliyor={a.id}>{DURDURMA_BEKLIYOR}; canlıda eski yerinde</small>}
                              {x && !x.basladi && adimBekle?.[a.id] !== undefined && <small data-adim-bekle={a.id}>{adimBeklemeYazisi(m, adimBekle[a.id]!, zaman)}</small>}
                              {x && !x.basladi && kol?.adim[a.id] !== undefined && <small data-adim-parti={a.id}>{kol.adim[a.id]}</small>}
                              {x && adimEk?.[a.id] !== undefined && <small data-adim-ek={a.id}>{adimUzamaYazisi(adimEk[a.id]!)}</small>}
                            </>
                          );
                          const hedefIs = gosterilen === null ? undefined : m.isler[gosterilen];
                          // Yerleşmeyen tezgâh adımı elle yerleştirilir ya da bölünür (3488); fason adımı sistem yerleştirir.
                          // Önceki adımı da yerleşmediyse önce o yerleştirilir (sunucu da reddeder): düğme yerine sırası yazılır.
                          const oncekiYok = e.adimlar.slice(0, i).findIndex((o) => m.isler[o.id] === undefined);
                          const bolNedeni = x && bol ? bolunemezNedeni(x, e.adet) : null;
                          const elleOlur = !x && tasi !== null && adimYeri(m, a, {}) === 'bos' && oncekiYok < 0;
                          return (
                            <li key={a.id} data-yok={x ? undefined : ''} aria-current={bolAcik === a.id ? 'true' : undefined} data-bol-secili={bolAcik === a.id ? '' : undefined}>
                              {gosterilen !== null && hedefIs
                                ? <button type="button" data-adim={a.id} data-engel={engel ?? undefined} aria-pressed={x ? seciliIs === a.id : undefined} title={x ? 'Tezgâhlarda göster' : 'Bu adımı tutan önceki adımı tezgâhlarda göster'} onClick={() => { adimSec(hedefIs.job, gosterilen); }}>{govde}</button>
                                : govde}
                              {adimSorunu && x && !x.fason && (
                                <button type="button" className="tc-pyq-simge-dugme tc-pyq-ld-sorun" data-adim-sorun={a.id} aria-label={`${a.ad} için sorun bildir`} title="Sorun bildir: adım uzadı, malzeme yok, kişi yok" onClick={() => { adimSorunu(a.id); }}>
                                  <Simge ad="flag" />
                                </button>
                              )}
                              {!x && tasi !== null && oncekiYok >= 0 && adimYeri(m, a, {}) === 'bos' && <small data-once-yerlestir={a.id}>Önce {String(oncekiYok + 1)}. adımı yerleştirin; bu adım ondan sonra gelir.</small>}
                              {elleOlur && elle !== a.id && (
                                <span className="tc-pyq-ld-elle-eylem">
                                  <Dugme tur="ikincil" simge="pin" data-elle-ac={a.id} disabled={mesgul} onClick={() => { secimiBirak?.(); setElle(a.id); }}>Elle yerleştir</Dugme>
                                  {bol && <Dugme tur="ikincil" simge="layers" data-bol-ac={a.id} disabled={mesgul} onClick={() => { bol(a.id); }}>Planda böl</Dugme>}
                                </span>
                              )}
                              {x && bol && (
                                <span className="tc-pyq-ld-elle-eylem" data-bol-satir={a.id}>
                                  {bolunmus?.[a.id] !== undefined && <small data-bolunmus={a.id}><Simge ad="layers" boyut="k" />Bölünmüş · {String(bolunmus[a.id])} parça</small>}
                                  <Dugme tur="ikincil" simge="layers" data-bol-ac={a.id} aria-pressed={bolAcik === a.id} disabled={mesgul || bolNedeni !== null} onClick={() => { bol(a.id); }}>Planda böl</Dugme>
                                  {bolNedeni !== null && <small data-bol-neden={a.id}>{bolNedeni}</small>}
                                </span>
                              )}
                              {elleOlur && elle === a.id && tasi && (
                                <ElleYerlestir m={m} e={e} isId={a.id} ad={a.ad} zaman={zaman} surum={surum} hedef={hedef ?? bosHedef} tasi={tasi} bol={bol} malzeme={malzemeAni?.[a.id]} kapat={elleKapat} />
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    );
                    const kolNotu = kol?.emir[e.id] !== undefined && <p className="tc-pyq-not" data-emir-kol="">{kol.emir[e.id]}</p>;
                    const okunmadi = durusOkunmadi(m, e) && <p className="tc-pyq-not" data-durus-okunmadi="">{DURUS_OKUNMADI}</p>;
                    if (!ayri) return <div key={e.id}>{okunmadi}{kolNotu}{adimlar}</div>;
                    return (
                      <section key={e.id} className="tc-pyq-ld-emir" aria-label={e.no} data-emir={e.id}>
                        <p className="tc-pyq-ld-emir-bas">
                          <b className="tc-pyq-mono">{e.no}</b>
                          <small>{String(e.adet)} adet · {emirDurumYazisi(e)}</small>
                        </p>
                        {okunmadi}
                        {kolNotu}
                        {adimlar}
                      </section>
                    );
                  })}
                </div>
                <div className="tc-pyq-ld-tahta">{tahta}</div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
