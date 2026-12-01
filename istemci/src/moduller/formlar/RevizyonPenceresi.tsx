import { useState } from 'react';
import type { SablonIcerigi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { Dugme, DurumKutusu, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { pdfDosyaAdi, pdfIndir } from '../../ortak/pdf/index.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { FormBasligi } from './FormBasligi.tsx';
import { FormOgeleri } from './FormOnizleme.tsx';
import { sablonPdf } from './form-pdf.ts';
import { revizyonFarki, type RevizyonFarki } from './gorunum.ts';
import { useRevizyon } from './veri.ts';

// 4102-3: yayınlanmış revizyon kendi değişmez içeriğiyle kâğıt olarak açılır ve PDF'i indirilir.
// Fark seçilen başka bir revizyona ya da şimdiki taslağa göre listelenir.
const TASLAK = 'taslak';
const FARK_ADI: Record<RevizyonFarki['tur'], string> = { eklendi: 'Eklendi', cikti: 'Çıkarıldı', degisti: 'Değişti' };

export function RevizyonPenceresi({ veri, revId, taslak, bolum, kapat }: {
  veri: SablonTasarimCevabi; revId: number; taslak: SablonIcerigi; bolum: string | null; kapat: () => void;
}) {
  const rev = useRevizyon(veri.id, revId);
  const digerleri = veri.revizyonlar.filter((r) => r.id !== revId);
  const [karsi, karsiYaz] = useState<string>(TASLAK);
  const karsiRev = useRevizyon(veri.id, karsi === TASLAK ? null : Number(karsi));
  const logo = useKurumLogosu();
  const [pdfHata, pdfHataYaz] = useState(false);
  const r = rev.data;
  const karsiIcerik = karsi === TASLAK ? taslak : karsiRev.data?.icerik;
  // Fark her zaman eskiden yeniye okunur: taslak ve sonraki revizyon açık revizyondan yenidir, önceki revizyon eskidir.
  const karsiOnce = karsi !== TASLAK && Number(karsi) < revId;
  const karsiAdi = karsi === TASLAK ? 'şimdiki taslak' : `Rev ${digerleri.find((d) => String(d.id) === karsi)?.revNo ?? ''}`;
  const acikAdi = `Rev ${veri.revizyonlar.find((x) => x.id === revId)?.revNo ?? ''}`;
  const yon = karsiOnce ? `${karsiAdi} → ${acikAdi}` : `${acikAdi} → ${karsiAdi}`;
  const farklar = r && karsiIcerik ? (karsiOnce ? revizyonFarki(karsiIcerik, r.icerik) : revizyonFarki(r.icerik, karsiIcerik)) : null;
  const indir = async () => {
    if (!r) return;
    pdfHataYaz(false);
    try {
      const pdf = await sablonPdf({ ad: r.ad, kod: r.kod, yon: r.yon, revNo: r.revNo, revTarihi: r.revTarihi, bolum, taslak: false, icerik: r.icerik }, logo.data?.logo ?? null);
      pdfIndir(pdf, pdfDosyaAdi(`${r.kod} Rev ${r.revNo}`));
    } catch {
      pdfHataYaz(true);
    }
  };
  const baslik = veri.revizyonlar.find((x) => x.id === revId);
  return (
    <Pencere acik kapat={kapat} tur="tam" baslik={`Rev ${baslik?.revNo ?? ''} · ${veri.bilgi.kod}`}
      alt={<Dugme tur="birincil" simge="download" disabled={!r} onClick={() => { void indir(); }}>PDF indir</Dugme>}>
      {rev.isError && <DurumKutusu durum="hata" mesaj="Revizyon açılamadı." />}
      {!rev.isError && !r && <DurumKutusu durum="yukleniyor" mesaj="Revizyon yükleniyor" />}
      {r && (
        <div className="tc-frm-rev-pencere">
          {pdfHata && <p className="tc-frm-hata" role="alert">PDF hazırlanamadı.</p>}
          <p className="tc-frm-rev-ozet"><strong>Değişiklik özeti</strong> {baslik?.ozet ?? '—'}</p>
          <section className="tc-frm-fark" aria-label="Farklar">
            <Secim etiket="Karşılaştır" value={karsi} onChange={(e) => karsiYaz(e.target.value)}
              secenekler={[{ deger: TASLAK, baslik: 'Şimdiki taslak' }, ...digerleri.map((d) => ({ deger: String(d.id), baslik: `Rev ${d.revNo}` }))]} />
            <p className="tc-frm-soluk">{`Değişiklikler: ${yon}`}</p>
            {farklar === null
              ? <p className="tc-frm-soluk">Karşılaştırılan revizyon yükleniyor.</p>
              : farklar.length === 0
                ? <p className="tc-frm-soluk">Fark yok.</p>
                : (
                  <ul className="tc-frm-fark-liste">
                    {farklar.map((f, i) => <li key={`${String(i)}-${f.baslik}`} className={`tc-frm-fark-${f.tur}`}><strong>{FARK_ADI[f.tur]}</strong> {f.baslik}</li>)}
                  </ul>
                )}
          </section>
          <section className={`tc-frm-kagit tc-frm-kagit-${r.yon}`} aria-label="Revizyon kâğıdı">
            <FormBasligi ad={r.ad} kod={r.kod} revNo={r.revNo} revTarihi={r.revTarihi} gizlilik={r.icerik.gizlilik} bolum={bolum} />
            <FormOgeleri ogeler={r.icerik.ogeler} />
          </section>
        </div>
      )}
    </Pencere>
  );
}
