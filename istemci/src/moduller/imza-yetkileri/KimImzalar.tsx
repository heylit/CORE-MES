import { useState, type ReactNode } from 'react';
import {
  GOREVLI_ADLARI, degerOku, degerYaz, hucreYazisi, imzaYolu, isAramayaUyarMi, limitAraligi, onaylayanlar, sinirDegeri, toplamDeger,
  type ImzaAdimi, type ImzaGorevlisi, type ImzaYolu,
} from '#paylasilan/imza-yetkisi-hesap.ts';
import { IMZA_ROLLERI } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { ImzaIsi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { AcilirBolum, AramaliSecim, Dugme, Girdi, IsaretKutusu, Kart, Rozet, Secim, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { PdfDugmesi } from './PdfDugmesi.tsx';
import { gorevliler, sonrakiYazisi, yolAdimlari, yolPdfi, type PdfKaynagi, type YolAdimi } from './cikti.ts';

const OKUNMADI = 'Anlaşılmadı. Örnek: 750 bin, 1,5 milyon ya da 750.000';
const ADIM_SIMGESI: Readonly<Record<YolAdimi['tur'], SimgeAdi>> = { hazirlar: 'edit', gorus: 'users', imza: 'check' };

function Adim({ a, sag }: { a: YolAdimi; sag?: ReactNode }) {
  return (
    <li className="iy-adim" data-imza={a.tur === 'imza'}>
      <span className="iy-adim-simge"><Simge ad={ADIM_SIMGESI[a.tur]} boyut="k" /></span>
      <div className="iy-adim-metin"><small>{a.baslik}</small><b>{a.kim}</b>{a.alt !== '' && <p>{a.alt}</p>}</div>
      {sag}
    </li>
  );
}

function LimitSeridi({ is, yol }: { is: ImzaIsi; yol: ImzaYolu }) {
  return (
    <section className="iy-serit" aria-labelledby="iy-serit-baslik">
      <h3 id="iy-serit-baslik">Limit nerede değişir?</h3>
      <ol>
        {onaylayanlar(is).map((h) => (
          <li key={h.rol} aria-current={h.rol === yol.asil ? 'true' : undefined}>
            <b>{GOREVLI_ADLARI[h.rol]}</b><span>{limitAraligi(is, h)}</span>{yol.ikiImza && h.rol === yol.asil && <b>iki imza</b>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// Tutara bağlı olmayan, hücresi yazıyla anlatılan iş (imza sirküleri gibi): hesap yapılmaz, belgedeki yazı gösterilir.
function MetinCevabi({ is }: { is: ImzaIsi }) {
  return (
    <>
      <h2>Bu işte imza tutara göre değişmez</h2>
      <p className="iy-alt">{is.ad}</p>
      <dl className="iy-metin">
        {IMZA_ROLLERI.flatMap((rol) => {
          const y = hucreYazisi(is, rol);
          return y === null ? [] : [(
            <div key={rol}><dt>{GOREVLI_ADLARI[rol]}</dt><dd><b>{y.ust}</b>{y.ikiImza && <Rozet ton="bilgi">Birlikte imza</Rozet>}{y.alt !== null && <small>{y.alt}</small>}</dd></div>
          )];
        })}
      </dl>
    </>
  );
}

const cevapBasligi = (imzalar: readonly ImzaAdimi[]): string => {
  const bekleyen = imzalar.find((a) => a.bekler);
  if (bekleyen) return `${GOREVLI_ADLARI[bekleyen.gorevli]} beklenir, vekili yok`;
  return `${gorevliler(imzalar.map((a) => a.gorevli))} ${imzalar.length > 1 ? 'birlikte imzalar' : 'imzalar'}`;
};

function YolCevabi({ kaynak, is, yol, deger, altYazi, yerindeDegil, yerindeDegilYaz }: {
  kaynak: PdfKaynagi;
  is: ImzaIsi; yol: ImzaYolu; deger: bigint | null; altYazi: string;
  yerindeDegil: ReadonlySet<ImzaGorevlisi>; yerindeDegilYaz: (yeni: ReadonlySet<ImzaGorevlisi>) => void;
}) {
  const sonraki = sonrakiYazisi(is, deger);
  return (
    <>
      <h2>{cevapBasligi(yol.imzalar)}</h2>
      <p className="iy-alt">{altYazi}</p>
      {yol.notlar.map((n) => <p key={n} className="iy-neden">{n}</p>)}
      <ol className="iy-yol" aria-label="İmza sırası">
        {yolAdimlari(is, yol).map((a) => {
          const { gorevli } = a;
          return (
            <Adim
              key={`${a.tur} ${a.kim}`} a={a}
              sag={gorevli !== null && (
                <IsaretKutusu etiket="Yerinde değil" aria-label={`${a.kim} yerinde değil`} checked={false} onChange={() => { yerindeDegilYaz(new Set([...yerindeDegil, gorevli])); }} />
              )}
            />
          );
        })}
      </ol>
      {yerindeDegil.size > 0 && (
        <p className="iy-yok">
          <span>Yerinde değil sayılan: {[...yerindeDegil].map((g) => GOREVLI_ADLARI[g]).join(', ')}</span>
          <Dugme onClick={() => { yerindeDegilYaz(new Set()); }}>Herkes yerinde say</Dugme>
        </p>
      )}
      {is.olcu !== 'yok' && <LimitSeridi is={is} yol={yol} />}
      {sonraki !== null && <p className="iy-sonraki">{sonraki}</p>}
      <div><PdfDugmesi baslik="Bu cevabı PDF indir" belge={yolPdfi(kaynak, is, altYazi, yol, deger)} /></div>
    </>
  );
}

// Seçilen işin alanları ve cevabı; iş değişince bütünüyle yeniden kurulur, önceki işin tutarı yeni işe taşınmaz.
function IsSorusu({ kaynak, is }: { kaynak: PdfKaynagi; is: ImzaIsi }) {
  const [tutar, tutarYaz] = useState('');
  const [son30, son30Yaz] = useState('');
  const [yerindeDegil, yerindeDegilYaz] = useState<ReadonlySet<ImzaGorevlisi>>(new Set());
  const secilebilir = is.tur === 'kisiye-gore' ? onaylayanlar(is).filter((h) => h.altMetin !== null) : [];
  const [rol, rolYaz] = useState(secilebilir[0]?.rol);
  const secilen = secilebilir.find((h) => h.rol === rol);

  const tl = is.olcu === 'tl';
  const olculu = is.olcu !== 'yok' && is.tur !== 'metin';
  const okunan = olculu ? degerOku(tutar) : null;
  const okunan30 = olculu && tl ? degerOku(son30) : null;
  const kotu = okunan === 'okunmadi' || okunan30 === 'okunmadi';
  const deger = okunan === 'okunmadi' || okunan30 === 'okunmadi' ? null : toplamDeger(okunan, okunan30);
  // Tutar ya da seçim değişince imzalayanlar değişir; önceki kişiler için söylenen "yerinde değil" yeni soruya taşınmaz.
  const sor = (yaz: () => void) => { yaz(); yerindeDegilYaz(new Set()); };
  const limitler = [...new Set(onaylayanlar(is).flatMap((h) => { const s = sinirDegeri(h.ustSinir); return s === null ? [] : [degerYaz(is.olcu, s)]; }))];

  const altYazi = () => {
    if (secilen?.altMetin) return `${is.ad}, ${secilen.altMetin} için`;
    if (deger === null || okunan === null || okunan === 'okunmadi') return is.ad;
    if (!tl) return `${is.ad}, ${degerYaz(is.olcu, deger)}`;
    return okunan30 === null
      ? `${is.ad}, ${degerYaz(is.olcu, deger)}. Son 30 günün işleri eklenmedi.`
      : `${is.ad}, ${degerYaz(is.olcu, deger)} (bu iş ${degerYaz(is.olcu, okunan)}, son 30 gün ${degerYaz(is.olcu, deger - okunan)})`;
  };

  return (
    <>
      <div className="iy-alanlar">
        <p className="iy-ipucu">{[is.bolum, is.aciklama].filter((m) => m !== null).join(' · ')}</p>
        {olculu && (
          <Girdi
            etiket={tl ? 'Tutarı ne kadar?' : 'Oran yüzde kaç?'} autoFocus autoComplete="off" className="iy-tutar" value={tutar}
            onChange={(o) => { sor(() => { tutarYaz(o.target.value); }); }}
            hata={okunan === 'okunmadi' ? (tl ? OKUNMADI : 'Anlaşılmadı. Örnek: 12,5') : undefined}
            ipucu={okunan !== null && okunan !== 'okunmadi' ? `${degerYaz(is.olcu, okunan)}${tl ? ', KDV hariç' : ''}` : tl ? 'Örnek: 750 bin ya da 1,5 milyon' : 'Örnek: 12,5'}
          />
        )}
        {olculu && limitler.length > 0 && (
          <div className="iy-hizli" role="group" aria-label="Limitlerden seç">
            {limitler.map((l) => <Dugme key={l} onClick={() => { sor(() => { tutarYaz(l); }); }}>{l.replace(' TL', '')}</Dugme>)}
          </div>
        )}
        {olculu && tl && (
          <AcilirBolum baslik="Son 30 günde aynı konuda iş oldu mu?">
            <Girdi
              etiket="Son 30 günün toplamı" autoComplete="off" value={son30} onChange={(o) => { sor(() => { son30Yaz(o.target.value); }); }}
              hata={okunan30 === 'okunmadi' ? OKUNMADI : undefined} ipucu="Bölünmüş işler toplanır: yazılan tutar bu işin tutarına eklenir."
            />
          </AcilirBolum>
        )}
        {secilebilir.length > 0 && (
          <Secim
            etiket="Kim için?" value={rol} secenekler={secilebilir.map((h) => ({ deger: h.rol, baslik: h.altMetin ?? '' }))}
            onChange={(o) => { sor(() => { rolYaz(secilebilir.find((h) => h.rol === o.target.value)?.rol); }); }}
          />
        )}
      </div>
      <div className="iy-cevap" aria-live="polite">
        {is.tur === 'metin' ? <MetinCevabi is={is} />
          : kotu || (olculu && deger === null) ? (
            <><h2>{tl ? 'Tutarı' : 'Oranı'} yazın, kimin imzalayacağı çıksın</h2><p className="iy-alt">{is.ad} için onaylayan rol {tl ? 'tutara' : 'orana'} göre değişir.</p></>
          ) : (
            <YolCevabi
              kaynak={kaynak} is={is} deger={deger} altYazi={altYazi()} yerindeDegil={yerindeDegil} yerindeDegilYaz={yerindeDegilYaz}
              yol={imzaYolu(is, { deger, yerindeDegil, ...(secilen === undefined ? {} : { secilenRol: secilen.rol }) })}
            />
          )}
      </div>
    </>
  );
}

export function KimImzalar({ kaynak, secili, sec }: { kaynak: PdfKaynagi; secili: ImzaIsi | null; sec: (id: number) => void }) {
  const { isler } = kaynak.r;
  return (
    <Kart>
      <div className="iy-soru">
        <div className="iy-is">
          <span className="tc-alan-etiket">Neyi imzalatacaksınız?</span>
          <AramaliSecim
            etiket="Neyi imzalatacaksınız?" yerTutucu="İşi seçin ya da arayın" deger={secili === null ? '' : String(secili.id)} sec={(d) => { sec(Number(d)); }}
            secenekler={isler.map((i) => ({ deger: String(i.id), baslik: i.ad, alt: i.bolum }))}
            uyar={(d, aranan) => { const i = isler.find((x) => String(x.id) === d); return i !== undefined && isAramayaUyarMi(i, aranan); }}
          />
        </div>
        {secili === null
          ? <div className="iy-cevap"><h2>İşi seçin, kimin imzalayacağı çıksın</h2><p className="iy-alt">Yazarak arayabilirsiniz: işin adı, bölümü ya da belge türü.</p></div>
          : <IsSorusu key={secili.id} kaynak={kaynak} is={secili} />}
      </div>
    </Kart>
  );
}
