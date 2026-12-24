import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { Kart } from '../../ortak/arayuz/index.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { HEDEF_YUZDESI_NEDENI, useHedefYuzdesi } from '../proje-maliyet/disari.ts';
import { bugun, sapmaMetni, tarihMetni } from './gosterim.ts';
import { Ilerleme, gorevGecikiyor } from './ProjeGorevleri.tsx';
import { StatuCipi } from './StatuPenceresi.tsx';
import { tasSapmasi } from './KilometreTaslari.tsx';
import { uretimIlerlemesi, useProjeEmirleri } from './ProjeEmirleri.tsx';

const SIRADAKI_TAS = 3;
const SON_NOT = 3;

// Özet yönetim verisinden kurulur; plan ve gerçekleşen planlamadadır (908), maliyet kendi sekmesindedir. Üretim ilerlemesi
// (3303-3 a) emirleri okuyabilene, projenin emir listesinden gösterilir. Harcama yüzdesi maliyeti göremeyen planlamaya (4947 madde 25 a).
export function ProjeOzeti({ projeId, yonetim, emirleriGorur, yuzdeGorur }: {
  projeId: number; yonetim: ProjeYonetimiCevabi; emirleriGorur: boolean; yuzdeGorur: boolean;
}) {
  const gun = bugun();
  const emirler = useProjeEmirleri(projeId, emirleriGorur);
  const acikGorevler = yonetim.gorevler.filter((g) => g.durum !== 'bitti' && g.durum !== 'iptal');
  const gecikenler = acikGorevler.filter((g) => gorevGecikiyor(g, gun));
  const siradaki = yonetim.kilometreTaslari.filter((t) => t.etkin && t.gercekTarih === null).slice(0, SIRADAKI_TAS);
  const notlar = yonetim.statuGecmisi.filter((k) => k.not !== null).slice(0, SON_NOT);

  return (
    <div className="tc-prj-ozet">
      <Kart baslik="Durum" simge="chart">
        <dl className="tc-prj-bilgi">
          <dt>Statü</dt><dd><StatuCipi statu={yonetim.statu} /></dd>
          <dt>Görev ilerlemesi</dt><dd><Ilerleme deger={yonetim.ilerleme} /></dd>
          {emirleriGorur && (
            <>
              <dt>Üretim ilerlemesi</dt>
              <dd>{emirler.isError ? <span className="tc-prj-soluk">Alınamadı</span> : <Ilerleme deger={emirler.data === undefined ? null : uretimIlerlemesi(emirler.data)} />}</dd>
            </>
          )}
          {yuzdeGorur && <HarcamaYuzdesi projeId={projeId} />}
          <dt>Açık görev</dt><dd>{acikGorevler.length}</dd>
          <dt>Geciken görev</dt><dd className={gecikenler.length > 0 ? 'tc-prj-gec' : undefined}>{gecikenler.length}</dd>
        </dl>
      </Kart>
      <Kart baslik="Sıradaki kilometre taşları" simge="flag">
        {siradaki.length === 0
          ? <p className="tc-prj-soluk">Bekleyen kilometre taşı yok</p>
          : (
            <ul className="tc-prj-liste">
              {siradaki.map((t) => {
                const s = tasSapmasi(t, gun);
                return (
                  <li key={t.id}>
                    <strong>{t.ad}</strong>
                    <span className="tc-prj-soluk">{tarihMetni(t.tabanTarih)}</span>
                    {s !== null && <span className="tc-prj-gec">{sapmaMetni(s)}</span>}
                  </li>
                );
              })}
            </ul>
          )}
      </Kart>
      <Kart baslik="Son statü notları" simge="book">
        {notlar.length === 0
          ? <p className="tc-prj-soluk">Not yok</p>
          : (
            <ul className="tc-prj-liste">
              {notlar.map((k) => (
                <li key={k.id}>
                  <StatuCipi statu={k} />
                  <span>{k.not}</span>
                  <span className="tc-prj-soluk">{k.kisiAd ?? '—'} · {tarihSaatMetni(k.an)}</span>
                </li>
              ))}
            </ul>
          )}
      </Kart>
    </div>
  );
}

function HarcamaYuzdesi({ projeId }: { projeId: number }) {
  const sorgu = useHedefYuzdesi(projeId, true);
  const y = sorgu.data;
  return (
    <>
      <dt>Harcanan / hedef</dt>
      <dd>{sorgu.isError ? <span className="tc-prj-soluk">Alınamadı</span> : <Ilerleme deger={y?.yuzde ?? null} />}</dd>
      {y?.asildi === true && <dd className="tc-prj-tam-satir tc-prj-gec">Hedef maliyet aşıldı</dd>}
      {y != null && y.neden !== null && <dd className="tc-prj-tam-satir tc-prj-soluk">Harcama yüzdesi yok: {HEDEF_YUZDESI_NEDENI[y.neden]}</dd>}
    </>
  );
}
