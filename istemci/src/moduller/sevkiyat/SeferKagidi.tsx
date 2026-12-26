// Sefer kâğıdı (5104 D5): şoför fabrika dışında sisteme ulaşamaz, işi yazdırılan bu kâğıtla yapar; sonuçlar dönünce girilir.
import type { GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Pencere } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { seferMetni } from './arac-paneli.ts';
import { rotaKilometresi, tarihMetni } from './bicim.ts';
import { NEDENLER, seferKagidi } from './donus.ts';
import { useIsinKalemleri } from './veri.ts';

export function SeferKagidi({ veri, aracId, kapat }: { veri: GunPlaniCevabi; aracId: number; kapat: () => void }) {
  const { kalemleri, sorgu } = useIsinKalemleri(veri.tarih);
  // Kalemleri gelmeden yazdırılan kâğıtta malzeme eksik kalırdı.
  const kagit = sorgu.isSuccess && !sorgu.isPlaceholderData ? seferKagidi(veri, aracId, kalemleri) : null, hesap = veri.rotalar.find((r) => r.aracId === aracId)?.hesap ?? null;
  const ad = kagit === null ? '' : [kagit.arac, seferMetni(kagit.seferNo)].filter(Boolean).join(' · ');
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik="Sefer kâğıdı"
      alt={<><Dugme onClick={kapat}>Kapat</Dugme><Dugme tur="birincil" simge="printer" disabled={kagit === null} onClick={() => { window.print(); }}>Yazdır</Dugme></>}>
      {sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Malzemeler alınamadı')} yenile={() => { void sorgu.refetch(); }} /> : kagit === null ? <DurumKutusu durum="yukleniyor" /> : (
        <div className="tc-sevkiyat tc-sevkiyat-kagit">
          <h3>{ad}</h3>
          <dl>
            <div><dt>Gün</dt><dd>{tarihMetni(veri.tarih)}</dd></div>
            <div><dt>Şoför</dt><dd>{kagit.sofor ?? 'Seçilmedi'}</dd></div>
            {kagit.cikis !== null && <div><dt>Çıkış</dt><dd>{kagit.cikis}</dd></div>}
            {kagit.donus !== null && <div><dt>Dönüş</dt><dd>yaklaşık {kagit.donus}</dd></div>}
            {hesap !== null && <div><dt>Yol</dt><dd>{rotaKilometresi(hesap)}</dd></div>}
          </dl>
          {!kagit.onayli && <p className="tc-sevkiyat-kagit-taslak" role="status">Taslak: araç onaylanmadı, duraklar değişebilir.</p>}
          <div className="tc-sevkiyat-kagit-kay">
            <table>
              {/* Baskıda her sayfanın başında yinelenir: karışan sayfanın aracı bilinsin. */}
              <thead><tr className="tc-sevkiyat-kagit-sayfa"><th colSpan={5}>{ad} · {tarihMetni(veri.tarih)}</th></tr><tr><th scope="col">No</th><th scope="col">Yer</th><th scope="col">Ne yapılacak</th><th scope="col">Varış</th><th scope="col">Teslim alan, imza</th></tr></thead>
              <tbody>
                {kagit.duraklar.map((d) => (
                  <tr key={d.anahtar}>
                    <td>{d.no}</td>
                    <td><b>{d.ad}</b>{d.adres !== null && <small>{d.adres}</small>}</td>
                    <td>{d.isler.map((i, n) => <p key={`${String(i.id)}-${String(n)}`}><b>{i.yap}:</b> {i.mal}{i.alt !== null && <small>{i.alt}</small>}</p>)}</td>
                    <td>{d.varis}{d.pencere !== null && <small>İstenen {d.pencere}</small>}</td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Yapılamayan işin nedenini imza yerine yazın: {NEDENLER.map((n) => n.toLocaleLowerCase('tr-TR')).join(', ')}.</p>
        </div>
      )}
    </Pencere>
  );
}
