import { Fragment, memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { cokluAyir, cokluBirlestir, puanOrtalamasi, satirSonuclari } from '#paylasilan/sozlesme/formlar-olcum.ts';
import { kurallariUygula } from '#paylasilan/sozlesme/formlar-kural.ts';
import { basiliMi, baslangicSatirlari } from '#paylasilan/sozlesme/formlar-izgara.ts';
import { KAYIT_TURLERI } from '#paylasilan/kayit-aramasi.ts';
import type { KayitCevabi, Oge, OgeCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { CokSatir, Dugme, DurumKutusu, Kart, Rozet, SabitEylem, SayfaBasligi, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FormBasligi } from './FormBasligi.tsx';
import { ImzaBlogu, ImzaKutulari, OgeGovdesi, ogeSinifi } from './FormOnizleme.tsx';
import { BagliSecici } from './BagliSecici.tsx';
import { EkAlani } from './EkAlani.tsx';
import { EkBaglami, useEkBaglami, useEkler } from './ekler.ts';
import { formPdfIndir } from './form-pdf.ts';
import { KAYIT_DURUMU, hesapMetni, ogeNumaralari, yinelenenBasliklar, zamanMetni } from './gorunum.ts';
import { Izgara, Yaklasinca, cokHucreli } from './Izgara.tsx';
import { useKayit } from './veri.ts';
import './formlar.css';

// Formu kuranın denemesi: kayıt yoktur, bu yüzden kayıttan seçilen alan arama yapmaz.
const DENEME = 0;
type Cevaplar = Record<string, OgeCevabi>;
type Oge_<T extends Oge['tur']> = Extract<Oge, { tur: T }>;
interface OgeOz<T extends Oge['tur']> { oge: Oge_<T>; cevap: OgeCevabi | undefined; yaz: (c: OgeCevabi) => void; kapali: boolean; baslikId: string; kayitId: number }

const degerOku = (c: OgeCevabi | undefined): string => (c !== undefined && 'deger' in c ? (c.deger ?? '') : '');
const metinVeyaBos = (m: string): string | null => (m.trim() === '' ? null : m);

function AlanGirdisi({ oge, cevap, yaz, kapali, baslikId }: OgeOz<'alan'>) {
  const deger = degerOku(cevap);
  if (oge.hesap != null) return <output className="tc-frm-kutu tc-frm-hesap" aria-labelledby={baslikId}>{deger === '' ? '—' : `${deger}${oge.birim ? ` ${oge.birim}` : ''}`}</output>;
  const yazDeger = (d: string | null) => yaz({ deger: d });
  const ortak = { 'aria-labelledby': baslikId, 'aria-required': oge.zorunlu || undefined, disabled: kapali, className: 'tc-alan-kutu' } as const;
  switch (oge.tip) {
    case 'metin': return <input {...ortak} maxLength={4000} value={deger} onChange={(e) => yazDeger(metinVeyaBos(e.target.value))} />;
    case 'cok-satir': return <textarea {...ortak} className="tc-alan-kutu tc-alan-cok" rows={3} maxLength={4000} value={deger} onChange={(e) => yazDeger(metinVeyaBos(e.target.value))} />;
    case 'sayi':
      return (
        <span className="tc-frm-birimli">
          <input {...ortak} inputMode="decimal" value={deger} onChange={(e) => yazDeger(metinVeyaBos(e.target.value))} />
          {oge.birim && <span className="tc-frm-soluk">{oge.birim}</span>}
        </span>
      );
    case 'tarih': return <input {...ortak} type="date" value={deger} onChange={(e) => yazDeger(metinVeyaBos(e.target.value))} />;
    case 'saat': return <input {...ortak} type="time" value={deger} onChange={(e) => yazDeger(metinVeyaBos(e.target.value))} />;
    case 'secim':
      return (
        <select {...ortak} value={deger} onChange={(e) => yazDeger(metinVeyaBos(e.target.value))}>
          <option value="">Seçiniz</option>
          {oge.secenekler.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      );
    case 'coklu': {
      const secilen = cokluAyir(cevap !== undefined && 'deger' in cevap ? cevap.deger : null);
      return (
        <div className="tc-frm-secenekler" role="group" aria-labelledby={baslikId}>
          {oge.secenekler.map((s) => (
            <label key={s} className="tc-isaret">
              <input type="checkbox" disabled={kapali} checked={secilen.includes(s)}
                onChange={(e) => yazDeger(cokluBirlestir(oge.secenekler.filter((x) => (x === s ? e.target.checked : secilen.includes(x)))))} />
              <span>{s}</span>
            </label>
          ))}
        </div>
      );
    }
    case 'evet-hayir':
      return (
        <div className="tc-frm-secenekler" role="radiogroup" aria-labelledby={baslikId}>
          {[['evet', 'Evet'], ['hayir', 'Hayır']].map(([d, ad]) => (
            <label key={d} className="tc-isaret">
              <input type="radio" name={baslikId} disabled={kapali} checked={deger === d} onChange={() => yazDeger(d ?? null)} />
              <span>{ad}</span>
            </label>
          ))}
        </div>
      );
  }
}

const MADDE_SUTUNLARI = [['uygun', 'Uygun'], ['uygun-degil', 'Uygun değil'], ['ud', 'UD']] as const;

function KontrolMaddeleri({ oge, cevap, yaz, kapali, baslikId }: OgeOz<'kontrol-maddeleri'>) {
  const cevaplar = cevap !== undefined && 'maddeler' in cevap ? cevap.maddeler : [];
  const satir = (i: number) => cevaplar[i] ?? { cevap: null, aciklama: null };
  const yazSatir = (i: number, d: { cevap: 'uygun' | 'uygun-degil' | 'ud' | null; aciklama: string | null }) =>
    yaz({ maddeler: oge.maddeler.map((_, j) => (j === i ? d : satir(j))) });
  const sutunlar = MADDE_SUTUNLARI.filter(([d]) => d !== 'ud' || oge.udVar);
  return (
    <div className="tc-frm-tablo-sar">
      <table className="tc-frm-tablo tc-frm-tablo-madde tc-frm-yigilir" aria-labelledby={baslikId}>
        <thead><tr><th scope="col">Madde</th>{sutunlar.map(([d, ad]) => <th key={d} scope="col" className="tc-frm-isaret-sutun">{ad}</th>)}</tr></thead>
        <tbody>
          {oge.maddeler.map((m, i) => {
            const s = satir(i);
            const ad = `${baslikId}-${String(i)}`;
            return (
              <Fragment key={`${String(i)}-${m}`}>
                <tr className={s.cevap === 'uygun-degil' ? 'tc-frm-madde-aciklamali' : undefined}>
                  <td><span id={`${ad}-m`}>{m}</span></td>
                  {sutunlar.map(([d, sad]) => (
                    <td key={d} className="tc-frm-isaret-sutun">
                      <label className="tc-frm-isaret-etiket">
                        <input type="radio" name={ad} aria-label={`${m}: ${sad}`} disabled={kapali} checked={s.cevap === d}
                          onChange={() => yazSatir(i, { cevap: d, aciklama: d === 'uygun-degil' ? s.aciklama : null })} />
                        <span className="tc-frm-dar-etiket" aria-hidden="true">{sad}</span>
                      </label>
                    </td>
                  ))}
                </tr>
                {/* Açıklama seçeneklerin altına açılır: dokunulan seçenek yerinden kaymaz. */}
                {s.cevap === 'uygun-degil' && (
                  <tr className="tc-frm-aciklama-satir">
                    <td colSpan={1 + sutunlar.length}>
                      <input className="tc-alan-kutu" aria-label={`${m}: açıklama`} placeholder="Açıklama (zorunlu)" maxLength={500}
                        disabled={kapali} value={s.aciklama ?? ''} onChange={(e) => yazSatir(i, { ...s, aciklama: metinVeyaBos(e.target.value) })} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PuanTablosu({ oge, cevap, yaz, kapali, baslikId }: OgeOz<'puan-tablosu'>) {
  const puanlar = oge.olcutler.map((_, i) => (cevap !== undefined && 'puanlar' in cevap ? (cevap.puanlar[i] ?? null) : null));
  const ortalama = puanOrtalamasi(oge.olcutler.map((o) => o.agirlik), puanlar);
  const olcek = Array.from({ length: oge.olcek }, (_, i) => i + 1);
  return (
    <div className="tc-frm-yigin">
      <div className="tc-frm-tablo-sar">
        <table className="tc-frm-tablo" aria-labelledby={baslikId}>
          <thead><tr><th scope="col">Ölçüt</th><th scope="col">Ağırlık</th><th scope="col">{`Puan (1-${String(oge.olcek)})`}</th></tr></thead>
          <tbody>
            {oge.olcutler.map((o, i) => (
              <tr key={`${String(i)}-${o.ad}`}>
                <td>{o.ad}</td>
                <td>{o.agirlik}</td>
                <td>
                  <select className="tc-alan-kutu tc-frm-puan" aria-label={`${o.ad}: puan`} disabled={kapali} value={puanlar[i] === null ? '' : String(puanlar[i])}
                    onChange={(e) => yaz({ puanlar: puanlar.map((p, j) => (j === i ? (e.target.value === '' ? null : Number(e.target.value)) : p)) })}>
                    <option value="">—</option>
                    {olcek.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tc-frm-satir">
        <strong>{`Ağırlıklı ortalama: ${ortalama === null ? '—' : String(ortalama).replace('.', ',')}`}</strong>
        {oge.esik !== null && ortalama !== null && (
          ortalama >= oge.esik ? <Rozet ton="tamam">{`Eşik ${String(oge.esik)} ve üstü`}</Rozet> : <Rozet ton="hata">{`Eşik ${String(oge.esik)} altında`}</Rozet>
        )}
      </p>
    </div>
  );
}

function OlcumTablosu({ oge, cevap, yaz, kapali, baslikId }: OgeOz<'tablo'>) {
  const bosSatir = () => oge.sutunlar.map(() => '');
  const satirlar = cevap !== undefined && 'satirlar' in cevap && cevap.satirlar.length > 0 ? cevap.satirlar : baslangicSatirlari(oge);
  const basili = oge.sabitSatirlar?.length ?? 0;
  const turler = oge.sutunlar.map((s) => s.tur);
  const olcum = turler.includes('olculen') && turler.includes('nominal');
  const sonuclar = satirSonuclari(turler, satirlar);
  const yazHucre = (i: number, j: number, d: string) => yaz({ satirlar: satirlar.map((s, a) => (a === i ? s.map((h, b) => (b === j ? d : h)) : s)) });
  return (
    <div className="tc-frm-yigin">
      <div className="tc-frm-tablo-sar">
        <table className="tc-frm-tablo tc-frm-tablo-girdi tc-frm-yigilir" aria-labelledby={baslikId}>
          <thead>
            <tr>
              {oge.sutunlar.map((s, j) => <th key={`${String(j)}-${s.ad}`} scope="col">{s.ad}</th>)}
              {olcum && <th scope="col">Sonuç</th>}
              {!kapali && <th scope="col"><span className="tc-gizli-etiket">Sil</span></th>}
            </tr>
          </thead>
          <tbody>
            {satirlar.map((s, i) => (
              <tr key={i}>
                {oge.sutunlar.map((sut, j) => (
                  <td key={`${String(j)}-${sut.ad}`} data-baslik={sut.ad}>
                    {basiliMi(oge, i, j)
                      ? <span className="tc-frm-basili">{s[j]}</span>
                      : <input className="tc-alan-kutu" aria-label={`${String(i + 1)}. satır ${sut.ad}`} disabled={kapali} maxLength={300}
                        inputMode={sut.tur === 'metin' || sut.tur === 'tarih' ? undefined : 'decimal'} value={s[j] ?? ''} onChange={(e) => yazHucre(i, j, e.target.value)} />}
                  </td>
                ))}
                {olcum && (
                  <td data-baslik="Sonuç" className="tc-frm-sonuc-hucre">{sonuclar[i] === 'RED' ? <Rozet ton="hata">RED</Rozet> : sonuclar[i] === 'KABUL' ? <Rozet ton="tamam">KABUL</Rozet> : <span className="tc-frm-soluk">—</span>}</td>
                )}
                {!kapali && (
                  <td className="tc-frm-sil-hucre">{i >= basili && <Dugme simge="trash" aria-label={`${String(i + 1)}. satırı sil`} disabled={satirlar.length === 1} onClick={() => yaz({ satirlar: satirlar.filter((_, a) => a !== i) })} />}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!kapali && (
        <span className="tc-frm-satir">
          <Dugme simge="plus" disabled={satirlar.length >= oge.satirEnCok} onClick={() => yaz({ satirlar: [...satirlar, bosSatir()] })}>Satır ekle</Dugme>
          {satirlar.length >= oge.satirEnCok && <span className="tc-frm-soluk">{`En çok ${String(oge.satirEnCok)} satır.`}</span>}
        </span>
      )}
    </div>
  );
}

type Faaliyet = { faaliyet: string; sorumluId: number | null; sorumluAd?: string | null; termin: string | null; durum: 'acik' | 'tamam' };
function FaaliyetTablosu({ oge, cevap, yaz, kapali, baslikId, kayitId }: OgeOz<'faaliyet-tablosu'>) {
  const bos: Faaliyet = { faaliyet: '', sorumluId: null, sorumluAd: null, termin: null, durum: 'acik' };
  const satirlar: Faaliyet[] = cevap !== undefined && 'faaliyetler' in cevap && cevap.faaliyetler.length > 0 ? cevap.faaliyetler : [bos];
  const yazSatir = (i: number, f: Faaliyet) => yaz({ faaliyetler: satirlar.map((s, a) => (a === i ? f : s)) });
  return (
    <div className="tc-frm-yigin">
      <div className="tc-frm-tablo-sar">
        <table className="tc-frm-tablo tc-frm-tablo-girdi tc-frm-yigilir" aria-labelledby={baslikId}>
          <thead><tr><th scope="col" className="tc-frm-faaliyet-sutun">Faaliyet</th><th scope="col" className="tc-frm-sorumlu-sutun">Sorumlu</th><th scope="col">Termin</th><th scope="col">Durum</th>{!kapali && <th scope="col"><span className="tc-gizli-etiket">Sil</span></th>}</tr></thead>
          <tbody>
            {satirlar.map((s, i) => (
              <tr key={i}>
                <td data-baslik="Faaliyet" className="tc-frm-genis-hucre"><input className="tc-alan-kutu" aria-label={`${String(i + 1)}. faaliyet`} maxLength={300} disabled={kapali} value={s.faaliyet} onChange={(e) => yazSatir(i, { ...s, faaliyet: e.target.value })} /></td>
                <td data-baslik="Sorumlu" className="tc-frm-genis-hucre tc-frm-sorumlu-hucre">
                  <BagliSecici kaynak="kisi" kayitId={kayitId} oge={oge.anahtar} kapali={kapali || kayitId === DENEME} sikisik etiket={`${String(i + 1)}. faaliyet sorumlusu`}
                    deger={s.sorumluId === null ? null : { id: s.sorumluId, ad: s.sorumluAd ?? `Kişi ${String(s.sorumluId)}` }}
                    sec={(d) => yazSatir(i, { ...s, sorumluId: d?.id ?? null, sorumluAd: d?.ad ?? null })} />
                </td>
                <td data-baslik="Termin" className="tc-frm-genis-hucre"><input className="tc-alan-kutu" type="date" aria-label={`${String(i + 1)}. faaliyet termini`} disabled={kapali} value={s.termin ?? ''} onChange={(e) => yazSatir(i, { ...s, termin: metinVeyaBos(e.target.value) })} /></td>
                <td data-baslik="Durum">
                  <select className="tc-alan-kutu" aria-label={`${String(i + 1)}. faaliyet durumu`} disabled={kapali} value={s.durum}
                    onChange={(e) => yazSatir(i, { ...s, durum: e.target.value === 'tamam' ? 'tamam' : 'acik' })}>
                    <option value="acik">Açık</option>
                    <option value="tamam">Tamam</option>
                  </select>
                </td>
                {!kapali && <td className="tc-frm-sil-hucre"><Dugme simge="trash" aria-label={`${String(i + 1)}. faaliyeti sil`} disabled={satirlar.length === 1} onClick={() => yaz({ faaliyetler: satirlar.filter((_, a) => a !== i) })} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!kapali && <span className="tc-frm-satir"><Dugme simge="plus" onClick={() => yaz({ faaliyetler: [...satirlar, bos] })}>Faaliyet ekle</Dugme></span>}
    </div>
  );
}

function OgeGirdisi(p: { oge: Oge; cevap: OgeCevabi | undefined; yaz: (c: OgeCevabi) => void; kapali: boolean; baslikId: string; kayitId: number }) {
  const { oge } = p;
  switch (oge.tur) {
    case 'alan': return <AlanGirdisi {...p} oge={oge} />;
    case 'bagli-alan': {
      if (p.kayitId === DENEME) return <OgeGovdesi oge={oge} />;
      const b = p.cevap !== undefined && 'bagli' in p.cevap ? p.cevap.bagli : null;
      return <BagliSecici kaynak={oge.kaynak} kayitId={p.kayitId} oge={oge.anahtar} deger={b} sec={(d) => p.yaz({ bagli: d })} kapali={p.kapali} etiket={oge.baslik} />;
    }
    case 'kontrol-maddeleri': return <KontrolMaddeleri {...p} oge={oge} />;
    case 'puan-tablosu': return <PuanTablosu {...p} oge={oge} />;
    case 'tablo': return <OlcumTablosu {...p} oge={oge} />;
    case 'faaliyet-tablosu': return <FaaliyetTablosu {...p} oge={oge} />;
    case 'sabit-metin': return <p className="tc-frm-metin">{oge.metin}</p>;
    case 'ek': return <EkAlani oge={oge} kapali={p.kapali} baslikId={p.baslikId} />;
    case 'bolum-basligi': return null;
    case 'imza-kutulari': return <ImzaKutulari roller={oge.roller} />;
    case 'izgara':
      return <Izgara oge={oge} hucreler={p.cevap !== undefined && 'hucreler' in p.cevap ? p.cevap.hucreler : undefined} baslikId={p.baslikId}
        yaz={p.kapali ? undefined : (hucreler) => p.yaz({ hucreler })} />;
  }
}

type OgeYaz = (anahtar: string, c: OgeCevabi) => void;
// Yalnız cevabı değişen öğe yeniden çizilir: yüzlerce öğeli formda her tuş bütün kâğıdı çizmesin.
const DoldurmaOgesi = memo(function DoldurmaOgesi({ oge, cevap, no, hesap, yinelenen, parca, yaz, kapali, baslikId, kayitId }: {
  oge: Oge; cevap: OgeCevabi | undefined; no: string | null; hesap: string | null; yinelenen: boolean; parca: boolean; yaz: OgeYaz; kapali: boolean; baslikId: string; kayitId: number;
}) {
  const girdi = <OgeGirdisi oge={oge} cevap={cevap} yaz={(c) => yaz(oge.anahtar, c)} kapali={kapali} baslikId={baslikId} kayitId={kayitId} />;
  return (
    <li className={ogeSinifi(oge)}>
      <h3 className={yinelenen ? 'tc-gizli-etiket' : 'tc-frm-oge-baslik'} id={baslikId}>
        {no !== null && <span className="tc-frm-no" aria-hidden="true">{no}</span>}
        {oge.baslik}
        {'zorunlu' in oge && oge.zorunlu === true && <span className="tc-frm-zorunlu" aria-label="zorunlu"> *</span>}
      </h3>
      {oge.ipucu && <p className="tc-frm-soluk">{oge.ipucu}</p>}
      {hesap !== null && <p className="tc-frm-soluk">{`Hesaplanır: ${hesap}`}</p>}
      {parca && oge.tur === 'izgara' ? <Yaklasinca satir={oge.satir}>{girdi}</Yaklasinca> : girdi}
    </li>
  );
});

// Koşulu tutmayan öğe çizilmez; ötekilerin numarası kâğıttaki gibi kalır.
function DoldurmaOgeleri({ ogeler, cevaplar, gizli, yaz, kapali, kayitId }: { ogeler: readonly Oge[]; cevaplar: Cevaplar; gizli: ReadonlySet<string>; yaz: OgeYaz; kapali: boolean; kayitId: number }) {
  const kok = useId();
  const duzen = useMemo(() => ({ numaralar: ogeNumaralari(ogeler), yinelenen: yinelenenBasliklar(ogeler), parca: cokHucreli(ogeler), hesaplar: ogeler.map((o) => (o.tur === 'alan' && o.hesap != null ? hesapMetni(o.hesap, ogeler) : null)) }), [ogeler]);
  return (
    <ol className="tc-frm-ogeler">
      {ogeler.map((o, i) => !gizli.has(o.anahtar) && (
        <DoldurmaOgesi key={o.anahtar} oge={o} cevap={cevaplar[o.anahtar]} no={duzen.numaralar[i] ?? null} hesap={duzen.hesaplar[i] ?? null} yinelenen={duzen.yinelenen[i] === true && !gizli.has(ogeler[i - 1]?.anahtar ?? '')} parca={duzen.parca}
          yaz={yaz} kapali={kapali} baslikId={`${kok}-${o.anahtar}`} kayitId={kayitId} />
      ))}
    </ol>
  );
}

// Kurulan form kaydedilmeden doldurularak denenir; yazılanlar hiçbir yere gitmez.
export function DoldurmaDenemesi({ ogeler }: { ogeler: readonly Oge[] }) {
  const [cevaplar, cevaplarYaz] = useState<Cevaplar>({});
  const kural = useMemo(() => kurallariUygula(ogeler, cevaplar), [ogeler, cevaplar]);
  const ogeYaz = useCallback<OgeYaz>((a, c) => cevaplarYaz((onceki) => ({ ...onceki, [a]: c })), []);
  return <div className="tc-frm-kagit"><DoldurmaOgeleri ogeler={ogeler} cevaplar={kural.cevaplar} gizli={kural.gizli} kapali={false} kayitId={DENEME} yaz={ogeYaz} /></div>;
}

// Boş faaliyet satırı sözleşmede geçersizdir (faaliyet metni zorunlu); kaydederken düşer.
function gonderilecek(c: Cevaplar): Cevaplar {
  const sonuc: Cevaplar = {};
  for (const [a, v] of Object.entries(c)) sonuc[a] = 'faaliyetler' in v ? { faaliyetler: v.faaliyetler.filter((f) => f.faaliyet.trim() !== '') } : v;
  return sonuc;
}

type Islem = 'kaydet' | 'onaya-gonder' | 'onayla' | 'geri-gonder';
const ISLEM_ILETISI: Record<Islem, { tamam: string; hata: string }> = {
  kaydet: { tamam: 'Taslak kaydedildi.', hata: 'Taslak kaydedilemedi.' },
  'onaya-gonder': { tamam: 'Form onaya gönderildi.', hata: 'Form onaya gönderilemedi.' },
  onayla: { tamam: 'Form onaylandı.', hata: 'Form onaylanamadı.' },
  'geri-gonder': { tamam: 'Form hazırlayana geri gönderildi.', hata: 'Form geri gönderilemedi.' },
};

function KayitFormu({ kayit, yazilmamis }: { kayit: KayitCevabi; yazilmamis: (v: boolean) => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  // Yazılanlar burada durur: seçim değişip geri dönünce gizlenen alanın yazısı kaybolmaz. Kurallar yalnız gösterilen ve gönderilene uygulanır.
  const [cevaplar, cevaplarYaz] = useState<Cevaplar>(kayit.cevaplar);
  const kural = useMemo(() => kurallariUygula(kayit.sablon.icerik.ogeler, cevaplar), [kayit.sablon.icerik.ogeler, cevaplar]);
  const [hata, hataYaz] = useState<string | null>(null);
  // Geri gönderme nedeni sorulurken null değil.
  const [neden, nedenYaz] = useState<string | null>(null);
  const degisti = JSON.stringify(cevaplar) !== JSON.stringify(kayit.cevaplar);
  useEffect(() => { yazilmamis(degisti); }, [yazilmamis, degisti]);
  const ogeYaz = useCallback<OgeYaz>((a, c) => cevaplarYaz((onceki) => ({ ...onceki, [a]: c })), []);
  const islem = useMutation({
    mutationFn: (i: Islem) => {
      const yol = `/formlar/kayitlar/${String(kayit.id)}/${i}`;
      if (i === 'kaydet' || i === 'onaya-gonder') return api.post<KayitCevabi>(yol, { cevaplar: gonderilecek(kural.cevaplar), surum: kayit.surum });
      if (i === 'geri-gonder') return api.post<KayitCevabi>(yol, { neden: neden ?? '', surum: kayit.surum });
      return api.post<KayitCevabi>(yol, { surum: kayit.surum });
    },
    onSuccess: (c, i) => {
      istemci.setQueryData(anahtarlar.kayit(c.id), c);
      void istemci.invalidateQueries({ queryKey: anahtarlar.kayitlarKoku });
      hataYaz(null);
      nedenYaz(null);
      bildir('tamam', ISLEM_ILETISI[i].tamam);
    },
    onError: (h, i) => {
      hataYaz(h instanceof ApiHatasi && h.durum === 409 ? 'Form bu arada başka bir pencereden değişmiş; sayfayı yenileyin.' : hataIletisi(h, ISLEM_ILETISI[i].hata));
    },
  });
  const s = kayit.sablon;
  const kapali = !kayit.yazabilir;
  const bekleyen = islem.isPending ? islem.variables : null;
  // Yüklenirken kaydedilmez; eklenmeyen dosya fark edilmeden form onaya gitmez.
  const yuklemeler = (useEkBaglami()?.yuklemeler ?? []).filter((y) => !kural.gizli.has(y.oge));
  const yukleniyor = yuklemeler.some((y) => y.hata === null);
  const eklenmeyen = yuklemeler.some((y) => y.hata !== null);
  return (
    <>
      {kayit.geriGonderme !== null && (
        <div className="tc-frm-geri" role="note">
          <Simge ad="back" boyut="k" />
          <div>
            <strong>{`Geri gönderildi · ${kayit.geriGonderme.kisi?.ad ?? '—'} · ${zamanMetni(kayit.geriGonderme.zaman)}`}</strong>
            {kayit.geriGonderme.neden !== null && <p>{kayit.geriGonderme.neden}</p>}
          </div>
        </div>
      )}
      <Kart>
        <div className={`tc-frm-kagit tc-frm-kagit-${s.yon}`}>
          <FormBasligi ad={s.ad} kod={s.kod} revNo={s.revNo} revTarihi={s.revTarihi} gizlilik={s.icerik.gizlilik} bolum={s.kategori} />
          <p className="tc-frm-kayit-bilgi">
            <span>{`Kayıt no ${kayit.no}`}</span>
            <Rozet ton={KAYIT_DURUMU[kayit.durum].ton}>{KAYIT_DURUMU[kayit.durum].ad}</Rozet>
            {kayit.baglam !== null && <span>{`${KAYIT_TURLERI[kayit.baglam.tur].ad}: ${kayit.baglam.ad}`}</span>}
          </p>
          <DoldurmaOgeleri ogeler={s.icerik.ogeler} cevaplar={kural.cevaplar} gizli={kural.gizli} kapali={kapali} kayitId={kayit.id} yaz={ogeYaz} />
          <ImzaBlogu
            hazirlayan={kayit.hazirlayan === null ? null : `${kayit.hazirlayan.ad} · ${zamanMetni(kayit.olusturma)}`}
            onaylayan={kayit.onaylayan === null ? null : `${kayit.onaylayan.ad} · ${zamanMetni(kayit.onayZamani)}`}
          />
        </div>
      </Kart>
      {(kayit.yazabilir || kayit.onaylayabilir) && (
        <div className="tc-frm-yigin">
          {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
          {neden !== null && (
            <Kart baslik="Geri gönderme nedeni">
              <div className="tc-frm-yigin">
                <CokSatir etiket="Hazırlayan neyi düzeltmeli?" required maxLength={500} value={neden} autoFocus onChange={(e) => nedenYaz(e.target.value)} />
                <span className="tc-frm-satir">
                  <Dugme simge="x" onClick={() => nedenYaz(null)} disabled={islem.isPending}>Vazgeç</Dugme>
                  <Dugme tur="tehlike" simge="back" disabled={neden.trim() === ''} yukleniyor={bekleyen === 'geri-gonder'} onClick={() => islem.mutate('geri-gonder')}>Geri gönder</Dugme>
                </span>
              </div>
            </Kart>
          )}
          <SabitEylem>
            {kayit.yazabilir && (yukleniyor || eklenmeyen) && (
              <p className={`tc-frm-eylem-notu ${yukleniyor ? 'tc-frm-soluk' : 'tc-frm-hata'}`} role="status">{yukleniyor ? 'Dosya yükleniyor; bitince kaydedip gönderebilirsiniz.' : 'Eklenmeyen dosya var: yeniden deneyin ya da vazgeçin.'}</p>
            )}
            {kayit.yazabilir && (
              <>
                <Dugme simge="check" disabled={!degisti || islem.isPending || yukleniyor} yukleniyor={bekleyen === 'kaydet'} onClick={() => islem.mutate('kaydet')}>Taslağı kaydet</Dugme>
                <Dugme tur="birincil" simge="next" disabled={islem.isPending || yukleniyor || eklenmeyen} yukleniyor={bekleyen === 'onaya-gonder'} onClick={() => islem.mutate('onaya-gonder')}>Onaya gönder</Dugme>
              </>
            )}
            {kayit.onaylayabilir && neden === null && (
              <>
                <Dugme simge="back" disabled={islem.isPending} onClick={() => { hataYaz(null); nedenYaz(''); }}>Geri gönder</Dugme>
                <Dugme tur="birincil" simge="check" disabled={islem.isPending} yukleniyor={bekleyen === 'onayla'} onClick={() => islem.mutate('onayla')}>Onayla</Dugme>
              </>
            )}
          </SabitEylem>
        </div>
      )}
    </>
  );
}

export function KayitSayfasi() {
  const { id } = useParams();
  const git = useNavigate();
  const q = useKayit(Number(id));
  const logo = useKurumLogosu();
  const { bildir } = useBildirim();
  const ekler = useEkler(q.data);
  const [yazilmamis, yazilmamisYaz] = useState(false);
  const [pdfHazirlaniyor, pdfHazirlaniyorYaz] = useState(false);
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Form kaydı alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Form kaydı yükleniyor" />;
  const k = q.data;
  // Kâğıt sunucudaki kayıttan basılır: kaydedilmemiş cevap PDF'e girmez, söylenir.
  const pdf = () => {
    pdfHazirlaniyorYaz(true);
    formPdfIndir(k, logo.data?.logo ?? null)
      .then((okunamayan) => {
        if (yazilmamis) bildir('uyari', "PDF son kaydedilen hâliyle indi; kaydedilmemiş cevaplar içinde yok.");
        if (okunamayan > 0) bildir('uyari', `${String(okunamayan)} dosya okunamadı; PDF'te yerinde yazıyor.`);
      })
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfHazirlaniyorYaz(false); });
  };
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik={k.sablon.ad} simge="file" alt={`${k.no} · ${k.sablon.kod} Rev ${k.sablon.revNo}`}
        geri={{ etiket: 'Kayıtlar', yap: () => { void git('/formlar/kayitlar'); } }}
        ek={<Dugme simge="download" yukleniyor={pdfHazirlaniyor} onClick={pdf}>PDF indir</Dugme>} />
      <EkBaglami.Provider value={ekler}><KayitFormu key={`${String(k.id)}-${String(k.surum)}`} kayit={k} yazilmamis={yazilmamisYaz} /></EkBaglami.Provider>
    </div>
  );
}
