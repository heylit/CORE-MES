import type { DefterFarki, HareketlerCevabi, HareketTuru } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, GitBaglantisi, Pencere, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { gunluSaat } from './izleme-yorumu.ts';
import { FARK_HAREKETI_EN_COK, useFarkHareketleri } from './testler-sorgusu.ts';
import { farkMalzemesi, farkMetni, farkYeri, miktar } from './testler-yorumu.ts';
import './testler.css';

type Hareket = HareketlerCevabi['satirlar'][number];
const TUR_ADI: Record<HareketTuru, string> = {
  giris: 'Giriş', cikis: 'Çıkış', transfer: 'Taşıma', sayim_fazla: 'Sayım fazlası', sayim_eksik: 'Sayım eksiği', geri_alma: 'Geri alma',
};
const yer = (h: Hareket): string => [h.kaynakKonumKod, h.hedefKonumKod].filter((k) => k !== null).join(' → ');

const sutunlar = (simdi: number): readonly Sutun<Hareket>[] => [
  { anahtar: 'an', baslik: 'Zaman', kirilmaz: true, hucre: (h) => gunluSaat(h.zaman, simdi), csv: (h) => h.zaman },
  { anahtar: 'tur', baslik: 'Hareket', kartta: true, hucre: (h) => TUR_ADI[h.tur], csv: (h) => TUR_ADI[h.tur] },
  { anahtar: 'yer', baslik: 'Yer', kartta: true, hucre: yer, csv: yer },
  { anahtar: 'miktar', baslik: 'Miktar', kartta: true, hizala: 'sag', hucre: (h) => miktar(h.miktar), csv: (h) => h.miktar },
  { anahtar: 'kisi', baslik: 'Kim', kartta: true, hucre: (h) => h.kisiAd ?? '—', csv: (h) => h.kisiAd },
];

// Uyuşmazlık buradan düzeltilmez: sayım hem stoğu hem hareketleri aynı miktarda değiştirir, aradaki fark kapanmaz.
export function FarkPenceresi({ f, simdi, kapat }: { f: DefterFarki; simdi: number; kapat: () => void }) {
  const q = useFarkHareketleri(f);
  return (
    <Pencere acik kapat={kapat} baslik={`Uyuşmazlık: ${farkMalzemesi(f)}`} tur="yan" genis>
      <div className="tc-testler-ayrinti">
        <p className="tc-sistem-soluk">{farkYeri(f)}</p>
        <dl className="tc-testler-karsi">
          <div><dt>Hareketlerin toplamı</dt><dd>{miktar(f.defter)}</dd></div>
          <div><dt>Stokta görünen</dt><dd>{miktar(f.bakiye)}</dd></div>
          <div data-fark=""><dt>Fark</dt><dd>{farkMetni(f)}</dd></div>
        </dl>
        <section>
          <h3 className="tc-sistem-baslik">Ne yapmalı</h3>
          <ol className="tc-testler-yapilacak">
            <li>Rafta sayın. Sayı ekrandakinden farklıysa Stok Merkezi’nde sayımla düzeltin.</li>
            <li>Sorunlar’da “Stok sayıları hareketlerle uyuşmuyor” kaydını açın, geliştirme paketini düzeltmeyi yapacak kişiye verin. Sayım stoğu doğrular ama bu farkı kapatmaz.</li>
          </ol>
          <div className="tc-testler-baglar">
            <GitBaglantisi to="/sistem/sorunlar">Sorunlar</GitBaglantisi>
            <GitBaglantisi to="/stok/malzemeler?gorunum=defter">Stok Merkezi’nde aç</GitBaglantisi>
          </div>
        </section>
        <section>
          <h3 className="tc-sistem-baslik">Bu yerdeki son hareketler</h3>
          {q.isError ? <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />
            : q.data === undefined ? <DurumKutusu durum="yukleniyor" />
              : <Tablo etiket="Son hareketler" kip="kayit" sutunlar={sutunlar(simdi)} satirlar={q.data.satirlar} satirAnahtari={(h) => String(h.id)} bosMesaj="Bu yerde hareket kaydı yok." />}
          <p className="tc-sistem-soluk">{f.partiId === null ? `En son ${String(FARK_HAREKETI_EN_COK)} hareket; malzemenin bu yerdeki lotlu hareketleri de içindedir.` : `Bu lotun en son ${String(FARK_HAREKETI_EN_COK)} hareketi.`}</p>
        </section>
      </div>
    </Pencere>
  );
}
