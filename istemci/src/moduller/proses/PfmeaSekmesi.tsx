import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { PfmeaCevabi, PfmeaSatiri, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { Menu, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { anahtarlar } from './anahtarlar.ts';
import { sinifTonu } from './kontrol-plani.ts';
import { pfmeaYaz } from './PfmeaFormu.tsx';
import {
  aksiyonGecikti, AKSIYON_DURUMU, AKSIYON_TURU, AP, IS_OGESI_TURU, MATRIS_GRUPLARI, PUAN_ALANLARI, UYARI_METNI, adimEtiketi, gorevMetni, grupDegistir, hucreYaz, listeKur, opAnahtari, pfmeaSuz, pfmeaUyarilari,
  rotaAdimlari, sayac, type HucreAlani, type MatrisGrubu, type PfmeaSuzgeci, type RotaAdimi,
} from './pfmea.ts';

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;

// Açık sütun grupları kullanıcının tarayıcısında kalır (4182); depolama kapalı ya da bozuksa hepsi açık.
const GRUP_ANAHTARI = 'proses.pfmea.gruplar';
const HEPSI: ReadonlySet<MatrisGrubu> = new Set(MATRIS_GRUPLARI.map((x) => x.g));
function kayitliGruplar(): ReadonlySet<MatrisGrubu> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(GRUP_ANAHTARI) ?? 'null');
    const g = Array.isArray(v) ? v.filter((x): x is MatrisGrubu => HEPSI.has(x as MatrisGrubu)) : [];
    return g.length === 0 ? HEPSI : new Set(g);
  } catch { return HEPSI; }
}
function useGruplar() {
  const [acik, acikYaz] = useState<ReadonlySet<MatrisGrubu>>(kayitliGruplar);
  const degistir = (g: MatrisGrubu) => {
    const y = grupDegistir(acik, g);
    acikYaz(y);
    try { localStorage.setItem(GRUP_ANAHTARI, JSON.stringify([...y])); } catch { /* depolama kapalı: seçim bu açılışta kalır */ }
  };
  return { acik, degistir };
}

// Dar ekranda tablo yerine zincir kartı çizilir. jsdom gibi matchMedia'sız ortamda sorgu tutmaz (tablo çizilir).
export function useMedya(sorgu: string): boolean {
  const [tutar, tutarYaz] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(sorgu).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const m = window.matchMedia(sorgu);
    const dinle = () => { tutarYaz(m.matches); };
    m.addEventListener('change', dinle);
    return () => { m.removeEventListener('change', dinle); };
  }, [sorgu]);
  return tutar;
}

const aksiyonMetni = (s: PfmeaSatiri): string | null => (s.aksiyonlar.length === 0 ? null : s.aksiyonlar.map((a) =>
  `${AKSIYON_TURU[a.tur]}: ${a.metin} (${[a.sorumlu, a.sonGun, AKSIYON_DURUMU[a.durum].metin, a.tamamlanma, a.kanit].filter(Boolean).join(', ')})`).join('; '));

export function pfmeaCsv(veri: PfmeaCevabi, parca: ProsesParcaCevabi, satirlar: readonly PfmeaSatiri[]) {
  const basliklar = ['Sıra', 'Op', 'İşlem', 'Fason', 'İş öğesi', 'İşlev', 'Hata türü', 'Etki', 'Şiddet', 'Neden', 'Olasılık', 'Önleme', 'Tespit', 'Tespit puanı', 'Öncelik',
    'Karakteristik', 'Sınıf', 'Aksiyonlar', 'Sonra şiddet', 'Sonra olasılık', 'Sonra tespit', 'Sonra öncelik', 'Aksiyonsuz gerekçe'];
  const adimlar = rotaAdimlari(parca.operasyonlar, veri.pfmea);
  csvIndir(`pfmea-${parca.malzeme.kod}`, basliklar, satirlar.map((s) => {
    const b = veri.balonlar.find((x) => x.no === s.balonNo);
    const op = adimlar.find((a) => a.anahtar === opAnahtari(s));
    const oge = veri.pfmea?.isOgeleri.find((o) => o.sira === s.nedenIsOgesiSira);
    // Rotadan kalkanın eski numarası bugün başka operasyonda olabilir.
    return [s.sira, op?.durum === 'kalkan' ? null : s.opNo, op === undefined ? null : op.durum === 'kalkan' ? `${op.ad} (rotadan kalktı)` : op.ad, op?.fason === true ? 'Evet' : null, oge === undefined ? null : `${IS_OGESI_TURU[oge.tur]} · ${oge.ad}`, s.islev, s.hataTuru,
      s.etki, s.siddet, s.neden, s.olasilik, s.onleme, s.tespit, s.tespitPuani, s.oncelik === null ? null : AP[s.oncelik].metin, s.balonNo, b?.sinif ?? null,
      aksiyonMetni(s), s.sonraSiddet, s.sonraOlasilik, s.sonraTespit, s.sonraOncelik === null ? null : AP[s.sonraOncelik].metin, s.gerekce];
  }));
}

const apRozeti = (o: PfmeaSatiri['oncelik']) => (o === null ? <span className="tc-proses-pf-bos">—</span> : <Rozet ton={AP[o].ton}>{AP[o].metin}</Rozet>);
// 7 ve üstü şiddet, olasılık ve tespit dikkat ister (gösterge satırıyla aynı eşik).
const Puan = ({ deger }: { deger: number | null }) => (deger === null ? <span className="tc-proses-pf-bos">—</span>
  : <span className="tc-proses-pf-p" data-yuksek={deger >= 7 ? '' : undefined}>{deger}</span>);

const ALAN_ADI: Record<HucreAlani, string> = {
  islev: 'İşlev', etki: 'Hata etkisi', hataTuru: 'Hata türü', neden: 'Neden', onleme: 'Önleme', tespit: 'Tespit', siddet: 'Şiddet', olasilik: 'Olasılık',
  tespitPuani: 'Tespit puanı',
};
const PUAN_SECENEKLERI = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

interface Duzen { sira: number; alan: HucreAlani; deger: string }

interface Ozellikler {
  parca: ProsesParcaCevabi;
  veri: PfmeaCevabi;
  pfmea: Pfmea;
  yazabilir: boolean;
  duzenle: (s: PfmeaSatiri) => void;
  ekle: (a: RotaAdimi) => void;
  bagla: (a: RotaAdimi) => void;
  sil: (s: PfmeaSatiri) => void;
}

// PFMEA tek matris (4053): bütün rota adımları (fason dahil) grup satırı, her hata zinciri tek satır; sütun grupları AIAG-VDA
// adımlarıdır (2-3 yapı ve işlev, 4 hata, 5 risk, 6 aksiyon). Metin ve puan hücresi yerinde yazılır, her yazım bütün listeyi
// yeni sürümle kaydeder; iş öğesi ve aksiyon tam formda. Telefonda aynı veri zincir kartıdır.
export function PfmeaMatrisi({ parca, veri, pfmea, yazabilir, duzenle, ekle, bagla, sil }: Ozellikler) {
  const no = parca.malzeme.no;
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const dar = useMedya('(max-width: 767px)');
  const [suzgec, suzgecYaz] = useState<PfmeaSuzgeci>('hepsi');
  const [duzen, duzenDurumu] = useState<Duzen | null>(null);
  // Enter ve odaktan çıkış aynı yazımı iki kez göndermesin, Esc'ten sonraki odak kaybı kaydetmesin: yalnız etkin düzen kaydedilir.
  const etkin = useRef<Duzen | null>(null);
  const duzenYaz = (d: Duzen | null) => { etkin.current = d; duzenDurumu(d); };
  const [mesgul, mesgulYaz] = useState(false);
  const { acik: gr, degistir: grupYaz } = useGruplar();
  const ac = (g: MatrisGrubu) => gr.has(g);

  const adimlar = rotaAdimlari(parca.operasyonlar, pfmea);
  const fasonOplar = new Set(adimlar.filter((a) => a.fason).map((a) => a.anahtar));
  const say = sayac(pfmea.satirlar, fasonOplar);
  const gorunen = pfmeaSuz(pfmea.satirlar, suzgec === 'hepsi' ? 'oncelik' : suzgec, fasonOplar);
  // "Hepsi"de zincirsiz adım da görünür (kapsama eksiği); süzgeçte yalnız zinciri olan adımlar.
  const gruplar: { adim: RotaAdimi | null; satirlar: PfmeaSatiri[] }[] = [
    ...adimlar.map((a) => ({ adim: a, satirlar: gorunen.filter((s) => opAnahtari(s) === a.anahtar) })),
    { adim: null, satirlar: gorunen.filter((s) => opAnahtari(s) === '') },
  ].filter((g) => g.satirlar.length > 0 || (suzgec === 'hepsi' && g.adim !== null));

  const kaydet = async (d: Duzen) => {
    if (etkin.current !== d) return;
    const s = pfmea.satirlar.find((x) => x.sira === d.sira);
    if (s === undefined) { duzenYaz(null); return; }
    const yeni = hucreYaz(s, d.alan, d.deger);
    if (typeof yeni === 'string') { bildirim.bildir('hata', yeni); return; }
    const eski = PUAN_ALANLARI.has(d.alan) ? s[d.alan] : (s[d.alan] ?? '');
    const simdi = yeni[d.alan] ?? '';
    duzenYaz(null);
    if (String(eski ?? '') === String(simdi)) return;
    mesgulYaz(true);
    try {
      await pfmeaYaz(no, { surum: pfmea.surum, satirlar: listeKur(pfmea.satirlar, s.sira, yeni) });
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      bildirim.bildir('tamam', `${ALAN_ADI[d.alan]} kaydedildi.`);
    } catch (e) {
      bildirim.bildir('hata', hataIletisi(e, 'PFMEA kaydedilemedi.'));
    } finally {
      mesgulYaz(false);
    }
  };

  const tus = (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>, d: Duzen) => {
    if (e.key === 'Escape') { e.preventDefault(); duzenYaz(null); }
    if (e.key === 'Enter') { e.preventDefault(); void kaydet(d); }
  };

  // Yazan rolde hücre düğmedir: tıklanınca yerinde girdi açılır; Enter ya da odaktan çıkış kaydeder, Esc vazgeçer.
  const hucre = (s: PfmeaSatiri, alan: HucreAlani, icerik: ReactNode, sinif?: string) => {
    const deger = s[alan];
    if (duzen?.sira === s.sira && duzen.alan === alan) {
      const ortak = {
        autoFocus: true, 'aria-label': `${ALAN_ADI[alan]} · ${s.hataTuru}`, className: 'tc-proses-pf-girdi',
        onBlur: () => { void kaydet(duzen); },
      };
      return (
        <td className={`tc-proses-pf-duzen${sinif === undefined ? '' : ` ${sinif}`}`}>
          {PUAN_ALANLARI.has(alan)
            ? <select {...ortak} value={duzen.deger} onChange={(e) => { duzenYaz({ ...duzen, deger: e.target.value }); }} onKeyDown={(e) => { tus(e, duzen); }}>
              {PUAN_SECENEKLERI.map((p) => <option key={p} value={p}>{p === '' ? '—' : p}</option>)}
            </select>
            : <input {...ortak} type="text" maxLength={200} value={duzen.deger} onChange={(e) => { duzenYaz({ ...duzen, deger: e.target.value }); }}
              onKeyDown={(e) => { tus(e, duzen); }} />}
        </td>
      );
    }
    if (!yazabilir) return <td className={sinif}>{icerik}</td>;
    return (
      <td className={sinif}>
        <button type="button" className="tc-proses-pf-hucre" disabled={mesgul} aria-label={`${ALAN_ADI[alan]}: ${deger === null ? 'boş' : String(deger)} · düzenle`}
          onClick={() => { duzenYaz({ sira: s.sira, alan, deger: deger === null ? '' : String(deger) }); }}>{icerik}</button>
      </td>
    );
  };

  const oge = (s: PfmeaSatiri) => pfmea.isOgeleri.find((o) => o.sira === s.nedenIsOgesiSira) ?? null;
  const ogeIcerigi = (s: PfmeaSatiri) => {
    const o = oge(s);
    return o === null ? <span className="tc-proses-pf-bos">—</span> : <><span className="tc-proses-pf-m4">{IS_OGESI_TURU[o.tur]}</span><span>{o.ad}</span></>;
  };
  const islevIcerigi = (s: PfmeaSatiri) => {
    const b = s.balonNo === null ? null : veri.balonlar.find((x) => x.no === s.balonNo) ?? null;
    return (
      <>
        {s.islev ?? <span className="tc-proses-pf-bos">—</span>}
        {s.balonNo !== null && (
          <small className="tc-proses-pf-ikincil">Karakteristik {s.balonNo}{b === null ? '' : ` · ${b.nominal}`}
            {b?.sinif != null && <> <Rozet ton={sinifTonu(b.sinif)} gorunum="cizgi">{b.sinif}</Rozet></>}
          </small>
        )}
      </>
    );
  };
  const metin = (x: string | null) => x ?? <span className="tc-proses-pf-bos">Yazılmadı</span>;
  const bugun = tesisGunu(Date.now());
  const aksiyonIcerigi = (s: PfmeaSatiri) => (s.aksiyonlar.length === 0
    ? <span className="tc-proses-pf-bos">{s.gerekce === null ? 'Aksiyon yok' : `Aksiyonsuz: ${s.gerekce}`}</span>
    : (
      <ul className="tc-proses-pf-aks">
        {s.aksiyonlar.map((a, i) => {
          const gecikti = aksiyonGecikti(a, bugun);
          return (
            <li key={i} data-durum={a.durum} data-gecikti={gecikti || undefined}>
              <Simge ad={a.durum === 'tamam' ? 'check' : a.durum === 'iptal' ? 'x' : gecikti ? 'alert' : 'clock'} />
              <span>{a.metin}<small className="tc-proses-pf-ikincil">{[a.sorumlu, gecikti ? 'Gecikti' : AKSIYON_DURUMU[a.durum].metin, a.sonGun === null ? null : tarihMetni(a.sonGun), gorevMetni(a)].filter(Boolean).join(' · ')}</small></span>
            </li>
          );
        })}
      </ul>
    ));
  const hataIcerigi = (s: PfmeaSatiri) => {
    const u = pfmeaUyarilari(s, veri.balonlar, parca.operasyonlar);
    return (
      <span className="tc-proses-pf-hata-hucre">
        <b>{s.hataTuru}</b>
        {u.length > 0 && <span className="tc-proses-pf-uyari-simge" title={u.map((x) => UYARI_METNI[x]).join(' ')}><Simge ad="alert" /><span className="tc-gizli-etiket">{`${String(u.length)} uyarı`}</span></span>}
      </span>
    );
  };
  const baglaDugmesi = (a: RotaAdimi | null) => a !== null && a.durum !== 'rotada' && yazabilir && (
    <button type="button" className="tc-proses-pf-ekle" aria-label={`${adimEtiketi(a)}: operasyona bağla`} onClick={() => { bagla(a); }}><Simge ad="route" />Operasyona bağla</button>
  );
  const opBasligi = (a: RotaAdimi | null, n: number) => (a === null ? <b>Operasyon seçilmedi</b> : (
    <>
      <Simge ad={a.fason ? 'truck' : 'gear'} />
      <b>{adimEtiketi(a)}</b>
      {a.fason && <Rozet ton="bilgi">Fason</Rozet>}
      <small>{a.fason ? 'Önleme tedarikçi şartı, tespit giriş kontrolü' : (a.tezgah ?? '')}</small>
      <small>{n === 0 ? '' : `${String(n)} zincir`}</small>
      {n === 0 && a.durum === 'rotada' && <span className="tc-proses-pf-yok"><Simge ad="alert" />Zincir yok</span>}
      {baglaDugmesi(a)}
    </>
  ));
  const suzgecler: { s: PfmeaSuzgeci; metin: string }[] = [
    { s: 'hepsi', metin: `Hepsi · ${String(say.hepsi)}` }, { s: 'yuksek', metin: `Yüksek · ${String(say.yuksek)}` },
    { s: 'acik', metin: `Aksiyon açık · ${String(say.acik)}` }, { s: 'fason', metin: `Fason zinciri · ${String(say.fason)}` },
  ];
  const sutunSayisi = (ac('yapi') ? 2 : 0) + (ac('hata') ? 4 : 0) + (ac('risk') ? 5 : 0) + (ac('aksiyon') ? 1 : 0) + (ac('sonra') ? 4 : 0) + (yazabilir ? 1 : 0);

  return (
    <div className="tc-proses-pf-matris">
      <div className="tc-proses-pf-arac">
        <div className="tc-proses-pf-suzgecler" role="group" aria-label="Göster">
          {suzgecler.map((x) => (
            <button key={x.s} type="button" className="tc-proses-pf-suzgec" aria-pressed={suzgec === x.s} onClick={() => { suzgecYaz(x.s); }}>{x.metin}</button>
          ))}
        </div>
        {!dar && (
          <div className="tc-proses-pf-gruplar" role="group" aria-label="Sütun grupları">
            {MATRIS_GRUPLARI.map((x) => (
              <button key={x.g} type="button" className="tc-proses-pf-grup-cip" aria-pressed={ac(x.g)} disabled={ac(x.g) && gr.size === 1}
                onClick={() => { grupYaz(x.g); }}><Simge ad={ac(x.g) ? 'check' : 'eye'} />{x.ad}</button>
            ))}
          </div>
        )}
        {!dar && (
          <p className="tc-proses-pf-gosterge"><span>S Şiddet</span><span>O Olasılık</span><span>D Tespit</span><span>AP Eylem önceliği</span>
            <span><span className="tc-proses-pf-p" data-yuksek="">7</span> 7 ve üstü</span></p>
        )}
      </div>
      {gruplar.length === 0 ? <p className="tc-proses-not">{suzgec === 'yuksek' ? 'Öncelik Yüksek zincir yok.' : suzgec === 'fason' ? 'Fason adımda zincir yok.' : 'Açık aksiyon yok.'}</p>
        : dar ? (
          <div className="tc-proses-pf-kartlar" aria-label="PFMEA zincirleri">
            {gruplar.map((g) => (
              <section key={g.adim?.anahtar ?? 'yok'} className="tc-proses-pf-kgrup" data-fason={g.adim?.fason === true ? '' : undefined}
                aria-label={g.adim === null ? 'Operasyon seçilmedi' : adimEtiketi(g.adim)}>
                <h4 className="tc-proses-pf-kbas">
                  {g.adim === null ? 'Operasyon seçilmedi' : adimEtiketi(g.adim)}
                  {g.adim?.fason === true ? <Rozet ton="bilgi">Fason</Rozet>
                    : g.satirlar.length === 0 && g.adim?.durum === 'rotada' ? <span className="tc-proses-pf-yok"><Simge ad="alert" />Zincir yok</span> : <small>{g.satirlar.length} zincir</small>}
                </h4>
                {baglaDugmesi(g.adim)}
                {g.satirlar.map((s) => {
                  const o = oge(s);
                  return (
                    <article key={s.sira} className="tc-proses-pf-zk">
                      <header><b>{s.hataTuru}</b>{apRozeti(s.oncelik)}</header>
                      <dl>
                        <dt>İş öğesi</dt><dd>{o === null ? '—' : `${IS_OGESI_TURU[o.tur]} · ${o.ad}`}</dd>
                        <dt>Etki</dt><dd>{metin(s.etki)}</dd>
                        <dt>Neden</dt><dd>{metin(s.neden)}</dd>
                        <dt>Önleme</dt><dd>{metin(s.onleme)}</dd>
                        <dt>Tespit</dt><dd>{metin(s.tespit)}</dd>
                        <dt>Aksiyon</dt><dd>{aksiyonIcerigi(s)}</dd>
                      </dl>
                      <div className="tc-proses-pf-zk-puan">
                        <div><small>Şiddet</small><Puan deger={s.siddet} /></div>
                        <div><small>Olasılık</small><Puan deger={s.olasilik} /></div>
                        <div><small>Tespit</small><Puan deger={s.tespitPuani} /></div>
                      </div>
                      {yazabilir && (
                        <footer>
                          <button type="button" className="tc-proses-pf-ekle" onClick={() => { duzenle(s); }}><Simge ad="edit" />Düzenle</button>
                          <Menu etiket={`${s.hataTuru} için diğer işlemler`} simge="more" ogeler={[{ anahtar: 'sil', baslik: 'Zinciri sil', simge: 'trash', ton: 'tehlike', sec: () => { sil(s); } }]} />
                        </footer>
                      )}
                    </article>
                  );
                })}
                {yazabilir && g.adim?.durum === 'rotada' && (
                  <button type="button" className="tc-proses-pf-ekle" onClick={() => { if (g.adim !== null) ekle(g.adim); }}><Simge ad="plus" />OP {g.adim.opNo} için zincir ekle</button>
                )}
              </section>
            ))}
          </div>
        ) : (
          <>
            <div className="tc-proses-pf-kaydir" role="region" aria-label="PFMEA matrisi, sağa kayar" tabIndex={0}>
              <table className="tc-proses-pf-tablo" aria-label="PFMEA matrisi" data-yazar={yazabilir ? '' : undefined}>
                <colgroup>
                  {ac('yapi') && <><col data-g="oge" /><col data-g="metin" /></>}
                  {ac('hata') && <><col data-g="metin" /><col data-g="puan" /><col data-g="metin" /><col data-g="metin" /></>}
                  {ac('risk') && <><col data-g="metin" /><col data-g="puan" /><col data-g="metin" /><col data-g="puan" /><col data-g="ap" /></>}
                  {ac('aksiyon') && <col data-g="aksiyon" />}
                  {ac('sonra') && <><col data-g="puan" /><col data-g="puan" /><col data-g="puan" /><col data-g="ap" /></>}
                  {yazabilir && <col data-g="islem" />}
                </colgroup>
                <thead>
                  <tr className="tc-proses-pf-grp">
                    {ac('yapi') && <th colSpan={2} scope="colgroup" data-grp="1"><span className="tc-proses-pf-adno">2-3</span>Yapı ve işlev</th>}
                    {ac('hata') && <th colSpan={4} scope="colgroup" data-grp="2"><span className="tc-proses-pf-adno">4</span>Hata zinciri</th>}
                    {ac('risk') && <th colSpan={5} scope="colgroup" data-grp="3"><span className="tc-proses-pf-adno">5</span>Risk</th>}
                    {ac('aksiyon') && <th scope="colgroup" data-grp="4"><span className="tc-proses-pf-adno">6</span>Aksiyon</th>}
                    {ac('sonra') && <th colSpan={4} scope="colgroup" data-grp="5">Aksiyon sonrası</th>}
                    {yazabilir && <th scope="colgroup" data-grp="5" />}
                  </tr>
                  <tr className="tc-proses-pf-ad">
                    {ac('yapi') && <><th scope="col" className="tc-proses-pf-sabit">İş öğesi</th><th scope="col">İşlev</th></>}
                    {ac('hata') && <><th scope="col">Hata etkisi</th><th scope="col" className="tc-proses-pf-n" title="Şiddet">S</th><th scope="col">Hata türü</th><th scope="col">Neden</th></>}
                    {ac('risk') && <><th scope="col">Önleme</th><th scope="col" className="tc-proses-pf-n" title="Olasılık">O</th><th scope="col">Tespit</th>
                      <th scope="col" className="tc-proses-pf-n" title="Tespit puanı">D</th><th scope="col" className="tc-proses-pf-n tc-proses-pf-ap" title="Eylem önceliği">AP</th></>}
                    {ac('aksiyon') && <th scope="col">Aksiyon</th>}
                    {ac('sonra') && <><th scope="col" className="tc-proses-pf-n" title="Aksiyon sonrası şiddet">S</th><th scope="col" className="tc-proses-pf-n" title="Aksiyon sonrası olasılık">O</th>
                      <th scope="col" className="tc-proses-pf-n" title="Aksiyon sonrası tespit">D</th><th scope="col" className="tc-proses-pf-n" title="Aksiyon sonrası öncelik">AP</th></>}
                    {yazabilir && <th scope="col"><span className="tc-gizli-etiket">İşlem</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {gruplar.map((g) => (
                    <Fragment key={g.adim?.anahtar ?? 'yok'}>
                      <tr className="tc-proses-pf-op" data-fason={g.adim?.fason === true ? '' : undefined}>
                        <th colSpan={sutunSayisi} scope="rowgroup"><span className="tc-proses-pf-opb">{opBasligi(g.adim, g.satirlar.length)}</span></th>
                      </tr>
                      {g.satirlar.map((s) => (
                        <tr key={s.sira} className="tc-proses-pf-z">
                          {ac('yapi') && (yazabilir ? (
                            <td className="tc-proses-pf-sabit">
                              <button type="button" className="tc-proses-pf-hucre" disabled={mesgul} aria-label={`İş öğesi · ${s.hataTuru} · tam formda düzenle`} onClick={() => { duzenle(s); }}>{ogeIcerigi(s)}</button>
                            </td>
                          ) : <td className="tc-proses-pf-sabit">{ogeIcerigi(s)}</td>)}
                          {ac('yapi') && hucre(s, 'islev', islevIcerigi(s))}
                          {ac('hata') && <>
                            {hucre(s, 'etki', metin(s.etki))}
                            {hucre(s, 'siddet', <Puan deger={s.siddet} />, 'tc-proses-pf-n')}
                            {hucre(s, 'hataTuru', hataIcerigi(s))}
                            {hucre(s, 'neden', metin(s.neden))}
                          </>}
                          {ac('risk') && <>
                            {hucre(s, 'onleme', metin(s.onleme))}
                            {hucre(s, 'olasilik', <Puan deger={s.olasilik} />, 'tc-proses-pf-n')}
                            {hucre(s, 'tespit', metin(s.tespit))}
                            {hucre(s, 'tespitPuani', <Puan deger={s.tespitPuani} />, 'tc-proses-pf-n')}
                            <td className="tc-proses-pf-n tc-proses-pf-ap">{apRozeti(s.oncelik)}</td>
                          </>}
                          {ac('aksiyon') && (yazabilir ? (
                            <td>
                              <button type="button" className="tc-proses-pf-hucre" disabled={mesgul} aria-label={`Aksiyon · ${s.hataTuru} · tam formda düzenle`} onClick={() => { duzenle(s); }}>{aksiyonIcerigi(s)}</button>
                            </td>
                          ) : <td>{aksiyonIcerigi(s)}</td>)}
                          {ac('sonra') && <>
                            <td className="tc-proses-pf-n"><Puan deger={s.sonraSiddet} /></td>
                            <td className="tc-proses-pf-n"><Puan deger={s.sonraOlasilik} /></td>
                            <td className="tc-proses-pf-n"><Puan deger={s.sonraTespit} /></td>
                            <td className="tc-proses-pf-n">{apRozeti(s.sonraOncelik)}</td>
                          </>}
                          {yazabilir && (
                            <td className="tc-proses-pf-n">
                              <Menu etiket={`${s.hataTuru} için diğer işlemler`} simge="more" ogeler={[
                                { anahtar: 'duzenle', baslik: 'Tam formda düzenle', simge: 'edit', sec: () => { duzenle(s); } },
                                { anahtar: 'sil', baslik: 'Zinciri sil', simge: 'trash', ton: 'tehlike', sec: () => { sil(s); } },
                              ]} />
                            </td>
                          )}
                        </tr>
                      ))}
                      {yazabilir && g.adim?.durum === 'rotada' && (
                        <tr className="tc-proses-pf-ekle-satir">
                          <td colSpan={sutunSayisi}>
                            <button type="button" className="tc-proses-pf-ekle" onClick={() => { if (g.adim !== null) ekle(g.adim); }}><Simge ad="plus" />OP {g.adim.opNo} için zincir ekle</button>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="tc-proses-pf-ipucu">
              <Simge ad="chev-right" />
              {yazabilir ? 'Tablo sağa kayar; iş öğesi solda, öncelik (AP) sağda görünür kalır. Hücreye tıklayınca yerinde yazılır: Enter kaydeder, Esc vazgeçer. İş öğesi ve aksiyon tam formda.'
                : 'Tablo sağa kayar; iş öğesi solda, öncelik (AP) sağda görünür kalır.'}
            </p>
          </>
        )}
    </div>
  );
}
