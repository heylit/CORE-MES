import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KONULAR, acikKonuMu, hazirlikSayisi, MADDE_KONUSU, konuDurumlari, type Konu, type KonuHali } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import type { AdimMatrisiCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, Pencere, Rozet, Secim, Simge, useTelefon } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { saatMetni, tarihMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { GEREKCE_EN_AZ } from './adim-tablosu.ts';
import { gerekceIsteyenSayisi, gerekceYeterli, maddeDugmeleri, tekHucre, type MaddeEylemi, type MatrisMaddesi } from './adim-matrisi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { MADDE } from './hazirlik-bilgisi.ts';
import {
  GRUP_ADI, HAL_BILGISI, KONU_BILGISI, KUTULAR, baslamayaHazirMi, gunGruplari, hazirlikIsleri, isleriSuz, kartBasabilirMi, kartMetni, konuMetni, kutudaMi, maddeYapilacagi, makineAdlari,
  malzemeKarti, onceMetni, terminalYapilacagi, yapilacak, yerMetni, type HazirlikIsi, type IsYetkisi, type KartHali, type Kutu, type Yapilacak,
} from './is-hazirligi-gorunumu.ts';
import { useKonuOnayi, type KonuOnayi, type KonuSonu } from './madde-yazimi.ts';
import './is-hazirligi.css';

// 4711: Hazırlık listesi. Satır emrin sıradaki işidir, sırası planlanan başlangıçtır; maddeler beş konuda toplanır. İşaretler düğme değildir:
// kayıt yalnız adı yazan düğmeyle olur ve geri alınabilir. Bütün adımların bütün maddeleri Adım durumu › Hazırlık'tadır.
const isAdi = (i: HazirlikIsi): string => `${i.emir.emirNo} OP ${String(i.adim.opNo)}`;
const maddeAdlari = (l: readonly HazirlikMaddesi[]): string => l.map((m) => MADDE[m].kisa).join(', ');

function Halka({ i }: { i: HazirlikIsi }) {
  const { hazir, toplam } = hazirlikSayisi(i.konular);
  if (toplam === 0) return null;
  return (
    <svg className="tc-ih-halka" viewBox="0 0 36 36" role="img" aria-label={`${String(toplam)} konudan ${String(hazir)} hazır`} data-tamam={hazir === toplam || undefined}>
      <circle cx="18" cy="18" r="15.5" />
      <circle cx="18" cy="18" r="15.5" pathLength={100} strokeDasharray={`${String((hazir / toplam) * 100)} 100`} transform="rotate(-90 18 18)" />
      <text x="18" y="22">{hazir}/{toplam}</text>
    </svg>
  );
}

// Malzemesi hazır işin kartı: basılacaksa Etiket Merkezi o kartla açılır, basmak oradadır (işaret kayıt yazmaz).
function KartIsareti({ i, k, basabilir }: { i: HazirlikIsi; k: KartHali; basabilir: boolean }) {
  const ad = `${kartMetni(k)}: ${k.lotlar.join(', ')}`;
  if (k.basildi || !basabilir) return <span className="tc-ih-hal" data-hal={k.basildi ? 'hazir' : 'bekliyor'} title={ad}><Simge ad={k.basildi ? 'check' : 'printer'} boyut="k" /><span>{kartMetni(k)}</span></span>;
  return (
    <Link className="tc-ih-hal tc-ih-kart-bas" data-hal="bekliyor" to={k.yol} title={ad} aria-label={`${isAdi(i)}: Kartı bas`} onClick={(o) => { o.stopPropagation(); }}>
      <Simge ad="printer" boyut="k" /><span>Kartı bas</span>
    </Link>
  );
}

function KonuIsareti({ i, konu, basabilir }: { i: HazirlikIsi; konu: Konu; basabilir: boolean }) {
  const { hal, eksikler } = i.konular[konu];
  const kart = konu === 'malzeme' ? malzemeKarti(i) : null;
  if (kart !== null) return <KartIsareti i={i} k={kart} basabilir={basabilir} />;
  const metin = konuMetni(i, konu);
  const gorunur = acikKonuMu(hal) || hal === 'sirada';
  return (
    <span className="tc-ih-hal" data-hal={hal} title={eksikler.length > 0 ? `${metin}: ${eksikler.map((m) => MADDE[m].ad).join(', ')}` : metin}>
      <Simge ad={HAL_BILGISI[hal].simge} boyut="k" /><span className={gorunur ? undefined : 'tc-gizli-etiket'}>{metin}</span>
    </span>
  );
}

function Baslangic({ i, simdi }: { i: HazirlikIsi; simdi: number }) {
  const b = i.adim.planBaslangic ?? null;
  const saat = b !== null && (i.grup === 'yarin' || (i.grup === 'bugun' && tesisGunu(Date.parse(b)) === tesisGunu(simdi)));
  return (
    <span className="tc-ih-zaman">
      <b>{b === null ? 'Planlanmamış' : saat ? saatMetni(b) : zamanMetni(b)}</b>
      {i.gecikti && <em>Gecikti</em>}
      <small>{yerMetni(i.adim)}</small>
    </span>
  );
}

export function IsHazirligi({ sablonAc }: { sablonAc: () => void }) {
  const telefon = useTelefon();
  const yetki = useYetki();
  const istemci = useQueryClient();
  const veri = useQuery({ queryKey: anahtarlar.adimMatrisi(false), queryFn: () => api.get<AdimMatrisiCevabi>('/adimli-emirler/adim-matrisi') });
  const [kutu, kutuYaz] = useState<Kutu | null>(null);
  const [ara, araYaz] = useAdresAramasi();
  const [makine, makineYaz] = useState('');
  const [seciliEmir, seciliEmirYaz] = useState<number | null>(null);
  const simdi = veri.dataUpdatedAt;
  const isler = useMemo(() => hazirlikIsleri(veri.data?.emirler ?? [], simdi), [veri.data, simdi]);
  const izin: IsYetkisi = { var: yetki.var, yazabilir: veri.data?.yazabilir === true };
  const onay = useKonuOnayi(async () => {
    await Promise.all([
      istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'adim-matrisi'] }),
      istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'adim-durumu'] }),
    ]);
  });
  // Onaylanan konunun düğmesi listeden kalkınca odak boşa düşer (Esc pencereyi kapatmaz): açık pencereye ya da işin emir numarasına döner.
  const odakIsi = useRef<number | null>(null);
  useEffect(() => {
    if (odakIsi.current === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    (document.querySelector<HTMLElement>('[role="dialog"]') ?? document.querySelector<HTMLElement>(`[data-ih-emir="${String(odakIsi.current)}"]`))?.focus();
    odakIsi.current = null;
  }, [veri.data]);
  const onayla = (o: KonuOnayi) => { odakIsi.current = o.kalem.emir.emirId; void onay.yaz(o); };

  if (veri.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (veri.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Hazırlık alınamadı.')} yenile={() => { void veri.refetch(); }} />;

  const suzulu = isleriSuz(isler, { ara, makine });
  const gosterilen = kutu === null ? suzulu : suzulu.filter((i) => kutudaMi(i, kutu));
  const gruplar = gunGruplari(gosterilen);
  const acik = isler.find((i) => i.emir.emirId === seciliEmir) ?? null;
  const ac = (i: HazirlikIsi) => { seciliEmirYaz(i.emir.emirId); };
  const dugme = (i: HazirlikIsi) => (
    <YapilacakDugmesi y={yapilacak(i, izin)} i={i} birincil mesgul={onay.mesgul} onayla={(maddeler) => { onayla({ kalem: i, maddeler, eylem: 'hazir', gerekce: '' }); }} />
  );
  const kimlik = (i: HazirlikIsi) => {
    const once = onceMetni(i);
    return (
      <span className="tc-ih-kimlik">
        <span>
          <button type="button" className="tc-ih-no" data-ih-emir={i.emir.emirId} onClick={(o) => { o.stopPropagation(); ac(i); }}>{i.emir.emirNo}</button>
          {' '}<b className="tc-ih-op">OP {i.adim.opNo}</b> {i.adim.ad}
        </span>
        <small>{i.emir.urun.ad} · {i.adim.hedef} adet{once !== null && ` · ${once}`}</small>
      </span>
    );
  };

  const liste = telefon ? gruplar.map(({ grup, isler: l }) => (
    <section key={grup} className="tc-ih-kartlar" aria-label={GRUP_ADI[grup]}>
      <h3>{GRUP_ADI[grup]}<small>{l.length} iş</small></h3>
      {l.map((i) => <IsKarti key={i.anahtar} i={i} simdi={simdi} dugme={dugme(i)} ac={() => { ac(i); }} />)}
    </section>
  )) : (
    <div className="tc-ih-kap">
      <table className="tc-ih-tablo" aria-label="Hazırlık listesi">
        <thead><tr>
          <th scope="col">İş</th><th scope="col">Başlangıç</th>
          {KONULAR.map((k) => (
            <th scope="col" key={k} className="tc-ih-tur" title={KONU_BILGISI[k].ad}>
              <Simge ad={KONU_BILGISI[k].simge} boyut="k" /><span className="tc-ih-genis">{KONU_BILGISI[k].kisa}</span><span className="tc-ih-dar" aria-hidden="true">{KONU_BILGISI[k].dar}</span>
            </th>
          ))}
          <th scope="col">Yapılacak</th>
        </tr></thead>
        {gruplar.map(({ grup, isler: l }) => (
          <tbody key={grup}>
            <tr className="tc-ih-grup"><th scope="rowgroup" colSpan={KONULAR.length + 3}>{GRUP_ADI[grup]}<small>{l.length} iş, {l.filter(baslamayaHazirMi).length} hazır</small></th></tr>
            {l.map((i) => (
              <tr key={i.anahtar} onClick={() => { ac(i); }}>
                <th scope="row"><span className="tc-ih-is"><Halka i={i} />{kimlik(i)}</span></th>
                <td><Baslangic i={i} simdi={simdi} /></td>
                {KONULAR.map((k) => <td key={k} className="tc-ih-tur"><KonuIsareti i={i} konu={k} basabilir={kartBasabilirMi(izin)} /></td>)}
                <td className="tc-ih-eylem" onClick={(o) => { o.stopPropagation(); }}>{dugme(i)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );

  return (
    <div className="tc-ih">
      <div className="tc-ih-ozet" role="group" aria-label="Duruma göre süz">
        {KUTULAR.map((k) => {
          const n = suzulu.filter((i) => kutudaMi(i, k)).length;
          const ad = k === 'hazir' ? 'Başlamaya hazır' : KONU_BILGISI[k].ozet;
          return (
            <button type="button" key={k} data-hal={k === 'hazir' ? 'hazir' : n === 0 ? 'yok' : k === 'terminal' ? 'siradaki' : 'eksik'} aria-pressed={kutu === k} onClick={() => { kutuYaz(kutu === k ? null : k); }}>
              <Simge ad={k === 'hazir' ? 'check' : KONU_BILGISI[k].simge} /><b>{n}</b><span>{ad}</span>
            </button>
          );
        })}
      </div>
      <div className="tc-ih-arac">
        <Girdi etiket="Ara" type="search" placeholder="Emir no, parça, operasyon" value={ara} onChange={(o) => { araYaz(o.target.value); }} />
        <Secim etiket="Makine" value={makine} bosSecenek="Bütün makineler" secenekler={makineAdlari(isler).map((m) => ({ deger: m, baslik: m }))} onChange={(o) => { makineYaz(o.target.value); }} />
        <Dugme simge="gear" className="tc-ih-sablon" onClick={sablonAc}>Şablon</Dugme>
      </div>
      {acik === null && <SonOnay son={onay.son} hata={onay.hata} mesgul={onay.mesgul} geriAl={() => { void onay.geriAl(); }} kapat={onay.kapat} />}
      {isler.length === 0 ? <DurumKutusu durum="bos" mesaj="Hazırlanacak iş yok." />
        : gosterilen.length === 0 ? <DurumKutusu durum="bos" mesaj="Süzgece uyan iş yok." /> : liste}
      <Pencere acik={acik !== null} baslik={acik === null ? 'İş' : `${isAdi(acik)} ${acik.adim.ad}`} tur="yan" kapat={() => { seciliEmirYaz(null); }}
        alt={acik === null ? undefined : <div className="tc-ih-alt">{dugme(acik)}<Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/uretim-emirleri/${String(acik.emir.emirId)}`}>Emri aç</Link></div>}>
        {acik !== null && (
          <>
            <SonOnay son={onay.son} hata={onay.hata} mesgul={onay.mesgul} geriAl={() => { void onay.geriAl(); }} kapat={onay.kapat} />
            <Ayrinti key={acik.anahtar} i={acik} izin={izin} simdi={simdi} mesgul={onay.mesgul} yaz={onayla} />
          </>
        )}
      </Pencere>
    </div>
  );
}

interface YapilacakOzellikleri { y: Yapilacak; i: HazirlikIsi; birincil?: boolean; mesgul: boolean; onayla: (maddeler: HazirlikMaddesi[]) => void }
function YapilacakDugmesi({ y, i, birincil = false, mesgul, onayla }: YapilacakOzellikleri) {
  if (y.tur === 'hazir') return <span className="tc-ih-bitti"><Simge ad="check" boyut="k" />{y.ad}</span>;
  if (y.tur === 'bekle') return <span className="tc-ih-bekle"><Simge ad="clock" boyut="k" />{y.ad}</span>;
  const etiket = `${isAdi(i)}: ${y.ad}`;
  if (y.tur === 'git') return <Link className={`tc-dugme tc-dugme-${birincil ? 'birincil' : 'ikincil'} tc-dugme-normal`} to={y.yol} aria-label={etiket}><Simge ad={y.simge} boyut="k" /><span>{y.ad}</span></Link>;
  return <Dugme tur={birincil ? 'birincil' : 'ikincil'} simge="check" disabled={mesgul} aria-label={`${etiket} (${maddeAdlari(y.maddeler)})`} title={maddeAdlari(y.maddeler)} onClick={() => { onayla(y.maddeler); }}>{y.ad}</Dugme>;
}

// Son yazımın sonucu: boşken de DOM'dadır ki ekran okuyucu duyursun.
const EYLEM_SONUCU: Readonly<Record<MaddeEylemi, string>> = { hazir: 'onaylandı', eksik: '"hazır değil" yazıldı', geri: 'elle değeri kalktı' };
function SonOnay({ son, hata, mesgul, geriAl, kapat }: { son: KonuSonu | null; hata: string | null; mesgul: boolean; geriAl: () => void; kapat: () => void }) {
  return (
    <div className="tc-ih-son" role="status" aria-live="polite" data-bos={(son === null && hata === null) || undefined}
      data-hata={hata !== null || (son?.olmayan.length ?? 0) > 0 || undefined}>
      {son !== null && (
        <>
          <Simge ad={son.olmayan.length > 0 ? 'alert' : 'check'} boyut="k" />
          <span>
            {son.kalem.emir.emirNo} OP {son.kalem.adim.opNo}: {son.geriAlindi ? 'son yazım geri alındı.' : son.yazilan.length > 0 ? `${maddeAdlari(son.yazilan)} ${EYLEM_SONUCU[son.eylem]}.` : 'yazılmadı.'}
            {son.olmayan.map((x) => <small key={x.madde}> {MADDE[x.madde].kisa}: {x.neden}</small>)}
          </span>
          {!son.geriAlindi && son.yazilan.length > 0 && <Dugme simge="back" disabled={mesgul} onClick={geriAl}>Geri al</Dugme>}
          <Dugme simge="x" aria-label="Kapat" onClick={kapat} />
        </>
      )}
      {hata !== null && <span role="alert">{hata}</span>}
    </div>
  );
}

function IsKarti({ i, simdi, dugme, ac }: { i: HazirlikIsi; simdi: number; dugme: ReactNode; ac: () => void }) {
  const once = onceMetni(i);
  // Terminal kartta ayrı yazılmaz: sırası gelince düğmenin kendisidir.
  const acikKonular = KONULAR.filter((k) => k !== 'terminal' && acikKonuMu(i.konular[k].hal));
  const kart = malzemeKarti(i);
  const basilacak = kart !== null && !kart.basildi ? kart : null;
  return (
    <article className="tc-ih-kart" aria-label={isAdi(i)}>
      <button type="button" className="tc-ih-kart-ac" data-ih-emir={i.emir.emirId} onClick={ac}>
        <Halka i={i} />
        <span className="tc-ih-kimlik">
          <b>{i.emir.emirNo}</b>
          <span><b className="tc-ih-op">OP {i.adim.opNo}</b> {i.adim.ad}</span>
          <small>{i.emir.urun.ad} · {i.adim.hedef} adet</small>
          {once !== null && <small>{once}</small>}
        </span>
        <Baslangic i={i} simdi={simdi} />
      </button>
      {(acikKonular.length > 0 || basilacak !== null) && (
        <ul className="tc-ih-eksikler">
          {basilacak !== null && <li data-hal="bekliyor"><Simge ad="printer" boyut="k" />{kartMetni(basilacak)}</li>}
          {acikKonular.map((k) => <li key={k} data-hal={i.konular[k].hal}><Simge ad={KONU_BILGISI[k].simge} boyut="k" />{KONU_BILGISI[k].kisa}: {konuMetni(i, k)}</li>)}
        </ul>
      )}
      <div className="tc-ih-kart-alt">{dugme}</div>
    </article>
  );
}

interface AyrintiOzellikleri { i: HazirlikIsi; izin: IsYetkisi; simdi: number; mesgul: boolean; yaz: (o: KonuOnayi) => void }
const HAL_TONU: Readonly<Record<KonuHali, 'tamam' | 'hata' | 'uyari' | 'pasif'>> = { hazir: 'tamam', eksik: 'hata', bekliyor: 'uyari', sirada: 'pasif', bilinmiyor: 'pasif', gerekmez: 'pasif' };
function Ayrinti({ i, izin, simdi, mesgul, yaz }: AyrintiOzellikleri) {
  const [elle, elleYaz] = useState(false);
  // Terminal maddesi şablonda kapalı olsa da gönderilmemiş iş gönderilir; maddesi yazılır.
  const konunun = (k: Konu) => i.adim.maddeler.filter((m) => MADDE_KONUSU[m.madde] === k && (m.hal !== 'gerekmez' || m.elle !== null || i.konular[k].eksikler.includes(m.madde)));
  const acikKonular = KONULAR.filter((k) => acikKonuMu(i.konular[k].hal) || i.konular[k].hal === 'sirada');
  const digerleri = KONULAR.filter((k) => !acikKonular.includes(k) && i.konular[k].hal !== 'gerekmez');
  const kart = malzemeKarti(i);
  const basilacak = kart !== null && !kart.basildi ? kart : null;
  // Tek maddeli konuda (Malzeme) maddenin adı başlığın aynısıdır; yalnız elle onayı ya da kartı yazılır.
  const hazirSozu = (k: Konu): string => [
    ...konunun(k).flatMap((m) => (MADDE[m.madde].kisa !== KONU_BILGISI[k].ad ? [`${MADDE[m.madde].kisa}${m.elle === null ? '' : ' (elle)'}`] : m.elle === null ? [] : ['Elle'])),
    ...(k === 'malzeme' && kart?.basildi === true ? [`Kart basıldı (${kart.lotlar.join(', ')})`] : []),
  ].join(' · ');
  const operator = i.adim.maddeler.filter((m) => MADDE_KONUSU[m.madde] === 'operator' && m.hal === 'eksik');
  const satir = (m: MatrisMaddesi) => <MaddeSatiri key={m.madde} m={m} i={i} izin={izin} elle={elle} mesgul={mesgul} yaz={yaz} />;
  const sonraki = i.emir.adimlar.filter((a) => a.isEmriId !== i.adim.isEmriId && a.durum !== 'tamam' && a.durum !== 'iptal');
  return (
    <div className="tc-ih-ayrinti">
      <div className="tc-ih-bas">
        <Halka i={i} />
        <dl>
          <div><dt>Parça</dt><dd>{i.emir.urun.kod} · {i.emir.urun.ad}</dd></div>
          <div><dt>Adet</dt><dd>{i.adim.hedef}</dd></div>
          <div><dt>Başlangıç</dt><dd><Baslangic i={i} simdi={simdi} /></dd></div>
          <div><dt>Teslim</dt><dd>{tarihMetni(i.emir.teslim)}</dd></div>
          {onceMetni(i) !== null && <div><dt>Sıra</dt><dd>{onceMetni(i)}</dd></div>}
        </dl>
      </div>
      {(acikKonular.length > 0 || basilacak !== null) && (
        <div className="tc-ih-bolumler">
          {acikKonular.map((k) => (
            <section key={k} className="tc-ih-bolum" data-hal={i.konular[k].hal} aria-label={KONU_BILGISI[k].ad}>
              <h3><Simge ad={KONU_BILGISI[k].simge} boyut="k" />{KONU_BILGISI[k].ad}<Rozet ton={HAL_TONU[i.konular[k].hal]}>{HAL_BILGISI[i.konular[k].hal].ad}</Rozet></h3>
              <ul>{konunun(k).map(satir)}</ul>
            </section>
          ))}
          {basilacak !== null && (
            <section className="tc-ih-bolum" data-hal="bekliyor" aria-label="Malzeme kartı">
              <h3><Simge ad="printer" boyut="k" />Malzeme kartı<Rozet ton="uyari">Basılmadı</Rozet></h3>
              <ul>
                <li data-hal="bekliyor"><Simge ad="printer" boyut="k" /><span><b>{basilacak.lotlar.join(', ')}</b></span>
                  <YapilacakDugmesi y={kartBasabilirMi(izin) ? { tur: 'git', ad: 'Kartı bas', yol: basilacak.yol, simge: 'printer' } : { tur: 'bekle', ad: 'Depo basar' }} i={i} mesgul={mesgul} onayla={() => undefined} /></li>
              </ul>
            </section>
          )}
        </div>
      )}
      {digerleri.length > 0 && (
        <section className="tc-ih-bolum" aria-label="Öteki konular">
          <h3><Simge ad="check" boyut="k" />{digerleri.every((k) => i.konular[k].hal === 'hazir') ? 'Hazır olanlar' : 'Açığı olmayanlar'}</h3>
          <ul>
            {digerleri.flatMap((k) => (elle ? konunun(k).map(satir) : [(
              <li key={k} data-hal={i.konular[k].hal}><Simge ad={HAL_BILGISI[i.konular[k].hal].simge} boyut="k" />
                <span><b>{KONU_BILGISI[k].ad}</b>{hazirSozu(k) !== '' && <small>{hazirSozu(k)}</small>}</span></li>
            )]))}
          </ul>
        </section>
      )}
      {operator.length > 0 && <p className="tc-ih-not"><Simge ad="user" boyut="k" />Operatör terminalde yapar: {maddeAdlari(operator.map((m) => m.madde))}</p>}
      {izin.yazabilir && <Dugme simge="edit" className="tc-ih-elle" aria-pressed={elle} onClick={() => { elleYaz(!elle); }}>{elle ? 'Elle değiştirmeyi bitir' : 'Elle değiştir'}</Dugme>}
      {sonraki.length > 0 && (
        <section className="tc-ih-bolum" aria-label="Emrin öteki adımları">
          <h3><Simge ad="list" boyut="k" />Emrin öteki adımları</h3>
          <ol className="tc-ih-sonraki">
            {sonraki.map((a) => {
              const eksik = hazirlikSayisi(konuDurumlari(a)).eksik;
              return (
                <li key={a.isEmriId}><b>OP {a.opNo}</b><span>{a.ad}</span>
                  <small>{a.durum === 'calisiyor' ? `Sürüyor, ${String(a.yapilan)}/${String(a.hedef)}` : a.sistemStatusu === 'fasonda' ? 'Fasonda' : eksik > 0 ? `${String(eksik)} konuda eksik` : a.durum === 'bekliyor' && a.terminal === 'gonderilmedi' ? 'Gönderilmedi' : 'Eksiği yok'}</small></li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

const ELLE_ADI: Readonly<Record<MaddeEylemi, string>> = { hazir: 'Hazır say', eksik: 'Hazır değil yap', geri: 'Elle değeri kaldır' };
function MaddeSatiri({ m, i, izin, elle, mesgul, yaz }: { m: MatrisMaddesi; elle: boolean } & Omit<AyrintiOzellikleri, 'simdi'>) {
  const [gerekce, gerekceYaz] = useState<{ eylem: MaddeEylemi; metin: string } | null>(null);
  const g = tekHucre(m);
  const eksik = m.hal === 'eksik' || (m.madde === 'yayin' && i.konular.terminal.eksikler.includes('yayin'));
  const sirada = m.madde === 'yayin' && i.konular.terminal.hal === 'sirada';
  const hal: KonuHali = sirada ? 'sirada' : eksik ? (m.madde === 'malzeme' && i.konular.malzeme.hal === 'bekliyor' ? 'bekliyor' : 'eksik') : m.hal === 'bilinmiyor' ? 'bilinmiyor' : m.hal === 'gerekmez' ? 'gerekmez' : 'hazir';
  const d = maddeDugmeleri(m);
  const eylemler: MaddeEylemi[] = [...(d.onayla ? ['hazir' as const] : []), ...(d.eksik ? ['eksik' as const] : []), ...(d.geriAl ? ['geri' as const] : [])];
  const yazilir = (eylem: MaddeEylemi, metin: string) => { gerekceYaz(null); yaz({ kalem: i, maddeler: [m.madde], eylem, gerekce: metin }); };
  const basla = (eylem: MaddeEylemi) => { if (gerekceIsteyenSayisi([i], m.madde, eylem) > 0) gerekceYaz({ eylem, metin: '' }); else yazilir(eylem, ''); };
  // Terminal sırasını beklerken de gönderilebilir (eksikle): gerekçe ve onay kuralı gönderme penceresindedir.
  const y = !eksik ? null : sirada ? terminalYapilacagi(i, izin, 'Eksikle gönder') : hal === 'bekliyor' ? null : maddeYapilacagi(m.madde, i, izin);
  const tedarik = m.madde === 'malzeme' ? (i.adim.tedarik ?? []).filter((t) => !t.fason) : [];
  return (
    <li data-hal={hal}>
      <Simge ad={HAL_BILGISI[hal].simge} boyut="k" />
      <span>
        <b>{m.madde === 'yayin' && eksik ? 'Terminale gönderilmedi' : MADDE[m.madde].ad}</b>
        {sirada && <small>Önceki konular bitince gönderilir</small>}
        {tedarik.map((t) => <small key={`${t.talepNo}${t.siparisNo ?? ''}`}>{t.siparisNo === null ? `Talep ${t.talepNo}` : `Sipariş ${t.siparisNo}, teslim ${tarihMetni(t.termin)}`}</small>)}
        {g.elle && <small>Elle: {g.ad.toLocaleLowerCase('tr')}{m.elle?.kisiAdi != null && `, ${m.elle.kisiAdi}`}{m.elle?.gerekce != null && ` (${m.elle.gerekce})`}</small>}
      </span>
      {elle ? (
        <span className="tc-ih-elle-dugmeler">
          {eylemler.map((e) => <Dugme key={e} disabled={mesgul} aria-label={`${MADDE[m.madde].ad}: ${ELLE_ADI[e]}`} onClick={() => { basla(e); }}>{ELLE_ADI[e]}</Dugme>)}
        </span>
      ) : y !== null && <YapilacakDugmesi y={y} i={i} mesgul={mesgul} onayla={() => { yazilir('hazir', ''); }} />}
      {gerekce !== null && (
        <div className="tc-ih-gerekce">
          <CokSatir etiket="Gerekçe" rows={2} autoFocus value={gerekce.metin} placeholder={`Zorunlu, en az ${String(GEREKCE_EN_AZ)} karakter`} onChange={(o) => { gerekceYaz({ ...gerekce, metin: o.target.value }); }} />
          <Dugme tur="birincil" simge="check" disabled={mesgul || !gerekceYeterli(gerekce.metin)} onClick={() => { yazilir(gerekce.eylem, gerekce.metin); }}>{ELLE_ADI[gerekce.eylem]}</Dugme>
          <Dugme onClick={() => { gerekceYaz(null); }}>Vazgeç</Dugme>
        </div>
      )}
    </li>
  );
}
