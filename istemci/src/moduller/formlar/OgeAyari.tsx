import { useId, useState, type ReactNode } from 'react';
import type { Oge } from '#paylasilan/sozlesme/formlar.ts';
import { hesapKaynaklari, ikiliMi, kosulDegerleri, type HesapKaynagi } from '#paylasilan/sozlesme/formlar-kural.ts';
import { HESAP_ISLEMLERI, HESAP_KAYNAGI_EN_COK, SUTUN_EN_COK, SUTUN_TURLERI } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { CokSatir, Dugme, Girdi, IsaretKutusu, Secim } from '../../ortak/arayuz/index.ts';
import { HESAP_ADI, OLCUM_SUTUNLARI, SUTUN_TURU_ADI } from './gorunum.ts';
import { TURLER, turAdi, turCevir, turu, type Tur } from './oge.ts';

const satirlar = (m: string): string[] => m.split('\n').map((x) => x.trim()).filter((x) => x !== '');

// Her satır bir değerdir. Yazılan metin kutuda olduğu gibi kalır; sınırı aşan liste kesilmez, öğenin altında nedeni yazar.
function SatirListesi({ etiket, ipucu, degerler, yaz, bicim = (s) => s }: {
  etiket: string; ipucu?: string; degerler: readonly string[]; yaz: (d: string[]) => void; bicim?: (s: string) => string;
}) {
  const [metin, metinYaz] = useState(() => degerler.join('\n'));
  // Geri al ya da tür değişimi listeyi dışarıdan değiştirirse kutu ona uyar.
  const gorunen = satirlar(metin).map(bicim).join('\n') === degerler.join('\n') ? metin : degerler.join('\n');
  return <CokSatir etiket={etiket} ipucu={ipucu ?? 'Her satıra bir tane.'} rows={4} value={gorunen} onChange={(e) => { metinYaz(e.target.value); yaz(satirlar(e.target.value)); }} />;
}

const olcutYazisi = (o: { ad: string; agirlik: number }): string => (o.agirlik === 1 ? o.ad : `${o.ad}; ${String(o.agirlik)}`);
function olcutOku(s: string): { ad: string; agirlik: number } {
  const parca = /^(.*);\s*(\d{1,2})$/.exec(s);
  const agirlik = Number(parca?.[2] ?? 1);
  return parca !== null && agirlik >= 1 && agirlik <= 10 ? { ad: (parca[1] ?? '').trim(), agirlik } : { ad: s, agirlik: 1 };
}

function Esik({ esik, yaz }: { esik: number | null; yaz: (e: number | null) => void }) {
  const [metin, metinYaz] = useState(esik === null ? '' : String(esik).replace('.', ','));
  const oku = (m: string): number | null => { const n = Number(m.replace(',', '.')); return m.trim() === '' || !Number.isFinite(n) || n < 0 ? null : n; };
  return (
    <Girdi etiket="Eşik" inputMode="decimal" ipucu="Ağırlıklı ortalama bunun altındaysa formda uyarı çıkar; boş kalabilir." value={metin}
      hata={metin.trim() !== '' && oku(metin) === null ? 'Sayı yazın.' : undefined} onChange={(e) => { metinYaz(e.target.value); yaz(oku(e.target.value)); }} />
  );
}

function SecenekKumesi({ etiket, children }: { etiket: string; children: ReactNode }) {
  const id = useId();
  return <div className="tc-alan" role="group" aria-labelledby={id}><span id={id} className="tc-alan-etiket">{etiket}</span><div className="tc-frm-secenekler">{children}</div></div>;
}

// Koşul ve hesap yalnız üstteki öğelere bakar. Bağlanacak öğe yoksa bölüm hiç çıkmaz; bozulan kural kaldırılabilsin diye çıkar.
function KosulAyari({ oge, ustteki, yaz }: { oge: Oge; ustteki: readonly Oge[]; yaz: (o: Oge) => void }) {
  const adaylar = ustteki.filter((o) => kosulDegerleri(o).length > 0);
  const kosul = oge.kosul ?? null;
  if (adaylar.length === 0 && kosul === null) return null;
  const kaynak = adaylar.find((o) => o.anahtar === kosul?.oge);
  const degerler = kaynak === undefined ? [] : kosulDegerleri(kaynak);
  const sec = (anahtar: string) => {
    const yeni = adaylar.find((o) => o.anahtar === anahtar);
    if (yeni === undefined) { yaz({ ...oge, kosul: undefined }); return; }
    // Tek cevabı olan kaynakta seçilecek bir şey yoktur.
    const d = kosulDegerleri(yeni);
    yaz({ ...oge, kosul: { oge: anahtar, degerler: d.length === 1 ? d.map((x) => x.deger) : [] } });
  };
  return (
    <fieldset className="tc-frm-kume">
      <legend>Ne zaman görünsün</legend>
      <Secim etiket="Bakılacak alan" value={kaynak === undefined && kosul !== null ? '?' : kosul?.oge ?? ''} onChange={(e) => sec(e.target.value)}
        ipucu={oge.tur === 'bolum-basligi' ? 'Bölümün bütün alanları birlikte görünür ya da gizlenir.' : undefined}
        secenekler={[{ deger: '', baslik: 'Her zaman' }, ...(kaynak === undefined && kosul !== null ? [{ deger: '?', baslik: 'Bulunamayan alan' }] : []), ...adaylar.map((o) => ({ deger: o.anahtar, baslik: o.baslik }))]} />
      {kaynak !== undefined && kosul !== null && (
        <SecenekKumesi etiket="Şu cevapta görünsün">
          {degerler.map((d) => (
            <IsaretKutusu key={d.deger} etiket={d.ad} checked={kosul.degerler.includes(d.deger)}
              onChange={(e) => yaz({ ...oge, kosul: { ...kosul, degerler: degerler.map((x) => x.deger).filter((x) => (x === d.deger ? e.target.checked : kosul.degerler.includes(x))) } })} />
          ))}
        </SecenekKumesi>
      )}
    </fieldset>
  );
}

const kaynakKimligi = (k: HesapKaynagi): string => JSON.stringify([k.oge, k.sutun]);
function HesapAyari({ oge, ustteki, yaz }: { oge: Extract<Oge, { tur: 'alan' }>; ustteki: readonly Oge[]; yaz: (o: Oge) => void }) {
  const adaylar = ustteki.flatMap(hesapKaynaklari);
  const hesap = oge.hesap ?? null;
  if (adaylar.length === 0 && hesap === null) return null;
  const secili = new Set(hesap?.kaynaklar.map(kaynakKimligi));
  const kaynaklarYaz = (kaynaklar: HesapKaynagi[]) => { if (hesap !== null) yaz({ ...oge, hesap: { ...hesap, kaynaklar } }); };
  const yalin = ({ oge: o, sutun }: HesapKaynagi): HesapKaynagi => ({ oge: o, sutun });
  return (
    <fieldset className="tc-frm-kume">
      <legend>Hesap</legend>
      <Secim etiket="Değeri" value={hesap?.islem ?? ''} secenekler={[{ deger: '', baslik: 'Elle yazılır' }, ...HESAP_ISLEMLERI.map((i) => ({ deger: i, baslik: HESAP_ADI[i] }))]}
        onChange={(e) => {
          const islem = HESAP_ISLEMLERI.find((i) => i === e.target.value);
          yaz(islem === undefined ? { ...oge, hesap: undefined } : { ...oge, zorunlu: false, hesap: { islem, kaynaklar: (hesap?.kaynaklar ?? []).slice(0, ikiliMi(islem) ? 2 : HESAP_KAYNAGI_EN_COK) } });
        }} />
      {hesap !== null && ikiliMi(hesap.islem) && [0, 1].map((i) => {
        const k = hesap.kaynaklar[i];
        const deger = k === undefined ? '' : kaynakKimligi(k);
        return (
          <Secim key={i} etiket={i === 0 ? 'Birinci sayı' : 'İkinci sayı'} value={adaylar.some((a) => kaynakKimligi(a) === deger) ? deger : ''} bosSecenek="Seçin" disabled={i === 1 && hesap.kaynaklar.length === 0}
            secenekler={adaylar.map((a) => ({ deger: kaynakKimligi(a), baslik: a.ad }))}
            onChange={(e) => {
              const yeni = adaylar.find((a) => kaynakKimligi(a) === e.target.value);
              if (yeni !== undefined) kaynaklarYaz(i === 0 ? [yalin(yeni), ...hesap.kaynaklar.slice(1, 2)] : [...hesap.kaynaklar.slice(0, 1), yalin(yeni)]);
            }} />
        );
      })}
      {hesap !== null && !ikiliMi(hesap.islem) && (
        <SecenekKumesi etiket="Hesaba girecek sayılar">
          {adaylar.map((a) => (
            <IsaretKutusu key={kaynakKimligi(a)} etiket={a.ad} checked={secili.has(kaynakKimligi(a))}
              onChange={(e) => kaynaklarYaz(adaylar.filter((x) => (x === a ? e.target.checked : secili.has(kaynakKimligi(x)))).map(yalin))} />
          ))}
        </SecenekKumesi>
      )}
    </fieldset>
  );
}

export function OgeAyari({ oge, ustteki, yaz }: { oge: Oge; ustteki: readonly Oge[]; yaz: (o: Oge) => void }) {
  return (
    <div className="tc-frm-kur-ayar">
      {oge.tur !== 'izgara' && (
        <Secim etiket="Tür" value={turu(oge)} secenekler={TURLER.map((t) => ({ deger: t, baslik: turAdi(t) }))} onChange={(e) => yaz(turCevir(oge, e.target.value as Tur))} />
      )}
      {oge.tur === 'alan' && oge.tip === 'sayi' && <Girdi etiket="Birim" maxLength={12} value={oge.birim ?? ''} onChange={(e) => yaz({ ...oge, birim: e.target.value === '' ? null : e.target.value })} />}
      <Girdi etiket="İpucu" maxLength={200} value={oge.ipucu ?? ''} onChange={(e) => yaz({ ...oge, ipucu: e.target.value === '' ? null : e.target.value })} />
      {oge.tur === 'alan' && (oge.tip === 'secim' || oge.tip === 'coklu') && <SatirListesi etiket="Seçenekler" degerler={oge.secenekler} yaz={(secenekler) => yaz({ ...oge, secenekler })} />}
      {oge.tur === 'kontrol-maddeleri' && (
        <>
          <SatirListesi etiket="Maddeler" ipucu="Her satıra bir madde. Uygun değil seçilirse açıklama istenir." degerler={oge.maddeler} yaz={(maddeler) => yaz({ ...oge, maddeler })} />
          <IsaretKutusu etiket="UD (uygulanmaz) seçeneği olsun" checked={oge.udVar} onChange={(e) => yaz({ ...oge, udVar: e.target.checked })} />
        </>
      )}
      {oge.tur === 'puan-tablosu' && (
        <>
          <SatirListesi etiket="Ölçütler" ipucu="Her satıra bir ölçüt; ağırlığı noktalı virgülden sonra (Teslim süresi; 2)." degerler={oge.olcutler.map(olcutYazisi)} bicim={(s) => olcutYazisi(olcutOku(s))} yaz={(d) => yaz({ ...oge, olcutler: d.map(olcutOku) })} />
          <Secim etiket="Ölçek" secenekler={[...new Set([3, 4, 5, 10, oge.olcek])].toSorted((a, b) => a - b).map((n) => ({ deger: String(n), baslik: `1-${String(n)}` }))} value={String(oge.olcek)}
            onChange={(e) => yaz({ ...oge, olcek: Number(e.target.value) })} />
          <Esik esik={oge.esik} yaz={(esik) => yaz({ ...oge, esik })} />
        </>
      )}
      {oge.tur === 'imza-kutulari' && <SatirListesi etiket="Kim imzalar" ipucu="Her satıra bir kişi ya da görev, en çok 6." degerler={oge.roller} yaz={(roller) => yaz({ ...oge, roller })} />}
      {oge.tur === 'sabit-metin' && <CokSatir etiket="Yazı" rows={6} value={oge.metin} onChange={(e) => yaz({ ...oge, metin: e.target.value })} />}
      {oge.tur === 'ek' && (
        <>
          <Secim etiket="En çok dosya" secenekler={Array.from({ length: 10 }, (_, i) => ({ deger: String(i + 1), baslik: String(i + 1) }))} value={String(oge.enCok)} onChange={(e) => yaz({ ...oge, enCok: Number(e.target.value) })} />
          <IsaretKutusu etiket="Zorunlu (en az bir dosya)" checked={oge.zorunlu === true} onChange={(e) => yaz({ ...oge, zorunlu: e.target.checked })} />
        </>
      )}
      {oge.tur === 'tablo' && <Sutunlar oge={oge} yaz={yaz} />}
      {oge.tur === 'izgara' && <p className="tc-frm-soluk">{`${String(oge.satir)} satır, ${String(oge.sutun)} sütun. Hücreler hazır formdan gelir ve burada değiştirilmez.`}</p>}
      {(oge.tur === 'alan' || oge.tur === 'bagli-alan') && (
        <>
          {!(oge.tur === 'alan' && oge.hesap != null) && <IsaretKutusu etiket="Zorunlu" checked={oge.zorunlu} onChange={(e) => yaz({ ...oge, zorunlu: e.target.checked })} />}
          <IsaretKutusu etiket="Yarım satır (yanındaki yarım alanla yan yana)" checked={oge.yarim === true} onChange={(e) => yaz({ ...oge, yarim: e.target.checked })} />
        </>
      )}
      {oge.tur === 'alan' && oge.tip === 'sayi' && <HesapAyari oge={oge} ustteki={ustteki} yaz={yaz} />}
      <KosulAyari oge={oge} ustteki={ustteki} yaz={yaz} />
    </div>
  );
}

function Sutunlar({ oge, yaz }: { oge: Extract<Oge, { tur: 'tablo' }>; yaz: (o: Oge) => void }) {
  const basili = oge.sabitSatirlar;
  return (
    <fieldset className="tc-frm-kume">
      <legend>Sütunlar</legend>
      {oge.sutunlar.map((s, i) => (
        <div key={i} className="tc-frm-sutun">
          <Girdi etiket={`Sütun ${String(i + 1)}`} maxLength={80} value={s.ad} onChange={(e) => yaz({ ...oge, sutunlar: oge.sutunlar.map((x, j) => (j === i ? { ...x, ad: e.target.value } : x)) })} />
          <Secim etiket="Tür" aria-label={`Sütun ${String(i + 1)}: tür`} secenekler={SUTUN_TURLERI.map((t) => ({ deger: t, baslik: SUTUN_TURU_ADI[t] }))} value={s.tur}
            onChange={(e) => yaz({ ...oge, sutunlar: oge.sutunlar.map((x, j) => (j === i ? { ...x, tur: e.target.value as (typeof SUTUN_TURLERI)[number] } : x)) })} />
          <Dugme simge="trash" aria-label={`Sütun ${String(i + 1)} sil`} disabled={oge.sutunlar.length === 1}
            onClick={() => yaz({ ...oge, sutunlar: oge.sutunlar.filter((_, j) => j !== i), ...(basili && { sabitSatirlar: basili.map((x) => x.filter((_, j) => j !== i)) }) })} />
        </div>
      ))}
      <span className="tc-frm-satir">
        <Dugme simge="plus" disabled={oge.sutunlar.length >= SUTUN_EN_COK} onClick={() => yaz({ ...oge, sutunlar: [...oge.sutunlar, { ad: 'Yeni sütun', tur: 'metin' }], ...(basili && { sabitSatirlar: basili.map((x) => [...x, '']) }) })}>Sütun ekle</Dugme>
        <Dugme simge="ruler" disabled={(basili?.length ?? 0) > 0} onClick={() => yaz({ ...oge, sutunlar: OLCUM_SUTUNLARI.map((s) => ({ ...s })) })}>Ölçüm tablosu yap</Dugme>
      </span>
      {(basili?.length ?? 0) > 0 && <p className="tc-frm-soluk">{`${String(basili?.length)} basılı satır var; sütun silinince o sütundaki yazı da silinir.`}</p>}
      <p className="tc-frm-soluk">Ölçüm tablosunda nominal, ölçülen ve tolerans sütunu varsa sonuç kendiliğinden hesaplanır; tolerans dışı değer RED olur.</p>
    </fieldset>
  );
}
