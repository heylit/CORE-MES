import { raporAraligi, raporDegeri, raporSiniri, raporSonucu } from '#paylasilan/olcum-raporu.ts';
import type { KmOlcumRaporu, KmOlcumRaporuCevabi, KmRaporSatiri } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';

export const resimAdi = (s: KmRaporSatiri) => [s.resim, s.revizyon === null ? '' : `Rev ${s.revizyon}`].filter(Boolean).join(', ');
export const olcuSutunlari = (tekResim: boolean): Sutun<KmRaporSatiri>[] => [
  { anahtar: 'no', baslik: 'No', hucre: (s) => s.no, hizala: 'sag', mono: true },
  { anahtar: 'olcu', baslik: 'Ölçü', hucre: (s) => <div>{s.nominal}{s.kritik && <> <Rozet ton="uyari">Kritik</Rozet></>}{s.kaldirildi && <span className="tc-km2-iki">Resimden kaldırıldı</span>}{!tekResim && <span className="tc-km2-iki">{resimAdi(s)}</span>}</div> },
  { anahtar: 'sinir', baslik: 'Sınır', hucre: raporSiniri, kirilmaz: true },
  { anahtar: 'olculen', baslik: 'Ölçülen', hucre: (s) => <div>{raporDegeri(s)}{s.adet > 1 && <span className="tc-km2-iki">{[`${String(s.adet)} ölçüm`, s.enAz === null ? '' : raporAraligi(s)].filter(Boolean).join(': ')}</span>}</div>, kirilmaz: true },
  { anahtar: 'olcen', baslik: 'Alet ve ölçen', hucre: (s) => (s.son === null ? '' : <div>{s.son.alet ?? 'Alet yazılmamış'}<span className="tc-km2-iki">{[s.son.kisi, tarihSaatMetni(s.son.zaman)].filter(Boolean).join(', ')}</span></div>) },
  {
    anahtar: 'sonuc', baslik: 'Sonuç',
    hucre: (s) => (s.son === null && s.oncekiDisi === 0 ? '—' : <div className="tc-km2-rapor-sonuc">{s.son !== null && <Rozet ton={s.son.uygun ? 'tamam' : 'hata'}>{raporSonucu(s)}</Rozet>}{s.oncekiDisi > 0 && <Rozet ton="uyari">{`Önceki ${String(s.oncekiDisi)} ölçüm sınır dışı`}</Rozet>}</div>),
  },
];

export const raporResmi = (r: KmOlcumRaporu): string[] => [...new Set(r.satirlar.map(resimAdi))];
export const olcuOzeti = (r: KmOlcumRaporu) => [
  ['Teknik resim', raporResmi(r).join('; ')],
  ['Ölçü', String(r.satirlar.length)],
  ['Ölçülmedi', r.olculmemis === 0 ? 'Yok' : <Rozet key="o" ton="uyari">{r.olculmemis}</Rozet>],
  ['Uygun değil', r.sinirDisi === 0 ? 'Yok' : <Rozet key="s" ton="hata">{r.sinirDisi}</Rozet>],
] as const;

export const olcumHazir = (r: KmOlcumRaporu, olcumsuz: string) => ({
  bos: r.satirlar.length === 0 ? 'Bu parçanın balonlanmış resmi yok. Resim ve modeller\'de resmi balonlayın.' : null, engel: r.satirlar.every((s) => s.son === null) ? olcumsuz : null,
});

// 4877 D4a: rapor emrin ölçümlerinden dolar, elle değer yazılmaz.
export function OlcumRaporuPenceresi({ uretimEmriId, emirNo, cikarabilir, kapat }: { uretimEmriId: number; emirNo: string; cikarabilir: boolean; kapat: () => void }) {
  return (
    <BelgePenceresi<KmOlcumRaporuCevabi>
      tur="olcum-raporu" uretimEmriId={uretimEmriId} baslik={`Ölçüm raporu · ${emirNo}`} cikarabilir={cikarabilir} kapat={kapat} hazir={(v) => olcumHazir(v.rapor, 'Bu emirde geçerli ölçüm yok; rapor çıkarılamaz.')}
      ozet={({ rapor: r, ayriKollar, ustEmir }) => [
        ['Parça', `${r.parcaNo} ${r.parcaAd}`.trim()],
        ...olcuOzeti(r),
        ...(r.oncekiDisi > 0 ? [['Önceki ölçümü sınır dışı', <Rozet key="d" ton="uyari">{r.oncekiDisi}</Rozet>] as const] : []),
        ...(r.yanlisYazim > 0 ? [['Yanlış yazılıp düşürülen', `${String(r.yanlisYazim)} ölçüm`] as const] : []),
        ...(ustEmir !== null ? [['Bölünmeden önceki ölçümler', `${ustEmir} raporunda`] as const] : []),
        ...(ayriKollar.length > 0 ? [['Ayrı raporlanan kollar', ayriKollar.join(', ')] as const] : []),
      ]}
      icerik={({ rapor: r }) => <Tablo etiket="Rapordaki ölçüler" satirlar={r.satirlar} sutunlar={olcuSutunlari(raporResmi(r).length === 1)} satirAnahtari={(s) => String(s.balonId)} bosMesaj="Ölçü yok." />}
    />
  );
}
