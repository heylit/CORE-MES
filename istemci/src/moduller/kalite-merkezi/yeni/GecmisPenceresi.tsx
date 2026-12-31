import { useQuery } from '@tanstack/react-query';
import type { KmIzlerCevabi, KmIzSatiri } from '#paylasilan/sozlesme/kalite-merkezi-izler.ts';
import type { KmGecmisCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { DurumKutusu } from '../../../ortak/arayuz/DurumKutusu.tsx';
import { Pencere } from '../../../ortak/arayuz/Pencere.tsx';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { sorguMetni } from '../../../ortak/veri/liste-durumu.ts';
import { zamanKisa } from './bicim.ts';
import { izZamani } from './iz/izZamani.ts';
import type { KmKoleksiyonu } from './tipler.ts';

const IZ_SINIRI = 200;

function IzTablosu({ satirlar }: { satirlar: readonly KmIzSatiri[] }) {
  return (
    <div className="tc-km-tablo-kap">
      <table className="tc-km-tablo">
        <thead><tr><th>Zaman</th><th>Kim</th><th>İşlem</th><th>Değişenler</th></tr></thead>
        <tbody>
          {satirlar.map((x) => (
            <tr key={x.id}>
              <td>{izZamani(x.zaman)}</td>
              <td>{x.kisi}<span className="tc-km-iki">{x.rol}</span></td>
              <td>{x.islem}</td>
              <td className="tc-km-kucuk">
                {x.degisen.map((d) => <div key={d.alan}><b>{d.alan}</b>: {d.eski} → {d.yeni}</div>)}
                {x.gerekce && <div><b>Gerekçe:</b> {x.gerekce}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Kaydın değişiklik geçmişi: iz satırları (en yeni önce, en çok 200) ve önceki sürümler (326 a, salt okunur).
export function GecmisPenceresi({ kol, kimlik, kapat }: { kol: KmKoleksiyonu; kimlik: string; kapat: () => void }) {
  const izler = useQuery({
    queryKey: ['kalite-merkezi', 'izler', 'kayit', kol, kimlik],
    queryFn: () => api.get<KmIzlerCevabi>(`/kalite-merkezi/izler${sorguMetni({ koleksiyon: kol, kimlik, sayfaBoyu: IZ_SINIRI })}`),
  });
  const surumler = useQuery({
    queryKey: ['kalite-merkezi', 'gecmis', kol, kimlik],
    queryFn: () => api.get<KmGecmisCevabi>(`/kalite-merkezi/kayitlar/${encodeURIComponent(kol)}/${encodeURIComponent(kimlik)}/gecmis`),
  });
  return (
    <Pencere acik kapat={kapat} baslik="Değişiklik geçmişi" tur="yan">
      {izler.isPending && <DurumKutusu durum="yukleniyor" />}
      {izler.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(izler.error, 'Değişiklikler alınamadı.')} />}
      {izler.data && (izler.data.satirlar.length > 0 ? <IzTablosu satirlar={izler.data.satirlar} /> : <p className="tc-km-soluk">Bu kayıt için iz bulunmuyor (izleme bu sürümle başladı).</p>)}
      {izler.data && (izler.data.toplam ?? 0) > IZ_SINIRI && <p className="tc-km-soluk">Son {IZ_SINIRI} değişiklik gösteriliyor; tamamı Denetim Kaydı &gt; Kalite kayıtları listesindedir.</p>}
      <h3 className="tc-km-soru">Önceki sürümler</h3>
      {surumler.isPending && <DurumKutusu durum="yukleniyor" />}
      {surumler.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(surumler.error, 'Önceki sürümler alınamadı.')} />}
      {surumler.data && (surumler.data.surumler.length
        ? (
          <ul className="tc-km-surumler">
            {surumler.data.surumler.map((s) => (
              <li key={s.surum}>
                <b>Sürüm {s.surum}</b> {zamanKisa(s.yazildi)} {s.yazan ?? '—'}; yerine yazan {s.degistiren ?? '—'} {zamanKisa(s.degisti)}
              </li>
            ))}
          </ul>
        )
        : <p className="tc-km-soluk">Önceki sürüm yok.</p>)}
    </Pencere>
  );
}
