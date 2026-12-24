import type { SablonBilgisi, SablonIcerigi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { GIZLILIK_DERECELERI, KAGIT_BOYLARI } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { Girdi, IsaretKutusu, Secim } from '../../ortak/arayuz/index.ts';
import { GIZLILIK_ADI } from './gorunum.ts';
import { RolSecimi } from './RolSecimi.tsx';

export type KurulanBilgi = Omit<SablonBilgisi, 'kategoriId'> & { kategoriId: number | null };

// Formun kendisine ait olmayan ayarlar: numara, kâğıt, gizlilik ve kimin doldurup göreceği.
export function FormAyari({ bilgi, bilgiYaz, icerik, icerikYaz, taban, kisiselBolum, yonetir, siradaki }: {
  bilgi: KurulanBilgi; bilgiYaz: (b: KurulanBilgi) => void; icerik: SablonIcerigi; icerikYaz: (i: SablonIcerigi) => void;
  taban: SablonTasarimCevabi | null; kisiselBolum: boolean; yonetir: boolean; siradaki: string | null;
}) {
  return (
    <div className="tc-frm-yigin">
      {taban?.kaynak && (
        <p className="tc-frm-soluk tc-frm-kaynak">
          {taban.kaynak.tur === 'temel' ? `Başlangıç: temel şablon ${taban.kaynak.ad}` : `Türetildiği: ${taban.kaynak.kod} ${taban.kaynak.ad} · Rev ${taban.kaynak.revNo}`}
        </p>
      )}
      <div className="tc-frm-kur-kimlik">
        <Girdi etiket="Doküman no" required={taban !== null} maxLength={40} value={bilgi.kod} placeholder={siradaki ?? ''}
          ipucu={taban === null ? (siradaki === null ? 'Boş kalırsa bölümün sıradaki numarası verilir.' : `Boş kalırsa ${siradaki} verilir.`) : undefined}
          onChange={(e) => bilgiYaz({ ...bilgi, kod: e.target.value })} />
        <Secim etiket="Sayfa" value={`${icerik.kagit ?? 'A4'} ${bilgi.yon}`}
          secenekler={KAGIT_BOYLARI.flatMap((k) => (['dikey', 'yatay'] as const).map((y) => ({ deger: `${k} ${y}`, baslik: `${k} ${y}` })))}
          onChange={(e) => {
            const [kagitBoyu, yon] = e.target.value.split(' ');
            bilgiYaz({ ...bilgi, yon: yon === 'yatay' ? 'yatay' : 'dikey' });
            const { kagit: eski, ...kalan } = icerik;
            if ((eski ?? 'A4') !== kagitBoyu) icerikYaz(kagitBoyu === 'A3' ? { ...kalan, kagit: 'A3' } : kalan);
          }} />
        <Secim etiket="Gizlilik derecesi" value={icerik.gizlilik ?? ''} bosSecenek="Başlıkta yazmasın"
          secenekler={GIZLILIK_DERECELERI.map((g) => ({ deger: g, baslik: GIZLILIK_ADI[g] }))}
          onChange={(e) => { const g = GIZLILIK_DERECELERI.find((x) => x === e.target.value) ?? null; icerikYaz({ ...icerik, gizlilik: g }); }} />
      </div>
      <IsaretKutusu etiket="Kişisel bilgi içerir (onaylayan seçilmeden yayımlanmaz)" checked={bilgi.kisisel === true || kisiselBolum} disabled={kisiselBolum || (taban?.bilgi.kisisel === true && !yonetir)}
        onChange={(e) => bilgiYaz({ ...bilgi, kisisel: e.target.checked })} />
      {taban !== null && taban.revizyonlar.length > 0 && !yonetir && <p className="tc-frm-soluk">Form yayımlandığı için “Kim onaylar” ve “Kim görür” yalnız daraltılır; genişletmeyi yönetici yapar.</p>}
      <RolSecimi etiket="Kim doldurur" secili={bilgi.dolduranRoller} yaz={(r) => bilgiYaz({ ...bilgi, dolduranRoller: r })} />
      <RolSecimi etiket="Kim onaylar" secili={bilgi.onaylayanRoller} yaz={(r) => bilgiYaz({ ...bilgi, onaylayanRoller: r })} />
      <RolSecimi etiket="Kim görür" secili={bilgi.gorenRoller} yaz={(r) => bilgiYaz({ ...bilgi, gorenRoller: r })}
        aciklama={`Doldurulan formu dolduran, onaylayabilen ve yönetici her zaman görür.${bilgi.onaylayanRoller.length === 0 ? ' Onaylayan seçilmediği için onay yetkisi olan bütün roller görür.' : ''} Başkaları için seçin; seçim daha önce doldurulmuş formları da açar.`}
        herkes={{ secili: bilgi.herkesGorur, yaz: (h) => bilgiYaz({ ...bilgi, herkesGorur: h }) }} />
    </div>
  );
}
