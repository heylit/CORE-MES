// Plana alınacak (3348 a; 4316'dan beri Araca ver adımında kısa liste): günün işine dönüşecek her şey tek yerde. Sevke hazır kayıtlar (bekleme listesi) seçilip
// topluca güne eklenir; Tüm işler'de hazır olup sevkiyata bırakılmamış kalem buradan alınır; hazır olmadan bırakılan kalem
// "Hazır olunca düşecek" grubunda nedeniyle görünür, böylece bırakan kişi kalemi kaybetmez.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Bekleyen, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { BeklemeListesi } from './BeklemeListesi.tsx';
import { bugun, gunAdi, miktarMetni, tarihMetni } from './bicim.ts';
import { fazlaSevkOku, useFazlaSevkOnayi } from './FazlaSevkOnayi.tsx';
import { donemAraligi } from './tum-isler.ts';
import { useBekleyenler, useIsKomutu, useKalemKomutu, usePlanaAl, useTumIsler } from './veri.ts';

export { hizliIsGovdesi } from '#paylasilan/sevkiyat-is.ts';
import { hizliIsGovdesi } from '#paylasilan/sevkiyat-is.ts';

const kalemAdi = (r: TumIsSatiri): string => r.malzemeAd ?? r.aciklama ?? r.emirNo ?? r.siparisNo ?? 'Kalem';

// Gün planında havuzun üstündeki kısa listedir (4316 madde 5): "Güne ekle" ikincildir, adımın birincil düğmesi planındır.
export function HazirlaAdimi({ tarih, isYazabilir, iseCevir }: { tarih: string; isYazabilir: boolean; iseCevir: (b: Bekleyen) => void }) {
  const bekleyenler = useBekleyenler();
  const [bas, son] = donemAraligi('yakin', bugun());
  const tumIsler = useTumIsler(bas, son);
  const isKomutu = useIsKomutu();
  const planaAl = usePlanaAl();
  const fazlaSevk = useFazlaSevkOnayi('Vazgeçerseniz yalnız bu kalemler eklenmez.');
  const kalemKomutu = useKalemKomutu();
  const { bildir } = useBildirim();
  const [secili, setSecili] = useState<ReadonlySet<number>>(new Set());
  const [ekleniyor, setEkleniyor] = useState(false);
  const liste = useMemo(() => bekleyenler.data ?? [], [bekleyenler.data]);
  const satirlar = tumIsler.data ?? [];
  const birakilmamis = satirlar.filter((r) => r.asama === 'hazir');
  const hazirOlunca = satirlar.filter((r) => r.asama === 'bekliyor');
  const secilenler = liste.filter((b) => secili.has(b.id) && b.noktaId !== null);

  const degistir = (id: number) => setSecili((s) => { const y = new Set(s); if (y.has(id)) y.delete(id); else y.add(id); return y; });
  // Kalemler tek tek eklenir; reddedilen kalem ötekileri durdurmaz. Siparişi aşanlar sona kalır ve Plana al komutuyla birlikte gider:
  // aynı siparişin iki kalemi tek pencerede toplam sayılarıyla sorulur, vazgeçilirse yalnız onlar bekler.
  const gunEkle = async () => {
    setEkleniyor(true);
    const eklenen = new Set<number>();
    const fazlalilar: Bekleyen[] = [];
    const hatalar: string[] = [];
    for (const b of secilenler) {
      const govde = hizliIsGovdesi(b, tarih);
      if (!govde) continue;
      try {
        await isKomutu.mutateAsync({ tur: 'ise-cevir', bekleyenId: b.id, govde });
        eklenen.add(b.id);
      } catch (h) {
        if (fazlaSevkOku(h) !== null) fazlalilar.push(b);
        else hatalar.push(`${b.malzemeAd ?? b.emirNo ?? 'Kalem'}: ${hataIletisi(h, 'İş eklenemedi')}`);
      }
    }
    if (fazlalilar.length > 0) {
      try {
        const c = await fazlaSevk.sor((fazlaOnayi) => planaAl.mutateAsync({ anahtarlar: fazlalilar.map((b) => `kalem:${String(b.id)}`), tarih, erkenGerekce: null, fazlaOnayi }));
        if (c !== null) {
          // Noktası arada silinen firmanın kalemine iş açılmaz; eklenmiş sayılmaz, seçili kalır.
          for (const b of fazlalilar) if (!c.noktasiz.includes(b.id)) eklenen.add(b.id);
          if (c.noktasiz.length > 0) hatalar.push(`${String(c.noktasiz.length)} kalemin firmasının sevk noktası yok; noktayı tanımlayıp yeniden ekleyin.`);
        }
      } catch (h) {
        hatalar.push(hataIletisi(h, 'İş eklenemedi'));
      }
    }
    if (eklenen.size > 0) bildir('tamam', `${eklenen.size} iş ${gunAdi(tarih)} sevkiyatına eklendi; şimdi araca verin.`);
    for (const h of hatalar) bildir('hata', h);
    setSecili((s) => new Set([...s].filter((id) => !eklenen.has(id))));
    setEkleniyor(false);
  };
  const sevkiyataAl = (r: TumIsSatiri) => kalemKomutu.mutate({ tur: 'serbest-birak', govde: { anahtarlar: [r.anahtar], tasima: 'biz', erkenGerekce: null } }, {
    onSuccess: (c) => {
      bildir('tamam', `${kalemAdi(r)} sevke hazır listesine alındı.`);
      for (const u of ('uyarilar' in c ? c.uyarilar : undefined) ?? []) bildir('uyari', u);
    },
    onError: (h) => bildir('hata', hataIletisi(h, 'Kalem alınamadı')),
  });

  if (bekleyenler.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (bekleyenler.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(bekleyenler.error, 'Sevke hazır liste alınamadı')} yenile={() => void bekleyenler.refetch()} />;
  return (
    <div className="tc-sevkiyat-hazirla">
      {fazlaSevk.pencere}
      {isYazabilir && liste.length > 0 && (
        <div className="tc-sevkiyat-hazirla-cubuk">
          <span>{secilenler.length ? <><b>{secilenler.length}</b> kayıt seçildi</> : 'Güne eklenecekleri seçin'}</span>
          <Dugme simge="plus" disabled={!secilenler.length || ekleniyor} yukleniyor={ekleniyor} onClick={() => void gunEkle()}>
            {secilenler.length ? `${secilenler.length} seçileni ${tarih === bugun() ? 'bugüne' : gunAdi(tarih)} ekle` : 'Güne ekle'}
          </Dugme>
        </div>
      )}
      {liste.length > 0 && <BeklemeListesi baslik="Sevke hazır" bekleyenler={liste} isYazabilir={isYazabilir} iseCevir={iseCevir} secim={{ secili, degistir }} />}

      {birakilmamis.length > 0 && (
        <section className="tc-sevkiyat-bekleyen" aria-label="Sevkiyata bırakılmamış">
          <header><h3>Hazır, sevkiyata bırakılmamış <em>{birakilmamis.length} kalem</em></h3></header>
          <ul className="tc-sevkiyat-duraklar">
            {birakilmamis.map((r) => (
              <li key={r.anahtar} className="tc-sevkiyat-durak" data-tur={r.yon === 'gelis' ? 'alim' : 'teslimat'}>
                <span className="tc-sevkiyat-durak-no">{r.yon === 'gelis' ? '↑' : '↓'}</span>
                <span className="tc-sevkiyat-durak-adi">{kalemAdi(r)}<em>{[r.adet === null ? '' : miktarMetni(r.adet, r.birim), r.emirNo ?? r.siparisNo ?? '', r.firmaAd ?? ''].filter(Boolean).join(' · ')}</em></span>
                {isYazabilir && <Dugme simge="route" yukleniyor={kalemKomutu.isPending && kalemKomutu.variables?.tur === 'serbest-birak' && kalemKomutu.variables.govde.anahtarlar[0] === r.anahtar}
                  onClick={() => sevkiyataAl(r)} title="Bizim araçla gidecek; sevke hazır listesine düşer">Sevkiyata al</Dugme>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {hazirOlunca.length > 0 && (
        <section className="tc-sevkiyat-bekleyen" aria-label="Hazır olunca düşecek">
          <header><h3>Hazır olunca düşecek <em>{hazirOlunca.length} kalem</em></h3></header>
          <p className="tc-sevkiyat-ince">Serbest bırakıldı ama henüz hazır değil; hazır olunca kendiliğinden “Sevke hazır”a geçer.</p>
          <ul className="tc-sevkiyat-duraklar">
            {hazirOlunca.map((r) => (
              <li key={r.anahtar} className="tc-sevkiyat-durak" data-tur="bekliyor">
                <span className="tc-sevkiyat-durak-no"><Simge ad="clock" boyut="k" /></span>
                <span className="tc-sevkiyat-durak-adi">{kalemAdi(r)}<em>{[r.adet === null ? '' : miktarMetni(r.adet, r.birim), r.emirNo ?? '', r.firmaAd ?? '', r.istenenTarih ? `istenen ${tarihMetni(r.istenenTarih)}` : ''].filter(Boolean).join(' · ')}</em></span>
                <Rozet ton="pasif">{r.ilerleme ?? 'Hazır değil'}</Rozet>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="tc-sevkiyat-ince"><Link to="/sevkiyat/tum-isler">Sevk talepleri</Link>'nde bütün kalemler, süzgeç ve geçmiş durur.</p>
    </div>
  );
}
