import { useState } from 'react';
import { FAI_ACIK, FAI_KAPSAM_ADLARI, FAI_NEDEN_ADLARI, disIslemSertifikasi, faiAcikMi } from '#paylasilan/fai-raporu.ts';
import type { KmFaiCevabi, KmFaiIcerigi, KmFaiSecimi } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { Secim, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { BelgePenceresi, EksikBandi } from './BelgePenceresi.tsx';
import { olcumHazir, olcuOzeti, olcuSutunlari, raporResmi } from './OlcumRaporu.tsx';

interface Form2Satiri { anahtar: string; tur: string; ad: string; kaynak: string; sertifika: string }
const form2Satirlari = (f: KmFaiIcerigi): Form2Satiri[] => [
  ...f.malzemeler.map((m, i) => ({
    anahtar: `m${String(i)}`, tur: 'Malzeme', ad: `${m.kod} ${m.ad}`.trim(), kaynak: [m.lotNo, m.partiNo === null ? null : `Parti ${m.partiNo}`, m.dokumNo === null ? null : `Döküm ${m.dokumNo}`].filter(Boolean).join(', '),
    sertifika: [m.sertifikaNo, ...m.belgeler].filter(Boolean).join(', '),
  })),
  ...f.ozelProsesler.map((p, i) => ({ anahtar: `p${String(i)}`, tur: 'Dış işlem', ad: `Op ${String(p.opNo)} ${p.ad}`, kaynak: [p.firma, p.siparisNo].filter(Boolean).join(', '), sertifika: disIslemSertifikasi(f) })),
  ...f.belgeler.map((b, i) => ({ anahtar: `b${String(i)}`, tur: 'Belge', ad: b.tur, kaynak: b.parcadan ? 'Parçaya bağlı' : '', sertifika: b.no })),
];
const FORM2_SUTUNLARI: Sutun<Form2Satiri>[] = [
  { anahtar: 'tur', baslik: 'Tür', hucre: (s) => s.tur, kirilmaz: true },
  { anahtar: 'ad', baslik: 'Malzeme ya da işlem', hucre: (s) => s.ad },
  { anahtar: 'kaynak', baslik: 'Lot ya da firma', hucre: (s) => s.kaynak },
  { anahtar: 'sertifika', baslik: 'Sertifika', hucre: (s) => s.sertifika },
];

// 4877 D4a: üç form da kayıttan dolar; kişi yalnız nedeni ve kapsamı seçer.
export function FaiRaporuPenceresi({ uretimEmriId, emirNo, cikarabilir, kapat }: { uretimEmriId: number; emirNo: string; cikarabilir: boolean; kapat: () => void }) {
  const [faiNedeni, nedenYaz] = useState<KmFaiSecimi['faiNedeni'] | ''>('');
  const [kapsam, kapsamYaz] = useState<KmFaiSecimi['kapsam']>('tam');
  return (
    <BelgePenceresi<KmFaiCevabi>
      tur="fai" uretimEmriId={uretimEmriId} baslik={`İlk parça raporu (FAI) · ${emirNo}`} cikarabilir={cikarabilir} kapat={kapat} sorguEki={faiNedeni === '' ? '' : `?faiNedeni=${faiNedeni}`}
      hazir={(v) => olcumHazir(v.icerik.rapor, 'Onaylanmış ilk parçanın ölçümü yok; rapor çıkarılamaz.')} alanEngeli={() => (faiNedeni === '' ? 'İlk parça muayenesinin nedenini seçin.' : null)} alanlarKirli={faiNedeni !== ''}
      ekGovde={() => ({ faiNedeni, kapsam })} cikinca={() => { nedenYaz(''); }}
      uyari={({ icerik: f }) => f.eksikler.length > 0 && (
        <EksikBandi baslik={`Formlarda ${String(f.eksikler.length)} eksik ya da uygunsuzluk var${faiAcikMi(f.rapor, kapsam) ? `; Form 1'e "${FAI_ACIK}" yazılır` : ''}`} eksikler={f.eksikler} />
      )}
      alanlar={() => (
        <div className="tc-km2-rapor-secim">
          <Secim
            etiket="Muayene nedeni" required value={faiNedeni} ipucu="Proses, tedarikçi, takım ve uzun arada son onaylanan ilk parça basılır." onChange={(o) => { nedenYaz(o.target.value as typeof faiNedeni); }}
            secenekler={[{ deger: '', baslik: 'Seçin' }, ...Object.entries(FAI_NEDEN_ADLARI).map(([deger, ad]) => ({ deger, baslik: ad }))]}
          />
          <Secim etiket="Kapsam" value={kapsam} onChange={(o) => { kapsamYaz(o.target.value as typeof kapsam); }} secenekler={Object.entries(FAI_KAPSAM_ADLARI).map(([deger, ad]) => ({ deger, baslik: ad }))} />
        </div>
      )}
      ozet={({ icerik: f }) => [
        ['Parça', `${f.rapor.parcaNo} ${f.rapor.parcaAd}`.trim()],
        ['Müşteri', f.musteri ?? 'Yok'],
        ['Sipariş no', f.siparisNo ?? 'Yok'],
        ['Seri ya da lot no', f.lotlar.join(', ') || 'Yok'],
        ...olcuOzeti(f.rapor),
        ['Uygunsuzluk kayıtları', f.ncrler.join(', ') || 'Yok'],
      ]}
      icerik={({ icerik: f }) => (
        <>
          <section>
            <h3 className="tc-km2-bolum">Form 2: emre çıkılan malzeme, dış işlem ve sertifika</h3>
            <Tablo etiket="Form 2" satirlar={form2Satirlari(f)} sutunlar={FORM2_SUTUNLARI} satirAnahtari={(s) => s.anahtar} bosMesaj="Emre çıkılmış malzeme, dış işlem ya da belge yok." />
          </section>
          <section>
            <h3 className="tc-km2-bolum">Form 3: ilk parçanın ölçüleri</h3>
            <Tablo etiket="Form 3" satirlar={f.rapor.satirlar} sutunlar={olcuSutunlari(raporResmi(f.rapor).length === 1)} satirAnahtari={(s) => String(s.balonId)} bosMesaj="Ölçü yok." />
          </section>
        </>
      )}
    />
  );
}
