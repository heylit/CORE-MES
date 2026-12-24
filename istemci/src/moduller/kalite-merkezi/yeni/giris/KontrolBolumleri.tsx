import { useState } from 'react';
import type { KmGirisAyrintisi, KmGkkKontrolu, KmGkkTalepBilgisi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { DslAlani } from '#paylasilan/form-dsl.ts';
import { AcilirBolum, CokSatir, Dugme, FormHucre, FormIzgara, Girdi, IsaretKutusu, Rozet, Secim } from '../../../../ortak/arayuz/index.ts';
import { YOK, trd } from '../bicim.ts';
import { miktarMetni, olcumSinirHatasi, olcumSinirSonucu } from './ortak.ts';

export type MaddeSonucu = KmGkkKontrolu['islemler'][number]['sonuc'];
export interface Seri { no: string; hatali: boolean }

const UCLU: { deger: MaddeSonucu; baslik: string }[] = [
  { deger: 'uygun', baslik: 'Uygun' }, { deger: 'uygun_degil', baslik: 'Uygun değil' }, { deger: 'bakilmadi', baslik: 'Bakılmadı' },
];
const SONUC_ADI: Record<MaddeSonucu, string> = { uygun: 'Uygun', uygun_degil: 'Uygun değil', bakilmadi: 'Bakılmadı' };
const SONUC_TONU = { uygun: 'tamam', uygun_degil: 'hata', bakilmadi: 'bilgi' } as const;

// Üç düğmeli seçim: dokunmatikte tek dokunuş; seçili düğme aria-pressed taşır.
function UcluSecim({ etiket, deger, sec, kilitli }: { etiket: string; deger: MaddeSonucu; sec: (d: MaddeSonucu) => void; kilitli: boolean }) {
  if (kilitli) return <Rozet ton={SONUC_TONU[deger]}>{SONUC_ADI[deger]}</Rozet>;
  return (
    <div className="tc-km-gkk-uclu" role="group" aria-label={etiket}>
      {UCLU.map((s) => (
        <button
          key={s.deger} type="button" aria-pressed={s.deger === deger}
          className={`tc-km-gkk-uclu-dugme tc-km-gkk-uclu-${s.deger}${s.deger === deger ? ' tc-km-gkk-uclu-secili' : ''}`}
          onClick={() => { sec(s.deger); }}
        >{s.baslik}</button>
      ))}
    </div>
  );
}

// Kartta olmayan alan yazılmaz (boş satır kalabalık yapar); hiç alan yoksa kart bunu söyler.
export const Bilgi = ({ ad, deger, mono = false }: { ad: string; deger: string | null; mono?: boolean }) => (deger === null ? null : (
  <div><dt>{ad}</dt><dd className={mono ? 'tc-km-gkk-mono' : undefined}>{deger}</dd></div>
));
const liste = (d: readonly string[]): string | null => (d.length === 0 ? null : d.join(', '));

// Malzeme kartının GKK'da bakılan ayrıntısı; kartta olmayan alan çizgiyle görünür, uydurulmaz.
function MalzemeOzeti({ a, parca }: { a: KmGirisAyrintisi; parca: boolean }) {
  return (
    <AcilirBolum baslik="Malzeme" simge="layers">
      <dl className="tc-km-gkk-bilgi">
        <Bilgi ad="Tür" deger={a.kartTuru} />
        <Bilgi ad="Cinsi" deger={a.cinsi} />
        <Bilgi ad="Kalite" deger={a.kalite} />
        <Bilgi ad="Form" deger={a.form} />
        <Bilgi ad="Durum" deger={a.durum} />
        <Bilgi ad="Yüzey / işlem" deger={a.yuzey} />
        <Bilgi ad="Standart" deger={liste(a.standartlar)} />
        <Bilgi ad="Tolerans" deger={a.tolerans} />
        <Bilgi ad="İstenen sertifika" deger={liste(a.istenenSertifikalar)} />
        <Bilgi ad="Menşe" deger={a.mensei} />
        {parca && <Bilgi ad="Resim no" deger={a.resimNo} mono />}
        {parca && <Bilgi ad="Revizyon" deger={a.revizyon} mono />}
      </dl>
    </AcilirBolum>
  );
}

const ONCELIK_ADI: Record<string, string> = { dusuk: 'Düşük', normal: 'Normal', acil: 'Acil' };
const tarih = (t: string | null): string | null => (t === null ? null : trd(t));
const miktar = (m: string | null, b: string | null): string | null => (m === null ? null : `${miktarMetni(m)} ${b ?? ''}`.trim());

// 4590: talep ve siparişin GKK'da bakılan bilgisi (fiyatsız). Talepteki açıklama ve kabul sınırı malın neye göre kabul edileceğini söyler;
// siparişsiz girişte talep yoktur. 4645: formun giriş bölümünde açılır alan; kapalı gelir.
export function TalepBolumu({ t, siparissiz, iade = false }: { t: KmGkkTalepBilgisi | null | undefined; siparissiz: boolean; iade?: boolean }) {
  if (t === undefined) return null;
  return (
    <AcilirBolum baslik={t ? `Talep ve sipariş · ${t.talepNo}` : 'Talep ve sipariş'} simge="file">
      {t === null
        ? <p className="tc-km-gkk-soluk">{iade ? 'Müşteri iadesi: talep ve satın alma siparişi yok.' : siparissiz ? 'Siparişsiz giriş: talep ve sipariş bağı yok.' : 'Siparişe bağlı talep bulunamadı.'}</p>
        : (
          <>
            <h4 className="tc-km-gkk-alt-baslik">Talep</h4>
            <dl className="tc-km-gkk-bilgi">
              <Bilgi ad="Talep" deger={t.baslik} />
              <Bilgi ad="Talep eden" deger={t.talepEden} />
              <Bilgi ad="Birim" deger={t.birim} />
              <Bilgi ad="Öncelik" deger={t.oncelik === null ? null : ONCELIK_ADI[t.oncelik] ?? t.oncelik} />
              <Bilgi ad="İhtiyaç tarihi" deger={tarih(t.ihtiyacTarihi)} />
              <Bilgi ad="Proje / emir" deger={t.projeEmir} mono />
              <Bilgi ad="Talep notu" deger={t.talepNotu} />
            </dl>
            <h4 className="tc-km-gkk-alt-baslik">Kalem</h4>
            <dl className="tc-km-gkk-bilgi">
              <Bilgi ad="Kalem" deger={t.kalemAd} />
              <Bilgi ad="Özellik" deger={t.kalemOzellik} />
              <Bilgi ad="Kategori" deger={t.kalemKategori} />
              <Bilgi ad="Talep miktarı" deger={miktar(t.talepMiktari, t.talepBirimi)} />
              <Bilgi ad="Kalem açıklaması" deger={t.kalemAciklama} />
              <Bilgi ad="Kabul sınırı" deger={t.kabulSiniri ?? 'Kartın sınırı (daraltma yok)'} />
            </dl>
            <h4 className="tc-km-gkk-alt-baslik">Sipariş</h4>
            <dl className="tc-km-gkk-bilgi">
              <Bilgi ad="Sipariş no" deger={t.siparisNo} mono />
              <Bilgi ad="Sipariş tarihi" deger={tarih(t.siparisTarihi)} />
              <Bilgi ad="Beklenen teslim" deger={tarih(t.beklenenTeslim)} />
              <Bilgi ad="Sipariş miktarı" deger={miktar(t.siparisMiktari, t.talepBirimi)} />
              <Bilgi ad="Parça revizyonu" deger={t.parcaRevizyonu} mono />
              <Bilgi ad="Sipariş notu" deger={t.siparisNotu} />
            </dl>
          </>
        )}
    </AcilirBolum>
  );
}

// 4590: kartın dolu bütün alanları, satın almadaki kart ayrıntısı düzeninde (ad solda, değer sağda). Sipariş anındaki kopya
// gösterilir; kart sonra değiştiyse uyarı. Eski sunucu föy göndermezse kısa Malzeme kartı kalır.
export function KartBolumu({ a, parca }: { a: KmGirisAyrintisi; parca: boolean }) {
  if (a.kart === undefined) return <MalzemeOzeti a={a} parca={parca} />;
  return (
    <AcilirBolum baslik={a.kartTuru ? `Malzeme kartı · ${a.kartTuru}` : 'Malzeme kartı'} simge="layers" sayi={a.kart.length}>
      {a.kartSiparistenSonraDegisti && (
        <p className="tc-km-gkk-satir"><Rozet ton="uyari">Kart siparişten sonra değişti</Rozet> Aşağıdaki değerler siparişteki kopyadandır; bugünkü kart farklıdır.</p>
      )}
      {a.kart.length === 0
        ? <p className="tc-km-gkk-soluk">Kartta dolu alan yok.</p>
        : <dl className="tc-km-gkk-foy">{a.kart.map((x) => <div key={x.ad}><dt>{x.ad}</dt><dd>{x.deger}</dd></div>)}</dl>}
    </AcilirBolum>
  );
}

// 4645: ölçüm formun açılır alanıdır (ayrı "ölçümlü muayene" açılmaz). Satır: kartın ölçüsü (ad ve istenen karttan) ya da elle eklenen
// karakteristik. Alt/üst sınır ve ölçülen sayıysa sonuç sınırdan çıkar; değilse üç düğmeyle elle seçilir.
// sonuc null: 4645'ten önceki kayıt sonucu saklamadı; uydurulmaz, çizgi görünür.
export interface OlcumSatiri { anahtar: string; ad: string; istenen: string; alt: string; ust: string; olculen: string; sonuc: MaddeSonucu | null; kart: boolean }
export const olcumSonucu = (o: OlcumSatiri): MaddeSonucu | null => olcumSinirSonucu(o) ?? o.sonuc;
interface Olcumler { satirlar: readonly OlcumSatiri[]; yaz: (s: OlcumSatiri[]) => void; ekle: () => void; kilitli: boolean; sinir: number; yazi?: { hazir: string; bos: string } }
const KART_YAZISI = { hazir: 'Kart ölçüsü', bos: 'Kartta ölçü yazılı değil.' };
export function OlcumTablosu({ satirlar, yaz, ekle, kilitli, sinir, yazi = KART_YAZISI }: Olcumler) {
  const degistir = (anahtar: string, d: Partial<OlcumSatiri>) => { yaz(satirlar.map((x) => (x.anahtar === anahtar ? { ...x, ...d } : x))); };
  const degil = satirlar.filter((o) => olcumSonucu(o) === 'uygun_degil').length;
  if (kilitli && satirlar.length === 0) return <p className="tc-km-gkk-soluk">Ölçüm girilmedi.</p>;
  return (
    <div className="tc-km-gkk-olcum">
      {satirlar.length === 0
        ? <p className="tc-km-gkk-soluk">{yazi.bos} Ölçülecek karakteristiği ekleyin.</p>
        : (
          <div className="tc-km-gkk-olcum-tablo" role="table" aria-label="Ölçümler">
            <div className="tc-km-gkk-olcum-satir tc-km-gkk-olcum-baslik" role="row">
              <span role="columnheader">Karakteristik</span><span role="columnheader">İstenen</span><span role="columnheader">Alt sınır</span>
              <span role="columnheader">Üst sınır</span><span role="columnheader">Ölçülen</span><span role="columnheader">Sonuç</span>
              <span role="columnheader"><span className="tc-gizli-etiket">Çıkar</span></span>
            </div>
            {satirlar.map((o, i) => {
              const ad = o.ad.trim() || `Satır ${String(i + 1)}`;
              const otomatik = olcumSinirSonucu(o);
              const hata = kilitli ? null : olcumSinirHatasi(o);
              return (
                <div key={o.anahtar} className={`tc-km-gkk-olcum-satir${olcumSonucu(o) === 'uygun_degil' ? ' tc-km-gkk-olcum-dis' : ''}`} role="row">
                  <span role="cell" className="tc-km-gkk-olcum-ad">
                    {o.kart || kilitli
                      ? <span className="tc-km-gkk-hucre"><b>{o.ad}</b>{o.kart && !kilitli && <small>{yazi.hazir}</small>}</span>
                      : <input className="tc-alan-kutu" aria-label={`Satır ${String(i + 1)} karakteristik`} maxLength={40} value={o.ad} onChange={(e) => { degistir(o.anahtar, { ad: e.target.value }); }} />}
                  </span>
                  <OlcumHucresi baslik="İstenen" deger={o.istenen} kilitli={kilitli || o.kart} etiket={`${ad} istenen`} en={40} yaz={(d) => { degistir(o.anahtar, { istenen: d }); }} />
                  <OlcumHucresi baslik="Alt sınır" deger={o.alt} kilitli={kilitli} etiket={`${ad} alt sınır`} en={20} sayi yaz={(d) => { degistir(o.anahtar, { alt: d }); }} />
                  <OlcumHucresi baslik="Üst sınır" deger={o.ust} kilitli={kilitli} etiket={`${ad} üst sınır`} en={20} sayi yaz={(d) => { degistir(o.anahtar, { ust: d }); }} />
                  <OlcumHucresi baslik="Ölçülen" deger={o.olculen} kilitli={kilitli} etiket={`${ad} ölçülen`} en={40} sayi yaz={(d) => { degistir(o.anahtar, { olculen: d }); }} />
                  <span role="cell" className="tc-km-gkk-olcum-sonuc">
                    <OlcumSonucHucresi sonuc={olcumSonucu(o)} otomatik={otomatik !== null || kilitli} etiket={`${ad} sonuç`} sec={(d) => { degistir(o.anahtar, { sonuc: d }); }} />
                  </span>
                  <span role="cell" className="tc-km-gkk-olcum-cikar">
                    {!kilitli && !o.kart && <Dugme tur="ikincil" simge="x" aria-label={`${ad} satırını çıkar`} onClick={() => { yaz(satirlar.filter((x) => x.anahtar !== o.anahtar)); }} />}
                  </span>
                  {hata !== null && <p className="tc-km-gkk-hata tc-km-gkk-olcum-uyari" role="alert">{hata}</p>}
                </div>
              );
            })}
          </div>
        )}
      {!kilitli && (
        <div className="tc-km-gkk-satir">
          <Dugme tur="ikincil" simge="plus" onClick={ekle} disabled={satirlar.length >= sinir}>Karakteristik ekle</Dugme>
          <span className="tc-km-gkk-soluk">Sınır girilirse sonuç kendiliğinden çıkar; girilmezse elle seçilir.</span>
        </div>
      )}
      {degil > 0 && <p className="tc-km-gkk-soluk">{String(degil)} ölçüm uygun değil.</p>}
    </div>
  );
}

// Tablo satırında üç düğme sütunu taşırdı; elle sonuç kısa seçimle girilir (sınır girilince seçim kalkar, rozet gelir).
function OlcumSonucHucresi({ sonuc, otomatik, etiket, sec }: { sonuc: MaddeSonucu | null; otomatik: boolean; etiket: string; sec: (d: MaddeSonucu) => void }) {
  if (!otomatik) {
    return (
      <select className="tc-alan-kutu" aria-label={etiket} value={sonuc ?? 'bakilmadi'} onChange={(e) => { sec(e.target.value as MaddeSonucu); }}>
        {UCLU.map((x) => <option key={x.deger} value={x.deger}>{x.baslik}</option>)}
      </select>
    );
  }
  return sonuc === null ? <span>{YOK}</span> : <Rozet ton={SONUC_TONU[sonuc]}>{SONUC_ADI[sonuc]}</Rozet>;
}

function OlcumHucresi({ baslik, deger, kilitli, etiket, en, sayi = false, yaz }: {
  baslik: string; deger: string; kilitli: boolean; etiket: string; en: number; sayi?: boolean; yaz: (d: string) => void;
}) {
  return (
    <span role="cell" className="tc-km-gkk-olcum-hucre" data-baslik={baslik}>
      {kilitli
        ? <span className={sayi ? 'tc-km-gkk-mono' : undefined}>{deger.trim() === '' ? YOK : deger}</span>
        : <input className="tc-alan-kutu" aria-label={etiket} maxLength={en} value={deger} {...(sayi ? { inputMode: 'decimal' as const } : {})} onChange={(e) => { yaz(e.target.value); }} />}
    </span>
  );
}

interface Maddeler { anahtarlar: readonly string[]; baslikOf: (a: string) => string; secim: Record<string, MaddeSonucu>; sec: (a: string, d: MaddeSonucu) => void; kilitli: boolean; bos?: string }
export function MaddeListesi({ anahtarlar, baslikOf, secim, sec, kilitli, bos }: Maddeler) {
  const degil = anahtarlar.filter((a) => secim[a] === 'uygun_degil').length;
  return (
    <div className="tc-km-gkk-alanlar">
      {anahtarlar.length === 0 && bos ? <p className="tc-km-gkk-soluk">{bos}</p> : (
        <ul className="tc-km-gkk-maddeler">
          {anahtarlar.map((a) => (
            <li key={a} className="tc-km-gkk-madde">
              <span>{baslikOf(a)}</span>
              <UcluSecim etiket={baslikOf(a)} deger={secim[a] ?? 'bakilmadi'} sec={(d) => { sec(a, d); }} kilitli={kilitli} />
            </li>
          ))}
        </ul>
      )}
      {degil > 0 && <p className="tc-km-gkk-soluk">{String(degil)} madde uygun değil.</p>}
    </div>
  );
}

// 3118 v3: şablonun bir bölümü. Açık formda madde üç düğmeyle, alan şablondaki türüyle girilir; kapalı kayıtta kaydın içindeki
// şablon kopyası okunur (şablon sonra değişse de kayıt aynı görünür).
export interface GorunenBolum {
  baslik: string;
  maddeler: { metin: string; sonuc: MaddeSonucu }[];
  alanlar: { etiket: string; deger: string; tanim: DslAlani | null }[];
}
interface BolumOzellikleri {
  b: GorunenBolum;
  kilitli: boolean;
  madde: (sira: number, d: MaddeSonucu) => void;
  alan: (sira: number, d: string) => void;
  eksik: (sira: number) => boolean;
}
export function SablonBolumu({ b, kilitli, madde, alan, eksik }: BolumOzellikleri) {
  const degil = b.maddeler.filter((m) => m.sonuc === 'uygun_degil').length;
  return (
    <div className="tc-km-gkk-alanlar">
      {b.baslik.trim() !== '' && <h4 className="tc-km-gkk-alt-baslik">{b.baslik}</h4>}
      {b.maddeler.length > 0 && (
        <ul className="tc-km-gkk-maddeler">
          {b.maddeler.map((m, i) => (
            <li key={`${String(i)}-${m.metin}`} className="tc-km-gkk-madde">
              <span>{m.metin}</span>
              <UcluSecim etiket={m.metin} deger={m.sonuc} sec={(d) => { madde(i, d); }} kilitli={kilitli} />
            </li>
          ))}
        </ul>
      )}
      {b.alanlar.length > 0 && (kilitli
        ? <dl className="tc-km-gkk-bilgi">{b.alanlar.map((x) => <div key={x.etiket}><dt>{x.etiket}</dt><dd>{x.deger || YOK}</dd></div>)}</dl>
        : (
          <FormIzgara>
            {b.alanlar.map((x, i) => (
              <FormHucre key={x.etiket} genislik={x.tanim?.tur === 'cokSatir' || x.tanim?.tur === 'isaretler' ? 'tam' : 'yarim'}>
                <SablonAlani x={x} yaz={(d) => { alan(i, d); }} eksik={eksik(i)} />
              </FormHucre>
            ))}
          </FormIzgara>
        ))}
      {degil > 0 && <p className="tc-km-gkk-soluk">{String(degil)} madde uygun değil.</p>}
    </div>
  );
}

function SablonAlani({ x, yaz, eksik }: { x: GorunenBolum['alanlar'][number]; yaz: (d: string) => void; eksik: boolean }) {
  const t = x.tanim;
  const zorunlu = t?.zorunlu ?? false;
  const hata = eksik ? 'Bu alan zorunlu.' : undefined;
  if (t?.tur === 'cokSatir') return <CokSatir etiket={x.etiket} required={zorunlu} hata={hata} maxLength={2000} value={x.deger} onChange={(e) => { yaz(e.target.value); }} />;
  if (t?.tur === 'secim') {
    return (
      <Secim etiket={x.etiket} required={zorunlu} hata={hata} value={x.deger} bosSecenek="Seçiniz" onChange={(e) => { yaz(e.target.value); }}
        secenekler={(t.secenekler ?? []).filter((d) => d !== '').map((d) => ({ deger: d, baslik: d }))} />
    );
  }
  if (t?.tur === 'isaretler') {
    const secili = x.deger === '' ? [] : x.deger.split(', ');
    return (
      <fieldset className="tc-km-gkk-isaretler">
        <legend>{x.etiket}{zorunlu ? ' *' : ''}</legend>
        {(t.secenekler ?? []).map((d) => (
          <IsaretKutusu key={d} etiket={d} checked={secili.includes(d)}
            onChange={(e) => { yaz((t.secenekler ?? []).filter((y) => (y === d ? e.target.checked : secili.includes(y))).join(', ')); }} />
        ))}
        {hata && <p className="tc-km-gkk-hata" role="alert">{hata}</p>}
      </fieldset>
    );
  }
  return (
    <Girdi etiket={x.etiket} required={zorunlu} hata={hata} maxLength={2000} value={x.deger} onChange={(e) => { yaz(e.target.value); }}
      {...(t?.tur === 'tarih' ? { type: 'date' } : t?.tur === 'sayi' ? { inputMode: 'decimal' as const } : {})} />
  );
}

// Seri listesi: okutucu ya da elle; yapıştırılan çok satır ayrı seri olur, tekrar eden eklenmez.
export function SeriListesi({ seriler, yaz, kilitli }: { seriler: Seri[]; yaz: (s: Seri[]) => void; kilitli: boolean }) {
  const [metin, metinYaz] = useState('');
  const ekle = () => {
    const yeni = metin.split(/[\s,;]+/).map((x) => x.trim()).filter((x) => x !== '' && !seriler.some((s) => s.no === x));
    if (yeni.length > 0) yaz([...seriler, ...[...new Set(yeni)].map((no) => ({ no, hatali: false }))]);
    metinYaz('');
  };
  const hatali = seriler.filter((s) => s.hatali).length;
  return (
    <div className="tc-km-gkk-alanlar">
      {!kilitli && (
        <div className="tc-km-gkk-seri-ekle">
          <Girdi
            etiket="Seri no" value={metin} onChange={(e) => { metinYaz(e.target.value); }} ipucu="Okutun ya da yazın; birden çok seri boşlukla ayrılır."
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ekle(); } }}
          />
          <Dugme tur="ikincil" simge="plus" onClick={ekle} disabled={metin.trim() === ''}>Ekle</Dugme>
        </div>
      )}
      {seriler.length === 0
        ? <p className="tc-km-gkk-soluk">{kilitli ? 'Seri girilmedi.' : 'Seri listesi isteğe bağlıdır.'}</p>
        : (
          <ul className="tc-km-gkk-seriler">
            {seriler.map((s) => (
              <li key={s.no} className={s.hatali ? 'tc-km-gkk-seri tc-km-gkk-seri-hatali' : 'tc-km-gkk-seri'}>
                <span className="tc-km-gkk-mono">{s.no}</span>
                {kilitli
                  ? <Rozet ton={s.hatali ? 'hata' : 'tamam'}>{s.hatali ? 'Hatalı' : 'Uygun'}</Rozet>
                  : (
                    <>
                      <button type="button" className={s.hatali ? 'tc-km-gkk-uclu-dugme tc-km-gkk-uclu-uygun_degil' : 'tc-km-gkk-uclu-dugme'} aria-pressed={s.hatali} aria-label={`${s.no} hatalı`}
                        onClick={() => { yaz(seriler.map((x) => (x.no === s.no ? { ...x, hatali: !x.hatali } : x))); }}>
                        {s.hatali ? 'Hatalı' : 'Uygun'}
                      </button>
                      <Dugme tur="ikincil" simge="x" aria-label={`${s.no} çıkar`} onClick={() => { yaz(seriler.filter((x) => x.no !== s.no)); }} />
                    </>
                  )}
              </li>
            ))}
          </ul>
        )}
      {hatali > 0 && <p className="tc-km-gkk-soluk">{String(hatali)} seri hatalı; sonuçta hatalı miktar olarak önerilir.</p>}
    </div>
  );
}
