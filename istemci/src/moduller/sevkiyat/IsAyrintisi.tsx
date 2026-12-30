// Tablo satırı açılınca görünen ayrıntı: malzeme ve kayıt, taşıma ve sevk, kalemin yolu.
import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import type { SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { BilgiListesi, FazlaRozeti, Simge, type BilgiSatiri } from '../../ortak/arayuz/index.ts';
import { EmirMuayeneleriYuvasi } from '../../ortak/arayuz/emir-muayeneleri-yuvasi.tsx';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { miktarMetni, sayiMetni, tarihMetni } from './bicim.ts';
import { durakMetni } from './arac-paneli.ts';
import { fazlaOnayiSatirlari } from './FazlaSevkOnayi.tsx';
import {
  adimAdi, depoMetni, durumRozeti, gecKalacakMi, gunAdi, gunu, isTuru, kilogramMetni, noktasiz, paletMetni, parcaAdi, saatAraligi, tasimaAdi, YER_ADI, yolAdimlari, YON_ADLARI,
} from './isler.ts';
import { fark } from './donem.ts';

export function IsAyrintisi({ r, bugun, bagli, bagliAc }: { r: SevkiyatIsi; bugun: string; bagli: SevkiyatIsi | null; bagliAc: (b: SevkiyatIsi) => void }) {
  const g = gunu(r), onaylar = fazlaOnayiSatirlari(r);
  const kisiZaman = (ad: string | null, zaman: string | null) => [ad ?? '—', zaman === null ? null : tarihSaatMetni(zaman)].filter(Boolean).join(' · ');
  const satirlar = (l: readonly (BilgiSatiri | false | null)[]) => <BilgiListesi satirlar={l.filter((x): x is BilgiSatiri => Boolean(x))} />;
  return (
    <div className="tc-si-ayrinti">
      <section>
        <h3>Malzeme ve kayıt</h3>
        {satirlar([
          ['İş', `${isTuru(r)} · ${YON_ADLARI[r.yon]}`],
          ['Malzeme', parcaAdi(r)],
          ['Miktar', r.adet === null ? null : miktarMetni(r.adet, r.birim)],
          ['Ölçü', r.olcu],
          r.fazla !== undefined && ['Siparişte fazla', r.satisSatirId == null ? '—' : <FazlaRozeti ozet={r.fazla} hedef={{ satisSatirId: r.satisSatirId }} />],
          r.siparisNo !== null && [r.kaynak === 'alim' ? 'Satın alma siparişi' : 'Satış siparişi', r.siparisNo],
          r.uretimEmriId !== null && ['Üretim emri', <Link to={`/uretim-emirleri/${r.uretimEmriId}`}>{r.emirNo ?? `#${r.uretimEmriId}`}</Link>],
          r.opNo !== null && ['Rota adımı', adimAdi(r)],
          r.belgeNo !== null && ['Belge no', r.belgeNo],
          r.aciklama !== null && r.aciklama !== parcaAdi(r) && ['Açıklama', r.aciklama],
          bagli !== null && [r.yon === 'gidis' ? 'Dönüşü' : 'Gidişi', (
            <button type="button" className="tc-si-bagli" onClick={() => bagliAc(bagli)}><Simge ad="rotate" boyut="k" />{gunAdi(gunu(bagli), bugun)} · {durumRozeti(bagli).ad}</button>
          )],
        ])}
      </section>
      <section>
        <h3>Taşıma ve sevk</h3>
        {satirlar([
          [r.asama === 'hazir-degil' ? 'Tahmini hazır' : 'Gün', g === null ? null : `${tarihMetni(g)}${gunAdi(g, bugun) === tarihMetni(g) ? '' : ` (${gunAdi(g, bugun).toLocaleLowerCase('tr-TR')})`}`],
          r.istenenTarih !== null && ['İstenen gün', tarihMetni(r.istenenTarih)],
          r.saat !== null && ['Saat', saatAraligi(r)],
          ['Taşıma', r.tasima === null ? null : tasimaAdi(r.tasima, r.yon)],
          r.tasima !== 'firma' && [r.arac === null && r.aractaKaldi ? 'Son araç' : 'Araç', r.arac === null ? (r.aractaKaldi ? r.yapilamadi?.aracAd ?? null : null) : [r.arac.ad, r.arac.plaka, durakMetni(r.arac)].filter(Boolean).join(' · ')],
          r.arac !== null && ['Şoför', r.arac.sofor === null ? 'Seçilmedi' : r.arac.sofor],
          r.arac?.yolaCikis != null && ['Yola çıkış', tarihSaatMetni(r.arac.yolaCikis)],
          ['Yük', [kilogramMetni(r), paletMetni(r)].filter(Boolean).join(', ') || 'Bilinmiyor'],
          ['Yer', r.yer === null ? null : [r.yer.ad, r.yer.adres].filter(Boolean).join(', ')],
          ['Depo', depoMetni(r)],
          r.depo !== null && [r.yon === 'gidis' ? 'Sevki yapan' : 'Kabul eden', kisiZaman(r.depo.kisiAd, r.depo.zaman)],
          r.sonYazan !== null && ['İsteyen', <>{kisiZaman(r.sonYazan.kisiAd, r.sonYazan.zaman)}<small>{YER_ADI[r.sonYazan.yer]}</small></>],
          r.erken !== null && ['Erken çıkış', <>{kisiZaman(r.erken.kisiAd, r.erken.zaman)}<small>{r.erken.gerekce}</small></>],
          r.yapilamadi !== null && ['Yapılamadı', `${r.yapilamadi.sayi} kez${r.yapilamadi.not === null ? '' : `: ${r.yapilamadi.not}`}`],
          onaylar.length > 0 && ['Fazla sevk onayı', onaylar.map((x) => <Fragment key={x.zaman}>{x.adet} · {x.kisi} · {x.zaman}<small>sipariş {x.siparis}{x.not === null ? '' : `, not: ${x.not}`}</small></Fragment>)],
        ])}
        {gecKalacakMi(r) && <p className="tc-si-uyari"><Simge ad="alert" boyut="k" />Canlı plan bu kalemi istenen günden {sayiMetni(fark(r.hazirTarihi!, r.istenenTarih!))} gün sonra bitiriyor. Düzeltme Planlama'da yapılır.</p>}
        {noktasiz(r) && <p className="tc-si-uyari"><Simge ad="alert" boyut="k" />Firmanın sevk noktası yok; noktayı sevkiyatçı seçer.</p>}
      </section>
      {r.uretimEmriId !== null && <EmirMuayeneleriYuvasi emirId={r.uretimEmriId} cerceve={(icerik) => <section><h3>Kaynağında muayene</h3>{icerik}</section>} />}
      <section>
        <h3>Yol</h3>
        <ol className="tc-si-yol" aria-label="İşin yolu">
          {yolAdimlari(r).map((a) => (
            <li key={a.ad} data-durum={a.durum} aria-current={a.durum === 'simdi' ? 'step' : undefined}>
              <i aria-hidden="true">{a.durum === 'tamam' && <Simge ad="check" boyut="k" />}</i><span>{a.ad}{a.alt !== undefined && <small>{a.alt}</small>}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
